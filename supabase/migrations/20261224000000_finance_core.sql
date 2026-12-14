-- Fases 8-9 (roadmap 7-8): arquitectura financiera reutilizable para los
-- espacios Familia y Personal: cuentas monetarias, categorias, movimientos
-- (ingreso/gasto/transferencia), presupuestos, metas de ahorro y
-- obligaciones. Mismo esquema, aislamiento por workspace_id.

do $$
begin
  create type public.finance_movement_kind as enum ('income', 'expense', 'transfer');
exception when duplicate_object then null;
end $$;
do $$
begin
  create type public.finance_category_kind as enum ('income', 'expense');
exception when duplicate_object then null;
end $$;

create table if not exists public.finance_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  account_type text not null default 'cash' check (account_type in ('cash', 'bank', 'savings', 'other')),
  current_balance numeric(14, 2) not null default 0 check (current_balance >= 0),
  notes text,
  status public.entity_status not null default 'active',
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, name)
);

create index if not exists finance_accounts_workspace_idx
  on public.finance_accounts (workspace_id, status, name);

create table if not exists public.finance_categories (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  kind public.finance_category_kind not null,
  status public.entity_status not null default 'active',
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (workspace_id, kind, name)
);

create index if not exists finance_categories_workspace_idx
  on public.finance_categories (workspace_id, kind, status);

create table if not exists public.finance_goals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  target_amount numeric(14, 2) not null check (target_amount > 0),
  current_amount numeric(14, 2) not null default 0 check (current_amount >= 0),
  target_date date,
  notes text,
  status public.entity_status not null default 'active',
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (current_amount <= target_amount)
);

create table if not exists public.finance_obligations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  original_amount numeric(14, 2) not null check (original_amount > 0),
  paid_amount numeric(14, 2) not null default 0 check (paid_amount >= 0),
  due_date date,
  frequency text check (frequency in ('once', 'weekly', 'monthly', 'yearly')),
  notes text,
  status public.entity_status not null default 'active',
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (paid_amount <= original_amount)
);

create table if not exists public.finance_budgets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  category_id uuid not null references public.finance_categories(id) on delete cascade,
  period_month date not null,
  limit_amount numeric(14, 2) not null check (limit_amount > 0),
  notes text,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, category_id, period_month)
);

create table if not exists public.finance_movements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  account_id uuid not null references public.finance_accounts(id) on delete restrict,
  related_account_id uuid references public.finance_accounts(id) on delete restrict,
  goal_id uuid references public.finance_goals(id) on delete set null,
  obligation_id uuid references public.finance_obligations(id) on delete set null,
  category_id uuid references public.finance_categories(id) on delete set null,
  kind public.finance_movement_kind not null,
  amount numeric(14, 2) not null check (amount > 0),
  reason text not null,
  occurred_at timestamptz not null default now(),
  source_cash_movement_id uuid references public.cash_movements(id) on delete set null,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists finance_movements_workspace_idx
  on public.finance_movements (workspace_id, occurred_at desc);
create index if not exists finance_movements_account_idx
  on public.finance_movements (account_id, occurred_at desc);

alter table public.finance_accounts enable row level security;
alter table public.finance_categories enable row level security;
alter table public.finance_movements enable row level security;
alter table public.finance_budgets enable row level security;
alter table public.finance_goals enable row level security;
alter table public.finance_obligations enable row level security;

drop policy if exists finance_accounts_select on public.finance_accounts;
create policy finance_accounts_select on public.finance_accounts
  for select using (public.has_workspace_access(workspace_id));
drop policy if exists finance_categories_select on public.finance_categories;
create policy finance_categories_select on public.finance_categories
  for select using (public.has_workspace_access(workspace_id));
drop policy if exists finance_movements_select on public.finance_movements;
create policy finance_movements_select on public.finance_movements
  for select using (public.has_workspace_access(workspace_id));
drop policy if exists finance_budgets_select on public.finance_budgets;
create policy finance_budgets_select on public.finance_budgets
  for select using (public.has_workspace_access(workspace_id));
drop policy if exists finance_goals_select on public.finance_goals;
create policy finance_goals_select on public.finance_goals
  for select using (public.has_workspace_access(workspace_id));
drop policy if exists finance_obligations_select on public.finance_obligations;
create policy finance_obligations_select on public.finance_obligations
  for select using (public.has_workspace_access(workspace_id));

grant select on public.finance_accounts to authenticated;
grant select on public.finance_categories to authenticated;
grant select on public.finance_movements to authenticated;
grant select on public.finance_budgets to authenticated;
grant select on public.finance_goals to authenticated;
grant select on public.finance_obligations to authenticated;

-- Escritura: administradores y colaboradores familiares; propietario personal.
create or replace function public.has_finance_write_access(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.has_workspace_role(
    p_workspace_id,
    array['family_admin', 'family_collaborator', 'personal_owner']::public.workspace_role[]
  );
$$;

create or replace function public.assert_finance_workspace(p_workspace_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if p_workspace_id is null or not exists (
    select 1 from public.workspaces
    where id = p_workspace_id
      and type in ('family', 'personal')
      and status = 'active'
  ) then
    raise exception 'El espacio financiero no existe o no es familiar/personal.';
  end if;
end;
$$;

create or replace function public.save_finance_account(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_account_id uuid := nullif(p_payload ->> 'id', '')::uuid;
  v_name text := btrim(coalesce(p_payload ->> 'name', ''));
  v_opening numeric := nullif(p_payload ->> 'opening_balance', '')::numeric;
  v_row public.finance_accounts%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  perform public.assert_finance_workspace(v_workspace_id);
  if not public.has_finance_write_access(v_workspace_id) then
    raise exception 'No tienes permisos para gestionar cuentas.';
  end if;
  if v_name = '' then
    raise exception 'Introduce el nombre de la cuenta.';
  end if;
  if coalesce(v_opening, 0) < 0 then
    raise exception 'El saldo inicial no puede ser negativo.';
  end if;

  if v_account_id is not null then
    update public.finance_accounts
    set
      name = v_name,
      account_type = coalesce(p_payload ->> 'account_type', account_type),
      notes = coalesce(nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''), notes),
      status = coalesce((p_payload ->> 'status')::public.entity_status, status),
      updated_at = now()
    where workspace_id = v_workspace_id and id = v_account_id
    returning * into v_row;
    if v_row.id is null then
      raise exception 'La cuenta no existe.';
    end if;
  else
    insert into public.finance_accounts (
      workspace_id, name, account_type, notes, created_by
    )
    values (
      v_workspace_id, v_name,
      coalesce(p_payload ->> 'account_type', 'cash'),
      nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''),
      auth.uid()
    )
    returning * into v_row;

    if coalesce(v_opening, 0) > 0 then
      update public.finance_accounts
      set current_balance = v_opening
      where id = v_row.id;
      v_row.current_balance := v_opening;
      insert into public.finance_movements (
        workspace_id, account_id, kind, amount, reason, created_by
      )
      values (
        v_workspace_id, v_row.id, 'income', v_opening, 'Saldo inicial', auth.uid()
      );
    end if;
  end if;

  return jsonb_build_object('account_id', v_row.id, 'current_balance', v_row.current_balance);
end;
$$;

create or replace function public.save_finance_category(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_category_id uuid := nullif(p_payload ->> 'id', '')::uuid;
  v_name text := btrim(coalesce(p_payload ->> 'name', ''));
  v_kind public.finance_category_kind := (p_payload ->> 'kind')::public.finance_category_kind;
  v_row public.finance_categories%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  perform public.assert_finance_workspace(v_workspace_id);
  if not public.has_finance_write_access(v_workspace_id) then
    raise exception 'No tienes permisos para gestionar categorías.';
  end if;
  if v_name = '' or v_kind is null then
    raise exception 'Introduce el nombre y el tipo de la categoría.';
  end if;

  if v_category_id is not null then
    update public.finance_categories
    set
      name = v_name,
      status = coalesce((p_payload ->> 'status')::public.entity_status, status)
    where workspace_id = v_workspace_id and id = v_category_id
    returning * into v_row;
    if v_row.id is null then
      raise exception 'La categoría no existe.';
    end if;
  else
    insert into public.finance_categories (workspace_id, name, kind, created_by)
    values (v_workspace_id, v_name, v_kind, auth.uid())
    on conflict (workspace_id, kind, name) do update
      set status = 'active'
    returning * into v_row;
  end if;

  return jsonb_build_object('category_id', v_row.id);
end;
$$;

-- Ingreso, gasto o transferencia entre cuentas del mismo espacio.
create or replace function public.register_finance_movement(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_kind public.finance_movement_kind := (p_payload ->> 'kind')::public.finance_movement_kind;
  v_account_id uuid := (p_payload ->> 'account_id')::uuid;
  v_related_id uuid := nullif(p_payload ->> 'related_account_id', '')::uuid;
  v_amount numeric := (p_payload ->> 'amount')::numeric;
  v_reason text := btrim(coalesce(p_payload ->> 'reason', ''));
  v_account public.finance_accounts%rowtype;
  v_related public.finance_accounts%rowtype;
  v_movement_id uuid := gen_random_uuid();
  v_operation_id uuid;
  v_existing jsonb;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  perform public.assert_finance_workspace(v_workspace_id);
  if not public.has_finance_write_access(v_workspace_id) then
    raise exception 'No tienes permisos para registrar movimientos.';
  end if;

  select operation_id, existing_response
  into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'register_finance_movement',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );
  if v_existing is not null then
    return v_existing;
  end if;

  if v_kind is null then
    raise exception 'Indica el tipo de movimiento.';
  end if;
  if coalesce(v_amount, 0) <= 0 then
    raise exception 'El monto debe ser mayor que cero.';
  end if;
  if v_reason = '' then
    raise exception 'Introduce el motivo del movimiento.';
  end if;

  select * into v_account
  from public.finance_accounts
  where workspace_id = v_workspace_id and id = v_account_id and status = 'active'
  for update;
  if v_account.id is null then
    raise exception 'La cuenta seleccionada no existe o está inactiva.';
  end if;

  if v_kind = 'income' then
    update public.finance_accounts
    set current_balance = current_balance + v_amount, updated_at = now()
    where id = v_account.id;
  elsif v_kind = 'expense' then
    if v_account.current_balance < v_amount then
      raise exception 'La cuenta «%» no tiene fondos suficientes (saldo $%).', v_account.name, v_account.current_balance;
    end if;
    update public.finance_accounts
    set current_balance = current_balance - v_amount, updated_at = now()
    where id = v_account.id;
  else
    if v_related_id is null or v_related_id = v_account.id then
      raise exception 'Selecciona una cuenta de destino distinta para la transferencia.';
    end if;
    select * into v_related
    from public.finance_accounts
    where workspace_id = v_workspace_id and id = v_related_id and status = 'active'
    for update;
    if v_related.id is null then
      raise exception 'La cuenta de destino no existe o está inactiva.';
    end if;
    if v_account.current_balance < v_amount then
      raise exception 'La cuenta «%» no tiene fondos suficientes (saldo $%).', v_account.name, v_account.current_balance;
    end if;
    update public.finance_accounts
    set current_balance = current_balance - v_amount, updated_at = now()
    where id = v_account.id;
    update public.finance_accounts
    set current_balance = current_balance + v_amount, updated_at = now()
    where id = v_related.id;
  end if;

  insert into public.finance_movements (
    id, workspace_id, account_id, related_account_id, category_id, kind,
    amount, reason, created_by
  )
  values (
    v_movement_id, v_workspace_id, v_account.id,
    case when v_kind = 'transfer' then v_related.id else null end,
    nullif(p_payload ->> 'category_id', '')::uuid,
    v_kind, v_amount, v_reason, auth.uid()
  );

  update public.inventory_operations
  set response = jsonb_build_object('movement_id', v_movement_id, 'kind', v_kind, 'amount', v_amount)
  where id = v_operation_id;

  return jsonb_build_object('movement_id', v_movement_id, 'kind', v_kind, 'amount', v_amount);
end;
$$;

create or replace function public.save_finance_budget(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_category_id uuid := (p_payload ->> 'category_id')::uuid;
  v_month date := coalesce(
    nullif(p_payload ->> 'period_month', '')::date,
    date_trunc('month', current_date)::date
  );
  v_limit numeric := (p_payload ->> 'limit_amount')::numeric;
  v_budget_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  perform public.assert_finance_workspace(v_workspace_id);
  if not public.has_finance_write_access(v_workspace_id) then
    raise exception 'No tienes permisos para gestionar presupuestos.';
  end if;
  if v_category_id is null or coalesce(v_limit, 0) <= 0 then
    raise exception 'Indica la categoría y un límite mayor que cero.';
  end if;
  if not exists (
    select 1 from public.finance_categories
    where workspace_id = v_workspace_id and id = v_category_id and kind = 'expense'
  ) then
    raise exception 'El presupuesto solo aplica a categorías de gasto.';
  end if;

  v_month := date_trunc('month', v_month)::date;

  insert into public.finance_budgets (
    workspace_id, category_id, period_month, limit_amount, notes, created_by
  )
  values (
    v_workspace_id, v_category_id, v_month, v_limit,
    nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''), auth.uid()
  )
  on conflict (workspace_id, category_id, period_month) do update
    set limit_amount = excluded.limit_amount,
        notes = coalesce(excluded.notes, finance_budgets.notes),
        updated_at = now()
  returning id into v_budget_id;

  return jsonb_build_object('budget_id', v_budget_id, 'period_month', v_month);
end;
$$;

create or replace function public.save_finance_goal(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_goal_id uuid := nullif(p_payload ->> 'id', '')::uuid;
  v_name text := btrim(coalesce(p_payload ->> 'name', ''));
  v_target numeric := (p_payload ->> 'target_amount')::numeric;
  v_row public.finance_goals%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  perform public.assert_finance_workspace(v_workspace_id);
  if not public.has_finance_write_access(v_workspace_id) then
    raise exception 'No tienes permisos para gestionar metas.';
  end if;

  if v_goal_id is not null then
    update public.finance_goals
    set
      name = coalesce(nullif(v_name, ''), name),
      target_amount = greatest(coalesce(v_target, target_amount), current_amount),
      target_date = coalesce(nullif(p_payload ->> 'target_date', '')::date, target_date),
      notes = coalesce(nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''), notes),
      status = coalesce((p_payload ->> 'status')::public.entity_status, status),
      updated_at = now()
    where workspace_id = v_workspace_id and id = v_goal_id
    returning * into v_row;
    if v_row.id is null then
      raise exception 'La meta no existe.';
    end if;
  else
    if v_name = '' or coalesce(v_target, 0) <= 0 then
      raise exception 'Introduce el nombre y el monto objetivo de la meta.';
    end if;
    insert into public.finance_goals (
      workspace_id, name, target_amount, target_date, notes, created_by
    )
    values (
      v_workspace_id, v_name, v_target,
      nullif(p_payload ->> 'target_date', '')::date,
      nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''),
      auth.uid()
    )
    returning * into v_row;
  end if;

  return jsonb_build_object('goal_id', v_row.id, 'current_amount', v_row.current_amount, 'target_amount', v_row.target_amount);
end;
$$;

-- Aporta dinero desde una cuenta hacia una meta (se registra como
-- transferencia interna con goal_id y sube current_amount).
create or replace function public.contribute_finance_goal(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_goal_id uuid := (p_payload ->> 'goal_id')::uuid;
  v_account_id uuid := (p_payload ->> 'account_id')::uuid;
  v_amount numeric := (p_payload ->> 'amount')::numeric;
  v_goal public.finance_goals%rowtype;
  v_account public.finance_accounts%rowtype;
  v_movement_id uuid := gen_random_uuid();
  v_operation_id uuid;
  v_existing jsonb;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  perform public.assert_finance_workspace(v_workspace_id);
  if not public.has_finance_write_access(v_workspace_id) then
    raise exception 'No tienes permisos para aportar a metas.';
  end if;

  select operation_id, existing_response
  into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'contribute_finance_goal',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_goal
  from public.finance_goals
  where workspace_id = v_workspace_id and id = v_goal_id and status = 'active'
  for update;
  if v_goal.id is null then
    raise exception 'La meta no existe o está cerrada.';
  end if;

  select * into v_account
  from public.finance_accounts
  where workspace_id = v_workspace_id and id = v_account_id and status = 'active'
  for update;
  if v_account.id is null then
    raise exception 'La cuenta seleccionada no existe o está inactiva.';
  end if;

  if coalesce(v_amount, 0) <= 0 or v_amount > v_goal.target_amount - v_goal.current_amount then
    raise exception 'La aportación debe ser mayor que cero y no exceder lo pendiente de la meta ($%).',
      v_goal.target_amount - v_goal.current_amount;
  end if;
  if v_account.current_balance < v_amount then
    raise exception 'La cuenta «%» no tiene fondos suficientes (saldo $%).', v_account.name, v_account.current_balance;
  end if;

  update public.finance_accounts
  set current_balance = current_balance - v_amount, updated_at = now()
  where id = v_account.id;

  update public.finance_goals
  set current_amount = current_amount + v_amount, updated_at = now()
  where id = v_goal.id;

  insert into public.finance_movements (
    id, workspace_id, account_id, goal_id, kind, amount, reason, created_by
  )
  values (
    v_movement_id, v_workspace_id, v_account.id, v_goal.id, 'transfer', v_amount,
    coalesce(nullif(btrim(p_payload ->> 'reason'), ''), 'Aportación a meta: ' || v_goal.name),
    auth.uid()
  );

  update public.inventory_operations
  set response = jsonb_build_object('movement_id', v_movement_id, 'goal_id', v_goal.id, 'amount', v_amount)
  where id = v_operation_id;

  return jsonb_build_object('movement_id', v_movement_id, 'goal_id', v_goal.id, 'amount', v_amount);
end;
$$;

create or replace function public.save_finance_obligation(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_obligation_id uuid := nullif(p_payload ->> 'id', '')::uuid;
  v_name text := btrim(coalesce(p_payload ->> 'name', ''));
  v_amount numeric := (p_payload ->> 'original_amount')::numeric;
  v_row public.finance_obligations%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  perform public.assert_finance_workspace(v_workspace_id);
  if not public.has_finance_write_access(v_workspace_id) then
    raise exception 'No tienes permisos para gestionar obligaciones.';
  end if;

  if v_obligation_id is not null then
    update public.finance_obligations
    set
      name = coalesce(nullif(v_name, ''), name),
      due_date = coalesce(nullif(p_payload ->> 'due_date', '')::date, due_date),
      frequency = coalesce(nullif(p_payload ->> 'frequency', ''), frequency),
      notes = coalesce(nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''), notes),
      status = coalesce((p_payload ->> 'status')::public.entity_status, status),
      updated_at = now()
    where workspace_id = v_workspace_id and id = v_obligation_id
    returning * into v_row;
    if v_row.id is null then
      raise exception 'La obligación no existe.';
    end if;
  else
    if v_name = '' or coalesce(v_amount, 0) <= 0 then
      raise exception 'Introduce el nombre y el monto de la obligación.';
    end if;
    insert into public.finance_obligations (
      workspace_id, name, original_amount, due_date, frequency, notes, created_by
    )
    values (
      v_workspace_id, v_name, v_amount,
      nullif(p_payload ->> 'due_date', '')::date,
      nullif(p_payload ->> 'frequency', ''),
      nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''),
      auth.uid()
    )
    returning * into v_row;
  end if;

  return jsonb_build_object('obligation_id', v_row.id);
end;
$$;

-- Abono a una obligación: sale de una cuenta como gasto enlazado.
create or replace function public.pay_finance_obligation(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_obligation_id uuid := (p_payload ->> 'obligation_id')::uuid;
  v_account_id uuid := (p_payload ->> 'account_id')::uuid;
  v_amount numeric := (p_payload ->> 'amount')::numeric;
  v_obligation public.finance_obligations%rowtype;
  v_account public.finance_accounts%rowtype;
  v_movement_id uuid := gen_random_uuid();
  v_operation_id uuid;
  v_existing jsonb;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  perform public.assert_finance_workspace(v_workspace_id);
  if not public.has_finance_write_access(v_workspace_id) then
    raise exception 'No tienes permisos para pagar obligaciones.';
  end if;

  select operation_id, existing_response
  into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'pay_finance_obligation',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_obligation
  from public.finance_obligations
  where workspace_id = v_workspace_id and id = v_obligation_id and status = 'active'
  for update;
  if v_obligation.id is null then
    raise exception 'La obligación no existe o ya está saldada.';
  end if;

  select * into v_account
  from public.finance_accounts
  where workspace_id = v_workspace_id and id = v_account_id and status = 'active'
  for update;
  if v_account.id is null then
    raise exception 'La cuenta seleccionada no existe o está inactiva.';
  end if;

  if coalesce(v_amount, 0) <= 0 or v_amount > v_obligation.original_amount - v_obligation.paid_amount then
    raise exception 'El abono debe ser mayor que cero y no exceder el saldo pendiente ($%).',
      v_obligation.original_amount - v_obligation.paid_amount;
  end if;
  if v_account.current_balance < v_amount then
    raise exception 'La cuenta «%» no tiene fondos suficientes (saldo $%).', v_account.name, v_account.current_balance;
  end if;

  update public.finance_accounts
  set current_balance = current_balance - v_amount, updated_at = now()
  where id = v_account.id;

  update public.finance_obligations
  set
    paid_amount = paid_amount + v_amount,
    status = case when paid_amount + v_amount >= original_amount then 'inactive' else 'active' end::public.entity_status,
    updated_at = now()
  where id = v_obligation.id;

  insert into public.finance_movements (
    id, workspace_id, account_id, obligation_id, category_id, kind, amount, reason, created_by
  )
  values (
    v_movement_id, v_workspace_id, v_account.id, v_obligation.id,
    nullif(p_payload ->> 'category_id', '')::uuid, 'expense', v_amount,
    coalesce(nullif(btrim(p_payload ->> 'reason'), ''), 'Abono a: ' || v_obligation.name),
    auth.uid()
  );

  update public.inventory_operations
  set response = jsonb_build_object('movement_id', v_movement_id, 'obligation_id', v_obligation.id, 'amount', v_amount)
  where id = v_operation_id;

  return jsonb_build_object('movement_id', v_movement_id, 'obligation_id', v_obligation.id, 'amount', v_amount);
end;
$$;

-- Resumen financiero del espacio para un período.
create or replace function public.get_finance_summary(
  p_workspace_id uuid,
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_from timestamptz := coalesce(p_from, date_trunc('month', now()));
  v_to timestamptz := coalesce(p_to, now());
  v_accounts jsonb;
  v_income jsonb;
  v_expense jsonb;
  v_budgets jsonb;
  v_goals jsonb;
  v_obligations jsonb;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  perform public.assert_finance_workspace(p_workspace_id);
  if not public.has_workspace_access(p_workspace_id) then
    raise exception 'No tienes acceso a este espacio.';
  end if;

  select coalesce(jsonb_agg(row_to_json(bucket) order by bucket.name), '[]'::jsonb)
  into v_accounts
  from (
    select id, name, account_type, current_balance, status
    from public.finance_accounts
    where workspace_id = p_workspace_id
  ) bucket;

  select coalesce(jsonb_object_agg(bucket.name, bucket.total), '{}'::jsonb)
  into v_income
  from (
    select coalesce(c.name, 'Sin categoría') as name, round(sum(m.amount), 2) as total
    from public.finance_movements m
    left join public.finance_categories c on c.id = m.category_id
    where m.workspace_id = p_workspace_id
      and m.kind = 'income'
      and m.occurred_at >= v_from and m.occurred_at < v_to
    group by c.name
  ) bucket;

  select coalesce(jsonb_object_agg(bucket.name, bucket.total), '{}'::jsonb)
  into v_expense
  from (
    select coalesce(c.name, 'Sin categoría') as name, round(sum(m.amount), 2) as total
    from public.finance_movements m
    left join public.finance_categories c on c.id = m.category_id
    where m.workspace_id = p_workspace_id
      and m.kind = 'expense'
      and m.occurred_at >= v_from and m.occurred_at < v_to
    group by c.name
  ) bucket;

  select coalesce(jsonb_agg(row_to_json(bucket) order by bucket.category_name), '[]'::jsonb)
  into v_budgets
  from (
    select
      c.name as category_name,
      b.limit_amount,
      coalesce(spent.total, 0) as spent_amount
    from public.finance_budgets b
    join public.finance_categories c on c.id = b.category_id
    left join (
      select category_id, round(sum(amount), 2) as total
      from public.finance_movements
      where workspace_id = p_workspace_id
        and kind = 'expense'
        and occurred_at >= v_from and occurred_at < v_to
      group by category_id
    ) spent on spent.category_id = b.category_id
    where b.workspace_id = p_workspace_id
      and b.period_month = date_trunc('month', v_from)::date
  ) bucket;

  select coalesce(jsonb_agg(row_to_json(bucket) order by bucket.name), '[]'::jsonb)
  into v_goals
  from (
    select id, name, target_amount, current_amount, target_date, status
    from public.finance_goals
    where workspace_id = p_workspace_id
  ) bucket;

  select coalesce(jsonb_agg(row_to_json(bucket) order by bucket.due_date nulls last), '[]'::jsonb)
  into v_obligations
  from (
    select id, name, original_amount, paid_amount, due_date, frequency, status
    from public.finance_obligations
    where workspace_id = p_workspace_id and status = 'active'
  ) bucket;

  return jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'accounts', v_accounts,
    'income_by_category', v_income,
    'expense_by_category', v_expense,
    'budgets', v_budgets,
    'goals', v_goals,
    'obligations', v_obligations
  );
end;
$$;

revoke all on function public.has_finance_write_access(uuid) from public;
revoke all on function public.assert_finance_workspace(uuid) from public;
revoke all on function public.save_finance_account(jsonb) from public;
revoke all on function public.save_finance_category(jsonb) from public;
revoke all on function public.register_finance_movement(jsonb) from public;
revoke all on function public.save_finance_budget(jsonb) from public;
revoke all on function public.save_finance_goal(jsonb) from public;
revoke all on function public.contribute_finance_goal(jsonb) from public;
revoke all on function public.save_finance_obligation(jsonb) from public;
revoke all on function public.pay_finance_obligation(jsonb) from public;
revoke all on function public.get_finance_summary(uuid, timestamptz, timestamptz) from public;
grant execute on function public.save_finance_account(jsonb) to authenticated;
grant execute on function public.save_finance_category(jsonb) to authenticated;
grant execute on function public.register_finance_movement(jsonb) to authenticated;
grant execute on function public.save_finance_budget(jsonb) to authenticated;
grant execute on function public.save_finance_goal(jsonb) to authenticated;
grant execute on function public.contribute_finance_goal(jsonb) to authenticated;
grant execute on function public.save_finance_obligation(jsonb) to authenticated;
grant execute on function public.pay_finance_obligation(jsonb) to authenticated;
grant execute on function public.get_finance_summary(uuid, timestamptz, timestamptz) to authenticated;

comment on table public.finance_accounts is 'Cuentas monetarias de los espacios Familia y Personal.';
comment on table public.finance_movements is 'Ingresos, gastos y transferencias entre cuentas del espacio; enlazan metas y obligaciones.';
comment on function public.register_finance_movement(jsonb) is 'Movimiento financiero idempotente; ajusta los saldos de las cuentas afectadas.';
