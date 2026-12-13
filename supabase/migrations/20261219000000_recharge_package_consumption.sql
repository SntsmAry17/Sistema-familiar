-- Bloque E (continuacion): consumo electronico configurable por paquete y
-- confirmacion manual de la prestacion del servicio de recarga.
--
-- recharge_packages.ebalance_amount: cuanto saldo electronico consume la venta
-- del paquete (puede ser 0 cuando el proveedor lo permite). Distinto del
-- precio de venta (sale_price) y del coste.
--
-- recharge_operations: registro auditable de cada venta de recarga con el
-- estado de prestacion (pending/confirmed/failed/reverted). La confirmacion
-- es manual mientras no exista integracion con la operadora.

alter table public.recharge_packages
  add column if not exists ebalance_amount numeric(14, 2) not null default 0
  check (ebalance_amount >= 0);

create table if not exists public.recharge_operations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  recharge_company_id uuid not null references public.recharge_companies(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  kind text not null check (kind in ('balance', 'package')),
  option_label text not null,
  amount_delivered numeric(14, 2),
  sale_price numeric(14, 2) not null,
  ebalance_consumed numeric(14, 2) not null default 0,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'failed', 'reverted')),
  notes text,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id)
);

create index if not exists recharge_operations_workspace_status_idx
  on public.recharge_operations (workspace_id, status, created_at desc);

alter table public.recharge_operations enable row level security;

drop policy if exists recharge_operations_select_policy on public.recharge_operations;
create policy recharge_operations_select_policy on public.recharge_operations
  for select using (public.has_store_sales_access(workspace_id));

grant select on public.recharge_operations to authenticated;

-- save_recharge_company: ademas de sincronizar presentaciones, persiste el
-- consumo electronico configurado por paquete.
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
  v_item jsonb;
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

    for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'packages', '[]'::jsonb))
    loop
      if coalesce((v_item ->> 'ebalance_amount')::numeric, -1) < 0 then
        raise exception 'El consumo de saldo de un paquete no puede ser negativo.';
      end if;

      if v_item ->> 'id' is not null then
        update public.recharge_packages
        set ebalance_amount = coalesce((v_item ->> 'ebalance_amount')::numeric, 0)
        where workspace_id = v_workspace_id
          and recharge_company_id = v_company_id
          and id = (v_item ->> 'id')::uuid;
      else
        update public.recharge_packages
        set ebalance_amount = coalesce((v_item ->> 'ebalance_amount')::numeric, 0)
        where workspace_id = v_workspace_id
          and recharge_company_id = v_company_id
          and name = btrim(v_item ->> 'name')
          and (v_item ->> 'sale_price')::numeric = sale_price;
      end if;
    end loop;
  end if;

  return v_response;
end;
$$;

-- Confirma o marca como fallida/revertida una operacion de recarga.
-- Marcar 'reverted' NO repone saldo electronico automaticamente: la
-- recuperacion real se registra aparte con register_ebalance_movement cuando
-- el proveedor la confirma.
create or replace function public.set_recharge_operation_status(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_operation_id uuid := (p_payload ->> 'operation_id')::uuid;
  v_status text := p_payload ->> 'status';
  v_notes text := nullif(btrim(coalesce(p_payload ->> 'notes', '')), '');
  v_operation public.recharge_operations%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  if v_workspace_id is null or not public.has_store_sales_access(v_workspace_id) then
    raise exception 'No tienes permisos para gestionar recargas.';
  end if;

  if v_status not in ('confirmed', 'failed', 'reverted') then
    raise exception 'El estado debe ser confirmed, failed o reverted.';
  end if;

  select * into v_operation
  from public.recharge_operations
  where workspace_id = v_workspace_id
    and id = v_operation_id
  for update;

  if v_operation.id is null then
    raise exception 'La operación de recarga no existe.';
  end if;

  if v_operation.status = 'reverted' then
    raise exception 'Esta recarga ya fue revertida.';
  end if;

  if v_status = 'reverted' and v_operation.status = 'pending' then
    raise exception 'Solo puede revertirse una recarga confirmada o fallida.';
  end if;

  update public.recharge_operations
  set
    status = v_status,
    notes = coalesce(v_notes, notes),
    resolved_at = now(),
    resolved_by = auth.uid()
  where id = v_operation.id
  returning * into v_operation;

  return jsonb_build_object('operation', to_jsonb(v_operation));
end;
$$;

-- complete_sale: consume saldo tambien por paquetes con ebalance_amount > 0 y
-- registra la operacion de recarga pendiente de confirmacion.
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
  v_opt record;
  v_balance public.recharge_ebalances%rowtype;
  v_recharges jsonb := '[]'::jsonb;
  v_operations jsonb := '[]'::jsonb;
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

      select o.*
        into v_opt
      from (
        select rd.presentation_id, rd.recharge_company_id, rd.status as option_status,
               rc.status as company_status, 'balance' as kind, null::text as option_name,
               rd.sale_price, rd.amount_delivered, null::numeric as ebalance_amount
        from public.recharge_denominations rd
        join public.recharge_companies rc
          on rc.workspace_id = rd.workspace_id
         and rc.id = rd.recharge_company_id
        where rd.workspace_id = v_workspace_id
        union all
        select rp.presentation_id, rp.recharge_company_id, rp.status,
               rc.status, 'package', rp.name,
               rp.sale_price, null::numeric, rp.ebalance_amount
        from public.recharge_packages rp
        join public.recharge_companies rc
          on rc.workspace_id = rp.workspace_id
         and rc.id = rp.recharge_company_id
        where rp.workspace_id = v_workspace_id
      ) o
      where o.presentation_id = (v_item ->> 'presentation_id')::uuid;

      if v_opt.presentation_id is not null then
        if v_opt.company_status <> 'active' or v_opt.option_status <> 'active' then
          raise exception 'Esta opción de recarga no está disponible.';
        end if;
        if (v_item ->> 'quantity')::numeric <> trunc((v_item ->> 'quantity')::numeric)
           or (v_item ->> 'quantity')::numeric <= 0 then
          raise exception 'Las recargas se venden en unidades enteras.';
        end if;

        if v_opt.kind = 'balance' then
          v_required := v_opt.amount_delivered * (v_item ->> 'quantity')::numeric;
        else
          v_required := v_opt.ebalance_amount * (v_item ->> 'quantity')::numeric;
        end if;

        if v_required > 0 then
          v_balance := public.ensure_recharge_ebalance(v_workspace_id, v_opt.recharge_company_id);

          if v_balance.current_balance < v_required then
            raise exception 'Saldo electrónico insuficiente para la recarga (disponible $%, requerido $%).',
              to_char(v_balance.current_balance, 'FM999999990.00'),
              to_char(v_required, 'FM999999990.00');
          end if;

          v_recharges := v_recharges || jsonb_build_object(
            'recharge_ebalance_id', v_balance.id,
            'recharge_company_id', v_opt.recharge_company_id,
            'amount', v_required
          );
        end if;

        v_operations := v_operations || jsonb_build_object(
          'recharge_company_id', v_opt.recharge_company_id,
          'kind', v_opt.kind,
          'option_label', coalesce(
            v_opt.option_name,
            'Saldo $' || btrim(to_char(v_opt.amount_delivered, 'FM999999990.00'))
          ),
          'amount_delivered', case
            when v_opt.kind = 'balance' then v_opt.amount_delivered * (v_item ->> 'quantity')::numeric
            else null
          end,
          'sale_price', v_opt.sale_price * (v_item ->> 'quantity')::numeric,
          'ebalance_consumed', v_required
        );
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

  -- Registrar cada operacion de recarga como pendiente de confirmacion.
  for v_recharge in
    select value from jsonb_array_elements(v_operations)
  loop
    insert into public.recharge_operations (
      workspace_id,
      recharge_company_id,
      sale_id,
      kind,
      option_label,
      amount_delivered,
      sale_price,
      ebalance_consumed,
      status,
      created_by
    )
    values (
      v_workspace_id,
      (v_recharge.value ->> 'recharge_company_id')::uuid,
      v_sale_id,
      v_recharge.value ->> 'kind',
      v_recharge.value ->> 'option_label',
      (v_recharge.value ->> 'amount_delivered')::numeric,
      (v_recharge.value ->> 'sale_price')::numeric,
      (v_recharge.value ->> 'ebalance_consumed')::numeric,
      'pending',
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

-- list_recharge_companies: expone ebalance_amount por paquete.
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
        'ebalance_amount', rp.ebalance_amount,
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

comment on table public.recharge_operations is 'Operaciones de recarga vendidas pendientes de confirmar la prestacion del servicio.';
comment on function public.set_recharge_operation_status(jsonb) is 'Marca una recarga como confirmada, fallida o revertida (no repone saldo por si solo).';
comment on column public.recharge_packages.ebalance_amount is 'Saldo electronico que consume la venta del paquete (0 cuando el proveedor no lo cobra).';

revoke all on function public.list_recharge_companies(uuid) from public;
revoke all on function public.set_recharge_operation_status(jsonb) from public;
revoke all on function public.save_recharge_company(jsonb) from public;
grant execute on function public.list_recharge_companies(uuid) to authenticated;
grant execute on function public.set_recharge_operation_status(jsonb) to authenticated;
grant execute on function public.save_recharge_company(jsonb) to authenticated;
