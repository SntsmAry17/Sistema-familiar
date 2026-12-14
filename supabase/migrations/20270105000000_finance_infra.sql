-- Fase 5: completa la infraestructura financiera compartida.
-- Billetera digital como tipo de cuenta, liberacion de metas (reserva ->
-- cuenta), reversion autorizada de movimientos y borrado de cuentas sin
-- movimientos (las que tienen historial se archivan).

alter table public.finance_accounts
  drop constraint if exists finance_accounts_account_type_check;
alter table public.finance_accounts
  add constraint finance_accounts_account_type_check
  check (account_type in ('cash', 'bank', 'savings', 'digital_wallet', 'other'));

alter table public.finance_movements
  add column if not exists reversal_of_movement_id uuid references public.finance_movements(id),
  add column if not exists reversed_by_movement_id uuid;

-- Liberacion: devuelve dinero reservado en una meta a la cuenta origen.
-- Mueve saldo existente; nunca crea saldo adicional.
create or replace function public.release_finance_goal(p_payload jsonb)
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
    raise exception 'No tienes permisos para liberar metas.';
  end if;

  select operation_id, existing_response
  into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'release_finance_goal',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_goal
  from public.finance_goals
  where workspace_id = v_workspace_id and id = v_goal_id
  for update;
  if v_goal.id is null then
    raise exception 'La meta no existe.';
  end if;

  select * into v_account
  from public.finance_accounts
  where workspace_id = v_workspace_id and id = v_account_id and status = 'active'
  for update;
  if v_account.id is null then
    raise exception 'La cuenta seleccionada no existe o está inactiva.';
  end if;

  if coalesce(v_amount, 0) <= 0 or v_amount > v_goal.current_amount then
    raise exception 'La liberación debe ser mayor que cero y no exceder lo reservado en la meta ($%).',
      v_goal.current_amount;
  end if;

  update public.finance_goals
  set current_amount = current_amount - v_amount, updated_at = now()
  where id = v_goal.id;

  update public.finance_accounts
  set current_balance = current_balance + v_amount, updated_at = now()
  where id = v_account.id;

  insert into public.finance_movements (
    id, workspace_id, account_id, goal_id, kind, amount, reason, created_by
  )
  values (
    v_movement_id, v_workspace_id, v_account.id, v_goal.id, 'transfer', v_amount,
    coalesce(nullif(btrim(p_payload ->> 'reason'), ''), 'Liberación de meta: ' || v_goal.name),
    auth.uid()
  );

  update public.inventory_operations
  set response = jsonb_build_object('movement_id', v_movement_id, 'goal_id', v_goal.id, 'amount', v_amount)
  where id = v_operation_id;

  return jsonb_build_object('movement_id', v_movement_id, 'goal_id', v_goal.id, 'amount', v_amount);
end;
$$;

-- Reversion autorizada de un movimiento financiero: crea el asiento
-- contrario restaurando saldos y enlaza ambos movimientos.
create or replace function public.reverse_finance_movement(
  p_movement_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_movement public.finance_movements%rowtype;
  v_reversal_id uuid := gen_random_uuid();
  v_reason text;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  select * into v_movement
  from public.finance_movements
  where id = p_movement_id
  for update;

  if v_movement.id is null then
    raise exception 'El movimiento no existe.';
  end if;
  perform public.assert_finance_workspace(v_movement.workspace_id);
  if not public.has_finance_write_access(v_movement.workspace_id) then
    raise exception 'No tienes permisos para revertir movimientos.';
  end if;
  if v_movement.reversed_by_movement_id is not null then
    raise exception 'Este movimiento ya fue revertido.';
  end if;
  if v_movement.reversal_of_movement_id is not null then
    raise exception 'No puedes revertir una reversión.';
  end if;

  v_reason := concat_ws(' · ', 'Reversión', v_movement.reason, nullif(btrim(coalesce(p_reason, '')), ''));

  perform 1
  from public.finance_accounts
  where workspace_id = v_movement.workspace_id
    and id in (v_movement.account_id, v_movement.related_account_id)
  for update;

  if v_movement.goal_id is not null then
    -- Movimiento de meta: aportacion -> liberar, liberacion -> aportar.
    if (select reason from public.finance_movements where id = v_movement.id) ilike 'Liberación de meta:%' then
      update public.finance_accounts set current_balance = current_balance - v_movement.amount
      where id = v_movement.account_id and current_balance >= v_movement.amount;
      if not found then
        raise exception 'La cuenta ya no tiene fondos para revertir la liberación.';
      end if;
      update public.finance_goals set current_amount = current_amount + v_movement.amount where id = v_movement.goal_id;
    else
      update public.finance_goals set current_amount = current_amount - v_movement.amount
      where id = v_movement.goal_id and current_amount >= v_movement.amount;
      if not found then
        raise exception 'La meta ya no tiene lo reservado para revertir la aportación.';
      end if;
      update public.finance_accounts set current_balance = current_balance + v_movement.amount where id = v_movement.account_id;
    end if;
  elsif v_movement.kind = 'income' then
    update public.finance_accounts set current_balance = current_balance - v_movement.amount
    where id = v_movement.account_id and current_balance >= v_movement.amount;
    if not found then
      raise exception 'La cuenta ya no tiene fondos para revertir el ingreso.';
    end if;
  elsif v_movement.kind = 'expense' then
    update public.finance_accounts set current_balance = current_balance + v_movement.amount
    where id = v_movement.account_id;
  else
    -- Transferencia: vuelve a la cuenta origen desde la destino.
    update public.finance_accounts set current_balance = current_balance - v_movement.amount
    where id = v_movement.related_account_id and current_balance >= v_movement.amount;
    if not found then
      raise exception 'La cuenta destino ya no tiene fondos para revertir la transferencia.';
    end if;
    update public.finance_accounts set current_balance = current_balance + v_movement.amount
    where id = v_movement.account_id;
  end if;

  insert into public.finance_movements (
    id, workspace_id, account_id, related_account_id, goal_id, obligation_id,
    category_id, kind, amount, reason, created_by, reversal_of_movement_id
  )
  values (
    v_reversal_id, v_movement.workspace_id, v_movement.account_id,
    v_movement.related_account_id, v_movement.goal_id, v_movement.obligation_id,
    v_movement.category_id, v_movement.kind, v_movement.amount, v_reason,
    auth.uid(), v_movement.id
  );

  update public.finance_movements
  set reversed_by_movement_id = v_reversal_id
  where id = v_movement.id;

  return jsonb_build_object(
    'original_movement_id', v_movement.id,
    'reversal_movement_id', v_reversal_id,
    'amount', v_movement.amount
  );
end;
$$;

-- Borrado de cuentas: solo sin movimientos; con historial deben archivarse.
create or replace function public.delete_finance_account(p_account_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_account public.finance_accounts%rowtype;
  v_movements bigint;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  select * into v_account
  from public.finance_accounts
  where id = p_account_id
  for update;

  if v_account.id is null then
    raise exception 'La cuenta no existe.';
  end if;
  perform public.assert_finance_workspace(v_account.workspace_id);
  if not public.has_finance_write_access(v_account.workspace_id) then
    raise exception 'No tienes permisos para eliminar cuentas.';
  end if;

  select count(*) into v_movements
  from public.finance_movements
  where workspace_id = v_account.workspace_id
    and (account_id = v_account.id or related_account_id = v_account.id);

  if v_movements > 0 then
    raise exception 'La cuenta tiene % movimientos: desactívala en lugar de eliminarla.', v_movements;
  end if;

  delete from public.finance_accounts where id = v_account.id;
  return jsonb_build_object('deleted_account_id', v_account.id);
end;
$$;

revoke all on function public.release_finance_goal(jsonb) from public;
revoke all on function public.reverse_finance_movement(uuid, text) from public;
revoke all on function public.delete_finance_account(uuid) from public;
grant execute on function public.release_finance_goal(jsonb) to authenticated;
grant execute on function public.reverse_finance_movement(uuid, text) to authenticated;
grant execute on function public.delete_finance_account(uuid) to authenticated;
