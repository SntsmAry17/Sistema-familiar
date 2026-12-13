begin;

alter table public.cash_accounts
  add column if not exists description text;

alter table public.cash_sessions
  add column if not exists controlled_by uuid references auth.users(id),
  add column if not exists control_claimed_at timestamptz;

update public.cash_sessions
set controlled_by = opened_by,
    control_claimed_at = opened_at
where status = 'open'
  and controlled_by is null;

create index if not exists cash_sessions_controlled_by_idx
  on public.cash_sessions (workspace_id, controlled_by)
  where status = 'open';

create table if not exists public.cash_session_control_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  cash_session_id uuid not null,
  event_type text not null check (event_type in ('claim', 'release', 'transfer', 'close')),
  actor_id uuid not null references auth.users(id),
  controller_id uuid references auth.users(id),
  reason text,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, cash_session_id)
    references public.cash_sessions(workspace_id, id)
);

create index if not exists cash_session_control_events_session_idx
  on public.cash_session_control_events (workspace_id, cash_session_id, created_at desc);

create or replace function public.assert_cash_session_operator(p_cash_session_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.cash_sessions%rowtype;
  v_operator uuid;
begin
  select * into v_session
  from public.cash_sessions
  where id = p_cash_session_id;

  if v_session.id is null or v_session.status <> 'open' then
    raise exception 'La caja seleccionada no está abierta.';
  end if;

  v_operator := v_session.controlled_by;
  if v_operator is distinct from auth.uid() then
    raise exception 'Esta caja está bajo el control de otro operador.';
  end if;
end;
$$;

create or replace function public.assert_cash_session_operator_or_manager(p_cash_session_id uuid, p_workspace_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.cash_sessions%rowtype;
  v_operator uuid;
begin
  select * into v_session
  from public.cash_sessions
  where id = p_cash_session_id;

  if v_session.id is null then
    raise exception 'La caja seleccionada no existe.';
  end if;

  v_operator := v_session.controlled_by;
  if v_operator is distinct from auth.uid()
     and not public.has_store_cash_manage_access(p_workspace_id) then
    raise exception 'Esta caja está bajo el control de otro operador.';
  end if;
end;
$$;

create or replace function public.enforce_sale_session_control()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.cash_session_id is null then
    return new;
  end if;

  perform public.assert_cash_session_operator(new.cash_session_id);
  return new;
end;
$$;

create or replace function public.enforce_session_movement_control()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.cash_sessions%rowtype;
  v_operator uuid;
begin
  if new.cash_session_id is null then
    return new;
  end if;

  select * into v_session
  from public.cash_sessions
  where id = new.cash_session_id;

  if v_session.id is null then
    raise exception 'La sesión asociada no existe.';
  end if;

  v_operator := v_session.controlled_by;
  if v_operator is distinct from auth.uid()
     and not public.has_store_cash_manage_access(new.workspace_id) then
    raise exception 'Esta caja está bajo el control de otro operador.';
  end if;

  return new;
end;
$$;

drop trigger if exists sales_enforce_session_control on public.sales;
create trigger sales_enforce_session_control
  before insert on public.sales
  for each row execute function public.enforce_sale_session_control();

drop trigger if exists debt_payments_enforce_session_control on public.debt_payments;
create trigger debt_payments_enforce_session_control
  before insert on public.debt_payments
  for each row execute function public.enforce_sale_session_control();

drop trigger if exists sale_refunds_enforce_session_control on public.sale_refunds;
create trigger sale_refunds_enforce_session_control
  before insert on public.sale_refunds
  for each row execute function public.enforce_sale_session_control();

drop trigger if exists cash_movements_enforce_session_control on public.cash_movements;
create trigger cash_movements_enforce_session_control
  before insert on public.cash_movements
  for each row execute function public.enforce_session_movement_control();

create or replace function public.record_cash_control_event(
  p_workspace_id uuid,
  p_cash_session_id uuid,
  p_event_type text,
  p_controller_id uuid,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.cash_session_control_events (
    workspace_id,
    cash_session_id,
    event_type,
    actor_id,
    controller_id,
    reason
  )
  values (
    p_workspace_id,
    p_cash_session_id,
    p_event_type,
    auth.uid(),
    p_controller_id,
    nullif(btrim(coalesce(p_reason, '')), '')
  );
end;
$$;

create or replace function public.open_cash_register(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_account_id uuid := (p_payload ->> 'cash_account_id')::uuid;
  v_requested_opening numeric := nullif(p_payload ->> 'opening_amount', '')::numeric;
  v_counted numeric := coalesce(nullif(p_payload ->> 'counted_amount', '')::numeric, v_requested_opening, 0);
  v_operation_id uuid;
  v_existing jsonb;
  v_session_id uuid;
  v_account public.cash_accounts%rowtype;
  v_entry jsonb;
  v_allocation jsonb;
  v_entry_amount numeric;
  v_entry_source uuid;
  v_entry_included boolean;
  v_allocation_amount numeric;
  v_allocation_destination uuid;
  v_allocation_source text;
  v_source_session_id uuid;
  v_included_entries numeric := 0;
  v_not_included_entries numeric := 0;
  v_cash_allocations numeric := 0;
  v_available_before_allocations numeric;
  v_opening_amount numeric;
  v_reconciliation numeric;
  v_reason text;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

  if not public.has_store_sales_access(v_workspace_id) then
    raise exception 'No tienes permisos para operar caja.';
  end if;

  if v_counted is null or v_counted < 0 then
    raise exception 'Introduce el efectivo contado actual.';
  end if;

  if coalesce(jsonb_typeof(p_payload -> 'cash_entries'), '') = 'array' then
    for v_entry in select value from jsonb_array_elements(p_payload -> 'cash_entries')
    loop
      v_entry_amount := round((v_entry ->> 'amount')::numeric, 2);
      if v_entry_amount is null or v_entry_amount <= 0 then
        raise exception 'Cada entrada adicional requiere un monto mayor que cero.';
      end if;

      v_entry_source := nullif(v_entry ->> 'source_account_id', '')::uuid;
      if v_entry_source = v_account_id then
        raise exception 'La cuenta de origen no puede ser la misma caja.';
      end if;
      if v_entry_source is not null and not public.has_store_cash_manage_access(v_workspace_id) then
        raise exception 'Las transferencias desde otra cuenta requieren permisos de administración de caja.';
      end if;
      if v_entry_source is not null and not exists (
        select 1
        from public.cash_accounts
        where workspace_id = v_workspace_id
          and id = v_entry_source
          and status = 'active'
      ) then
        raise exception 'La cuenta de origen no está disponible.';
      end if;

      v_entry_included := coalesce((v_entry ->> 'included_in_count')::boolean, true);
      if v_entry_included then
        v_included_entries := v_included_entries + v_entry_amount;
      else
        v_not_included_entries := v_not_included_entries + v_entry_amount;
      end if;
    end loop;
  end if;

  if coalesce(jsonb_typeof(p_payload -> 'fund_allocations'), '') = 'array' then
    for v_allocation in select value from jsonb_array_elements(p_payload -> 'fund_allocations')
    loop
      v_allocation_amount := round((v_allocation ->> 'amount')::numeric, 2);
      v_allocation_destination := (v_allocation ->> 'destination_account_id')::uuid;
      v_allocation_source := coalesce(nullif(v_allocation ->> 'source', ''), 'cash');

      if v_allocation_amount is null or v_allocation_amount <= 0 then
        raise exception 'Cada apartado requiere un monto mayor que cero.';
      end if;
      if v_allocation_destination is null or v_allocation_destination = v_account_id then
        raise exception 'Selecciona un fondo de destino válido.';
      end if;
      if v_allocation_source not in ('cash', 'external') then
        raise exception 'El origen del apartado no es válido.';
      end if;
      if not exists (
        select 1
        from public.cash_accounts
        where workspace_id = v_workspace_id
          and id = v_allocation_destination
          and status = 'active'
          and account_type <> 'sales_drawer'
      ) then
        raise exception 'El fondo seleccionado no está disponible.';
      end if;
      if v_allocation_source = 'cash' then
        v_cash_allocations := v_cash_allocations + v_allocation_amount;
      end if;
    end loop;
  end if;

  v_available_before_allocations := round(v_counted + v_not_included_entries, 2);
  v_opening_amount := round(v_available_before_allocations - v_cash_allocations, 2);

  if v_opening_amount < 0 then
    raise exception 'Los apartados no pueden superar el efectivo disponible.';
  end if;

  if v_requested_opening is not null and abs(round(v_requested_opening, 2) - v_opening_amount) > 0.005 then
    raise exception 'El efectivo final calculado (%) no coincide con el importe confirmado (%).', v_opening_amount, v_requested_opening;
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
    and account_type = 'sales_drawer'
  for update;

  if v_account.id is null then
    raise exception 'La caja seleccionada no está disponible.';
  end if;

  if exists (
    select 1
    from public.cash_sessions
    where workspace_id = v_workspace_id
      and cash_account_id = v_account_id
      and status = 'open'
  ) then
    raise exception 'Esta caja ya tiene un turno abierto.';
  end if;

  v_reconciliation := round(v_counted - v_account.current_balance - v_included_entries, 2);

  insert into public.cash_sessions (
    workspace_id,
    cash_account_id,
    opening_amount,
    opened_by,
    controlled_by,
    control_claimed_at,
    notes,
    operation_id
  )
  values (
    v_workspace_id,
    v_account_id,
    v_opening_amount,
    auth.uid(),
    auth.uid(),
    now(),
    nullif(btrim(p_payload ->> 'notes'), ''),
    v_operation_id
  )
  returning id into v_session_id;

  perform public.record_cash_control_event(
    v_workspace_id,
    v_session_id,
    'claim',
    auth.uid(),
    'Apertura de turno'
  );

  if coalesce(jsonb_typeof(p_payload -> 'cash_entries'), '') = 'array' then
    for v_entry in select value from jsonb_array_elements(p_payload -> 'cash_entries')
    loop
      v_entry_amount := round((v_entry ->> 'amount')::numeric, 2);
      v_entry_source := nullif(v_entry ->> 'source_account_id', '')::uuid;
      v_reason := nullif(btrim(coalesce(v_entry ->> 'reason', '')), '');
      if v_reason is null then
        v_reason := 'Entrada registrada durante la apertura';
      end if;

      if v_entry_source is not null then
        select id into v_source_session_id
        from public.cash_sessions
        where workspace_id = v_workspace_id
          and cash_account_id = v_entry_source
          and status = 'open'
        limit 1;

        perform public.add_cash_movement(
          v_workspace_id,
          v_entry_source,
          v_source_session_id,
          'transfer_out',
          -v_entry_amount,
          v_reason,
          v_account_id,
          null,
          null,
          null,
          gen_random_uuid()
        );
        perform public.add_cash_movement(
          v_workspace_id,
          v_account_id,
          v_session_id,
          'transfer_in',
          v_entry_amount,
          v_reason,
          v_entry_source
        );
      else
        perform public.add_cash_movement(
          v_workspace_id,
          v_account_id,
          v_session_id,
          'manual_in',
          v_entry_amount,
          v_reason
        );
      end if;
    end loop;
  end if;

  if v_reconciliation <> 0 then
    perform public.add_cash_movement(
      v_workspace_id,
      v_account_id,
      v_session_id,
      'adjustment',
      v_reconciliation,
      'Conciliación de apertura respecto al saldo registrado'
    );
  end if;

  if coalesce(jsonb_typeof(p_payload -> 'fund_allocations'), '') = 'array' then
    for v_allocation in select value from jsonb_array_elements(p_payload -> 'fund_allocations')
    loop
      v_allocation_amount := round((v_allocation ->> 'amount')::numeric, 2);
      v_allocation_destination := (v_allocation ->> 'destination_account_id')::uuid;
      v_allocation_source := coalesce(nullif(v_allocation ->> 'source', ''), 'cash');
      v_reason := nullif(btrim(coalesce(v_allocation ->> 'reason', '')), '');
      if v_reason is null then
        v_reason := 'Apartado durante la apertura de caja';
      end if;

      if v_allocation_source = 'cash' then
        perform public.add_cash_movement(
          v_workspace_id,
          v_account_id,
          v_session_id,
          'transfer_out',
          -v_allocation_amount,
          v_reason,
          v_allocation_destination
        );
        perform public.add_cash_movement(
          v_workspace_id,
          v_allocation_destination,
          null,
          'transfer_in',
          v_allocation_amount,
          v_reason,
          v_account_id
        );
      else
        perform public.add_cash_movement(
          v_workspace_id,
          v_allocation_destination,
          null,
          'manual_in',
          v_allocation_amount,
          v_reason
        );
      end if;
    end loop;
  end if;

  update public.inventory_operations
  set response = jsonb_build_object(
    'cash_session_id', v_session_id,
    'opening_amount', v_opening_amount,
    'counted_amount', v_counted,
    'available_before_allocations', v_available_before_allocations,
    'allocated_amount', v_cash_allocations,
    'reconciliation_amount', v_reconciliation
  )
  where id = v_operation_id;

  return jsonb_build_object(
    'cash_session_id', v_session_id,
    'opening_amount', v_opening_amount,
    'counted_amount', v_counted,
    'available_before_allocations', v_available_before_allocations,
    'allocated_amount', v_cash_allocations,
    'reconciliation_amount', v_reconciliation
  );
end;
$$;

create or replace function public.open_cash_session(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  return public.open_cash_register(p_payload);
end;
$$;

create or replace function public.claim_cash_session_control(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_session_id uuid := (p_payload ->> 'cash_session_id')::uuid;
  v_session public.cash_sessions%rowtype;
  v_operator uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);
  if not public.has_store_sales_access(v_workspace_id) then
    raise exception 'No tienes permisos para operar caja.';
  end if;

  select * into v_session
  from public.cash_sessions
  where workspace_id = v_workspace_id
    and id = v_session_id
  for update;

  if v_session.id is null or v_session.status <> 'open' then
    raise exception 'La sesión seleccionada no está abierta.';
  end if;

  v_operator := v_session.controlled_by;
  if v_operator is not null and v_operator <> auth.uid() then
    raise exception 'La caja está bajo el control de otro operador.';
  end if;

  update public.cash_sessions
  set controlled_by = auth.uid(),
      control_claimed_at = now()
  where id = v_session_id;

  perform public.record_cash_control_event(v_workspace_id, v_session_id, 'claim', auth.uid(), p_payload ->> 'reason');
  return jsonb_build_object('cash_session_id', v_session_id, 'controlled_by', auth.uid());
end;
$$;

create or replace function public.release_cash_session_control(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_session_id uuid := (p_payload ->> 'cash_session_id')::uuid;
  v_session public.cash_sessions%rowtype;
  v_operator uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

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
    raise exception 'No puedes liberar una caja controlada por otro operador.';
  end if;

  update public.cash_sessions
  set controlled_by = null,
      control_claimed_at = null
  where id = v_session_id;

  perform public.record_cash_control_event(v_workspace_id, v_session_id, 'release', v_operator, p_payload ->> 'reason');
  return jsonb_build_object('cash_session_id', v_session_id, 'controlled_by', null);
end;
$$;

create or replace function public.transfer_cash_session_control(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_session_id uuid := (p_payload ->> 'cash_session_id')::uuid;
  v_target_id uuid := (p_payload ->> 'target_user_id')::uuid;
  v_session public.cash_sessions%rowtype;
  v_previous uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);
  if not public.has_store_cash_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para transferir el control de caja.';
  end if;
  if v_target_id is null then
    raise exception 'Selecciona el operador que recibirá la caja.';
  end if;

  if not exists (
    select 1
    from public.workspace_memberships wm
    where wm.workspace_id = v_workspace_id
      and wm.user_id = v_target_id
      and wm.status = 'active'
      and wm.role in ('store_admin', 'store_manager', 'store_cashier')
  ) then
    raise exception 'El operador seleccionado no puede utilizar esta caja.';
  end if;

  select * into v_session
  from public.cash_sessions
  where workspace_id = v_workspace_id
    and id = v_session_id
  for update;

  if v_session.id is null or v_session.status <> 'open' then
    raise exception 'La sesión seleccionada no está abierta.';
  end if;

  v_previous := coalesce(v_session.controlled_by, v_session.opened_by);

  update public.cash_sessions
  set controlled_by = v_target_id,
      control_claimed_at = now()
  where id = v_session_id;

  perform public.record_cash_control_event(v_workspace_id, v_session_id, 'transfer', v_target_id, p_payload ->> 'reason');
  return jsonb_build_object('cash_session_id', v_session_id, 'previous_controlled_by', v_previous, 'controlled_by', v_target_id);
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
  v_operator uuid;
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
  v_next_status public.entity_status;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  perform public.assert_store_workspace(v_workspace_id);

  if not public.has_store_cash_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para administrar cuentas de efectivo.';
  end if;

  v_next_status := coalesce(nullif(p_payload ->> 'status', ''), 'active')::public.entity_status;

  if v_account_id is null then
    insert into public.cash_accounts (
      workspace_id,
      name,
      description,
      account_type,
      current_balance,
      allow_negative,
      status,
      created_by
    )
    values (
      v_workspace_id,
      btrim(p_payload ->> 'name'),
      nullif(btrim(p_payload ->> 'description'), ''),
      (p_payload ->> 'account_type')::public.cash_account_type,
      0,
      coalesce((p_payload ->> 'allow_negative')::boolean, false),
      v_next_status,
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
    if v_next_status = 'inactive' and exists (
      select 1
      from public.cash_sessions
      where workspace_id = v_workspace_id
        and cash_account_id = v_account_id
        and status = 'open'
    ) then
      raise exception 'No puedes desactivar una caja con un turno abierto.';
    end if;

    update public.cash_accounts
    set name = btrim(p_payload ->> 'name'),
        description = nullif(btrim(p_payload ->> 'description'), ''),
        account_type = (p_payload ->> 'account_type')::public.cash_account_type,
        allow_negative = coalesce((p_payload ->> 'allow_negative')::boolean, allow_negative),
        status = v_next_status
    where workspace_id = v_workspace_id
      and id = v_account_id;

    if not found then
      raise exception 'La cuenta de efectivo no existe.';
    end if;
  end if;

  return jsonb_build_object('cash_account_id', v_account_id);
end;
$$;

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
    ca.current_balance,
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
    and public.has_store_sales_access(p_workspace_id)
  order by ca.name;
$$;

create or replace function public.list_cash_operators(p_workspace_id uuid)
returns table (
  user_id uuid,
  display_name text,
  role public.workspace_role
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select wm.user_id, p.display_name, wm.role
  from public.workspace_memberships wm
  join public.profiles p on p.id = wm.user_id
  where wm.workspace_id = p_workspace_id
    and wm.status = 'active'
    and wm.role in ('store_admin', 'store_manager', 'store_cashier')
    and public.has_store_cash_manage_access(p_workspace_id)
  order by p.display_name;
$$;

alter table public.cash_session_control_events enable row level security;

drop policy if exists cash_session_control_events_select_sales on public.cash_session_control_events;
create policy cash_session_control_events_select_sales
  on public.cash_session_control_events for select to authenticated
  using (public.has_store_sales_access(workspace_id));

revoke all on table public.cash_session_control_events from anon, authenticated;
grant select on table public.cash_session_control_events to authenticated;

revoke all on function public.assert_cash_session_operator(uuid) from public;
revoke all on function public.assert_cash_session_operator_or_manager(uuid, uuid) from public;
revoke all on function public.enforce_sale_session_control() from public;
revoke all on function public.enforce_session_movement_control() from public;
revoke all on function public.record_cash_control_event(uuid, uuid, text, uuid, text) from public;
revoke all on function public.open_cash_register(jsonb) from public;
revoke all on function public.claim_cash_session_control(jsonb) from public;
revoke all on function public.release_cash_session_control(jsonb) from public;
revoke all on function public.transfer_cash_session_control(jsonb) from public;
revoke all on function public.list_cash_registers(uuid) from public;
revoke all on function public.list_cash_operators(uuid) from public;

grant execute on function public.open_cash_register(jsonb) to authenticated;
grant execute on function public.open_cash_session(jsonb) to authenticated;
grant execute on function public.enforce_sale_session_control() to authenticated;
grant execute on function public.enforce_session_movement_control() to authenticated;
grant execute on function public.claim_cash_session_control(jsonb) to authenticated;
grant execute on function public.release_cash_session_control(jsonb) to authenticated;
grant execute on function public.transfer_cash_session_control(jsonb) to authenticated;
grant execute on function public.close_cash_session(jsonb) to authenticated;
grant execute on function public.save_cash_account(jsonb) to authenticated;
grant execute on function public.list_cash_registers(uuid) to authenticated;
grant execute on function public.list_cash_operators(uuid) to authenticated;

commit;
