alter type public.inventory_movement_type add value if not exists 'sale';
alter type public.inventory_movement_type add value if not exists 'sale_return';

begin;

create extension if not exists pgcrypto;

do $$
begin
  create type public.cash_account_type as enum (
  'sales_drawer',
  'distributor_fund',
  'reserve',
  'bank',
  'other'
);
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.cash_session_status as enum ('open', 'closed');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.cash_movement_type as enum (
  'manual_in',
  'manual_out',
  'transfer_in',
  'transfer_out',
  'sale_payment',
  'sale_refund',
  'debt_collection',
  'adjustment'
);
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.sale_status as enum (
  'completed',
  'partially_returned',
  'returned'
);
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.sale_payment_method as enum (
  'cash',
  'card',
  'transfer',
  'other'
);
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.customer_debt_status as enum ('pending', 'paid', 'cancelled');
exception when duplicate_object then null;
end $$;

alter table public.products
  add column pos_icon_key text not null default 'box',
  add column pos_color_key text not null default 'teal',
  add column pos_shape text not null default 'rounded';

alter table public.products
  add constraint products_pos_icon_key_check
    check (pos_icon_key ~ '^[a-z0-9_-]{1,40}$'),
  add constraint products_pos_color_key_check
    check (pos_color_key ~ '^[a-z0-9_-]{1,40}$'),
  add constraint products_pos_shape_check
    check (pos_shape in ('rounded', 'square', 'circle', 'pill'));

create table public.product_pos_tiles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  product_id uuid not null,
  presentation_id uuid,
  icon_key text,
  color_key text,
  shape text,
  page_number integer not null default 1 check (page_number > 0),
  sort_order integer not null default 0,
  status public.entity_status not null default 'active',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, product_id)
    references public.products(workspace_id, id) on delete cascade,
  foreign key (workspace_id, presentation_id)
    references public.product_presentations(workspace_id, id) on delete cascade,
  check (icon_key is null or icon_key ~ '^[a-z0-9_-]{1,40}$'),
  check (color_key is null or color_key ~ '^[a-z0-9_-]{1,40}$'),
  check (shape is null or shape in ('rounded', 'square', 'circle', 'pill'))
);

create index product_pos_tiles_page_idx
  on public.product_pos_tiles (workspace_id, status, page_number, sort_order);

create unique index product_pos_tiles_unique_product_presentation
  on public.product_pos_tiles (workspace_id, product_id, coalesce(presentation_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table public.product_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  barcode text,
  requested_name text,
  notes text,
  status public.entity_status not null default 'active',
  requested_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index product_requests_workspace_idx
  on public.product_requests (workspace_id, status, created_at desc);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  phone text,
  notes text,
  status public.entity_status not null default 'active',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id)
);

create unique index customers_workspace_name_key
  on public.customers (workspace_id, lower(name));

create table public.cash_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  account_type public.cash_account_type not null,
  current_balance numeric(14, 2) not null default 0,
  allow_negative boolean not null default false,
  check (current_balance >= 0 or allow_negative),
  status public.entity_status not null default 'active',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id)
);

create unique index cash_accounts_workspace_name_key
  on public.cash_accounts (workspace_id, lower(name));

create table public.cash_sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  cash_account_id uuid not null,
  opening_amount numeric(14, 2) not null check (opening_amount >= 0),
  expected_amount numeric(14, 2),
  counted_amount numeric(14, 2) check (counted_amount >= 0),
  difference_amount numeric(14, 2),
  status public.cash_session_status not null default 'open',
  opened_by uuid not null references auth.users(id),
  opened_at timestamptz not null default now(),
  closed_by uuid references auth.users(id),
  closed_at timestamptz,
  notes text,
  operation_id uuid references public.inventory_operations(id) on delete set null,
  unique (workspace_id, id),
  foreign key (workspace_id, cash_account_id)
    references public.cash_accounts(workspace_id, id)
);

create unique index cash_sessions_one_open_per_account
  on public.cash_sessions (cash_account_id)
  where status = 'open';

create index cash_sessions_workspace_idx
  on public.cash_sessions (workspace_id, status, opened_at desc);

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  sale_number bigint generated always as identity,
  cash_session_id uuid not null,
  customer_id uuid,
  total_amount numeric(14, 2) not null check (total_amount >= 0),
  received_amount numeric(14, 2) not null default 0 check (received_amount >= 0),
  paid_amount numeric(14, 2) not null default 0 check (paid_amount >= 0),
  change_amount numeric(14, 2) not null default 0 check (change_amount >= 0),
  balance_due numeric(14, 2) not null default 0 check (balance_due >= 0),
  status public.sale_status not null default 'completed',
  notes text,
  created_by uuid not null references auth.users(id),
  completed_at timestamptz not null default now(),
  operation_id uuid references public.inventory_operations(id) on delete set null,
  unique (workspace_id, id),
  unique (workspace_id, sale_number),
  foreign key (workspace_id, cash_session_id)
    references public.cash_sessions(workspace_id, id),
  foreign key (workspace_id, customer_id)
    references public.customers(workspace_id, id)
);

create index sales_workspace_date_idx
  on public.sales (workspace_id, completed_at desc);

alter table public.inventory_movements
  add column sale_id uuid references public.sales(id) on delete set null;

create index inventory_movements_sale_idx
  on public.inventory_movements (workspace_id, sale_id);

create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  sale_id uuid not null,
  product_id uuid not null,
  presentation_id uuid not null,
  product_name text not null,
  presentation_name text not null,
  quantity numeric(20, 6) not null check (quantity > 0),
  conversion_factor numeric(24, 9) not null check (conversion_factor > 0),
  base_quantity numeric(20, 6) not null check (base_quantity > 0),
  unit_price numeric(14, 2) not null check (unit_price >= 0),
  line_total numeric(14, 2) not null check (line_total >= 0),
  returned_quantity numeric(20, 6) not null default 0 check (returned_quantity >= 0),
  movement_id uuid references public.inventory_movements(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, sale_id)
    references public.sales(workspace_id, id) on delete cascade,
  foreign key (workspace_id, product_id)
    references public.products(workspace_id, id),
  foreign key (workspace_id, presentation_id)
    references public.product_presentations(workspace_id, id),
  check (returned_quantity <= quantity)
);

create index sale_items_sale_idx on public.sale_items (workspace_id, sale_id);
create index sale_items_product_idx on public.sale_items (workspace_id, product_id);

create table public.sale_payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  sale_id uuid not null,
  method public.sale_payment_method not null,
  amount numeric(14, 2) not null check (amount >= 0),
  cash_account_id uuid,
  cash_session_id uuid,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, sale_id)
    references public.sales(workspace_id, id) on delete cascade,
  foreign key (workspace_id, cash_account_id)
    references public.cash_accounts(workspace_id, id),
  foreign key (workspace_id, cash_session_id)
    references public.cash_sessions(workspace_id, id)
);

create table public.customer_debts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  sale_id uuid not null,
  customer_id uuid not null,
  original_amount numeric(14, 2) not null check (original_amount > 0),
  remaining_amount numeric(14, 2) not null check (remaining_amount >= 0),
  status public.customer_debt_status not null default 'pending',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, sale_id),
  foreign key (workspace_id, sale_id)
    references public.sales(workspace_id, id) on delete cascade,
  foreign key (workspace_id, customer_id)
    references public.customers(workspace_id, id)
);

create index customer_debts_pending_idx
  on public.customer_debts (workspace_id, status, customer_id);

create table public.debt_payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  debt_id uuid not null,
  cash_account_id uuid not null,
  cash_session_id uuid,
  amount numeric(14, 2) not null check (amount > 0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, debt_id)
    references public.customer_debts(workspace_id, id),
  foreign key (workspace_id, cash_account_id)
    references public.cash_accounts(workspace_id, id),
  foreign key (workspace_id, cash_session_id)
    references public.cash_sessions(workspace_id, id)
);

create table public.sale_returns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  sale_id uuid not null,
  total_return_amount numeric(14, 2) not null check (total_return_amount >= 0),
  cash_refund_amount numeric(14, 2) not null default 0 check (cash_refund_amount >= 0),
  credit_reduction_amount numeric(14, 2) not null default 0 check (credit_reduction_amount >= 0),
  reason text not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  operation_id uuid references public.inventory_operations(id) on delete set null,
  unique (workspace_id, id),
  foreign key (workspace_id, sale_id)
    references public.sales(workspace_id, id)
);

create table public.sale_return_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  return_id uuid not null,
  sale_item_id uuid not null,
  quantity numeric(20, 6) not null check (quantity > 0),
  base_quantity numeric(20, 6) not null check (base_quantity > 0),
  refund_amount numeric(14, 2) not null check (refund_amount >= 0),
  movement_id uuid references public.inventory_movements(id) on delete set null,
  foreign key (workspace_id, return_id)
    references public.sale_returns(workspace_id, id) on delete cascade,
  foreign key (workspace_id, sale_item_id)
    references public.sale_items(workspace_id, id)
);

create table public.sale_refunds (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  return_id uuid not null,
  method public.sale_payment_method not null,
  amount numeric(14, 2) not null check (amount > 0),
  cash_account_id uuid,
  cash_session_id uuid,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, return_id)
    references public.sale_returns(workspace_id, id) on delete cascade,
  foreign key (workspace_id, cash_account_id)
    references public.cash_accounts(workspace_id, id),
  foreign key (workspace_id, cash_session_id)
    references public.cash_sessions(workspace_id, id)
);

create table public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  cash_account_id uuid not null,
  cash_session_id uuid,
  movement_type public.cash_movement_type not null,
  amount numeric(14, 2) not null,
  related_account_id uuid,
  sale_id uuid,
  sale_return_id uuid,
  debt_payment_id uuid,
  transfer_group_id uuid,
  reason text not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, cash_account_id)
    references public.cash_accounts(workspace_id, id),
  foreign key (workspace_id, cash_session_id)
    references public.cash_sessions(workspace_id, id),
  foreign key (workspace_id, related_account_id)
    references public.cash_accounts(workspace_id, id),
  foreign key (workspace_id, sale_id)
    references public.sales(workspace_id, id),
  foreign key (workspace_id, sale_return_id)
    references public.sale_returns(workspace_id, id),
  foreign key (workspace_id, debt_payment_id)
    references public.debt_payments(workspace_id, id)
);

create index cash_movements_account_idx
  on public.cash_movements (workspace_id, cash_account_id, created_at desc);
create index cash_movements_session_idx
  on public.cash_movements (workspace_id, cash_session_id, created_at desc);

create or replace function public.has_store_sales_access(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.has_workspace_role(
    p_workspace_id,
    array['store_admin', 'store_manager', 'store_cashier']::public.workspace_role[]
  );
$$;

create or replace function public.has_store_cash_manage_access(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.has_store_manage_access(p_workspace_id);
$$;

create or replace function public.prevent_manual_sale_inventory_movement()
returns trigger
language plpgsql
as $$
begin
  if new.movement_type in ('sale', 'sale_return') and new.sale_id is null then
    raise exception 'Los movimientos de venta deben registrarse mediante el punto de venta.';
  end if;
  return new;
end;
$$;

create trigger inventory_movements_prevent_manual_sale
  before insert on public.inventory_movements
  for each row execute function public.prevent_manual_sale_inventory_movement();

create or replace function public.assert_store_workspace(p_workspace_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1
    from public.workspaces
    where id = p_workspace_id
      and type = 'store'
      and status = 'active'
  ) then
    raise exception 'El espacio seleccionado no es una tienda activa.';
  end if;
end;
$$;

create or replace function public.add_cash_movement(
  p_workspace_id uuid,
  p_cash_account_id uuid,
  p_cash_session_id uuid,
  p_movement_type public.cash_movement_type,
  p_amount numeric,
  p_reason text,
  p_related_account_id uuid default null,
  p_sale_id uuid default null,
  p_sale_return_id uuid default null,
  p_debt_payment_id uuid default null,
  p_transfer_group_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_account public.cash_accounts%rowtype;
  v_next_balance numeric;
  v_movement_id uuid;
begin
  select * into v_account
  from public.cash_accounts
  where workspace_id = p_workspace_id
    and id = p_cash_account_id
  for update;

  if v_account.id is null then
    raise exception 'La cuenta de efectivo no existe en este espacio.';
  end if;

  v_next_balance := v_account.current_balance + p_amount;

  if v_next_balance < 0 and not v_account.allow_negative then
    raise exception 'La operación dejaría un saldo negativo en %.', v_account.name;
  end if;

  if p_cash_session_id is not null and not exists (
    select 1
    from public.cash_sessions cs
    where cs.workspace_id = p_workspace_id
      and cs.id = p_cash_session_id
      and cs.cash_account_id = p_cash_account_id
  ) then
    raise exception 'La sesión no pertenece a la cuenta seleccionada.';
  end if;

  insert into public.cash_movements (
    workspace_id,
    cash_account_id,
    cash_session_id,
    movement_type,
    amount,
    related_account_id,
    sale_id,
    sale_return_id,
    debt_payment_id,
    transfer_group_id,
    reason,
    created_by
  )
  values (
    p_workspace_id,
    p_cash_account_id,
    p_cash_session_id,
    p_movement_type,
    p_amount,
    p_related_account_id,
    p_sale_id,
    p_sale_return_id,
    p_debt_payment_id,
    p_transfer_group_id,
    p_reason,
    auth.uid()
  )
  returning id into v_movement_id;

  update public.cash_accounts
  set current_balance = v_next_balance
  where id = v_account.id;

  return v_movement_id;
end;
$$;

create or replace function public.open_cash_session(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_account_id uuid := (p_payload ->> 'cash_account_id')::uuid;
  v_opening_amount numeric := coalesce((p_payload ->> 'opening_amount')::numeric, 0);
  v_operation_id uuid;
  v_existing jsonb;
  v_session_id uuid;
  v_account public.cash_accounts%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

  if not public.has_store_sales_access(v_workspace_id) then
    raise exception 'No tienes permisos para operar caja.';
  end if;

  if v_opening_amount < 0 then
    raise exception 'El fondo inicial no puede ser negativo.';
  end if;

  select operation_id, existing_response into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'open_cash_session',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );

  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_account
  from public.cash_accounts
  where workspace_id = v_workspace_id
    and id = v_account_id
    and status = 'active'
  for update;

  if v_account.id is null then
    raise exception 'La cuenta seleccionada no está disponible.';
  end if;

  insert into public.cash_sessions (
    workspace_id,
    cash_account_id,
    opening_amount,
    opened_by,
    notes,
    operation_id
  )
  values (
    v_workspace_id,
    v_account_id,
    v_opening_amount,
    auth.uid(),
    nullif(btrim(p_payload ->> 'notes'), ''),
    v_operation_id
  )
  returning id into v_session_id;

  if v_account.current_balance is distinct from v_opening_amount then
    perform public.add_cash_movement(
      v_workspace_id,
      v_account_id,
      null,
      'adjustment',
      v_opening_amount - v_account.current_balance,
      'Ajuste por apertura de caja'
    );
  end if;

  update public.inventory_operations
  set response = jsonb_build_object('cash_session_id', v_session_id)
  where id = v_operation_id;

  return jsonb_build_object('cash_session_id', v_session_id);
end;
$$;

create or replace function public.close_cash_session(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_session_id uuid := (p_payload ->> 'cash_session_id')::uuid;
  v_counted numeric := (p_payload ->> 'counted_amount')::numeric;
  v_session public.cash_sessions%rowtype;
  v_expected numeric;
  v_difference numeric;
  v_account_balance numeric;
  v_operation_id uuid;
  v_existing jsonb;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

  if not public.has_store_sales_access(v_workspace_id) then
    raise exception 'No tienes permisos para cerrar caja.';
  end if;

  if v_counted is null or v_counted < 0 then
    raise exception 'Introduce el efectivo contado.';
  end if;

  select operation_id, existing_response into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'close_cash_session',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );

  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_session
  from public.cash_sessions
  where workspace_id = v_workspace_id
    and id = v_session_id
  for update;

  if v_session.id is null or v_session.status <> 'open' then
    raise exception 'La sesión seleccionada no está abierta.';
  end if;

  select v_session.opening_amount + coalesce(sum(cm.amount), 0)
  into v_expected
  from public.cash_movements cm
  where cm.workspace_id = v_workspace_id
    and cm.cash_session_id = v_session_id;

  v_difference := v_counted - v_expected;

  update public.cash_sessions
  set status = 'closed',
      expected_amount = v_expected,
      counted_amount = v_counted,
      difference_amount = v_difference,
      closed_by = auth.uid(),
      closed_at = now(),
      notes = concat_ws(E'\n', notes, nullif(btrim(p_payload ->> 'notes'), ''))
  where id = v_session_id;

  select current_balance into v_account_balance
  from public.cash_accounts
  where workspace_id = v_workspace_id
    and id = v_session.cash_account_id
  for update;

  if v_account_balance is distinct from v_counted then
    perform public.add_cash_movement(
      v_workspace_id,
      v_session.cash_account_id,
      v_session_id,
      'adjustment',
      v_counted - v_account_balance,
      'Ajuste por cierre de caja'
    );
  end if;

  update public.inventory_operations
  set response = jsonb_build_object(
    'cash_session_id', v_session_id,
    'expected_amount', v_expected,
    'counted_amount', v_counted,
    'difference_amount', v_difference
  )
  where id = v_operation_id;

  return jsonb_build_object(
    'cash_session_id', v_session_id,
    'expected_amount', v_expected,
    'counted_amount', v_counted,
    'difference_amount', v_difference
  );
end;
$$;

create or replace function public.record_cash_movement(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_kind text := p_payload ->> 'kind';
  v_source_id uuid := (p_payload ->> 'source_account_id')::uuid;
  v_destination_id uuid := nullif(p_payload ->> 'destination_account_id', '')::uuid;
  v_session_id uuid := nullif(p_payload ->> 'cash_session_id', '')::uuid;
  v_amount numeric := (p_payload ->> 'amount')::numeric;
  v_reason text := btrim(coalesce(p_payload ->> 'reason', ''));
  v_operation_id uuid;
  v_existing jsonb;
  v_group_id uuid := gen_random_uuid();
  v_out_id uuid;
  v_in_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

  if not public.has_store_cash_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para mover fondos.';
  end if;

  if v_amount is null or v_amount <= 0 then
    raise exception 'Introduce un monto mayor que cero.';
  end if;

  if v_reason = '' then
    raise exception 'Debes indicar un motivo.';
  end if;

  select operation_id, existing_response into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'cash_movement',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );

  if v_existing is not null then
    return v_existing;
  end if;

  if v_kind = 'transfer' then
    if v_destination_id is null or v_destination_id = v_source_id then
      raise exception 'Selecciona una cuenta de destino diferente.';
    end if;

    v_out_id := public.add_cash_movement(
      v_workspace_id, v_source_id, null, 'transfer_out', -v_amount,
      v_reason, v_destination_id, null, null, null, v_group_id
    );
    v_in_id := public.add_cash_movement(
      v_workspace_id, v_destination_id, null, 'transfer_in', v_amount,
      v_reason, v_source_id, null, null, null, v_group_id
    );
  elsif v_kind = 'manual_in' then
    if v_session_id is null then
      select id into v_session_id
      from public.cash_sessions
      where workspace_id = v_workspace_id
        and cash_account_id = v_source_id
        and status = 'open'
      limit 1;
    end if;
    v_in_id := public.add_cash_movement(
      v_workspace_id, v_source_id, v_session_id, 'manual_in', v_amount,
      v_reason
    );
  elsif v_kind = 'manual_out' then
    if v_session_id is null then
      select id into v_session_id
      from public.cash_sessions
      where workspace_id = v_workspace_id
        and cash_account_id = v_source_id
        and status = 'open'
      limit 1;
    end if;
    v_out_id := public.add_cash_movement(
      v_workspace_id, v_source_id, v_session_id, 'manual_out', -v_amount,
      v_reason
    );
  else
    raise exception 'Tipo de movimiento no válido.';
  end if;

  update public.inventory_operations
  set response = jsonb_build_object(
    'outgoing_movement_id', v_out_id,
    'incoming_movement_id', v_in_id,
    'transfer_group_id', v_group_id
  )
  where id = v_operation_id;

  return jsonb_build_object(
    'outgoing_movement_id', v_out_id,
    'incoming_movement_id', v_in_id,
    'transfer_group_id', v_group_id
  );
end;
$$;

create or replace function public.complete_sale(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_session_id uuid := (p_payload ->> 'cash_session_id')::uuid;
  v_customer_id uuid := nullif(p_payload ->> 'customer_id', '')::uuid;
  v_operation_id uuid;
  v_existing jsonb;
  v_session public.cash_sessions%rowtype;
  v_item jsonb;
  v_payment jsonb;
  v_product public.products%rowtype;
  v_presentation public.product_presentations%rowtype;
  v_inventory public.product_inventory%rowtype;
  v_valuation public.product_valuations%rowtype;
  v_sale_id uuid := gen_random_uuid();
  v_sale_number bigint;
  v_movement_id uuid;
  v_total numeric := 0;
  v_received numeric := 0;
  v_cash_received numeric := 0;
  v_noncash_received numeric := 0;
  v_paid numeric;
  v_change numeric;
  v_balance numeric;
  v_cash_applied numeric;
  v_quantity numeric;
  v_factor numeric;
  v_base numeric;
  v_unit_price numeric;
  v_line_total numeric;
  v_payment_amount numeric;
  v_before numeric;
  v_after numeric;
  v_can_manage boolean;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

  if not public.has_store_sales_access(v_workspace_id) then
    raise exception 'No tienes permisos para registrar ventas.';
  end if;

  v_can_manage := public.has_store_manage_access(v_workspace_id);

  if coalesce(jsonb_typeof(p_payload -> 'items'), '') <> 'array'
     or jsonb_array_length(p_payload -> 'items') = 0 then
    raise exception 'El ticket debe contener al menos un producto.';
  end if;

  select * into v_session
  from public.cash_sessions
  where workspace_id = v_workspace_id
    and id = v_session_id
  for update;

  if v_session.id is null or v_session.status <> 'open' then
    raise exception 'Debes seleccionar una caja abierta.';
  end if;

  if not exists (
    select 1
    from public.cash_accounts ca
    where ca.workspace_id = v_workspace_id
      and ca.id = v_session.cash_account_id
      and ca.status = 'active'
  ) then
    raise exception 'La cuenta asociada a la sesión está inactiva.';
  end if;

  if v_customer_id is not null and not exists (
    select 1 from public.customers
    where workspace_id = v_workspace_id
      and id = v_customer_id
      and status = 'active'
  ) then
    raise exception 'El cliente seleccionado no está disponible.';
  end if;

  select operation_id, existing_response into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'complete_sale',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );

  if v_existing is not null then
    return v_existing;
  end if;

  for v_item in
    select value
    from jsonb_array_elements(p_payload -> 'items')
    order by value ->> 'product_id', value ->> 'presentation_id'
  loop
    v_quantity := nullif(v_item ->> 'quantity', '')::numeric;
    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Todas las líneas requieren una cantidad válida.';
    end if;

    select * into v_product
    from public.products
    where workspace_id = v_workspace_id
      and id = (v_item ->> 'product_id')::uuid
      and status = 'active';

    if v_product.id is null then
      raise exception 'Uno de los productos no está disponible.';
    end if;

    select * into v_presentation
    from public.product_presentations
    where workspace_id = v_workspace_id
      and product_id = v_product.id
      and id = (v_item ->> 'presentation_id')::uuid
      and status = 'active'
      and is_for_sale;

    if v_presentation.id is null then
      raise exception 'La presentación de % no está habilitada para venta.', v_product.name;
    end if;

    v_unit_price := coalesce(
      nullif(v_item ->> 'unit_price', '')::numeric,
      v_presentation.sale_price
    );

    if v_unit_price is null or v_unit_price < 0 then
      raise exception 'La presentación de % no tiene precio.', v_product.name;
    end if;

    if v_unit_price is distinct from v_presentation.sale_price and not v_can_manage then
      raise exception 'Solo administración puede autorizar precios excepcionales.';
    end if;

    v_total := v_total + round(v_quantity * v_unit_price, 2);
  end loop;

  if jsonb_typeof(p_payload -> 'payments') = 'array' then
    for v_payment in select value from jsonb_array_elements(p_payload -> 'payments')
    loop
      v_payment_amount := nullif(v_payment ->> 'amount', '')::numeric;
      if v_payment_amount is null or v_payment_amount <= 0 then
        raise exception 'Todos los pagos requieren un monto mayor que cero.';
      end if;
      if nullif(v_payment ->> 'method', '') is null then
        raise exception 'Todos los pagos requieren un método.';
      end if;

      if (v_payment ->> 'method') = 'cash' then
        v_cash_received := v_cash_received + v_payment_amount;
      else
        v_noncash_received := v_noncash_received + v_payment_amount;
      end if;
    end loop;
  end if;

  if v_noncash_received > v_total then
    raise exception 'Los pagos no monetarios no pueden superar el total.';
  end if;

  v_received := v_cash_received + v_noncash_received;
  v_paid := least(v_total, v_received);
  v_change := greatest(v_received - v_total, 0);
  v_balance := greatest(v_total - v_received, 0);

  if v_balance > 0 and v_customer_id is null then
    raise exception 'Selecciona un cliente para registrar el saldo pendiente.';
  end if;

  insert into public.sales (
    id,
    workspace_id,
    cash_session_id,
    customer_id,
    total_amount,
    received_amount,
    paid_amount,
    change_amount,
    balance_due,
    notes,
    created_by,
    operation_id
  )
  values (
    v_sale_id,
    v_workspace_id,
    v_session_id,
    v_customer_id,
    v_total,
    v_received,
    v_paid,
    v_change,
    v_balance,
    nullif(btrim(p_payload ->> 'notes'), ''),
    auth.uid(),
    v_operation_id
  )
  returning sale_number into v_sale_number;

  for v_item in
    select value
    from jsonb_array_elements(p_payload -> 'items')
    order by value ->> 'product_id', value ->> 'presentation_id'
  loop
    select * into v_product
    from public.products
    where workspace_id = v_workspace_id
      and id = (v_item ->> 'product_id')::uuid
    for update;

    select * into v_presentation
    from public.product_presentations
    where workspace_id = v_workspace_id
      and product_id = v_product.id
      and id = (v_item ->> 'presentation_id')::uuid;

    v_quantity := (v_item ->> 'quantity')::numeric;
    v_factor := v_presentation.conversion_factor;
    v_base := v_quantity * v_factor;
    v_unit_price := coalesce(
      nullif(v_item ->> 'unit_price', '')::numeric,
      v_presentation.sale_price
    );
    v_line_total := round(v_quantity * v_unit_price, 2);
    v_movement_id := null;
    v_before := 0;
    v_after := 0;

    if not v_product.allows_fractional
       and (v_quantity <> trunc(v_quantity) or v_base <> trunc(v_base)) then
      raise exception '% no admite cantidades fraccionarias.', v_product.name;
    end if;

    if v_product.item_type <> 'digital_service' then
      insert into public.product_inventory (workspace_id, product_id, quantity)
      values (v_workspace_id, v_product.id, 0)
      on conflict (workspace_id, product_id) do nothing;

      select * into v_inventory
      from public.product_inventory
      where workspace_id = v_workspace_id
        and product_id = v_product.id
      for update;

      v_before := v_inventory.quantity;
      v_after := v_before - v_base;

      if v_after < 0 then
        raise exception 'No hay existencias suficientes de %.', v_product.name;
      end if;

      update public.product_inventory
      set quantity = v_after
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
        notes,
        created_by,
        operation_id,
        sale_id
      )
      values (
        v_workspace_id,
        v_product.id,
        v_presentation.id,
        'sale',
        v_quantity,
        v_factor,
        v_base,
        v_before,
        v_after,
        'Venta #' || v_sale_number,
        nullif(btrim(p_payload ->> 'notes'), ''),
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
        case when v_valuation.average_cost is null then null else round(v_base * v_valuation.average_cost, 4) end,
        v_valuation.average_cost,
        v_valuation.average_cost,
        coalesce(v_valuation.cost_status, 'pending')
      );
    end if;

    insert into public.sale_items (
      workspace_id,
      sale_id,
      product_id,
      presentation_id,
      product_name,
      presentation_name,
      quantity,
      conversion_factor,
      base_quantity,
      unit_price,
      line_total,
      movement_id
    )
    values (
      v_workspace_id,
      v_sale_id,
      v_product.id,
      v_presentation.id,
      v_product.name,
      v_presentation.name,
      v_quantity,
      v_factor,
      v_base,
      v_unit_price,
      v_line_total,
      v_movement_id
    );
  end loop;

  if jsonb_typeof(p_payload -> 'payments') = 'array' then
    for v_payment in select value from jsonb_array_elements(p_payload -> 'payments')
    loop
      v_payment_amount := (v_payment ->> 'amount')::numeric;
      insert into public.sale_payments (
        workspace_id,
        sale_id,
        method,
        amount,
        cash_account_id,
        cash_session_id,
        created_by
      )
      values (
        v_workspace_id,
        v_sale_id,
        (v_payment ->> 'method')::public.sale_payment_method,
        v_payment_amount,
        case
          when (v_payment ->> 'method') = 'cash' then v_session.cash_account_id
          else nullif(v_payment ->> 'cash_account_id', '')::uuid
        end,
        v_session_id,
        auth.uid()
      );

      if (v_payment ->> 'method') <> 'cash'
         and nullif(v_payment ->> 'cash_account_id', '') is not null then
        perform public.add_cash_movement(
          v_workspace_id,
          (v_payment ->> 'cash_account_id')::uuid,
          null,
          'sale_payment',
          v_payment_amount,
          'Venta #' || v_sale_number,
          null,
          v_sale_id
        );
      end if;
    end loop;
  end if;

  v_cash_applied := least(v_cash_received, greatest(v_total - v_noncash_received, 0));

  if v_cash_applied > 0 then
    perform public.add_cash_movement(
      v_workspace_id,
      v_session.cash_account_id,
      v_session_id,
      'sale_payment',
      v_cash_applied,
      'Venta #' || v_sale_number,
      null,
      v_sale_id
    );
  end if;

  if v_balance > 0 then
    insert into public.customer_debts (
      workspace_id,
      sale_id,
      customer_id,
      original_amount,
      remaining_amount,
      created_by
    )
    values (
      v_workspace_id,
      v_sale_id,
      v_customer_id,
      v_balance,
      v_balance,
      auth.uid()
    );
  end if;

  update public.inventory_operations
  set response = jsonb_build_object(
    'sale_id', v_sale_id,
    'sale_number', v_sale_number,
    'total_amount', v_total,
    'received_amount', v_received,
    'paid_amount', v_paid,
    'change_amount', v_change,
    'balance_due', v_balance
  )
  where id = v_operation_id;

  return jsonb_build_object(
    'sale_id', v_sale_id,
    'sale_number', v_sale_number,
    'total_amount', v_total,
    'received_amount', v_received,
    'paid_amount', v_paid,
    'change_amount', v_change,
    'balance_due', v_balance
  );
end;
$$;

create or replace function public.process_sale_return(p_payload jsonb)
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
          when remaining_amount - v_credit_reduction <= 0 then 'paid'
          else 'pending'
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
  set status = case when v_all_returned then 'returned' else 'partially_returned' end,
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
      status = case when remaining_amount - v_amount <= 0 then 'paid' else 'pending' end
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

create or replace function public.save_cash_account(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_account_id uuid := nullif(p_payload ->> 'id', '')::uuid;
  v_balance numeric := coalesce((p_payload ->> 'current_balance')::numeric, 0);
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

  if not public.has_store_cash_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para administrar cuentas de efectivo.';
  end if;

  if v_account_id is null then
    insert into public.cash_accounts (
      workspace_id,
      name,
      account_type,
      current_balance,
      allow_negative,
      status,
      created_by
    )
    values (
      v_workspace_id,
      btrim(p_payload ->> 'name'),
      (p_payload ->> 'account_type')::public.cash_account_type,
      0,
      coalesce((p_payload ->> 'allow_negative')::boolean, false),
      coalesce(nullif(p_payload ->> 'status', ''), 'active')::public.entity_status,
      auth.uid()
    )
    returning id into v_account_id;

    if v_balance <> 0 then
      perform public.add_cash_movement(
        v_workspace_id,
        v_account_id,
        null,
        'adjustment',
        v_balance,
        'Saldo inicial de la cuenta'
      );
    end if;
  else
    update public.cash_accounts
    set name = btrim(p_payload ->> 'name'),
        account_type = (p_payload ->> 'account_type')::public.cash_account_type,
        allow_negative = coalesce((p_payload ->> 'allow_negative')::boolean, allow_negative),
        status = coalesce(nullif(p_payload ->> 'status', ''), status::text)::public.entity_status
    where workspace_id = v_workspace_id
      and id = v_account_id;

    if not found then
      raise exception 'La cuenta de efectivo no existe.';
    end if;
  end if;

  return jsonb_build_object('cash_account_id', v_account_id);
end;
$$;

create or replace function public.update_product_visual(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_product_id uuid := (p_payload ->> 'product_id')::uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  if not public.has_store_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para personalizar productos.';
  end if;

  update public.products
  set pos_icon_key = coalesce(nullif(btrim(p_payload ->> 'pos_icon_key'), ''), pos_icon_key),
      pos_color_key = coalesce(nullif(btrim(p_payload ->> 'pos_color_key'), ''), pos_color_key),
      pos_shape = coalesce(nullif(btrim(p_payload ->> 'pos_shape'), ''), pos_shape)
  where workspace_id = v_workspace_id
    and id = v_product_id;

  if not found then
    raise exception 'El producto no existe en este espacio.';
  end if;

  return jsonb_build_object('product_id', v_product_id);
end;
$$;

create or replace function public.get_commercial_operation(
  p_workspace_id uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_operation public.inventory_operations%rowtype;
begin
  if not public.has_store_sales_access(p_workspace_id) then
    raise exception 'No tienes permisos para consultar la operación.';
  end if;

  select * into v_operation
  from public.inventory_operations
  where workspace_id = p_workspace_id
    and idempotency_key = p_idempotency_key;

  if v_operation.id is null then
    return jsonb_build_object('status', 'missing');
  end if;

  if v_operation.response is null then
    return jsonb_build_object('status', 'processing');
  end if;

  return jsonb_build_object('status', 'completed', 'response', v_operation.response);
end;
$$;

create trigger product_pos_tiles_set_updated_at
  before update on public.product_pos_tiles
  for each row execute function public.set_updated_at();
create trigger product_requests_set_updated_at
  before update on public.product_requests
  for each row execute function public.set_updated_at();
create trigger customers_set_updated_at
  before update on public.customers
  for each row execute function public.set_updated_at();
create trigger cash_accounts_set_updated_at
  before update on public.cash_accounts
  for each row execute function public.set_updated_at();
create trigger customer_debts_set_updated_at
  before update on public.customer_debts
  for each row execute function public.set_updated_at();

alter table public.product_pos_tiles enable row level security;
alter table public.product_requests enable row level security;
alter table public.customers enable row level security;
alter table public.cash_accounts enable row level security;
alter table public.cash_sessions enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.sale_payments enable row level security;
alter table public.customer_debts enable row level security;
alter table public.debt_payments enable row level security;
alter table public.sale_returns enable row level security;
alter table public.sale_return_items enable row level security;
alter table public.sale_refunds enable row level security;
alter table public.cash_movements enable row level security;

create policy product_pos_tiles_select_sales
  on public.product_pos_tiles for select to authenticated
  using (public.has_store_sales_access(workspace_id));
create policy product_pos_tiles_insert_manage
  on public.product_pos_tiles for insert to authenticated
  with check (public.has_store_manage_access(workspace_id) and created_by = auth.uid());
create policy product_pos_tiles_update_manage
  on public.product_pos_tiles for update to authenticated
  using (public.has_store_manage_access(workspace_id))
  with check (public.has_store_manage_access(workspace_id));
create policy product_pos_tiles_delete_manage
  on public.product_pos_tiles for delete to authenticated
  using (public.has_store_manage_access(workspace_id));

create policy product_requests_select_sales
  on public.product_requests for select to authenticated
  using (public.has_store_sales_access(workspace_id));
create policy product_requests_insert_sales
  on public.product_requests for insert to authenticated
  with check (public.has_store_sales_access(workspace_id) and requested_by = auth.uid());
create policy product_requests_update_manage
  on public.product_requests for update to authenticated
  using (public.has_store_manage_access(workspace_id))
  with check (public.has_store_manage_access(workspace_id));

create policy customers_select_sales
  on public.customers for select to authenticated
  using (public.has_store_sales_access(workspace_id));
create policy customers_insert_sales
  on public.customers for insert to authenticated
  with check (public.has_store_sales_access(workspace_id) and created_by = auth.uid());
create policy customers_update_sales
  on public.customers for update to authenticated
  using (public.has_store_sales_access(workspace_id))
  with check (public.has_store_sales_access(workspace_id));

create policy cash_accounts_select_sales
  on public.cash_accounts for select to authenticated
  using (public.has_store_sales_access(workspace_id));
create policy cash_accounts_insert_manage
  on public.cash_accounts for insert to authenticated
  with check (public.has_store_cash_manage_access(workspace_id) and created_by = auth.uid());
create policy cash_accounts_update_manage
  on public.cash_accounts for update to authenticated
  using (public.has_store_cash_manage_access(workspace_id))
  with check (public.has_store_cash_manage_access(workspace_id));

create policy cash_sessions_select_sales
  on public.cash_sessions for select to authenticated
  using (public.has_store_sales_access(workspace_id));

create policy sales_select_sales
  on public.sales for select to authenticated
  using (public.has_store_sales_access(workspace_id));
create policy sale_items_select_sales
  on public.sale_items for select to authenticated
  using (public.has_store_sales_access(workspace_id));
create policy sale_payments_select_sales
  on public.sale_payments for select to authenticated
  using (public.has_store_sales_access(workspace_id));
create policy customer_debts_select_sales
  on public.customer_debts for select to authenticated
  using (public.has_store_sales_access(workspace_id));
create policy debt_payments_select_sales
  on public.debt_payments for select to authenticated
  using (public.has_store_sales_access(workspace_id));
create policy sale_returns_select_sales
  on public.sale_returns for select to authenticated
  using (public.has_store_sales_access(workspace_id));
create policy sale_return_items_select_sales
  on public.sale_return_items for select to authenticated
  using (public.has_store_sales_access(workspace_id));
create policy sale_refunds_select_sales
  on public.sale_refunds for select to authenticated
  using (public.has_store_sales_access(workspace_id));
create policy cash_movements_select_sales
  on public.cash_movements for select to authenticated
  using (public.has_store_sales_access(workspace_id));

revoke all on table public.product_pos_tiles from anon, authenticated;
revoke all on table public.product_requests from anon, authenticated;
revoke all on table public.customers from anon, authenticated;
revoke all on table public.cash_accounts from anon, authenticated;
revoke all on table public.cash_sessions from anon, authenticated;
revoke all on table public.sales from anon, authenticated;
revoke all on table public.sale_items from anon, authenticated;
revoke all on table public.sale_payments from anon, authenticated;
revoke all on table public.customer_debts from anon, authenticated;
revoke all on table public.debt_payments from anon, authenticated;
revoke all on table public.sale_returns from anon, authenticated;
revoke all on table public.sale_return_items from anon, authenticated;
revoke all on table public.sale_refunds from anon, authenticated;
revoke all on table public.cash_movements from anon, authenticated;

grant select on table public.product_pos_tiles to authenticated;
grant insert, delete on table public.product_pos_tiles to authenticated;
grant update (product_id, presentation_id, icon_key, color_key, shape, page_number, sort_order, status) on table public.product_pos_tiles to authenticated;
grant select, insert on table public.product_requests to authenticated;
grant update (status, notes) on table public.product_requests to authenticated;
grant select, insert on table public.customers to authenticated;
grant update (name, phone, notes, status) on table public.customers to authenticated;
grant select on table public.cash_accounts to authenticated;
grant select on table public.cash_sessions to authenticated;
grant select on table public.sales to authenticated;
grant select on table public.sale_items to authenticated;
grant select on table public.sale_payments to authenticated;
grant select on table public.customer_debts to authenticated;
grant select on table public.debt_payments to authenticated;
grant select on table public.sale_returns to authenticated;
grant select on table public.sale_return_items to authenticated;
grant select on table public.sale_refunds to authenticated;
grant select on table public.cash_movements to authenticated;

revoke all on function public.has_store_sales_access(uuid) from public;
revoke all on function public.has_store_cash_manage_access(uuid) from public;
revoke all on function public.prevent_manual_sale_inventory_movement() from public;
revoke all on function public.assert_store_workspace(uuid) from public;
revoke all on function public.add_cash_movement(uuid, uuid, uuid, public.cash_movement_type, numeric, text, uuid, uuid, uuid, uuid, uuid) from public;
revoke all on function public.open_cash_session(jsonb) from public;
revoke all on function public.close_cash_session(jsonb) from public;
revoke all on function public.record_cash_movement(jsonb) from public;
revoke all on function public.complete_sale(jsonb) from public;
revoke all on function public.process_sale_return(jsonb) from public;
revoke all on function public.collect_customer_debt(jsonb) from public;
revoke all on function public.save_cash_account(jsonb) from public;
revoke all on function public.update_product_visual(jsonb) from public;
revoke all on function public.get_commercial_operation(uuid, text) from public;

grant execute on function public.has_store_sales_access(uuid) to authenticated;
grant execute on function public.has_store_cash_manage_access(uuid) to authenticated;
grant execute on function public.open_cash_session(jsonb) to authenticated;
grant execute on function public.close_cash_session(jsonb) to authenticated;
grant execute on function public.record_cash_movement(jsonb) to authenticated;
grant execute on function public.complete_sale(jsonb) to authenticated;
grant execute on function public.process_sale_return(jsonb) to authenticated;
grant execute on function public.collect_customer_debt(jsonb) to authenticated;
grant execute on function public.save_cash_account(jsonb) to authenticated;
grant execute on function public.update_product_visual(jsonb) to authenticated;
grant execute on function public.get_commercial_operation(uuid, text) to authenticated;

commit;
