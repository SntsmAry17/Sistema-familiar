-- Fase 5: pedidos a proveedores y agenda comercial. Un pedido registra lo
-- solicitado; al recibirse se convierte en compra (register_purchase) que sube
-- el stock, descuenta el pago y genera deuda por el saldo pendiente.

do $$
begin
  create type public.supplier_order_status as enum ('pending', 'ordered', 'received', 'cancelled');
exception when duplicate_object then null;
end $$;

create table if not exists public.supplier_orders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  supplier_id uuid references public.suppliers(id) on delete set null,
  purchase_id uuid references public.purchases(id) on delete set null,
  status public.supplier_order_status not null default 'pending',
  expected_date date,
  notes text,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists supplier_orders_workspace_idx
  on public.supplier_orders (workspace_id, status, expected_date);

create table if not exists public.supplier_order_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  order_id uuid not null references public.supplier_orders(id) on delete cascade,
  product_id uuid not null,
  presentation_id uuid,
  quantity numeric(14, 4) not null check (quantity > 0),
  unit_cost numeric(14, 4) check (unit_cost >= 0),
  foreign key (workspace_id, product_id) references public.products(workspace_id, id),
  foreign key (workspace_id, presentation_id) references public.product_presentations(workspace_id, id)
);

create index if not exists supplier_order_items_order_idx
  on public.supplier_order_items (order_id);

alter table public.supplier_orders enable row level security;
alter table public.supplier_order_items enable row level security;

drop policy if exists supplier_orders_select_policy on public.supplier_orders;
create policy supplier_orders_select_policy on public.supplier_orders
  for select using (public.has_store_sales_access(workspace_id));
drop policy if exists supplier_order_items_select_policy on public.supplier_order_items;
create policy supplier_order_items_select_policy on public.supplier_order_items
  for select using (public.has_store_sales_access(workspace_id));

grant select on public.supplier_orders to authenticated;
grant select on public.supplier_order_items to authenticated;

-- Crea o actualiza un pedido. Las lineas solo se reemplazan mientras el pedido
-- siga pendiente u ordenado.
create or replace function public.save_supplier_order(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_order_id uuid := nullif(p_payload ->> 'id', '')::uuid;
  v_supplier_id uuid := nullif(p_payload ->> 'supplier_id', '')::uuid;
  v_status public.supplier_order_status := coalesce(
    (p_payload ->> 'status')::public.supplier_order_status, 'pending');
  v_item jsonb;
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  if v_workspace_id is null or not public.has_store_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para gestionar pedidos.';
  end if;

  if v_order_id is null then
    if coalesce(jsonb_typeof(p_payload -> 'items'), '') <> 'array'
       or jsonb_array_length(p_payload -> 'items') = 0 then
      raise exception 'Agrega al menos un producto al pedido.';
    end if;
    insert into public.supplier_orders (
      workspace_id, supplier_id, status, expected_date, notes, created_by
    )
    values (
      v_workspace_id, v_supplier_id, v_status,
      nullif(p_payload ->> 'expected_date', '')::date,
      nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''),
      auth.uid()
    )
    returning id into v_order_id;
  else
    update public.supplier_orders
    set
      supplier_id = coalesce(v_supplier_id, supplier_id),
      status = coalesce((p_payload ->> 'status')::public.supplier_order_status, status),
      expected_date = coalesce(nullif(p_payload ->> 'expected_date', '')::date, expected_date),
      notes = coalesce(nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''), notes),
      updated_at = now()
    where workspace_id = v_workspace_id
      and id = v_order_id
      and status in ('pending', 'ordered')
    returning id into v_order_id;
    if v_order_id is null then
      raise exception 'El pedido no existe o ya fue recibido o cancelado.';
    end if;
  end if;

  if coalesce(jsonb_typeof(p_payload -> 'items'), '') = 'array' then
    delete from public.supplier_order_items
    where order_id = v_order_id and workspace_id = v_workspace_id;

    for v_item in select value from jsonb_array_elements(p_payload -> 'items')
    loop
      if coalesce((v_item ->> 'quantity')::numeric, 0) <= 0 then
        raise exception 'Cada línea necesita una cantidad mayor que cero.';
      end if;
      if coalesce((v_item ->> 'unit_cost')::numeric, 0) < 0 then
        raise exception 'El coste estimado no puede ser negativo.';
      end if;
      insert into public.supplier_order_items (
        workspace_id, order_id, product_id, presentation_id, quantity, unit_cost
      )
      values (
        v_workspace_id, v_order_id, (v_item ->> 'product_id')::uuid,
        nullif(v_item ->> 'presentation_id', '')::uuid,
        (v_item ->> 'quantity')::numeric,
        nullif(v_item ->> 'unit_cost', '')::numeric
      );
    end loop;

    select count(*) into v_count
    from public.supplier_order_items
    where order_id = v_order_id;
    if v_count = 0 then
      raise exception 'El pedido necesita al menos una línea válida.';
    end if;
  end if;

  return jsonb_build_object('order_id', v_order_id);
end;
$$;

-- Marca el pedido como enviado al proveedor.
create or replace function public.mark_supplier_order_ordered(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_order_id uuid := (p_payload ->> 'order_id')::uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  if v_workspace_id is null or not public.has_store_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para gestionar pedidos.';
  end if;
  update public.supplier_orders
  set status = 'ordered', updated_at = now()
  where workspace_id = v_workspace_id
    and id = v_order_id
    and status = 'pending';
  if not found then
    raise exception 'El pedido no existe o ya no está pendiente.';
  end if;
  return jsonb_build_object('order_id', v_order_id, 'status', 'ordered');
end;
$$;

-- Recibe un pedido: convierte sus lineas en una compra real. El pago y la
-- deuda se resuelven con las mismas reglas de register_purchase.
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
  v_items jsonb;
  v_result jsonb;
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
  if v_order.status not in ('pending', 'ordered') then
    raise exception 'El pedido ya fue cancelado.';
  end if;

  select jsonb_agg(jsonb_build_object(
    'product_id', item.product_id,
    'presentation_id', item.presentation_id,
    'quantity', item.quantity,
    'unit_cost', coalesce(item.unit_cost, 0)
  )) into v_items
  from public.supplier_order_items item
  where workspace_id = v_workspace_id
    and order_id = v_order.id;

  if v_items is null or jsonb_array_length(v_items) = 0 then
    raise exception 'El pedido no tiene líneas para recibir.';
  end if;

  v_result := public.register_purchase(jsonb_build_object(
    'workspace_id', v_workspace_id,
    'supplier_id', v_order.supplier_id,
    'items', v_items,
    'paid_amount', coalesce(nullif(p_payload ->> 'paid_amount', '')::numeric, 0),
    'cash_account_id', p_payload ->> 'cash_account_id',
    'invoice_ref', p_payload ->> 'invoice_ref',
    'notes', coalesce(v_order.notes, p_payload ->> 'notes'),
    'reason', 'Recepción de pedido a proveedor',
    'idempotency_key', coalesce(nullif(p_payload ->> 'idempotency_key', ''), v_order.id::text)
  ));

  update public.supplier_orders
  set
    status = 'received',
    purchase_id = (v_result ->> 'purchase_id')::uuid,
    updated_at = now()
  where id = v_order.id;

  return jsonb_build_object(
    'order_id', v_order.id,
    'purchase_id', (v_result ->> 'purchase_id')::uuid,
    'total_amount', v_result ->> 'total_amount',
    'paid_amount', v_result ->> 'paid_amount',
    'supplier_debt_id', v_result ->> 'supplier_debt_id',
    'status', 'received'
  );
end;
$$;

revoke all on function public.save_supplier_order(jsonb) from public;
revoke all on function public.mark_supplier_order_ordered(jsonb) from public;
revoke all on function public.receive_supplier_order(jsonb) from public;
grant execute on function public.save_supplier_order(jsonb) to authenticated;
grant execute on function public.mark_supplier_order_ordered(jsonb) to authenticated;
grant execute on function public.receive_supplier_order(jsonb) to authenticated;

comment on table public.supplier_orders is 'Pedidos a proveedores; al recibirse generan una compra con stock, pago y deuda.';
comment on function public.receive_supplier_order(jsonb) is 'Convierte un pedido en compra real mediante register_purchase; idempotente por pedido.';
