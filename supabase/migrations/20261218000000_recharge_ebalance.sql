-- Bloque E: saldo electronico por compania de recargas.
-- Cada opcion (saldo o paquete) obtiene una presentacion vendible propia del
-- producto digital de la compania, asi complete_sale aplica el precio oficial
-- y las opciones inactivas dejan de venderse solas. Para opciones de saldo se
-- consume el saldo electronico comprado por la empresa (con su coste real).

alter table public.recharge_denominations
  add column if not exists presentation_id uuid;

alter table public.recharge_packages
  add column if not exists presentation_id uuid;

alter table public.cash_movements
  drop constraint if exists cash_movements_outflow_kind_check;

alter table public.cash_movements
  add constraint cash_movements_outflow_kind_check
  check (outflow_kind in ('business_expense', 'family_expense', 'personal_expense', 'other_withdrawal', 'balance_purchase'));

alter table public.recharge_denominations
  add constraint recharge_denominations_presentation_fk
  foreign key (workspace_id, presentation_id)
  references public.product_presentations(workspace_id, id) on delete set null;

alter table public.recharge_packages
  add constraint recharge_packages_presentation_fk
  foreign key (workspace_id, presentation_id)
  references public.product_presentations(workspace_id, id) on delete set null;

create table if not exists public.recharge_ebalances (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  recharge_company_id uuid not null references public.recharge_companies(id) on delete cascade,
  current_balance numeric(14, 2) not null default 0 check (current_balance >= 0),
  total_invested numeric(14, 2) not null default 0,
  status public.entity_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, recharge_company_id)
);

create index if not exists recharge_ebalances_company_idx
  on public.recharge_ebalances (recharge_company_id);

create table if not exists public.recharge_ebalance_movements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  recharge_company_id uuid not null references public.recharge_companies(id) on delete cascade,
  recharge_ebalance_id uuid not null references public.recharge_ebalances(id) on delete cascade,
  kind text not null check (kind in ('purchase', 'bonus', 'adjustment', 'consumption')),
  balance_amount numeric(14, 2) not null,
  cost_amount numeric(14, 2),
  cash_movement_id uuid references public.cash_movements(id) on delete set null,
  sale_id uuid references public.sales(id) on delete set null,
  sale_line_id uuid,
  reason text,
  balance_after numeric(14, 2) not null,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists recharge_ebalance_movements_company_idx
  on public.recharge_ebalance_movements (workspace_id, recharge_company_id, created_at desc);

alter table public.recharge_ebalances enable row level security;
alter table public.recharge_ebalance_movements enable row level security;

drop policy if exists recharge_ebalances_select_policy on public.recharge_ebalances;
create policy recharge_ebalances_select_policy on public.recharge_ebalances
  for select using (public.has_store_sales_access(workspace_id));

drop policy if exists recharge_ebalance_movements_select_policy on public.recharge_ebalance_movements;
create policy recharge_ebalance_movements_select_policy on public.recharge_ebalance_movements
  for select using (public.has_store_sales_access(workspace_id));

grant select on public.recharge_ebalances to authenticated;
grant select on public.recharge_ebalance_movements to authenticated;

create or replace function public.ensure_recharge_ebalance(
  p_workspace_id uuid,
  p_recharge_company_id uuid
)
returns public.recharge_ebalances
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_balance public.recharge_ebalances%rowtype;
begin
  insert into public.recharge_ebalances (workspace_id, recharge_company_id)
  values (p_workspace_id, p_recharge_company_id)
  on conflict (workspace_id, recharge_company_id) do nothing
  returning * into v_balance;

  if v_balance.id is null then
    select * into v_balance
    from public.recharge_ebalances
    where workspace_id = p_workspace_id
      and recharge_company_id = p_recharge_company_id
    for update;
  end if;

  return v_balance;
end;
$$;

-- Registra compra/bonificacion/ajuste de saldo electronico. Una compra puede
-- pagarse desde una cuenta de efectivo (salida con motivo automatico).
create or replace function public.register_ebalance_movement(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_company_id uuid := (p_payload ->> 'recharge_company_id')::uuid;
  v_kind text := coalesce(p_payload ->> 'kind', 'purchase');
  v_amount numeric;
  v_cost numeric := nullif(p_payload ->> 'cost_amount', '')::numeric;
  v_reason text := nullif(btrim(coalesce(p_payload ->> 'reason', '')), '');
  v_cash_account_id uuid := nullif(p_payload ->> 'cash_account_id', '')::uuid;
  v_balance public.recharge_ebalances%rowtype;
  v_delta numeric;
  v_cash_movement_id uuid;
  v_movement_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  if v_workspace_id is null or not public.has_store_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para gestionar el saldo electrónico.';
  end if;

  if v_company_id is null or not exists (
    select 1
    from public.recharge_companies rc
    where rc.workspace_id = v_workspace_id
      and rc.id = v_company_id
      and rc.status = 'active'
  ) then
    raise exception 'La compañía de recargas no existe o está inactiva.';
  end if;

  if v_kind not in ('purchase', 'bonus', 'adjustment') then
    raise exception 'El tipo de movimiento debe ser purchase, bonus o adjustment.';
  end if;

  if v_kind = 'adjustment' then
    v_amount := nullif(p_payload ->> 'amount', '')::numeric;
    if v_amount is null or v_amount = 0 then
      raise exception 'El ajuste necesita un monto distinto de cero.';
    end if;
    if v_reason is null then
      raise exception 'El ajuste necesita un motivo.';
    end if;
    v_delta := v_amount;
  else
    v_amount := (p_payload ->> 'amount')::numeric;
    if coalesce(v_amount, 0) <= 0 then
      raise exception 'El monto de saldo debe ser mayor que cero.';
    end if;
    if v_kind = 'purchase' and coalesce(v_cost, 0) <= 0 then
      raise exception 'La compra de saldo necesita el coste real.';
    end if;
    v_delta := v_amount;
  end if;

  v_balance := public.ensure_recharge_ebalance(v_workspace_id, v_company_id);

  if v_balance.current_balance + v_delta < 0 then
    raise exception 'El ajuste dejaría el saldo electrónico en negativo.';
  end if;

  if v_kind = 'purchase' and v_cash_account_id is not null then
    if not exists (
      select 1
      from public.cash_accounts ca
      where ca.workspace_id = v_workspace_id
        and ca.id = v_cash_account_id
        and ca.status = 'active'
        and (ca.is_shared_cash or ca.account_type <> 'sales_drawer')
    ) then
      raise exception 'La compra de saldo solo puede pagarse desde el efectivo físico.';
    end if;

    v_cash_movement_id := public.add_cash_movement(
      v_workspace_id,
      v_cash_account_id,
      null,
      'manual_out',
      -v_cost,
      coalesce(v_reason, 'Compra de saldo electrónico')
    );

    update public.cash_movements
    set outflow_kind = 'balance_purchase'
    where id = v_cash_movement_id;
  end if;

  update public.recharge_ebalances
  set
    current_balance = round(current_balance + v_delta, 2),
    total_invested = case
      when v_kind = 'purchase' then round(total_invested + coalesce(v_cost, 0), 2)
      else total_invested
    end,
    updated_at = now()
  where id = v_balance.id
  returning * into v_balance;

  insert into public.recharge_ebalance_movements (
    workspace_id,
    recharge_company_id,
    recharge_ebalance_id,
    kind,
    balance_amount,
    cost_amount,
    cash_movement_id,
    reason,
    balance_after,
    created_by
  )
  values (
    v_workspace_id,
    v_company_id,
    v_balance.id,
    v_kind,
    v_delta,
    case when v_kind = 'purchase' then v_cost else null end,
    v_cash_movement_id,
    v_reason,
    v_balance.current_balance,
    auth.uid()
  )
  returning id into v_movement_id;

  return jsonb_build_object(
    'movement_id', v_movement_id,
    'ebalance', to_jsonb(v_balance),
    'cash_movement_id', v_cash_movement_id
  );
end;
$$;

-- Sync de presentaciones vendibles para cada opcion de recarga.
create or replace function public.sync_recharge_option_presentations(
  p_workspace_id uuid,
  p_recharge_company_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company public.recharge_companies%rowtype;
  v_option record;
  v_name text;
  v_price numeric;
  v_active boolean;
  v_presentation_id uuid;
begin
  select * into v_company
  from public.recharge_companies
  where workspace_id = p_workspace_id
    and id = p_recharge_company_id;

  if v_company.id is null then
    return;
  end if;

  for v_option in
    select rd.id, rd.amount_delivered, rd.sale_price, rd.status, rd.presentation_id
    from public.recharge_denominations rd
    where rd.workspace_id = p_workspace_id
      and rd.recharge_company_id = p_recharge_company_id
  loop
    v_name := 'Saldo $' || btrim(to_char(v_option.amount_delivered, 'FM999999990.00'));
    v_price := v_option.sale_price;
    v_active := v_option.status = 'active' and v_company.status = 'active';

    if v_option.presentation_id is not null then
      update public.product_presentations
      set
        name = v_name,
        sale_price = v_price,
        is_for_sale = v_active,
        status = case when v_option.status = 'active' then 'active' else 'inactive' end::public.entity_status
      where workspace_id = p_workspace_id
        and id = v_option.presentation_id;
      v_presentation_id := v_option.presentation_id;
    else
      insert into public.product_presentations (
        workspace_id,
        product_id,
        name,
        conversion_factor,
        sale_price,
        is_for_sale,
        is_for_purchase,
        is_primary,
        status
      )
      values (
        p_workspace_id,
        v_company.product_id,
        v_name,
        1,
        v_price,
        v_active,
        false,
        false,
        case when v_option.status = 'active' then 'active' else 'inactive' end::public.entity_status
      )
      returning id into v_presentation_id;

      update public.recharge_denominations
      set presentation_id = v_presentation_id
      where id = v_option.id;
    end if;
  end loop;

  for v_option in
    select rp.id, rp.name, rp.sale_price, rp.status, rp.presentation_id
    from public.recharge_packages rp
    where rp.workspace_id = p_workspace_id
      and rp.recharge_company_id = p_recharge_company_id
  loop
    v_name := btrim(v_option.name);
    v_price := v_option.sale_price;
    v_active := v_option.status = 'active' and v_company.status = 'active';

    if v_option.presentation_id is not null then
      update public.product_presentations
      set
        name = v_name,
        sale_price = v_price,
        is_for_sale = v_active,
        status = case when v_option.status = 'active' then 'active' else 'inactive' end::public.entity_status
      where workspace_id = p_workspace_id
        and id = v_option.presentation_id;
    else
      insert into public.product_presentations (
        workspace_id,
        product_id,
        name,
        conversion_factor,
        sale_price,
        is_for_sale,
        is_for_purchase,
        is_primary,
        status
      )
      values (
        p_workspace_id,
        v_company.product_id,
        v_name,
        1,
        v_price,
        v_active,
        false,
        false,
        case when v_option.status = 'active' then 'active' else 'inactive' end::public.entity_status
      )
      returning id into v_presentation_id;

      update public.recharge_packages
      set presentation_id = v_presentation_id
      where id = v_option.id;
    end if;
  end loop;
end;
$$;

alter function public.save_recharge_company(jsonb) rename to save_recharge_company_core;

create or replace function public.save_recharge_company(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_response jsonb;
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_company_id uuid;
begin
  v_response := public.save_recharge_company_core(p_payload);

  v_company_id := coalesce(
    (v_response ->> 'recharge_company_id')::uuid,
    nullif(p_payload ->> 'id', '')::uuid
  );
  if v_company_id is null then
    select rc.id into v_company_id
    from public.recharge_companies rc
    where rc.workspace_id = v_workspace_id
      and rc.product_id = (v_response ->> 'product_id')::uuid;
  end if;

  if v_company_id is not null then
    perform public.sync_recharge_option_presentations(v_workspace_id, v_company_id);
    perform public.ensure_recharge_ebalance(v_workspace_id, v_company_id);
  end if;

  return v_response;
end;
$$;

-- complete_sale: el wrapper anterior (grano) se redefine agregando consumo de
-- saldo electronico para denominaciones de recarga.
create or replace function public.complete_sale(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_item jsonb;
  v_required numeric;
  v_result jsonb;
  v_sale_id uuid;
  v_denom record;
  v_pkg record;
  v_balance public.recharge_ebalances%rowtype;
  v_recharges jsonb := '[]'::jsonb;
  v_recharge record;
  v_need record;
begin
  if v_workspace_id is not null then
    -- Validar saldo electronico antes de registrar la venta.
    for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'items', '[]'::jsonb))
    loop
      if (v_item ->> 'presentation_id') is null then
        continue;
      end if;

      select rd.id, rd.amount_delivered, rd.status as denomination_status,
             rd.recharge_company_id, rc.status as company_status
        into v_denom
      from public.recharge_denominations rd
      join public.recharge_companies rc
        on rc.workspace_id = rd.workspace_id
       and rc.id = rd.recharge_company_id
      where rd.workspace_id = v_workspace_id
        and rd.presentation_id = (v_item ->> 'presentation_id')::uuid;

      if v_denom.id is not null then
        if v_denom.company_status <> 'active' or v_denom.denomination_status <> 'active' then
          raise exception 'Esta opción de recarga no está disponible.';
        end if;
        if (v_item ->> 'quantity')::numeric <> trunc((v_item ->> 'quantity')::numeric)
           or (v_item ->> 'quantity')::numeric <= 0 then
          raise exception 'Las recargas se venden en unidades enteras.';
        end if;

        v_required := v_denom.amount_delivered * (v_item ->> 'quantity')::numeric;
        v_balance := public.ensure_recharge_ebalance(v_workspace_id, v_denom.recharge_company_id);

        if v_balance.current_balance < v_required then
          raise exception 'Saldo electrónico insuficiente para la recarga (disponible $%, requerido $%).',
            to_char(v_balance.current_balance, 'FM999999990.00'),
            to_char(v_required, 'FM999999990.00');
        end if;

        v_recharges := v_recharges || jsonb_build_object(
          'recharge_ebalance_id', v_balance.id,
          'recharge_company_id', v_denom.recharge_company_id,
          'amount', v_required
        );
        continue;
      end if;

      select rp.id, rp.status as package_status, rc.status as company_status
        into v_pkg
      from public.recharge_packages rp
      join public.recharge_companies rc
        on rc.workspace_id = rp.workspace_id
       and rc.id = rp.recharge_company_id
      where rp.workspace_id = v_workspace_id
        and rp.presentation_id = (v_item ->> 'presentation_id')::uuid;

      if v_pkg.id is not null and (v_pkg.company_status <> 'active' or v_pkg.package_status <> 'active') then
        raise exception 'Este paquete de recarga no está disponible.';
      end if;
    end loop;

    -- Reservar stock abierto: falla antes de tocar la venta cuando el grano
    -- suelto no cubre todas las lineas vendidas a granel.
    for v_need in
      select
        p.id as product_id,
        p.item_type,
        p.name as product_name,
        sum((item_value.value ->> 'quantity')::numeric * pp.conversion_factor) as open_needed
      from jsonb_array_elements(p_payload -> 'items') item_value
      join public.product_presentations pp
        on pp.workspace_id = v_workspace_id
       and pp.id = (item_value.value ->> 'presentation_id')::uuid
      join public.products p
        on p.workspace_id = v_workspace_id
       and p.id = (item_value.value ->> 'product_id')::uuid
      where p.item_type <> 'digital_service'
        and not (p.item_type = 'physical_divisible' and pp.is_closed_package)
      group by p.id, p.item_type, p.name
      order by p.id
    loop
      insert into public.product_inventory (workspace_id, product_id, quantity)
      values (v_workspace_id, v_need.product_id, 0)
      on conflict (workspace_id, product_id) do nothing;

      perform 1
      from public.product_inventory pi
      where pi.workspace_id = v_workspace_id
        and pi.product_id = v_need.product_id
      for update;

      if v_need.item_type = 'physical_divisible'
         and (
           select coalesce(pi.open_quantity, 0)
           from public.product_inventory pi
           where pi.workspace_id = v_workspace_id
             and pi.product_id = v_need.product_id
         ) < v_need.open_needed then
        raise exception 'No hay grano suelto suficiente de %; abre un paquete primero.', v_need.product_name;
      end if;
    end loop;
  end if;

  v_result := public.complete_sale_core(p_payload);
  v_sale_id := (v_result ->> 'sale_id')::uuid;

  -- Consumir saldo electronico una vez registrada la venta.
  for v_recharge in
    select value from jsonb_array_elements(v_recharges)
  loop
    update public.recharge_ebalances
    set
      current_balance = round(current_balance - (v_recharge.value ->> 'amount')::numeric, 2),
      updated_at = now()
    where id = (v_recharge.value ->> 'recharge_ebalance_id')::uuid
    returning * into v_balance;

    insert into public.recharge_ebalance_movements (
      workspace_id,
      recharge_company_id,
      recharge_ebalance_id,
      kind,
      balance_amount,
      sale_id,
      reason,
      balance_after,
      created_by
    )
    values (
      v_workspace_id,
      (v_recharge.value ->> 'recharge_company_id')::uuid,
      v_balance.id,
      'consumption',
      -1 * (v_recharge.value ->> 'amount')::numeric,
      v_sale_id,
      'Venta de recarga',
      v_balance.current_balance,
      auth.uid()
    );
  end loop;

  -- Descontar el stock abierto para todo lo que no se vendio como paquete cerrado.
  update public.product_inventory pi
  set open_quantity = pi.open_quantity - items.open_base
  from (
    select si.product_id, sum(si.base_quantity) as open_base
    from public.sale_items si
    join public.product_presentations pp
      on pp.workspace_id = si.workspace_id
     and pp.id = si.presentation_id
    join public.products p
      on p.workspace_id = si.workspace_id
     and p.id = si.product_id
    where si.workspace_id = v_workspace_id
      and si.sale_id = v_sale_id
      and p.item_type <> 'digital_service'
      and not (p.item_type = 'physical_divisible' and pp.is_closed_package)
    group by si.product_id
  ) items
  where pi.workspace_id = v_workspace_id
    and pi.product_id = items.product_id;

  update public.product_inventory pi
  set open_quantity = pi.quantity
  where pi.workspace_id = v_workspace_id
    and pi.open_quantity > pi.quantity;

  return v_result;
end;
$$;

-- list_recharge_companies: agrega presentation_id por opcion y saldo electronico.
drop function if exists public.list_recharge_companies(uuid);

create or replace function public.list_recharge_companies(p_workspace_id uuid)
returns table (
  id uuid,
  product_id uuid,
  name text,
  status public.entity_status,
  pos_icon_key text,
  pos_color_key text,
  pos_shape text,
  ebalance numeric,
  denominations jsonb,
  packages jsonb
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    rc.id,
    rc.product_id,
    p.name,
    rc.status,
    p.pos_icon_key,
    p.pos_color_key,
    p.pos_shape,
    coalesce((
      select reb.current_balance
      from public.recharge_ebalances reb
      where reb.workspace_id = rc.workspace_id
        and reb.recharge_company_id = rc.id
    ), 0) as ebalance,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rd.id,
        'presentation_id', rd.presentation_id,
        'amount_delivered', rd.amount_delivered,
        'sale_price', rd.sale_price,
        'status', rd.status,
        'sort_order', rd.sort_order
      ) order by rd.sort_order, rd.amount_delivered, rd.created_at)
      from public.recharge_denominations rd
      where rd.workspace_id = rc.workspace_id
        and rd.recharge_company_id = rc.id
    ), '[]'::jsonb) as denominations,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rp.id,
        'presentation_id', rp.presentation_id,
        'name', rp.name,
        'sale_price', rp.sale_price,
        'description', rp.description,
        'validity', rp.validity,
        'status', rp.status,
        'sort_order', rp.sort_order
      ) order by rp.sort_order, rp.name, rp.created_at)
      from public.recharge_packages rp
      where rp.workspace_id = rc.workspace_id
        and rp.recharge_company_id = rc.id
    ), '[]'::jsonb) as packages
  from public.recharge_companies rc
  join public.products p
    on p.workspace_id = rc.workspace_id
   and p.id = rc.product_id
  where rc.workspace_id = p_workspace_id
    and public.has_workspace_access(p_workspace_id)
    and p.item_type = 'digital_service'
  order by p.name;
$$;

comment on table public.recharge_ebalances is 'Saldo electronico comprado a la operadora por compania de recargas.';
comment on table public.recharge_ebalance_movements is 'Movimientos del saldo electronico: compra, bonificacion, ajuste o consumo por venta.';
comment on function public.register_ebalance_movement(jsonb) is 'Registra compra/bonificacion/ajuste de saldo electronico; la compra puede pagarse desde efectivo general o un fondo.';
comment on function public.sync_recharge_option_presentations(uuid, uuid) is 'Mantiene una presentacion vendible por opcion de recarga (precio oficial).';

revoke all on function public.list_recharge_companies(uuid) from public;
revoke all on function public.register_ebalance_movement(jsonb) from public;
revoke all on function public.save_recharge_company(jsonb) from public;
revoke all on function public.ensure_recharge_ebalance(uuid, uuid) from public;
revoke all on function public.sync_recharge_option_presentations(uuid, uuid) from public;
grant execute on function public.list_recharge_companies(uuid) to authenticated;
grant execute on function public.register_ebalance_movement(jsonb) to authenticated;
grant execute on function public.save_recharge_company(jsonb) to authenticated;
