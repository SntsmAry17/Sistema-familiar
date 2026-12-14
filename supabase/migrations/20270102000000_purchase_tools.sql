-- Fase 3: devoluciones a proveedor, recepcion parcial, relacion
-- proveedor-producto y lista por comprar.

alter type public.supplier_order_status add value if not exists 'partially_received';

alter table public.supplier_order_items
  add column if not exists received_quantity numeric(14, 3) not null default 0;

-- Devoluciones a proveedor (nunca eliminan la compra original).
create table if not exists public.purchase_returns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  purchase_id uuid not null references public.purchases(id),
  supplier_id uuid references public.suppliers(id),
  items jsonb not null,
  refund_amount numeric(14, 2) not null default 0,
  debt_reduction numeric(14, 2) not null default 0,
  cash_account_id uuid references public.cash_accounts(id),
  reason text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  operation_id uuid references public.inventory_operations(id)
);
alter table public.purchase_returns enable row level security;
drop policy if exists purchase_returns_select on public.purchase_returns;
create policy purchase_returns_select on public.purchase_returns
  for select using (public.has_workspace_access(workspace_id));

-- Relacion proveedor-producto: se alimenta por trigger al registrar compras.
create table if not exists public.product_suppliers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  last_unit_cost numeric(14, 4),
  offered_price numeric(14, 4),
  purchase_presentation_id uuid references public.product_presentations(id),
  last_purchased_at timestamptz,
  is_preferred boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, product_id, supplier_id)
);
alter table public.product_suppliers enable row level security;
drop policy if exists product_suppliers_select on public.product_suppliers;
create policy product_suppliers_select on public.product_suppliers
  for select using (public.has_workspace_access(workspace_id));
drop policy if exists product_suppliers_write on public.product_suppliers;
create policy product_suppliers_write on public.product_suppliers
  for all using (public.has_store_manage_access(workspace_id))
  with check (public.has_store_manage_access(workspace_id));

create or replace function public.sync_product_supplier()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_purchase public.purchases%rowtype;
begin
  select * into v_purchase
  from public.purchases
  where id = new.purchase_id
    and workspace_id = new.workspace_id;

  if v_purchase.id is null or v_purchase.supplier_id is null then
    return new;
  end if;

  insert into public.product_suppliers (
    workspace_id, product_id, supplier_id,
    last_unit_cost, purchase_presentation_id, last_purchased_at
  ) values (
    new.workspace_id, new.product_id, v_purchase.supplier_id,
    new.unit_cost, new.presentation_id, v_purchase.purchased_at
  )
  on conflict (workspace_id, product_id, supplier_id) do update
  set last_unit_cost = excluded.last_unit_cost,
      purchase_presentation_id = excluded.purchase_presentation_id,
      last_purchased_at = excluded.last_purchased_at,
      updated_at = now();

  return new;
end;
$$;

drop trigger if exists purchase_items_sync_product_supplier on public.purchase_items;
create trigger purchase_items_sync_product_supplier
  after insert on public.purchase_items
  for each row execute function public.sync_product_supplier();

-- Backfill: historical purchase lines keep the supplier-product relation.
insert into public.product_suppliers (
  workspace_id, product_id, supplier_id,
  last_unit_cost, purchase_presentation_id, last_purchased_at
)
select distinct on (pi.workspace_id, pi.product_id, p.supplier_id)
  pi.workspace_id, pi.product_id, p.supplier_id,
  pi.unit_cost, pi.presentation_id, p.purchased_at
from public.purchase_items pi
join public.purchases p
  on p.workspace_id = pi.workspace_id
 and p.id = pi.purchase_id
where p.supplier_id is not null
order by pi.workspace_id, pi.product_id, p.supplier_id, p.purchased_at desc
on conflict (workspace_id, product_id, supplier_id) do nothing;

-- Devolucion a proveedor: baja inventario y devuelve dinero o reduce deuda.
create or replace function public.return_purchase(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_purchase_id uuid := (p_payload ->> 'purchase_id')::uuid;
  v_purchase public.purchases%rowtype;
  v_item jsonb;
  v_line public.purchase_items%rowtype;
  v_return_amount numeric := 0;
  v_refund numeric := coalesce(nullif(p_payload ->> 'refund_amount', '')::numeric, 0);
  v_debt_reduction numeric := coalesce(nullif(p_payload ->> 'debt_reduction', '')::numeric, 0);
  v_debt public.supplier_debts%rowtype;
  v_movement jsonb;
  v_operation_id uuid;
  v_existing jsonb;
  v_cash_movement uuid;
  v_items jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  if v_workspace_id is null or not public.has_store_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para registrar devoluciones.';
  end if;

  select * into v_purchase
  from public.purchases
  where workspace_id = v_workspace_id
    and id = v_purchase_id
  for update;
  if v_purchase.id is null then
    raise exception 'La compra no existe.';
  end if;

  select operation_id, existing_response into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'purchase_return',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );
  if v_existing is not null then
    return v_existing;
  end if;

  for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'items', '[]'::jsonb))
  loop
    select * into v_line
    from public.purchase_items
    where workspace_id = v_workspace_id
      and purchase_id = v_purchase_id
      and id = (v_item ->> 'purchase_item_id')::uuid;
    if v_line.id is null then
      raise exception 'La línea de compra % no existe.', v_item ->> 'purchase_item_id';
    end if;
    if (v_item ->> 'quantity')::numeric <= 0
       or (v_item ->> 'quantity')::numeric > v_line.quantity then
      raise exception 'La cantidad devuelta supera lo comprado en la línea.';
    end if;

    v_movement := public.record_inventory_movement(jsonb_build_object(
      'workspace_id', v_workspace_id,
      'product_id', v_line.product_id,
      'presentation_id', v_line.presentation_id,
      'movement_type', 'adjustment_decrease',
      'quantity', (v_item ->> 'quantity')::numeric,
      'unit_cost', v_line.unit_cost,
      'reason', coalesce(nullif(btrim(p_payload ->> 'reason'), ''), 'Devolución a proveedor'),
      'idempotency_key', (p_payload ->> 'idempotency_key') || ':item:' || v_line.id::text
    ));

    v_return_amount := v_return_amount + (v_item ->> 'quantity')::numeric * v_line.unit_cost;
    v_items := v_items || jsonb_build_object(
      'purchase_item_id', v_line.id,
      'product_id', v_line.product_id,
      'quantity', (v_item ->> 'quantity')::numeric,
      'unit_cost', v_line.unit_cost
    );
  end loop;

  if v_debt_reduction > 0 then
    select * into v_debt
    from public.supplier_debts
    where workspace_id = v_workspace_id
      and purchase_id = v_purchase_id
      and status = 'active'
    for update;
    if v_debt.id is not null then
      v_debt_reduction := least(v_debt_reduction, v_debt.original_amount - v_debt.paid_amount);
      update public.supplier_debts
      set paid_amount = paid_amount + v_debt_reduction,
          status = case when paid_amount + v_debt_reduction >= original_amount then 'inactive'::public.entity_status else status end
      where id = v_debt.id;
    else
      v_debt_reduction := 0;
    end if;
  end if;

  if v_refund > 0 then
    v_cash_movement := public.add_cash_movement(
      v_workspace_id,
      coalesce(nullif(p_payload ->> 'cash_account_id', '')::uuid,
        (select id from public.cash_accounts where workspace_id = v_workspace_id and is_shared_cash limit 1)),
      null,
      'manual_in',
      v_refund,
      'Devolución a proveedor'
    );
  end if;

  insert into public.purchase_returns (
    workspace_id, purchase_id, supplier_id, items,
    refund_amount, debt_reduction, cash_account_id,
    reason, created_by, operation_id
  ) values (
    v_workspace_id, v_purchase_id, v_purchase.supplier_id, v_items,
    v_refund, v_debt_reduction, nullif(p_payload ->> 'cash_account_id', '')::uuid,
    nullif(btrim(p_payload ->> 'reason'), ''), auth.uid(), v_operation_id
  );

  update public.inventory_operations
  set response = jsonb_build_object(
    'purchase_id', v_purchase_id,
    'return_amount', v_return_amount,
    'refund_amount', v_refund,
    'debt_reduction', v_debt_reduction,
    'cash_movement_id', v_cash_movement
  )
  where id = v_operation_id;

  return jsonb_build_object(
    'purchase_id', v_purchase_id,
    'return_amount', v_return_amount,
    'refund_amount', v_refund,
    'debt_reduction', v_debt_reduction,
    'cash_movement_id', v_cash_movement
  );
end;
$$;

-- Recepcion total o parcial de pedidos.
create or replace function public.receive_supplier_order(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_order_id uuid := (p_payload ->> 'order_id')::uuid;
  v_order public.supplier_orders%rowtype;
  v_item record;
  v_receive numeric;
  v_items jsonb := '[]'::jsonb;
  v_result jsonb;
  v_all_received boolean := true;
  v_map jsonb := coalesce(p_payload -> 'items', '[]'::jsonb);
  v_entry jsonb;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  if v_workspace_id is null or not public.has_store_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para recibir pedidos.';
  end if;

  select * into v_order
  from public.supplier_orders
  where workspace_id = v_workspace_id
    and id = v_order_id
  for update;
  if v_order.id is null then
    raise exception 'El pedido no existe.';
  end if;
  if v_order.status = 'received' then
    return jsonb_build_object(
      'order_id', v_order.id,
      'purchase_id', v_order.purchase_id,
      'status', 'received'
    );
  end if;
  if v_order.status not in ('pending', 'ordered', 'partially_received') then
    raise exception 'El pedido ya fue cancelado.';
  end if;

  for v_item in
    select *
    from public.supplier_order_items soi
    where soi.workspace_id = v_workspace_id
      and soi.order_id = v_order.id
    order by soi.id
  loop
    select value into v_entry
    from jsonb_array_elements(v_map) e
    where e.value ->> 'order_item_id' = v_item.id::text
    limit 1;

    v_receive := case
      when v_entry is null and jsonb_array_length(v_map) = 0 then v_item.quantity - v_item.received_quantity
      when v_entry is null then 0
      else coalesce(nullif(v_entry ->> 'quantity', '')::numeric, 0)
    end;

    if v_receive < 0 then
      raise exception 'La cantidad recibida no puede ser negativa.';
    end if;
    if v_item.received_quantity + v_receive > v_item.quantity then
      raise exception 'La cantidad recibida supera lo pedido en una línea.';
    end if;

    if v_receive > 0 then
      v_items := v_items || jsonb_build_object(
        'order_item_id', v_item.id,
        'product_id', v_item.product_id,
        'presentation_id', v_item.presentation_id,
        'quantity', v_receive,
        'unit_cost', coalesce(v_item.unit_cost, 0)
      );
      update public.supplier_order_items
      set received_quantity = received_quantity + v_receive
      where id = v_item.id;
    end if;

    if v_item.received_quantity + v_receive < v_item.quantity then
      v_all_received := false;
    end if;
  end loop;

  if jsonb_array_length(v_items) = 0 and not v_all_received then
    raise exception 'Indica cantidades a recibir.';
  end if;

  if jsonb_array_length(v_items) > 0 then
    v_result := public.register_purchase(jsonb_build_object(
      'workspace_id', v_workspace_id,
      'supplier_id', v_order.supplier_id,
      'items', v_items,
      'paid_amount', coalesce(nullif(p_payload ->> 'paid_amount', '')::numeric, 0),
      'cash_account_id', p_payload ->> 'cash_account_id',
      'invoice_ref', p_payload ->> 'invoice_ref',
      'notes', coalesce(v_order.notes, p_payload ->> 'notes'),
      'reason', 'Recepción de pedido a proveedor',
      'idempotency_key', coalesce(nullif(p_payload ->> 'idempotency_key', ''), v_order.id::text || ':' || jsonb_array_length(v_items)::text || ':' || v_order.updated_at::text)
    ));

    if v_order.purchase_id is null then
      update public.supplier_orders set purchase_id = (v_result ->> 'purchase_id')::uuid where id = v_order.id;
    end if;
  end if;

  update public.supplier_orders
  set status = case when v_all_received then 'received'::public.supplier_order_status else 'partially_received'::public.supplier_order_status end,
      updated_at = now()
  where id = v_order.id;

  return jsonb_build_object(
    'order_id', v_order.id,
    'purchase_id', coalesce(v_result ->> 'purchase_id', v_order.purchase_id::text),
    'total_amount', v_result ->> 'total_amount',
    'paid_amount', v_result ->> 'paid_amount',
    'supplier_debt_id', v_result ->> 'supplier_debt_id',
    'status', case when v_all_received then 'received' else 'partially_received' end
  );
end;
$$;

-- Lista por comprar: bajo stock, agotados, solicitudes y pedidos pendientes.
create or replace function public.get_purchase_list(p_workspace_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'low_stock', coalesce((
      select jsonb_agg(jsonb_build_object(
        'product_id', p.id, 'name', p.name, 'stock', coalesce(pi.quantity, 0),
        'min_stock', p.min_stock, 'suggested', greatest(p.min_stock * 2 - coalesce(pi.quantity, 0), 0),
        'supplier', (select jsonb_build_object('id', s2.id, 'name', s2.name) from public.product_suppliers ps join public.suppliers s2 on s2.id = ps.supplier_id where ps.workspace_id = p.workspace_id and ps.product_id = p.id and ps.is_preferred limit 1)
      ) order by p.name)
      from public.products p
      left join public.product_inventory pi on pi.workspace_id = p.workspace_id and pi.product_id = p.id
      where p.workspace_id = p_workspace_id
        and p.status = 'active'
        and p.item_type <> 'digital_service'
        and coalesce(pi.quantity, 0) <= p.min_stock
        and p.min_stock > 0
    ), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pr.id, 'product_name', pr.requested_name, 'barcode', pr.barcode,
        'status', pr.status, 'notes', pr.notes, 'created_at', pr.created_at
      ) order by pr.created_at desc)
      from public.product_requests pr
      where pr.workspace_id = p_workspace_id
        and pr.status = 'active'
    ), '[]'::jsonb),
    'pending_orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', so.id, 'supplier', s.name, 'status', so.status, 'expected_date', so.expected_date
      ) order by so.expected_date nulls last)
      from public.supplier_orders so
      left join public.suppliers s on s.id = so.supplier_id
      where so.workspace_id = p_workspace_id
        and so.status::text in ('pending', 'ordered', 'partially_received')
    ), '[]'::jsonb)
  )
  where public.has_workspace_access(p_workspace_id);
$$;

revoke all on function public.return_purchase(jsonb) from public;
revoke all on function public.receive_supplier_order(jsonb) from public;
revoke all on function public.get_purchase_list(uuid) from public;
grant execute on function public.return_purchase(jsonb) to authenticated;
grant execute on function public.receive_supplier_order(jsonb) to authenticated;
grant execute on function public.get_purchase_list(uuid) to authenticated;
