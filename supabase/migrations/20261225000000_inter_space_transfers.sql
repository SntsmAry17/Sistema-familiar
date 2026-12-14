-- Fase 10 (roadmap 9): transferencias entre espacios. La aportación de la
-- Tienda hacia Familia/Personal descuenta el efectivo comercial compartido
-- (funciona con la jornada cerrada) y registra el ingreso en el espacio
-- financiero. La devolución hacia Tienda hace lo inverso.

-- Tienda -> Familia/Personal.
create or replace function public.transfer_store_to_finance(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_store_id uuid := (p_payload ->> 'store_workspace_id')::uuid;
  v_finance_id uuid := (p_payload ->> 'finance_workspace_id')::uuid;
  v_amount numeric := (p_payload ->> 'amount')::numeric;
  v_cash_account_id uuid := (p_payload ->> 'cash_account_id')::uuid;
  v_finance_account_id uuid := (p_payload ->> 'finance_account_id')::uuid;
  v_reason text := btrim(coalesce(p_payload ->> 'reason', ''));
  v_finance_type public.workspace_type;
  v_cash_movement_id uuid;
  v_movement_id uuid := gen_random_uuid();
  v_operation_id uuid;
  v_existing jsonb;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  perform public.assert_store_workspace(v_store_id);
  perform public.assert_finance_workspace(v_finance_id);
  if not public.has_store_cash_manage_access(v_store_id) then
    raise exception 'No tienes permisos para retirar efectivo de la tienda.';
  end if;
  if not public.has_finance_write_access(v_finance_id) then
    raise exception 'No tienes permisos para registrar ingresos en el espacio destino.';
  end if;

  select operation_id, existing_response
  into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_store_id,
    'transfer_store_to_finance',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );
  if v_existing is not null then
    return v_existing;
  end if;

  if coalesce(v_amount, 0) <= 0 then
    raise exception 'El monto debe ser mayor que cero.';
  end if;
  if v_reason = '' then
    v_reason := 'Aportación al espacio financiero';
  end if;

  select type into v_finance_type from public.workspaces where id = v_finance_id;

  if not exists (
    select 1 from public.cash_accounts
    where workspace_id = v_store_id
      and id = v_cash_account_id
      and status = 'active'
      and (is_shared_cash or account_type <> 'sales_drawer')
  ) then
    raise exception 'Selecciona una cuenta física de la tienda para el retiro.';
  end if;
  if not exists (
    select 1 from public.finance_accounts
    where workspace_id = v_finance_id
      and id = v_finance_account_id
      and status = 'active'
  ) then
    raise exception 'Selecciona una cuenta válida del espacio destino.';
  end if;

  -- Salida del efectivo comercial (válida aunque la jornada esté cerrada).
  v_cash_movement_id := public.add_cash_movement(
    v_store_id,
    v_cash_account_id,
    null,
    'manual_out',
    -v_amount,
    v_reason
  );

  update public.cash_movements
  set outflow_kind = case v_finance_type when 'family' then 'family_expense' else 'personal_expense' end
  where id = v_cash_movement_id;

  -- Ingreso en el espacio financiero.
  update public.finance_accounts
  set current_balance = current_balance + v_amount, updated_at = now()
  where id = v_finance_account_id;

  insert into public.finance_movements (
    id, workspace_id, account_id, category_id, kind, amount, reason,
    source_cash_movement_id, created_by
  )
  values (
    v_movement_id, v_finance_id, v_finance_account_id,
    nullif(p_payload ->> 'category_id', '')::uuid,
    'income', v_amount, v_reason, v_cash_movement_id, auth.uid()
  );

  update public.inventory_operations
  set response = jsonb_build_object(
    'cash_movement_id', v_cash_movement_id,
    'finance_movement_id', v_movement_id,
    'amount', v_amount
  )
  where id = v_operation_id;

  return jsonb_build_object(
    'cash_movement_id', v_cash_movement_id,
    'finance_movement_id', v_movement_id,
    'amount', v_amount
  );
end;
$$;

-- Familia/Personal -> Tienda (devolución de dinero).
create or replace function public.transfer_finance_to_store(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_finance_id uuid := (p_payload ->> 'finance_workspace_id')::uuid;
  v_store_id uuid := (p_payload ->> 'store_workspace_id')::uuid;
  v_amount numeric := (p_payload ->> 'amount')::numeric;
  v_finance_account_id uuid := (p_payload ->> 'finance_account_id')::uuid;
  v_cash_account_id uuid := (p_payload ->> 'cash_account_id')::uuid;
  v_reason text := btrim(coalesce(p_payload ->> 'reason', ''));
  v_account public.finance_accounts%rowtype;
  v_cash_movement_id uuid;
  v_movement_id uuid := gen_random_uuid();
  v_operation_id uuid;
  v_existing jsonb;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  perform public.assert_finance_workspace(v_finance_id);
  perform public.assert_store_workspace(v_store_id);
  if not public.has_finance_write_access(v_finance_id) then
    raise exception 'No tienes permisos para retirar fondos del espacio.';
  end if;
  if not public.has_store_cash_manage_access(v_store_id) then
    raise exception 'No tienes permisos para ingresar efectivo en la tienda.';
  end if;

  select operation_id, existing_response
  into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_finance_id,
    'transfer_finance_to_store',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );
  if v_existing is not null then
    return v_existing;
  end if;

  if coalesce(v_amount, 0) <= 0 then
    raise exception 'El monto debe ser mayor que cero.';
  end if;
  if v_reason = '' then
    v_reason := 'Devolución de dinero a la tienda';
  end if;

  select * into v_account
  from public.finance_accounts
  where workspace_id = v_finance_id
    and id = v_finance_account_id
    and status = 'active'
  for update;
  if v_account.id is null then
    raise exception 'La cuenta de origen no existe o está inactiva.';
  end if;
  if v_account.current_balance < v_amount then
    raise exception 'La cuenta «%» no tiene fondos suficientes (saldo $%).', v_account.name, v_account.current_balance;
  end if;

  if not exists (
    select 1 from public.cash_accounts
    where workspace_id = v_store_id
      and id = v_cash_account_id
      and status = 'active'
      and (is_shared_cash or account_type <> 'sales_drawer')
  ) then
    raise exception 'Selecciona una cuenta física de la tienda para el ingreso.';
  end if;

  update public.finance_accounts
  set current_balance = current_balance - v_amount, updated_at = now()
  where id = v_account.id;

  v_cash_movement_id := public.add_cash_movement(
    v_store_id,
    v_cash_account_id,
    null,
    'manual_in',
    v_amount,
    v_reason
  );

  insert into public.finance_movements (
    id, workspace_id, account_id, category_id, kind, amount, reason,
    source_cash_movement_id, created_by
  )
  values (
    v_movement_id, v_finance_id, v_finance_account_id,
    nullif(p_payload ->> 'category_id', '')::uuid,
    'expense', v_amount, v_reason, v_cash_movement_id, auth.uid()
  );

  update public.inventory_operations
  set response = jsonb_build_object(
    'cash_movement_id', v_cash_movement_id,
    'finance_movement_id', v_movement_id,
    'amount', v_amount
  )
  where id = v_operation_id;

  return jsonb_build_object(
    'cash_movement_id', v_cash_movement_id,
    'finance_movement_id', v_movement_id,
    'amount', v_amount
  );
end;
$$;

revoke all on function public.transfer_store_to_finance(jsonb) from public;
revoke all on function public.transfer_finance_to_store(jsonb) from public;
grant execute on function public.transfer_store_to_finance(jsonb) to authenticated;
grant execute on function public.transfer_finance_to_store(jsonb) to authenticated;

comment on function public.transfer_store_to_finance(jsonb) is 'Aportación de la tienda hacia Familia/Personal: salida del efectivo comercial compartido e ingreso en la cuenta financiera, en una sola operación.';
comment on function public.transfer_finance_to_store(jsonb) is 'Devolución de dinero hacia la tienda: gasto en el espacio financiero e ingreso al efectivo comercial.';
