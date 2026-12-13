begin;

-- Shared physical cash for the store. Virtual registers (sales_drawer
-- accounts) no longer hold independent money: every monetary movement lands
-- on the single shared account and keeps its register/shift attribution.

alter table public.cash_accounts
  add column is_shared_cash boolean not null default false;

create unique index cash_accounts_one_shared_per_workspace
  on public.cash_accounts (workspace_id) where is_shared_cash;

create table public.cash_days (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  opening_expected numeric(14, 2) not null,
  opening_counted numeric(14, 2) not null check (opening_counted >= 0),
  opening_difference numeric(14, 2) not null default 0,
  opening_details jsonb not null default '{}'::jsonb,
  closing_expected numeric(14, 2),
  closing_counted numeric(14, 2) check (closing_counted >= 0),
  closing_difference numeric(14, 2),
  status public.cash_session_status not null default 'open',
  is_quick boolean not null default false,
  opened_by uuid not null references auth.users(id),
  opened_at timestamptz not null default now(),
  closed_by uuid references auth.users(id),
  closed_at timestamptz,
  notes text,
  operation_id uuid references public.inventory_operations(id) on delete set null,
  unique (workspace_id, id)
);

create unique index cash_days_one_open_per_workspace
  on public.cash_days (workspace_id) where status = 'open';

create index cash_days_workspace_idx
  on public.cash_days (workspace_id, status, opened_at desc);

alter table public.cash_sessions
  add column cash_day_id uuid,
  add foreign key (workspace_id, cash_day_id)
    references public.cash_days(workspace_id, id);

create index cash_sessions_day_idx
  on public.cash_sessions (workspace_id, cash_day_id, status);

alter table public.cash_movements
  add column cash_day_id uuid,
  add column register_account_id uuid,
  add column outflow_kind text check (
    outflow_kind in ('business_expense', 'family_expense', 'personal_expense', 'other_withdrawal')
  ),
  add foreign key (workspace_id, cash_day_id)
    references public.cash_days(workspace_id, id),
  add foreign key (workspace_id, register_account_id)
    references public.cash_accounts(workspace_id, id);

create index cash_movements_day_idx
  on public.cash_movements (workspace_id, cash_day_id, created_at desc);

-- Bootstrap one shared account per store workspace.
insert into public.cash_accounts (
  workspace_id,
  name,
  account_type,
  current_balance,
  allow_negative,
  is_shared_cash,
  created_by
)
select
  w.id,
  case
    when exists (
      select 1 from public.cash_accounts existing
      where existing.workspace_id = w.id and lower(existing.name) = 'efectivo general'
    ) then 'Efectivo general (compartido)'
    else 'Efectivo general'
  end,
  'other',
  0,
  false,
  true,
  w.owner_user_id
from public.workspaces w
where w.type = 'store'
  and w.owner_user_id is not null
  and not exists (
    select 1 from public.cash_accounts shared
    where shared.workspace_id = w.id and shared.is_shared_cash
  );

create or replace function public.ensure_shared_cash_account(p_workspace_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_account_id uuid;
begin
  select id into v_account_id
  from public.cash_accounts
  where workspace_id = p_workspace_id
    and is_shared_cash
  limit 1;

  if v_account_id is null then
    insert into public.cash_accounts (
      workspace_id,
      name,
      account_type,
      current_balance,
      allow_negative,
      is_shared_cash,
      created_by
    )
    values (
      p_workspace_id,
      'Efectivo general',
      'other',
      0,
      false,
      true,
      auth.uid()
    )
    returning id into v_account_id;
  end if;

  return v_account_id;
end;
$$;

-- Redirect register postings to the shared account and stamp the cash day.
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
  v_session public.cash_sessions%rowtype;
  v_next_balance numeric;
  v_movement_id uuid;
  v_register_id uuid;
  v_day_id uuid;
begin
  select * into v_account
  from public.cash_accounts
  where workspace_id = p_workspace_id
    and id = p_cash_account_id
  for update;

  if v_account.id is null then
    raise exception 'La cuenta de efectivo no existe en este espacio.';
  end if;

  if p_cash_session_id is not null then
    select * into v_session
    from public.cash_sessions
    where workspace_id = p_workspace_id
      and id = p_cash_session_id;
    if v_session.id is null then
      raise exception 'La sesión no existe en este espacio.';
    end if;
    if v_session.cash_account_id <> p_cash_account_id and not v_account.is_shared_cash then
      raise exception 'La sesión no pertenece a la cuenta seleccionada.';
    end if;
    v_day_id := v_session.cash_day_id;
  end if;

  -- Virtual registers share the physical cash: post to the shared account and
  -- keep the register reference for attribution.
  if v_account.account_type = 'sales_drawer' and not v_account.is_shared_cash then
    v_register_id := v_account.id;
    select * into v_account
    from public.cash_accounts
    where workspace_id = p_workspace_id
      and is_shared_cash
    for update;
    if v_account.id is null then
      raise exception 'No existe la cuenta de efectivo compartido de la tienda.';
    end if;
  end if;

  if v_day_id is null then
    select id into v_day_id
    from public.cash_days
    where workspace_id = p_workspace_id
      and status = 'open'
    order by opened_at desc
    limit 1;
  end if;

  v_next_balance := v_account.current_balance + p_amount;

  if v_next_balance < 0 and not v_account.allow_negative then
    raise exception 'La operación dejaría un saldo negativo en %.', v_account.name;
  end if;

  insert into public.cash_movements (
    workspace_id,
    cash_account_id,
    cash_session_id,
    cash_day_id,
    register_account_id,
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
    v_account.id,
    p_cash_session_id,
    v_day_id,
    v_register_id,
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

-- Physical totals: shared (available) + every fund (reserved).
create or replace function public.store_cash_physical_total(p_workspace_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(current_balance), 0)
  from public.cash_accounts
  where workspace_id = p_workspace_id
    and (is_shared_cash or account_type <> 'sales_drawer')
    and status = 'active';
$$;

create or replace function public.get_cash_day_state(p_workspace_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_day public.cash_days%rowtype;
  v_last_closed public.cash_days%rowtype;
  v_shared public.cash_accounts%rowtype;
  v_reserved numeric;
  v_post_close numeric;
begin
  select * into v_shared
  from public.cash_accounts
  where workspace_id = p_workspace_id
    and is_shared_cash
  limit 1;

  select coalesce(sum(current_balance), 0) into v_reserved
  from public.cash_accounts
  where workspace_id = p_workspace_id
    and not is_shared_cash
    and account_type <> 'sales_drawer'
    and status = 'active';

  select * into v_day
  from public.cash_days
  where workspace_id = p_workspace_id
    and status = 'open'
  order by opened_at desc
  limit 1;

  select * into v_last_closed
  from public.cash_days
  where workspace_id = p_workspace_id
    and status = 'closed'
  order by closed_at desc
  limit 1;

  v_post_close := null;
  if v_last_closed.id is not null then
    select coalesce(sum(cm.amount), 0) into v_post_close
    from public.cash_movements cm
    join public.cash_accounts ca
      on ca.workspace_id = cm.workspace_id
     and ca.id = cm.cash_account_id
    where cm.workspace_id = p_workspace_id
      and cm.created_at > v_last_closed.closed_at
      and (ca.is_shared_cash or ca.account_type <> 'sales_drawer');
  end if;

  return jsonb_build_object(
    'shared_account_id', v_shared.id,
    'available', coalesce(v_shared.current_balance, 0),
    'reserved', v_reserved,
    'physical', coalesce(v_shared.current_balance, 0) + v_reserved,
    'day', case when v_day.id is null then null else jsonb_build_object(
      'id', v_day.id,
      'opened_at', v_day.opened_at,
      'opening_expected', v_day.opening_expected,
      'opening_counted', v_day.opening_counted,
      'opening_difference', v_day.opening_difference,
      'is_quick', v_day.is_quick
    ) end,
    'last_closed_day', case when v_last_closed.id is null then null else jsonb_build_object(
      'id', v_last_closed.id,
      'closed_at', v_last_closed.closed_at,
      'closing_expected', v_last_closed.closing_expected,
      'closing_counted', v_last_closed.closing_counted,
      'closing_difference', v_last_closed.closing_difference
    ) end,
    'post_close_movements', v_post_close,
    'expected_physical', case
      when v_last_closed.id is null
        then coalesce(v_shared.current_balance, 0) + v_reserved
      else coalesce(v_last_closed.closing_counted, 0) + coalesce(v_post_close, 0)
    end
  );
end;
$$;

-- Opening of the commercial day: one physical count for the whole store.
create or replace function public.open_cash_day(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_counted numeric := (p_payload ->> 'counted_amount')::numeric;
  v_is_quick boolean := coalesce((p_payload ->> 'is_quick')::boolean, false);
  v_shared public.cash_accounts%rowtype;
  v_reserved numeric;
  v_last_closed public.cash_days%rowtype;
  v_post_close numeric;
  v_expected numeric;
  v_difference numeric;
  v_day_id uuid;
  v_entry jsonb;
  v_entry_amount numeric;
  v_entry_source uuid;
  v_entry_included boolean;
  v_allocation jsonb;
  v_allocation_amount numeric;
  v_allocation_destination uuid;
  v_allocation_source text;
  v_operation_id uuid;
  v_existing jsonb;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

  if not public.has_store_sales_access(v_workspace_id) then
    raise exception 'No tienes permisos para abrir la jornada.';
  end if;

  if v_counted is null or v_counted < 0 then
    raise exception 'Introduce el efectivo físico contado.';
  end if;

  if exists (
    select 1 from public.cash_days
    where workspace_id = v_workspace_id and status = 'open'
  ) then
    raise exception 'Ya existe una jornada abierta en esta tienda.';
  end if;

  perform public.ensure_shared_cash_account(v_workspace_id);

  select * into v_shared
  from public.cash_accounts
  where workspace_id = v_workspace_id
    and is_shared_cash
  for update;

  select coalesce(sum(current_balance), 0) into v_reserved
  from public.cash_accounts
  where workspace_id = v_workspace_id
    and not is_shared_cash
    and account_type <> 'sales_drawer'
    and status = 'active';

  select * into v_last_closed
  from public.cash_days
  where workspace_id = v_workspace_id
    and status = 'closed'
  order by closed_at desc
  limit 1;

  if v_last_closed.id is not null then
    select coalesce(sum(cm.amount), 0) into v_post_close
    from public.cash_movements cm
    join public.cash_accounts ca
      on ca.workspace_id = cm.workspace_id
     and ca.id = cm.cash_account_id
    where cm.workspace_id = v_workspace_id
      and cm.created_at > v_last_closed.closed_at
      and (ca.is_shared_cash or ca.account_type <> 'sales_drawer');
    v_expected := round(v_last_closed.closing_counted + coalesce(v_post_close, 0), 2);
  else
    v_expected := round(v_shared.current_balance + v_reserved, 2);
  end if;

  v_difference := round(v_counted - v_expected, 2);

  select operation_id, existing_response into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'open_cash_day',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );

  if v_existing is not null then
    return v_existing;
  end if;

  insert into public.cash_days (
    workspace_id,
    opening_expected,
    opening_counted,
    opening_difference,
    opening_details,
    is_quick,
    opened_by,
    notes,
    operation_id
  )
  values (
    v_workspace_id,
    v_expected,
    v_counted,
    v_difference,
    jsonb_build_object(
      'cash_entries', coalesce(p_payload -> 'cash_entries', '[]'::jsonb),
      'fund_allocations', coalesce(p_payload -> 'fund_allocations', '[]'::jsonb)
    ),
    v_is_quick,
    auth.uid(),
    nullif(btrim(p_payload ->> 'notes'), ''),
    v_operation_id
  )
  returning id into v_day_id;

  -- Reconcile reality: the physical count is the truth for the day.
  if v_difference <> 0 then
    perform public.add_cash_movement(
      v_workspace_id,
      v_shared.id,
      null,
      'adjustment',
      v_difference,
      'Diferencia al abrir la jornada'
    );
  end if;

  -- Additional money entries.
  if coalesce(jsonb_typeof(p_payload -> 'cash_entries'), '') = 'array' then
    for v_entry in select value from jsonb_array_elements(p_payload -> 'cash_entries')
    loop
      v_entry_amount := round((v_entry ->> 'amount')::numeric, 2);
      if v_entry_amount is null or v_entry_amount <= 0 then
        raise exception 'Cada entrada adicional necesita un importe mayor que cero.';
      end if;
      v_entry_source := nullif(v_entry ->> 'source_account_id', '')::uuid;
      v_entry_included := coalesce((v_entry ->> 'included_in_count')::boolean, true);

      if v_entry_source = v_shared.id then
        raise exception 'La procedencia no puede ser el propio efectivo general.';
      end if;

      if v_entry_source is not null then
        if not public.has_store_cash_manage_access(v_workspace_id) then
          raise exception 'No tienes permisos para retirar dinero de otros fondos.';
        end if;
        if not exists (
          select 1 from public.cash_accounts
          where workspace_id = v_workspace_id
            and id = v_entry_source
        ) then
          raise exception 'La procedencia seleccionada no existe.';
        end if;
        -- Internal move: reserved money that becomes available.
        perform public.add_cash_movement(
          v_workspace_id,
          v_entry_source,
          null,
          'transfer_out',
          -v_entry_amount,
          coalesce(nullif(btrim(v_entry ->> 'description'), ''), 'Reserva retirada al abrir la jornada'),
          v_shared.id
        );
        perform public.add_cash_movement(
          v_workspace_id,
          v_shared.id,
          null,
          'transfer_in',
          v_entry_amount,
          coalesce(nullif(btrim(v_entry ->> 'description'), ''), 'Reserva retirada al abrir la jornada'),
          v_entry_source
        );
      elsif not v_entry_included then
        -- External money that was not inside the physical count.
        perform public.add_cash_movement(
          v_workspace_id,
          v_shared.id,
          null,
          'manual_in',
          v_entry_amount,
          coalesce(nullif(btrim(v_entry ->> 'description'), ''), 'Dinero adicional al abrir la jornada')
        );
      end if;
      -- External money already included in the count is covered by the
      -- reconciliation movement above; it stays documented in opening_details.
    end loop;
  end if;

  -- Reserve money in funds.
  if coalesce(jsonb_typeof(p_payload -> 'fund_allocations'), '') = 'array' then
    for v_allocation in select value from jsonb_array_elements(p_payload -> 'fund_allocations')
    loop
      v_allocation_amount := round((v_allocation ->> 'amount')::numeric, 2);
      v_allocation_destination := (v_allocation ->> 'destination_account_id')::uuid;
      v_allocation_source := coalesce(nullif(v_allocation ->> 'source', ''), 'cash');
      if v_allocation_amount is null or v_allocation_amount <= 0 then
        raise exception 'Cada reserva necesita un importe mayor que cero.';
      end if;
      if v_allocation_source not in ('cash', 'external') then
        raise exception 'Origen de reserva no válido.';
      end if;
      if not exists (
        select 1 from public.cash_accounts
        where workspace_id = v_workspace_id
          and id = v_allocation_destination
          and account_type <> 'sales_drawer'
          and not is_shared_cash
      ) then
        raise exception 'El fondo seleccionado no existe.';
      end if;

      if v_allocation_source = 'external' then
        perform public.add_cash_movement(
          v_workspace_id,
          v_shared.id,
          null,
          'manual_in',
          v_allocation_amount,
          coalesce(nullif(btrim(v_allocation ->> 'description'), ''), 'Dinero adicional reservado en fondo')
        );
      end if;
      perform public.add_cash_movement(
        v_workspace_id,
        v_shared.id,
        null,
        'transfer_out',
        -v_allocation_amount,
        coalesce(nullif(btrim(v_allocation ->> 'description'), ''), 'Reserva en fondo al abrir la jornada'),
        v_allocation_destination
      );
      perform public.add_cash_movement(
        v_workspace_id,
        v_allocation_destination,
        null,
        'transfer_in',
        v_allocation_amount,
        coalesce(nullif(btrim(v_allocation ->> 'description'), ''), 'Reserva en fondo al abrir la jornada'),
        v_shared.id
      );
    end loop;
  end if;

  update public.inventory_operations
  set response = jsonb_build_object(
    'cash_day_id', v_day_id,
    'expected_amount', v_expected,
    'counted_amount', v_counted,
    'difference_amount', v_difference
  )
  where id = v_operation_id;

  return jsonb_build_object(
    'cash_day_id', v_day_id,
    'expected_amount', v_expected,
    'counted_amount', v_counted,
    'difference_amount', v_difference
  );
end;
$$;

-- Opening a virtual shift: register selection + operator confirmation only.
create or replace function public.open_virtual_shift(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_account_id uuid := (p_payload ->> 'cash_account_id')::uuid;
  v_day_id uuid;
  v_session_id uuid;
  v_account public.cash_accounts%rowtype;
  v_operation_id uuid;
  v_existing jsonb;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

  if not public.has_store_sales_access(v_workspace_id) then
    raise exception 'No tienes permisos para abrir un turno.';
  end if;

  select id into v_day_id
  from public.cash_days
  where workspace_id = v_workspace_id
    and status = 'open'
  order by opened_at desc
  limit 1
  for update;

  if v_day_id is null then
    raise exception 'Abre primero la jornada comercial de la tienda.';
  end if;

  select * into v_account
  from public.cash_accounts
  where workspace_id = v_workspace_id
    and id = v_account_id
  for update;

  if v_account.id is null or v_account.account_type <> 'sales_drawer' or v_account.is_shared_cash then
    raise exception 'Selecciona una caja virtual válida.';
  end if;
  if v_account.status <> 'active' then
    raise exception 'Esta caja virtual está archivada.';
  end if;

  select operation_id, existing_response into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'open_virtual_shift',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );

  if v_existing is not null then
    return v_existing;
  end if;

  insert into public.cash_sessions (
    workspace_id,
    cash_account_id,
    cash_day_id,
    opening_amount,
    opened_by,
    controlled_by,
    control_claimed_at
  )
  values (
    v_workspace_id,
    v_account_id,
    v_day_id,
    0,
    auth.uid(),
    auth.uid(),
    now()
  )
  returning id into v_session_id;

  perform public.record_cash_control_event(v_workspace_id, v_session_id, 'claim', auth.uid(), 'Apertura de turno virtual');

  update public.inventory_operations
  set response = jsonb_build_object('cash_session_id', v_session_id, 'cash_day_id', v_day_id)
  where id = v_operation_id;

  return jsonb_build_object('cash_session_id', v_session_id, 'cash_day_id', v_day_id);
end;
$$;

-- Closing a virtual shift: operator summary, no physical count.
create or replace function public.close_virtual_shift(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_session_id uuid := (p_payload ->> 'cash_session_id')::uuid;
  v_session public.cash_sessions%rowtype;
  v_summary jsonb;
  v_operation_id uuid;
  v_existing jsonb;
  v_operator uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

  if not public.has_store_sales_access(v_workspace_id) then
    raise exception 'No tienes permisos para cerrar el turno.';
  end if;

  select * into v_session
  from public.cash_sessions
  where workspace_id = v_workspace_id
    and id = v_session_id
  for update;

  if v_session.id is null or v_session.status <> 'open' then
    raise exception 'El turno seleccionado no está abierto.';
  end if;

  v_operator := coalesce(v_session.controlled_by, v_session.opened_by);
  if v_operator <> auth.uid() and not public.has_store_cash_manage_access(v_workspace_id) then
    raise exception 'Esta caja virtual está bajo el control de otro operador.';
  end if;

  select operation_id, existing_response into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'close_virtual_shift',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );

  if v_existing is not null then
    return v_existing;
  end if;

  select jsonb_build_object(
    'sale_payments', coalesce(sum(amount) filter (where movement_type = 'sale_payment'), 0),
    'debt_collections', coalesce(sum(amount) filter (where movement_type = 'debt_collection'), 0),
    'sale_refunds', coalesce(-sum(amount) filter (where movement_type = 'sale_refund'), 0),
    'manual_in', coalesce(sum(amount) filter (where movement_type = 'manual_in'), 0),
    'manual_out', coalesce(-sum(amount) filter (where movement_type = 'manual_out'), 0),
    'transfers_in', coalesce(sum(amount) filter (where movement_type = 'transfer_in'), 0),
    'transfers_out', coalesce(-sum(amount) filter (where movement_type = 'transfer_out'), 0),
    'net', coalesce(sum(amount), 0),
    'transaction_count', count(*)
  ) into v_summary
  from public.cash_movements
  where workspace_id = v_workspace_id
    and cash_session_id = v_session_id;

  update public.cash_sessions
  set status = 'closed',
      closed_by = auth.uid(),
      closed_at = now(),
      controlled_by = null,
      control_claimed_at = null,
      notes = concat_ws(E'\n', notes, nullif(btrim(p_payload ->> 'notes'), ''))
  where id = v_session_id;

  perform public.record_cash_control_event(v_workspace_id, v_session_id, 'close', v_operator, 'Cierre de turno virtual');

  update public.inventory_operations
  set response = jsonb_build_object('cash_session_id', v_session_id) || v_summary
  where id = v_operation_id;

  return jsonb_build_object('cash_session_id', v_session_id) || v_summary;
end;
$$;

-- Closing the commercial day: shared physical count.
create or replace function public.close_cash_day(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_counted numeric := (p_payload ->> 'counted_amount')::numeric;
  v_day public.cash_days%rowtype;
  v_shared public.cash_accounts%rowtype;
  v_reserved numeric;
  v_expected numeric;
  v_difference numeric;
  v_open_sessions integer;
  v_operation_id uuid;
  v_existing jsonb;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

  if not public.has_store_sales_access(v_workspace_id) then
    raise exception 'No tienes permisos para cerrar la jornada.';
  end if;

  if v_counted is null or v_counted < 0 then
    raise exception 'Introduce el efectivo físico contado.';
  end if;

  select * into v_day
  from public.cash_days
  where workspace_id = v_workspace_id
    and status = 'open'
  order by opened_at desc
  limit 1
  for update;

  if v_day.id is null then
    raise exception 'No hay una jornada abierta.';
  end if;

  select count(*) into v_open_sessions
  from public.cash_sessions
  where workspace_id = v_workspace_id
    and cash_day_id = v_day.id
    and status = 'open';

  if v_open_sessions > 0 then
    raise exception 'Cierra primero los % turnos virtuales que siguen abiertos.', v_open_sessions;
  end if;

  select * into v_shared
  from public.cash_accounts
  where workspace_id = v_workspace_id
    and is_shared_cash
  limit 1
  for update;

  select coalesce(sum(current_balance), 0) into v_reserved
  from public.cash_accounts
  where workspace_id = v_workspace_id
    and not is_shared_cash
    and account_type <> 'sales_drawer'
    and status = 'active';

  v_expected := round(v_shared.current_balance + v_reserved, 2);
  v_difference := round(v_counted - v_expected, 2);

  select operation_id, existing_response into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'close_cash_day',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );

  if v_existing is not null then
    return v_existing;
  end if;

  update public.cash_days
  set status = 'closed',
      closing_expected = v_expected,
      closing_counted = v_counted,
      closing_difference = v_difference,
      closed_by = auth.uid(),
      closed_at = now(),
      notes = concat_ws(E'\n', notes, nullif(btrim(p_payload ->> 'notes'), ''))
  where id = v_day.id;

  -- The physical count stays as the truth for the next opening.
  if v_difference <> 0 then
    perform public.add_cash_movement(
      v_workspace_id,
      v_shared.id,
      null,
      'adjustment',
      v_difference,
      'Diferencia al cerrar la jornada'
    );
  end if;

  update public.inventory_operations
  set response = jsonb_build_object(
    'cash_day_id', v_day.id,
    'expected_amount', v_expected,
    'counted_amount', v_counted,
    'difference_amount', v_difference
  )
  where id = v_operation_id;

  return jsonb_build_object(
    'cash_day_id', v_day.id,
    'expected_amount', v_expected,
    'counted_amount', v_counted,
    'difference_amount', v_difference
  );
end;
$$;

-- Quick sale after closing: opens a simplified day plus a virtual shift.
create or replace function public.open_quick_day(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_day jsonb;
  v_shift jsonb;
begin
  v_day := public.open_cash_day(p_payload || jsonb_build_object('is_quick', true));
  v_shift := public.open_virtual_shift(jsonb_build_object(
    'workspace_id', p_payload ->> 'workspace_id',
    'cash_account_id', p_payload ->> 'cash_account_id',
    'idempotency_key', (p_payload ->> 'idempotency_key') || ':shift'
  ));
  return v_day || v_shift;
end;
$$;

-- Direct money outflows from the shared drawer.
create or replace function public.register_cash_outflow(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_kind text := nullif(btrim(p_payload ->> 'outflow_kind'), '');
  v_amount numeric := (p_payload ->> 'amount')::numeric;
  v_session_id uuid := nullif(p_payload ->> 'cash_session_id', '')::uuid;
  v_shared_id uuid;
  v_movement_id uuid;
  v_operation_id uuid;
  v_existing jsonb;
  v_reason text;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

  if not public.has_store_sales_access(v_workspace_id) then
    raise exception 'No tienes permisos para registrar salidas.';
  end if;

  if v_kind is null or v_kind not in ('business_expense', 'family_expense', 'personal_expense', 'other_withdrawal') then
    raise exception 'Selecciona un tipo de salida válido.';
  end if;
  if v_amount is null or v_amount <= 0 then
    raise exception 'Introduce un importe mayor que cero.';
  end if;

  v_reason := concat_ws(' · ',
    case v_kind
      when 'business_expense' then 'Gasto del negocio'
      when 'family_expense' then 'Gasto familiar'
      when 'personal_expense' then 'Gasto personal'
      else 'Otro retiro'
    end,
    nullif(btrim(p_payload ->> 'beneficiary'), ''),
    nullif(btrim(p_payload ->> 'description'), '')
  );

  select operation_id, existing_response into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'register_cash_outflow',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );

  if v_existing is not null then
    return v_existing;
  end if;

  v_shared_id := public.ensure_shared_cash_account(v_workspace_id);

  v_movement_id := public.add_cash_movement(
    v_workspace_id,
    v_shared_id,
    v_session_id,
    'manual_out',
    -v_amount,
    v_reason
  );

  update public.cash_movements
  set outflow_kind = v_kind
  where id = v_movement_id;

  update public.inventory_operations
  set response = jsonb_build_object('cash_movement_id', v_movement_id)
  where id = v_operation_id;

  return jsonb_build_object('cash_movement_id', v_movement_id);
end;
$$;

-- Register overview now reports the net activity of the open shift instead of
-- the legacy per-account balance.
create or replace function public.list_cash_registers(p_workspace_id uuid)
returns table (
  cash_account_id uuid,
  name text,
  description text,
  account_status public.entity_status,
  current_balance numeric,
  cash_session_id uuid,
  controlled_by uuid,
  operator_name text,
  opened_at timestamptz,
  opening_amount numeric,
  expected_amount numeric,
  last_closed_at timestamptz,
  last_counted_amount numeric,
  last_difference_amount numeric
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    ca.id,
    ca.name,
    ca.description,
    ca.status,
    ca.current_balance,
    open_session.id,
    open_session.controlled_by,
    operator_profile.display_name,
    open_session.opened_at,
    open_session.opening_amount,
    session_net.net,
    last_session.closed_at,
    last_session.counted_amount,
    last_session.difference_amount
  from public.cash_accounts ca
  left join lateral (
    select *
    from public.cash_sessions cs
    where cs.workspace_id = ca.workspace_id
      and cs.cash_account_id = ca.id
      and cs.status = 'open'
    order by cs.opened_at desc
    limit 1
  ) open_session on true
  left join public.profiles operator_profile
    on operator_profile.id = open_session.controlled_by
  left join lateral (
    select coalesce(sum(cm.amount), 0) as net
    from public.cash_movements cm
    where cm.workspace_id = ca.workspace_id
      and cm.cash_session_id = open_session.id
  ) session_net on true
  left join lateral (
    select *
    from public.cash_sessions cs
    where cs.workspace_id = ca.workspace_id
      and cs.cash_account_id = ca.id
      and cs.status = 'closed'
    order by cs.closed_at desc
    limit 1
  ) last_session on true
  where ca.workspace_id = p_workspace_id
    and ca.account_type = 'sales_drawer'
    and not ca.is_shared_cash
    and public.has_store_sales_access(p_workspace_id)
  order by ca.name;
$$;

-- Legacy close delegates to the virtual-shift close when the session belongs
-- to a cash day, so a physical count is never demanded nor reconciled per
-- virtual register under the shared-cash model.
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
  v_operator uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

  if not public.has_store_sales_access(v_workspace_id) then
    raise exception 'No tienes permisos para cerrar caja.';
  end if;

  select * into v_session
  from public.cash_sessions
  where workspace_id = v_workspace_id
    and id = v_session_id;

  if v_session.cash_day_id is not null or exists (
    select 1
    from public.cash_accounts shared
    where shared.workspace_id = v_workspace_id
      and shared.is_shared_cash
  ) then
    return public.close_virtual_shift(p_payload);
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

  v_operator := coalesce(v_session.controlled_by, v_session.opened_by);
  if v_operator <> auth.uid() and not public.has_store_cash_manage_access(v_workspace_id) then
    raise exception 'Esta caja está bajo el control de otro operador.';
  end if;

  select current_balance into v_account_balance
  from public.cash_accounts
  where workspace_id = v_workspace_id
    and id = v_session.cash_account_id
  for update;

  v_expected := coalesce(v_account_balance, v_session.opening_amount);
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

  perform public.record_cash_control_event(v_workspace_id, v_session_id, 'close', v_operator, 'Cierre de turno');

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

  update public.cash_sessions
  set controlled_by = null,
      control_claimed_at = null
  where id = v_session_id;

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

alter table public.cash_days enable row level security;

create policy cash_days_select_sales
  on public.cash_days for select to authenticated
  using (public.has_store_sales_access(workspace_id));

revoke all on table public.cash_days from anon, authenticated;
grant select on table public.cash_days to authenticated;

revoke all on function public.ensure_shared_cash_account(uuid) from public;
revoke all on function public.store_cash_physical_total(uuid) from public;
revoke all on function public.get_cash_day_state(uuid) from public;
revoke all on function public.open_cash_day(jsonb) from public;
revoke all on function public.open_virtual_shift(jsonb) from public;
revoke all on function public.close_virtual_shift(jsonb) from public;
revoke all on function public.close_cash_day(jsonb) from public;
revoke all on function public.open_quick_day(jsonb) from public;
revoke all on function public.register_cash_outflow(jsonb) from public;
grant execute on function public.get_cash_day_state(uuid) to authenticated;
grant execute on function public.open_cash_day(jsonb) to authenticated;
grant execute on function public.open_virtual_shift(jsonb) to authenticated;
grant execute on function public.close_virtual_shift(jsonb) to authenticated;
grant execute on function public.close_cash_day(jsonb) to authenticated;
grant execute on function public.open_quick_day(jsonb) to authenticated;
grant execute on function public.register_cash_outflow(jsonb) to authenticated;

commit;
