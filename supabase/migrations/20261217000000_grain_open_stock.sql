alter type public.inventory_movement_type add value if not exists 'internal_transfer';

begin;

-- Grain stock split: `quantity` keeps the physical total in base units and
-- `open_quantity` tracks how much of it is loose/opened grain. The remainder
-- (quantity - open_quantity) lives inside closed packages.

alter table public.product_inventory
  add column open_quantity numeric(24, 9) not null default 0,
  add constraint product_inventory_open_not_negative check (open_quantity >= 0),
  add constraint product_inventory_open_within_total check (open_quantity <= quantity);

-- Everything recorded so far behaves as loose stock.
update public.product_inventory
set open_quantity = quantity;

-- A presentation can be marked as a closed package (e.g. "Saco completo"):
-- selling it consumes sealed packages, not open grain.
alter table public.product_presentations
  add column is_closed_package boolean not null default false;

update public.product_presentations pp
set is_closed_package = true
from public.products p
where p.workspace_id = pp.workspace_id
  and p.id = pp.product_id
  and p.item_type = 'physical_divisible'
  and lower(pp.name) like '%saco%';

alter table public.inventory_movements
  add column open_stock_before numeric(24, 9),
  add column open_stock_after numeric(24, 9);

-- ---------------------------------------------------------------------------
-- Core/wrapper strategy: the existing functions keep validating and mutating
-- the physical total; the wrappers enforce and maintain the open bucket.

alter function public.save_product(jsonb) rename to save_product_core;
alter function public.record_inventory_movement(jsonb) rename to record_inventory_movement_core;
alter function public.complete_sale(jsonb) rename to complete_sale_core;
alter function public.process_sale_return(jsonb) rename to process_sale_return_core;

create function public.save_product(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
  v_product_id uuid;
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_initial_open numeric;
  v_presentation jsonb;
begin
  v_result := public.save_product_core(p_payload);
  v_product_id := (v_result ->> 'product_id')::uuid;

  -- Persist the closed-package flag that the core does not know about.
  if v_product_id is not null and coalesce(jsonb_typeof(p_payload -> 'presentations'), '') = 'array' then
    for v_presentation in select value from jsonb_array_elements(p_payload -> 'presentations')
    loop
      update public.product_presentations pp
      set is_closed_package = coalesce((v_presentation ->> 'is_closed_package')::boolean, false)
      where pp.workspace_id = v_workspace_id
        and pp.product_id = v_product_id
        and (
          (v_presentation ? 'id' and pp.id = (v_presentation ->> 'id')::uuid)
          or (not (v_presentation ? 'id') and pp.name = btrim(v_presentation ->> 'name'))
        );
    end loop;
  end if;

  -- Initial stock: `initial_open_stock` declares the loose portion; the rest
  -- stays inside closed packages. Discrete products default to all-open.
  if v_product_id is not null then
    v_initial_open := least(
      coalesce((p_payload ->> 'initial_open_stock')::numeric,
               (p_payload ->> 'initial_stock')::numeric),
      coalesce((p_payload ->> 'initial_stock')::numeric, 0)
    );
    update public.product_inventory
    set open_quantity = greatest(0, v_initial_open)
    where workspace_id = v_workspace_id
      and product_id = v_product_id;
  end if;

  return v_result;
end;
$$;

create function public.record_inventory_movement(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_product_id uuid := (p_payload ->> 'product_id')::uuid;
  v_type public.inventory_movement_type := (p_payload ->> 'movement_type')::public.inventory_movement_type;
  v_presentation_id uuid := nullif(p_payload ->> 'presentation_id', '')::uuid;
  v_is_closed boolean;
  v_stock_target text;
  v_before numeric;
  v_after numeric;
  v_open_before numeric;
  v_open_after numeric;
begin
  -- Closed-package purchases seal the stock; everything else loosens it.
  -- `stock_target` ('open' | 'closed') overrides that default.
  select pp.is_closed_package into v_is_closed
  from public.product_presentations pp
  where pp.workspace_id = v_workspace_id
    and pp.id = v_presentation_id;

  v_stock_target := coalesce(
    nullif(btrim(p_payload ->> 'stock_target'), ''),
    case when coalesce(v_is_closed, false) then 'closed' else 'open' end
  );

  if v_stock_target not in ('open', 'closed') then
    raise exception 'Ubicación de existencias no válida.';
  end if;

  select quantity, open_quantity into v_before, v_open_before
  from public.product_inventory
  where workspace_id = v_workspace_id
    and product_id = v_product_id
  for update;
  v_before := coalesce(v_before, 0);
  v_open_before := coalesce(v_open_before, 0);

  v_result := public.record_inventory_movement_core(p_payload);

  select quantity into v_after
  from public.product_inventory
  where workspace_id = v_workspace_id
    and product_id = v_product_id;

  if v_type = 'physical_count' then
    -- A recount only guarantees the total; the loose portion can never
    -- exceed it and the discrepancy is charged against open stock first.
    v_open_after := least(v_open_before, v_after);
  elsif v_after > v_before then
    v_open_after := case when v_stock_target = 'closed' then v_open_before else v_open_before + (v_after - v_before) end;
  else
    v_open_after := case when v_stock_target = 'closed' then v_open_before else v_open_before - (v_before - v_after) end;
    if v_open_after < 0 then
      raise exception 'La operación dejaría grano suelto negativo; abre un paquete primero.';
    end if;
  end if;

  update public.product_inventory
  set open_quantity = greatest(0, least(v_open_after, v_after))
  where workspace_id = v_workspace_id
    and product_id = v_product_id
  returning open_quantity into v_open_after;

  update public.inventory_movements
  set open_stock_before = v_open_before,
      open_stock_after = v_open_after
  where id = (v_result ->> 'movement_id')::uuid;

  return v_result || jsonb_build_object('open_stock_after', v_open_after);
end;
$$;

create function public.complete_sale(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_result jsonb;
  v_sale_id uuid;
  v_need record;
begin
  -- Reserve open stock first: fail before touching the sale when the loose
  -- bucket cannot cover every line sold from open grain.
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
    where not (p.item_type = 'physical_divisible' and pp.is_closed_package)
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

  v_result := public.complete_sale_core(p_payload);
  v_sale_id := (v_result ->> 'sale_id')::uuid;

  -- Post-deduct the open bucket for everything not sold as a sealed package.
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
      and not (p.item_type = 'physical_divisible' and pp.is_closed_package)
    group by si.product_id
  ) items
  where pi.workspace_id = v_workspace_id
    and pi.product_id = items.product_id;

  -- Discrete products track open stock too, but they were already included
  -- above; keep the bucket consistent for them.
  update public.product_inventory pi
  set open_quantity = pi.quantity
  where pi.workspace_id = v_workspace_id
    and pi.open_quantity > pi.quantity;

  return v_result;
end;
$$;

create function public.process_sale_return(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_result jsonb;
  v_return_id uuid;
begin
  v_result := public.process_sale_return_core(p_payload);
  v_return_id := (v_result ->> 'return_id')::uuid;

  -- Returned merchandise reopens unless it was sold as a sealed package.
  update public.product_inventory pi
  set open_quantity = least(pi.quantity, pi.open_quantity + items.open_base)
  from (
    select si.product_id, sum(sri.base_quantity) as open_base
    from public.sale_return_items sri
    join public.sale_items si
      on si.workspace_id = sri.workspace_id
     and si.id = sri.sale_item_id
    join public.product_presentations pp
      on pp.workspace_id = si.workspace_id
     and pp.id = si.presentation_id
    join public.products p
      on p.workspace_id = si.workspace_id
     and p.id = si.product_id
    where sri.workspace_id = v_workspace_id
      and sri.return_id = v_return_id
      and not (p.item_type = 'physical_divisible' and pp.is_closed_package)
    group by si.product_id
  ) items
  where pi.workspace_id = v_workspace_id
    and pi.product_id = items.product_id;

  return v_result;
end;
$$;

-- Opening a package: an internal transfer, never a purchase, sale or loss.
create function public.open_product_package(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_product_id uuid := (p_payload ->> 'product_id')::uuid;
  v_presentation_id uuid := (p_payload ->> 'presentation_id')::uuid;
  v_count numeric := coalesce((p_payload ->> 'package_count')::numeric, 1);
  v_product public.products%rowtype;
  v_presentation public.product_presentations%rowtype;
  v_inventory public.product_inventory%rowtype;
  v_base numeric;
  v_closed numeric;
  v_operation_id uuid;
  v_existing jsonb;
  v_movement_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

  if not public.has_store_sales_access(v_workspace_id) then
    raise exception 'No tienes permisos para abrir paquetes.';
  end if;

  if v_count is null or v_count <= 0 then
    raise exception 'Indica cuántos paquetes abrir.';
  end if;

  select * into v_product
  from public.products
  where workspace_id = v_workspace_id
    and id = v_product_id;

  if v_product.id is null or v_product.item_type <> 'physical_divisible' then
    raise exception 'Solo los productos a granel tienen paquetes cerrados.';
  end if;

  select * into v_presentation
  from public.product_presentations
  where workspace_id = v_workspace_id
    and product_id = v_product_id
    and id = v_presentation_id
    and is_closed_package
    and status = 'active';

  if v_presentation.id is null then
    raise exception 'La presentación seleccionada no es un paquete cerrado.';
  end if;

  if not v_product.allows_fractional and v_count <> trunc(v_count) then
    raise exception 'Los paquetes se abren completos.';
  end if;

  v_base := round(v_count * v_presentation.conversion_factor, 9);

  select operation_id, existing_response into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'open_product_package',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );

  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_inventory
  from public.product_inventory
  where workspace_id = v_workspace_id
    and product_id = v_product_id
  for update;

  v_closed := coalesce(v_inventory.quantity, 0) - coalesce(v_inventory.open_quantity, 0);

  if v_closed < v_base then
    raise exception 'No hay suficientes paquetes cerrados de %.', v_product.name;
  end if;

  update public.product_inventory
  set open_quantity = open_quantity + v_base
  where workspace_id = v_workspace_id
    and product_id = v_product_id;

  insert into public.inventory_movements (
    workspace_id,
    product_id,
    presentation_id,
    movement_type,
    quantity_entered,
    conversion_factor,
    base_quantity,
    stock_before,
    stock_after,
    open_stock_before,
    open_stock_after,
    reason,
    notes,
    created_by,
    operation_id
  )
  values (
    v_workspace_id,
    v_product_id,
    v_presentation_id,
    'internal_transfer',
    v_count,
    v_presentation.conversion_factor,
    v_base,
    v_inventory.quantity,
    v_inventory.quantity,
    v_inventory.open_quantity,
    v_inventory.open_quantity + v_base,
    'Apertura de paquete cerrado',
    nullif(btrim(p_payload ->> 'notes'), ''),
    auth.uid(),
    v_operation_id
  )
  returning id into v_movement_id;

  update public.inventory_operations
  set response = jsonb_build_object(
    'movement_id', v_movement_id,
    'open_stock_after', v_inventory.open_quantity + v_base,
    'closed_stock_after', v_inventory.quantity - v_inventory.open_quantity - v_base
  )
  where id = v_operation_id;

  return jsonb_build_object(
    'movement_id', v_movement_id,
    'open_stock_after', v_inventory.open_quantity + v_base,
    'closed_stock_after', v_inventory.quantity - v_inventory.open_quantity - v_base
  );
end;
$$;

grant execute on function public.save_product(jsonb) to authenticated;
grant execute on function public.record_inventory_movement(jsonb) to authenticated;
grant execute on function public.complete_sale(jsonb) to authenticated;
grant execute on function public.process_sale_return(jsonb) to authenticated;
revoke all on function public.open_product_package(jsonb) from public;
grant execute on function public.open_product_package(jsonb) to authenticated;
revoke all on function public.save_product_core(jsonb) from anon, authenticated;
revoke all on function public.record_inventory_movement_core(jsonb) from anon, authenticated;
revoke all on function public.complete_sale_core(jsonb) from anon, authenticated;
revoke all on function public.process_sale_return_core(jsonb) from anon, authenticated;


-- Fix pre-existing enum-cast bugs found while testing returns: CASE produced
-- text where sale_status/customer_debt_status columns expected their enum.
create or replace function public.process_sale_return_core(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_sale_id uuid := (p_payload ->> 'sale_id')::uuid;
  v_session_id uuid := nullif(p_payload ->> 'cash_session_id', '')::uuid;
  v_reason text := btrim(coalesce(p_payload ->> 'reason', ''));
  v_sale public.sales%rowtype;
  v_item jsonb;
  v_sale_item public.sale_items%rowtype;
  v_product public.products%rowtype;
  v_inventory public.product_inventory%rowtype;
  v_valuation public.product_valuations%rowtype;
  v_operation_id uuid;
  v_existing jsonb;
  v_return_id uuid := gen_random_uuid();
  v_quantity numeric;
  v_available numeric;
  v_refund numeric;
  v_total_return numeric := 0;
  v_credit_reduction numeric := 0;
  v_cash_refund numeric;
  v_movement_id uuid;
  v_debt public.customer_debts%rowtype;
  v_return_session public.cash_sessions%rowtype;
  v_all_returned boolean;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

  if not public.has_store_sales_access(v_workspace_id) then
    raise exception 'No tienes permisos para procesar devoluciones.';
  end if;

  if v_reason = '' then
    raise exception 'Debes indicar el motivo de la devolución.';
  end if;

  if coalesce(jsonb_typeof(p_payload -> 'items'), '') <> 'array'
     or jsonb_array_length(p_payload -> 'items') = 0 then
    raise exception 'Selecciona al menos una línea para devolver.';
  end if;

  select operation_id, existing_response into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'sale_return',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );

  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_sale
  from public.sales
  where workspace_id = v_workspace_id
    and id = v_sale_id
  for update;

  if v_sale.id is null or v_sale.status = 'returned' then
    raise exception 'La venta seleccionada no admite devoluciones.';
  end if;

  for v_item in
    select value
    from jsonb_array_elements(p_payload -> 'items')
    order by value ->> 'sale_item_id'
  loop
    v_quantity := nullif(v_item ->> 'quantity', '')::numeric;
    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Las devoluciones requieren cantidades válidas.';
    end if;

    select * into v_sale_item
    from public.sale_items
    where workspace_id = v_workspace_id
      and sale_id = v_sale_id
      and id = (v_item ->> 'sale_item_id')::uuid
    for update;

    if v_sale_item.id is null then
      raise exception 'Una línea no pertenece a la venta seleccionada.';
    end if;

    v_available := v_sale_item.quantity - v_sale_item.returned_quantity;
    if v_quantity > v_available then
      raise exception 'La cantidad devuelta de % supera lo vendido.', v_sale_item.product_name;
    end if;

    v_refund := round((v_sale_item.line_total / v_sale_item.quantity) * v_quantity, 2);
    v_total_return := v_total_return + v_refund;
  end loop;

  select * into v_debt
  from public.customer_debts
  where workspace_id = v_workspace_id
    and sale_id = v_sale_id
    and status = 'pending'
  for update;

  if v_debt.id is not null then
    v_credit_reduction := least(v_total_return, v_debt.remaining_amount);
  end if;

  v_cash_refund := v_total_return - v_credit_reduction;

  insert into public.sale_returns (
    id,
    workspace_id,
    sale_id,
    total_return_amount,
    cash_refund_amount,
    credit_reduction_amount,
    reason,
    created_by,
    operation_id
  )
  values (
    v_return_id,
    v_workspace_id,
    v_sale_id,
    v_total_return,
    v_cash_refund,
    v_credit_reduction,
    v_reason,
    auth.uid(),
    v_operation_id
  );

  for v_item in
    select value
    from jsonb_array_elements(p_payload -> 'items')
    order by value ->> 'sale_item_id'
  loop
    select * into v_sale_item
    from public.sale_items
    where id = (v_item ->> 'sale_item_id')::uuid
    for update;

    v_quantity := (v_item ->> 'quantity')::numeric;
    v_refund := round((v_sale_item.line_total / v_sale_item.quantity) * v_quantity, 2);

    select * into v_product
    from public.products
    where workspace_id = v_workspace_id
      and id = v_sale_item.product_id
    for update;

    v_movement_id := null;
    if v_product.item_type <> 'digital_service' then
      select * into v_inventory
      from public.product_inventory
      where workspace_id = v_workspace_id
        and product_id = v_product.id
      for update;

      update public.product_inventory
      set quantity = quantity + (v_quantity * v_sale_item.conversion_factor)
      where workspace_id = v_workspace_id
        and product_id = v_product.id;

      select * into v_valuation
      from public.product_valuations
      where workspace_id = v_workspace_id
        and product_id = v_product.id;

      insert into public.inventory_movements (
        workspace_id,
        product_id,
        presentation_id,
        movement_type,
        quantity_entered,
        conversion_factor,
        base_quantity,
        stock_before,
        stock_after,
        reason,
        created_by,
        operation_id,
        sale_id
      )
      values (
        v_workspace_id,
        v_product.id,
        v_sale_item.presentation_id,
        'sale_return',
        v_quantity,
        v_sale_item.conversion_factor,
        v_quantity * v_sale_item.conversion_factor,
        v_inventory.quantity,
        v_inventory.quantity + (v_quantity * v_sale_item.conversion_factor),
        'Devolución de venta #' || v_sale.sale_number,
        auth.uid(),
        v_operation_id,
        v_sale_id
      )
      returning id into v_movement_id;

      insert into public.inventory_movement_costs (
        movement_id,
        unit_cost,
        total_cost,
        average_cost_before,
        average_cost_after,
        cost_status
      )
      values (
        v_movement_id,
        v_valuation.average_cost,
        case when v_valuation.average_cost is null then null else round(v_quantity * v_sale_item.conversion_factor * v_valuation.average_cost, 4) end,
        v_valuation.average_cost,
        v_valuation.average_cost,
        coalesce(v_valuation.cost_status, 'pending')
      );
    end if;

    update public.sale_items
    set returned_quantity = returned_quantity + v_quantity
    where id = v_sale_item.id;

    insert into public.sale_return_items (
      workspace_id,
      return_id,
      sale_item_id,
      quantity,
      base_quantity,
      refund_amount,
      movement_id
    )
    values (
      v_workspace_id,
      v_return_id,
      v_sale_item.id,
      v_quantity,
      v_quantity * v_sale_item.conversion_factor,
      v_refund,
      v_movement_id
    );
  end loop;

  if v_debt.id is not null and v_credit_reduction > 0 then
    update public.customer_debts
    set remaining_amount = remaining_amount - v_credit_reduction,
        status = case
          when remaining_amount - v_credit_reduction <= 0 then 'paid'::public.customer_debt_status
          else 'pending'::public.customer_debt_status
        end
    where id = v_debt.id;
  end if;

  if v_cash_refund > 0 then
    if v_session_id is null then
      raise exception 'Selecciona una caja abierta para devolver el efectivo.';
    end if;

    select * into v_return_session
    from public.cash_sessions
    where workspace_id = v_workspace_id
      and id = v_session_id
      and status = 'open'
    for update;

    if v_return_session.id is null then
      raise exception 'La caja seleccionada para el reembolso no está abierta.';
    end if;

    insert into public.sale_refunds (
      workspace_id,
      return_id,
      method,
      amount,
      cash_account_id,
      cash_session_id,
      created_by
    )
    values (
      v_workspace_id,
      v_return_id,
      'cash',
      v_cash_refund,
      v_return_session.cash_account_id,
      v_session_id,
      auth.uid()
    );

    perform public.add_cash_movement(
      v_workspace_id,
      v_return_session.cash_account_id,
      v_session_id,
      'sale_refund',
      -v_cash_refund,
      'Devolución de venta #' || v_sale.sale_number,
      null,
      null,
      v_return_id
    );
  end if;

  select not exists (
    select 1
    from public.sale_items si
    where si.sale_id = v_sale_id
      and si.returned_quantity < si.quantity
  ) into v_all_returned;

  update public.sales
  set status = case when v_all_returned then 'returned'::public.sale_status else 'partially_returned'::public.sale_status end,
      balance_due = greatest(balance_due - v_credit_reduction, 0)
  where id = v_sale_id;

  update public.inventory_operations
  set response = jsonb_build_object(
    'return_id', v_return_id,
    'sale_id', v_sale_id,
    'total_return_amount', v_total_return,
    'cash_refund_amount', v_cash_refund,
    'credit_reduction_amount', v_credit_reduction
  )
  where id = v_operation_id;

  return jsonb_build_object(
    'return_id', v_return_id,
    'sale_id', v_sale_id,
    'total_return_amount', v_total_return,
    'cash_refund_amount', v_cash_refund,
    'credit_reduction_amount', v_credit_reduction
  );
end;
$$;


create or replace function public.collect_customer_debt(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_debt_id uuid := (p_payload ->> 'debt_id')::uuid;
  v_session_id uuid := (p_payload ->> 'cash_session_id')::uuid;
  v_amount numeric := (p_payload ->> 'amount')::numeric;
  v_debt public.customer_debts%rowtype;
  v_session public.cash_sessions%rowtype;
  v_operation_id uuid;
  v_existing jsonb;
  v_payment_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

  if not public.has_store_sales_access(v_workspace_id) then
    raise exception 'No tienes permisos para cobrar cuentas pendientes.';
  end if;

  if v_amount is null or v_amount <= 0 then
    raise exception 'Introduce un cobro mayor que cero.';
  end if;

  select operation_id, existing_response into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'debt_collection',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );

  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_debt
  from public.customer_debts
  where workspace_id = v_workspace_id
    and id = v_debt_id
    and status = 'pending'
  for update;

  if v_debt.id is null then
    raise exception 'La cuenta pendiente ya no está disponible.';
  end if;

  if v_amount > v_debt.remaining_amount then
    raise exception 'El cobro no puede superar el saldo pendiente.';
  end if;

  select * into v_session
  from public.cash_sessions
  where workspace_id = v_workspace_id
    and id = v_session_id
    and status = 'open'
  for update;

  if v_session.id is null then
    raise exception 'Selecciona una caja abierta para registrar el cobro.';
  end if;

  insert into public.debt_payments (
    workspace_id,
    debt_id,
    cash_account_id,
    cash_session_id,
    amount,
    created_by
  )
  values (
    v_workspace_id,
    v_debt_id,
    v_session.cash_account_id,
    v_session_id,
    v_amount,
    auth.uid()
  )
  returning id into v_payment_id;

  perform public.add_cash_movement(
    v_workspace_id,
    v_session.cash_account_id,
    v_session_id,
    'debt_collection',
    v_amount,
    'Cobro de cuenta pendiente',
    null,
    null,
    null,
    v_payment_id
  );

  update public.customer_debts
  set remaining_amount = remaining_amount - v_amount,
      status = case when remaining_amount - v_amount <= 0 then 'paid'::public.customer_debt_status else 'pending'::public.customer_debt_status end
  where id = v_debt_id;

  update public.sales
  set balance_due = (
    select remaining_amount
    from public.customer_debts
    where id = v_debt_id
  )
  where id = v_debt.sale_id;

  update public.inventory_operations
  set response = jsonb_build_object('debt_payment_id', v_payment_id)
  where id = v_operation_id;

  return jsonb_build_object('debt_payment_id', v_payment_id);
end;
$$;

commit;
