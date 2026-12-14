-- Fase 4: proveedores/distribuidores, compras con pago total/parcial/credito
-- y cuentas por pagar. Las compras reutilizan record_inventory_movement para
-- el stock y costes, y add_cash_movement para el desembolso desde el efectivo
-- fisico o un fondo autorizado.

do $$
begin
  create type public.supplier_kind as enum ('products', 'grains', 'recharges', 'services', 'other');
exception when duplicate_object then null;
end $$;

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  contact_name text,
  phone text,
  email text,
  address text,
  supplier_type public.supplier_kind not null default 'products',
  visit_days text,
  order_days text,
  delivery_days text,
  payment_terms text,
  notes text,
  status public.entity_status not null default 'active',
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists suppliers_workspace_idx
  on public.suppliers (workspace_id, status, name);

create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  supplier_id uuid references public.suppliers(id) on delete set null,
  purchased_at timestamptz not null default now(),
  total_amount numeric(14, 2) not null check (total_amount >= 0),
  paid_amount numeric(14, 2) not null default 0 check (paid_amount >= 0),
  invoice_ref text,
  notes text,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists purchases_workspace_idx
  on public.purchases (workspace_id, purchased_at desc);

create table if not exists public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  product_id uuid not null,
  presentation_id uuid,
  quantity numeric(14, 4) not null check (quantity > 0),
  unit_cost numeric(14, 4) not null check (unit_cost >= 0),
  base_quantity numeric(24, 9) not null,
  line_total numeric(14, 2) not null,
  inventory_movement_id uuid,
  foreign key (workspace_id, product_id) references public.products(workspace_id, id),
  foreign key (workspace_id, presentation_id) references public.product_presentations(workspace_id, id)
);

create index if not exists purchase_items_purchase_idx
  on public.purchase_items (purchase_id);

create table if not exists public.supplier_debts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  purchase_id uuid references public.purchases(id) on delete set null,
  original_amount numeric(14, 2) not null check (original_amount > 0),
  paid_amount numeric(14, 2) not null default 0 check (paid_amount >= 0),
  due_date date,
  notes text,
  status public.entity_status not null default 'active',
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  check (paid_amount <= original_amount)
);

create index if not exists supplier_debts_workspace_idx
  on public.supplier_debts (workspace_id, supplier_id, status);

create table if not exists public.supplier_payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  supplier_debt_id uuid not null references public.supplier_debts(id) on delete cascade,
  amount numeric(14, 2) not null check (amount > 0),
  cash_movement_id uuid references public.cash_movements(id) on delete set null,
  notes text,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists supplier_payments_debt_idx
  on public.supplier_payments (supplier_debt_id);

alter table public.cash_movements
  drop constraint if exists cash_movements_outflow_kind_check;

alter table public.cash_movements
  add constraint cash_movements_outflow_kind_check
  check (outflow_kind in ('business_expense', 'family_expense', 'personal_expense', 'other_withdrawal', 'balance_purchase', 'supplier_payment'));

alter table public.suppliers enable row level security;
alter table public.purchases enable row level security;
alter table public.purchase_items enable row level security;
alter table public.supplier_debts enable row level security;
alter table public.supplier_payments enable row level security;

drop policy if exists suppliers_select_policy on public.suppliers;
create policy suppliers_select_policy on public.suppliers
  for select using (public.has_store_sales_access(workspace_id));
drop policy if exists purchases_select_policy on public.purchases;
create policy purchases_select_policy on public.purchases
  for select using (public.has_store_sales_access(workspace_id));
drop policy if exists purchase_items_select_policy on public.purchase_items;
create policy purchase_items_select_policy on public.purchase_items
  for select using (public.has_store_sales_access(workspace_id));
drop policy if exists supplier_debts_select_policy on public.supplier_debts;
create policy supplier_debts_select_policy on public.supplier_debts
  for select using (public.has_store_sales_access(workspace_id));
drop policy if exists supplier_payments_select_policy on public.supplier_payments;
create policy supplier_payments_select_policy on public.supplier_payments
  for select using (public.has_store_sales_access(workspace_id));

grant select on public.suppliers to authenticated;
grant select on public.purchases to authenticated;
grant select on public.purchase_items to authenticated;
grant select on public.supplier_debts to authenticated;
grant select on public.supplier_payments to authenticated;

create or replace function public.save_supplier(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_supplier_id uuid := nullif(p_payload ->> 'id', '')::uuid;
  v_name text := btrim(coalesce(p_payload ->> 'name', ''));
  v_row public.suppliers%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  if v_workspace_id is null or not public.has_store_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para gestionar proveedores.';
  end if;
  if v_name = '' then
    raise exception 'Introduce el nombre del proveedor.';
  end if;

  if v_supplier_id is not null then
    update public.suppliers
    set
      name = v_name,
      contact_name = nullif(btrim(coalesce(p_payload ->> 'contact_name', '')), ''),
      phone = nullif(btrim(coalesce(p_payload ->> 'phone', '')), ''),
      email = nullif(btrim(coalesce(p_payload ->> 'email', '')), ''),
      address = nullif(btrim(coalesce(p_payload ->> 'address', '')), ''),
      supplier_type = coalesce((p_payload ->> 'supplier_type')::public.supplier_kind, supplier_type),
      visit_days = nullif(btrim(coalesce(p_payload ->> 'visit_days', '')), ''),
      order_days = nullif(btrim(coalesce(p_payload ->> 'order_days', '')), ''),
      delivery_days = nullif(btrim(coalesce(p_payload ->> 'delivery_days', '')), ''),
      payment_terms = nullif(btrim(coalesce(p_payload ->> 'payment_terms', '')), ''),
      notes = nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''),
      status = coalesce((p_payload ->> 'status')::public.entity_status, status),
      updated_at = now()
    where workspace_id = v_workspace_id
      and id = v_supplier_id
    returning * into v_row;
    if v_row.id is null then
      raise exception 'El proveedor no existe.';
    end if;
  else
    insert into public.suppliers (
      workspace_id, name, contact_name, phone, email, address,
      supplier_type, visit_days, order_days, delivery_days,
      payment_terms, notes, status, created_by
    )
    values (
      v_workspace_id, v_name,
      nullif(btrim(coalesce(p_payload ->> 'contact_name', '')), ''),
      nullif(btrim(coalesce(p_payload ->> 'phone', '')), ''),
      nullif(btrim(coalesce(p_payload ->> 'email', '')), ''),
      nullif(btrim(coalesce(p_payload ->> 'address', '')), ''),
      coalesce((p_payload ->> 'supplier_type')::public.supplier_kind, 'products'),
      nullif(btrim(coalesce(p_payload ->> 'visit_days', '')), ''),
      nullif(btrim(coalesce(p_payload ->> 'order_days', '')), ''),
      nullif(btrim(coalesce(p_payload ->> 'delivery_days', '')), ''),
      nullif(btrim(coalesce(p_payload ->> 'payment_terms', '')), ''),
      nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''),
      coalesce((p_payload ->> 'status')::public.entity_status, 'active'),
      auth.uid()
    )
    returning * into v_row;
  end if;

  return jsonb_build_object('supplier_id', v_row.id);
end;
$$;

-- Registra una compra: stock por linea (record_inventory_movement), desembolso
-- del importe pagado desde la cuenta elegida y deuda por el saldo pendiente.
create or replace function public.register_purchase(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_supplier_id uuid := nullif(p_payload ->> 'supplier_id', '')::uuid;
  v_paid numeric := coalesce(nullif(p_payload ->> 'paid_amount', '')::numeric, 0);
  v_cash_account_id uuid := nullif(p_payload ->> 'cash_account_id', '')::uuid;
  v_item jsonb;
  v_total numeric := 0;
  v_qty numeric;
  v_cost numeric;
  v_presentation public.product_presentations%rowtype;
  v_base numeric;
  v_movement_id uuid;
  v_purchase_id uuid := gen_random_uuid();
  v_debt_id uuid;
  v_operation_id uuid;
  v_existing jsonb;
  v_index integer := 0;
  v_cash_movement_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  perform public.assert_store_workspace(v_workspace_id);
  if not public.has_store_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para registrar compras.';
  end if;

  select operation_id, existing_response
  into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'register_purchase',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );
  if v_existing is not null then
    return v_existing;
  end if;

  if coalesce(jsonb_typeof(p_payload -> 'items'), '') <> 'array'
     or jsonb_array_length(p_payload -> 'items') = 0 then
    raise exception 'Agrega al menos un producto a la compra.';
  end if;

  if v_supplier_id is not null and not exists (
    select 1 from public.suppliers
    where workspace_id = v_workspace_id and id = v_supplier_id
  ) then
    raise exception 'El proveedor seleccionado no existe.';
  end if;

  -- Primer pase: validar lineas y calcular el total antes de insertar la compra.
  for v_item in select value from jsonb_array_elements(p_payload -> 'items')
  loop
    v_qty := (v_item ->> 'quantity')::numeric;
    v_cost := coalesce((v_item ->> 'unit_cost')::numeric, -1);
    if coalesce(v_qty, 0) <= 0 then
      raise exception 'Cada línea necesita una cantidad mayor que cero.';
    end if;
    if v_cost < 0 then
      raise exception 'Cada línea necesita un coste unitario válido.';
    end if;

    v_base := v_qty;
    if (v_item ->> 'presentation_id') is not null then
      select * into v_presentation
      from public.product_presentations
      where workspace_id = v_workspace_id
        and id = (v_item ->> 'presentation_id')::uuid
        and status = 'active';
      if v_presentation.id is null then
        raise exception 'Una presentación seleccionada no está disponible.';
      end if;
      v_base := v_qty * v_presentation.conversion_factor;
    end if;

    v_total := round(v_total + v_base * v_cost, 2);
  end loop;

  if v_paid < 0 or v_paid > v_total then
    raise exception 'El importe pagado debe estar entre cero y el total de la compra ($%).', v_total;
  end if;

  insert into public.purchases (
    id, workspace_id, supplier_id, total_amount, paid_amount,
    invoice_ref, notes, created_by
  )
  values (
    v_purchase_id, v_workspace_id, v_supplier_id, v_total, v_paid,
    nullif(btrim(coalesce(p_payload ->> 'invoice_ref', '')), ''),
    nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''),
    auth.uid()
  );

  -- Segundo pase: movimientos de inventario y lineas.
  for v_item in select value from jsonb_array_elements(p_payload -> 'items')
  loop
    v_qty := (v_item ->> 'quantity')::numeric;
    v_cost := (v_item ->> 'unit_cost')::numeric;

    v_base := v_qty;
    if (v_item ->> 'presentation_id') is not null then
      select * into v_presentation
      from public.product_presentations
      where workspace_id = v_workspace_id
        and id = (v_item ->> 'presentation_id')::uuid;
      v_base := v_qty * v_presentation.conversion_factor;
    end if;

    v_index := v_index + 1;

    v_movement_id := (public.record_inventory_movement(jsonb_build_object(
      'workspace_id', v_workspace_id,
      'product_id', v_item ->> 'product_id',
      'presentation_id', nullif(v_item ->> 'presentation_id', ''),
      'movement_type', 'stock_in',
      'quantity', v_qty,
      'unit_cost', v_cost,
      'reason', coalesce(nullif(btrim(p_payload ->> 'reason'), ''), 'Compra a proveedor'),
      'location', v_item ->> 'location',
      'idempotency_key', (p_payload ->> 'idempotency_key') || ':item:' || v_index
    )) ->> 'movement_id')::uuid;

    insert into public.purchase_items (
      workspace_id, purchase_id, product_id, presentation_id,
      quantity, unit_cost, base_quantity, line_total, inventory_movement_id
    )
    values (
      v_workspace_id, v_purchase_id, (v_item ->> 'product_id')::uuid,
      nullif(v_item ->> 'presentation_id', '')::uuid,
      v_qty, v_cost, v_base, round(v_base * v_cost, 2), v_movement_id
    );
  end loop;

  if v_paid > 0 then
    if v_cash_account_id is null or not exists (
      select 1 from public.cash_accounts ca
      where ca.workspace_id = v_workspace_id
        and ca.id = v_cash_account_id
        and ca.status = 'active'
        and (ca.is_shared_cash or ca.account_type <> 'sales_drawer')
    ) then
      raise exception 'Selecciona una cuenta física válida para pagar la compra.';
    end if;

    v_cash_movement_id := public.add_cash_movement(
      v_workspace_id,
      v_cash_account_id,
      null,
      'manual_out',
      -v_paid,
      coalesce(nullif(btrim(p_payload ->> 'reason'), ''), 'Pago de compra a proveedor')
    );

    update public.cash_movements
    set outflow_kind = 'supplier_payment'
    where id = v_cash_movement_id;
  end if;

  if v_total - v_paid > 0 and v_supplier_id is not null then
    insert into public.supplier_debts (
      workspace_id, supplier_id, purchase_id,
      original_amount, paid_amount, due_date, notes, created_by
    )
    values (
      v_workspace_id, v_supplier_id, v_purchase_id,
      round(v_total - v_paid, 2), 0,
      nullif(p_payload ->> 'due_date', '')::date,
      nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''),
      auth.uid()
    )
    returning id into v_debt_id;
  elsif v_total - v_paid > 0 then
    raise exception 'Las compras a crédito necesitan un proveedor para registrar la deuda.';
  end if;

  update public.inventory_operations
  set response = jsonb_build_object(
    'purchase_id', v_purchase_id,
    'supplier_debt_id', v_debt_id,
    'total_amount', v_total,
    'paid_amount', v_paid
  )
  where id = v_operation_id;

  return jsonb_build_object(
    'purchase_id', v_purchase_id,
    'supplier_debt_id', v_debt_id,
    'total_amount', v_total,
    'paid_amount', v_paid
  );
end;
$$;

-- Abono o pago completo de una deuda de proveedor.
create or replace function public.register_supplier_payment(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_debt_id uuid := (p_payload ->> 'supplier_debt_id')::uuid;
  v_amount numeric := (p_payload ->> 'amount')::numeric;
  v_cash_account_id uuid := nullif(p_payload ->> 'cash_account_id', '')::uuid;
  v_debt public.supplier_debts%rowtype;
  v_cash_movement_id uuid;
  v_payment_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  if v_workspace_id is null or not public.has_store_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para pagar proveedores.';
  end if;

  select * into v_debt
  from public.supplier_debts
  where workspace_id = v_workspace_id
    and id = v_debt_id
  for update;

  if v_debt.id is null or v_debt.status <> 'active' then
    raise exception 'La deuda seleccionada no existe o ya está saldada.';
  end if;
  if coalesce(v_amount, 0) <= 0 or v_amount > v_debt.original_amount - v_debt.paid_amount then
    raise exception 'El abono debe ser mayor que cero y no exceder el saldo pendiente ($%).',
      v_debt.original_amount - v_debt.paid_amount;
  end if;

  if v_cash_account_id is null or not exists (
    select 1 from public.cash_accounts ca
    where ca.workspace_id = v_workspace_id
      and ca.id = v_cash_account_id
      and ca.status = 'active'
      and (ca.is_shared_cash or ca.account_type <> 'sales_drawer')
  ) then
    raise exception 'Selecciona una cuenta física válida para el pago.';
  end if;

  v_cash_movement_id := public.add_cash_movement(
    v_workspace_id,
    v_cash_account_id,
    null,
    'manual_out',
    -v_amount,
    coalesce(nullif(btrim(p_payload ->> 'reason'), ''), 'Pago a proveedor')
  );

  update public.cash_movements
  set outflow_kind = 'supplier_payment'
  where id = v_cash_movement_id;

  update public.supplier_debts
  set
    paid_amount = paid_amount + v_amount,
    status = case when paid_amount + v_amount >= original_amount then 'inactive' else 'active' end::public.entity_status
  where id = v_debt.id;

  insert into public.supplier_payments (
    workspace_id, supplier_id, supplier_debt_id, amount, cash_movement_id, notes, created_by
  )
  values (
    v_workspace_id, v_debt.supplier_id, v_debt.id, v_amount, v_cash_movement_id,
    nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''), auth.uid()
  )
  returning id into v_payment_id;

  return jsonb_build_object('payment_id', v_payment_id, 'cash_movement_id', v_cash_movement_id);
end;
$$;

revoke all on function public.save_supplier(jsonb) from public;
revoke all on function public.register_purchase(jsonb) from public;
revoke all on function public.register_supplier_payment(jsonb) from public;
grant execute on function public.save_supplier(jsonb) to authenticated;
grant execute on function public.register_purchase(jsonb) to authenticated;
grant execute on function public.register_supplier_payment(jsonb) to authenticated;

comment on table public.suppliers is 'Proveedores y distribuidores del espacio comercial.';
comment on table public.purchases is 'Compras a proveedores; el stock se registra por purchase_items mediante record_inventory_movement.';
comment on table public.supplier_debts is 'Cuentas por pagar generadas por compras a credito o deudas historicas.';
comment on function public.register_purchase(jsonb) is 'Compra con pago total/parcial/credito: sube stock y costes, descuenta efectivo y crea deuda.';
comment on function public.register_supplier_payment(jsonb) is 'Abono a una deuda de proveedor desde una cuenta física; nunca crea otra compra.';
