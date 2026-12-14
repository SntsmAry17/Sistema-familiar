-- Fase 2: fondos electronicos compartidos, actualizacion masiva de precios
-- y deteccion de productos duplicados.
--
-- fund_provider_id: una compania puede consumir el fondo electronico de otra
-- (un solo nivel; el fondo nunca se duplica). ensure_recharge_ebalance
-- resuelve internamente la compania duena del fondo, por lo que ventas,
-- reposiciones y ajustes quedan cubiertos sin tocar historiales.

alter table public.recharge_companies
  add column if not exists fund_provider_id uuid
    references public.recharge_companies(id) on delete set null;

create or replace function public.ensure_recharge_ebalance(
  p_workspace_id uuid,
  p_recharge_company_id uuid
)
returns public.recharge_ebalances
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fund_company uuid;
  v_balance public.recharge_ebalances%rowtype;
begin
  select coalesce(rc.fund_provider_id, rc.id) into v_fund_company
  from public.recharge_companies rc
  where rc.id = p_recharge_company_id
    and rc.workspace_id = p_workspace_id;
  v_fund_company := coalesce(v_fund_company, p_recharge_company_id);

  insert into public.recharge_ebalances (workspace_id, recharge_company_id)
  values (p_workspace_id, v_fund_company)
  on conflict (workspace_id, recharge_company_id) do nothing
  returning * into v_balance;

  if v_balance.id is null then
    select * into v_balance
    from public.recharge_ebalances
    where workspace_id = p_workspace_id
      and recharge_company_id = v_fund_company;
  end if;

  return v_balance;
end;
$$;

-- save_recharge_company: mismo envoltorio que 20261219, mas fund_provider_id.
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
  v_provider_id uuid := nullif(p_payload ->> 'fund_provider_id', '')::uuid;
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
    if p_payload ? 'fund_provider_id' then
      if v_provider_id = v_company_id then
        raise exception 'Una compañía no puede usar su propio fondo como compartido.';
      end if;
      if v_provider_id is not null and not exists (
        select 1
        from public.recharge_companies prov
        where prov.id = v_provider_id
          and prov.workspace_id = v_workspace_id
          and prov.fund_provider_id is null
      ) then
        raise exception 'El fondo compartido debe pertenecer a otra compañía propia de este espacio.';
      end if;
      if v_provider_id is not null and exists (
        select 1
        from public.recharge_companies dep
        where dep.workspace_id = v_workspace_id
          and dep.fund_provider_id = v_company_id
      ) then
        raise exception 'Otras compañías ya usan el fondo de esta; quita esos enlaces primero.';
      end if;
      update public.recharge_companies
      set fund_provider_id = v_provider_id,
          updated_at = now()
      where id = v_company_id
        and workspace_id = v_workspace_id;
    end if;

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

-- list_recharge_companies: ebalance resuelto al fondo compartido cuando aplique.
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
  fund_provider_id uuid,
  fund_provider_name text,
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
        and reb.recharge_company_id = coalesce(rc.fund_provider_id, rc.id)
    ), 0) as ebalance,
    rc.fund_provider_id,
    prov_p.name as fund_provider_name,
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
  left join public.recharge_companies prov
    on prov.id = rc.fund_provider_id
  left join public.products prov_p
    on prov_p.id = prov.product_id
  where rc.workspace_id = p_workspace_id
    and public.has_workspace_access(p_workspace_id)
    and p.item_type = 'digital_service'
  order by p.name;
$$;

-- Actualizacion masiva de precios: actualiza presentaciones y conserva el
-- historial en product_price_changes; nunca toca precios historicos.
create or replace function public.bulk_update_prices(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_reason text := nullif(btrim(coalesce(p_payload ->> 'reason', '')), '');
  v_item jsonb;
  v_presentation public.product_presentations%rowtype;
  v_updated int := 0;
  v_operation_id uuid;
  v_existing jsonb;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

  if not public.has_store_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para actualizar precios.';
  end if;

  if coalesce(jsonb_typeof(p_payload -> 'updates'), '') <> 'array'
     or jsonb_array_length(p_payload -> 'updates') = 0 then
    raise exception 'Incluye al menos un precio por actualizar.';
  end if;

  select operation_id, existing_response into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'bulk_price_update',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );

  if v_existing is not null then
    return v_existing;
  end if;

  for v_item in select value from jsonb_array_elements(p_payload -> 'updates')
  loop
    if (v_item ->> 'sale_price') is null
       or (v_item ->> 'sale_price')::numeric < 0 then
      raise exception 'El precio nuevo debe ser cero o mayor.';
    end if;

    select * into v_presentation
    from public.product_presentations pp
    join public.products p
      on p.workspace_id = pp.workspace_id
     and p.id = pp.product_id
     and p.status = 'active'
    where pp.workspace_id = v_workspace_id
      and pp.id = (v_item ->> 'presentation_id')::uuid
    for update of pp;

    if v_presentation.id is null then
      raise exception 'La presentación % no existe o está inactiva.', v_item ->> 'presentation_id';
    end if;

    if v_presentation.sale_price is distinct from (v_item ->> 'sale_price')::numeric then
      insert into public.product_price_changes (
        workspace_id, product_id, presentation_id,
        old_value, new_value, reason, created_by, operation_id
      ) values (
        v_workspace_id, v_presentation.product_id, v_presentation.id,
        v_presentation.sale_price, (v_item ->> 'sale_price')::numeric,
        v_reason, auth.uid(), v_operation_id
      );

      update public.product_presentations
      set sale_price = (v_item ->> 'sale_price')::numeric
      where id = v_presentation.id;

      v_updated := v_updated + 1;
    end if;
  end loop;

  update public.inventory_operations
  set response = jsonb_build_object('updated', v_updated)
  where id = v_operation_id;

  return jsonb_build_object('updated', v_updated);
end;
$$;

-- Deteccion de productos potencialmente duplicados (por nombre normalizado o
-- codigo de barras compartido). Solo informa; nunca fusiona.
create or replace function public.find_duplicate_products(p_workspace_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with names as (
    select lower(btrim(p.name)) as key,
           jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'status', p.status) order by p.name) as products
    from public.products p
    where p.workspace_id = p_workspace_id
      and p.item_type <> 'digital_service'
    group by lower(btrim(p.name))
    having count(*) > 1
  ),
  codes as (
    select pb.code as key,
           jsonb_agg(distinct jsonb_build_object('id', p.id, 'name', p.name, 'status', p.status)) as products
    from public.product_barcodes pb
    join public.products p
      on p.workspace_id = pb.workspace_id
     and p.id = pb.product_id
    where pb.workspace_id = p_workspace_id
      and not pb.is_internal
      and p.item_type <> 'digital_service'
    group by pb.code
    having count(distinct pb.product_id) > 1
  )
  select coalesce(jsonb_agg(jsonb_build_object('key', g.key, 'match', g.match, 'products', g.products)), '[]'::jsonb)
  from (
    select key, 'name' as match, products from names
    union all
    select key, 'barcode' as match, products from codes
  ) g;
$$;

revoke all on function public.ensure_recharge_ebalance(uuid, uuid) from public;
revoke all on function public.save_recharge_company(jsonb) from public;
revoke all on function public.list_recharge_companies(uuid) from public;
revoke all on function public.bulk_update_prices(jsonb) from public;
revoke all on function public.find_duplicate_products(uuid) from public;
grant execute on function public.ensure_recharge_ebalance(uuid, uuid) to authenticated;
grant execute on function public.save_recharge_company(jsonb) to authenticated;
grant execute on function public.list_recharge_companies(uuid) to authenticated;
grant execute on function public.bulk_update_prices(jsonb) to authenticated;
grant execute on function public.find_duplicate_products(uuid) to authenticated;
