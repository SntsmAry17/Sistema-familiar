-- Fase 8: integracion entre Tienda, Familia y Personal.
-- - Transferencia directa Familia <-> Personal (misma transaccion, enlazada).
-- - Aportacion de Tienda directa a una meta/fondo (efectivo compartido,
--   sin caja virtual ni jornada abierta).
-- - Gasto familiar/personal pagado directamente desde Tienda (no infla el
--   saldo disponible del espacio: el dinero nunca entra a su cuenta).
-- - Consumo en especie visible tambien para el espacio Personal.
-- Reutiliza add_cash_movement y el modelo finance_*; no crea tablas nuevas.

alter table public.finance_movements
  alter column account_id drop not null,
  add column if not exists related_finance_movement_id uuid references public.finance_movements(id) on delete set null;

comment on column public.finance_movements.account_id is 'Cuenta afectada. Nulo cuando el movimiento fue pagado directamente desde otro espacio (gasto directo) y nunca entro al saldo del espacio.';
comment on column public.finance_movements.related_finance_movement_id is 'Contraparte del movimiento en el otro espacio (transferencias Familia <-> Personal).';

-- Familia/Personal -> Familia/Personal.
create or replace function public.transfer_finance_to_finance(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_source_id uuid := (p_payload ->> 'source_workspace_id')::uuid;
  v_target_id uuid := (p_payload ->> 'target_workspace_id')::uuid;
  v_amount numeric := (p_payload ->> 'amount')::numeric;
  v_source_account_id uuid := (p_payload ->> 'source_account_id')::uuid;
  v_target_account_id uuid := (p_payload ->> 'target_account_id')::uuid;
  v_reason text := btrim(coalesce(p_payload ->> 'reason', ''));
  v_account public.finance_accounts%rowtype;
  v_out_id uuid := gen_random_uuid();
  v_in_id uuid := gen_random_uuid();
  v_operation_id uuid;
  v_existing jsonb;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  if v_source_id is null or v_target_id is null or v_source_id = v_target_id then
    raise exception 'Indica espacios de origen y destino distintos.';
  end if;
  perform public.assert_finance_workspace(v_source_id);
  perform public.assert_finance_workspace(v_target_id);
  if not public.has_finance_write_access(v_source_id) then
    raise exception 'No tienes permisos para retirar fondos del espacio origen.';
  end if;
  if not public.has_finance_write_access(v_target_id) then
    raise exception 'No tienes permisos para registrar ingresos en el espacio destino.';
  end if;

  select operation_id, existing_response
  into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_source_id,
    'transfer_finance_to_finance',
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
    v_reason := 'Transferencia entre espacios';
  end if;

  select * into v_account
  from public.finance_accounts
  where workspace_id = v_source_id
    and id = v_source_account_id
    and status = 'active'
  for update;
  if v_account.id is null then
    raise exception 'La cuenta de origen no existe o está inactiva.';
  end if;
  if v_account.current_balance < v_amount then
    raise exception 'La cuenta «%» no tiene fondos suficientes (saldo $%).', v_account.name, v_account.current_balance;
  end if;

  if not exists (
    select 1 from public.finance_accounts
    where workspace_id = v_target_id and id = v_target_account_id and status = 'active'
  ) then
    raise exception 'La cuenta de destino no existe o está inactiva.';
  end if;

  update public.finance_accounts
  set current_balance = current_balance - v_amount, updated_at = now()
  where id = v_source_account_id;

  update public.finance_accounts
  set current_balance = current_balance + v_amount, updated_at = now()
  where id = v_target_account_id;

  insert into public.finance_movements (
    id, workspace_id, account_id, kind, amount, reason,
    related_finance_movement_id, created_by
  )
  values
    (v_out_id, v_source_id, v_source_account_id, 'expense', v_amount, v_reason, v_in_id, auth.uid()),
    (v_in_id, v_target_id, v_target_account_id, 'income', v_amount, v_reason, v_out_id, auth.uid());

  update public.inventory_operations
  set response = jsonb_build_object(
    'source_movement_id', v_out_id,
    'target_movement_id', v_in_id,
    'amount', v_amount
  )
  where id = v_operation_id;

  return jsonb_build_object(
    'source_movement_id', v_out_id,
    'target_movement_id', v_in_id,
    'amount', v_amount
  );
end;
$$;

-- Tienda -> meta/fondo de Familia o Personal: el dinero entra a la cuenta
-- indicada y queda reservado en la meta (la reserva nunca crea saldo extra).
create or replace function public.transfer_store_to_goal(p_payload jsonb)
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
  v_goal_id uuid := (p_payload ->> 'goal_id')::uuid;
  v_reason text := btrim(coalesce(p_payload ->> 'reason', ''));
  v_goal public.finance_goals%rowtype;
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
    raise exception 'No tienes permisos para aportar a metas del espacio.';
  end if;

  select operation_id, existing_response
  into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_store_id,
    'transfer_store_to_goal',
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
    v_reason := 'Aportación de la tienda a la meta';
  end if;

  select type into v_finance_type from public.workspaces where id = v_finance_id;

  select * into v_goal
  from public.finance_goals
  where workspace_id = v_finance_id and id = v_goal_id and status = 'active'
  for update;
  if v_goal.id is null then
    raise exception 'La meta no existe o está inactiva.';
  end if;
  if v_goal.target_amount is not null and v_goal.current_amount + v_amount > v_goal.target_amount then
    raise exception 'La aportación excede el objetivo de la meta «%» (faltan $%).', v_goal.name, v_goal.target_amount - v_goal.current_amount;
  end if;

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
    where workspace_id = v_finance_id and id = v_finance_account_id and status = 'active'
  ) then
    raise exception 'Selecciona una cuenta válida del espacio destino.';
  end if;

  v_cash_movement_id := public.add_cash_movement(
    v_store_id, v_cash_account_id, null, 'manual_out', -v_amount, v_reason
  );

  update public.cash_movements
  set outflow_kind = case v_finance_type when 'family' then 'family_expense' else 'personal_expense' end
  where id = v_cash_movement_id;

  update public.finance_accounts
  set current_balance = current_balance + v_amount, updated_at = now()
  where id = v_finance_account_id;

  update public.finance_goals
  set current_amount = current_amount + v_amount, updated_at = now()
  where id = v_goal.id;

  insert into public.finance_movements (
    id, workspace_id, account_id, goal_id, kind, amount, reason,
    source_cash_movement_id, created_by
  )
  values (
    v_movement_id, v_finance_id, v_finance_account_id, v_goal.id,
    'income', v_amount, v_reason, v_cash_movement_id, auth.uid()
  );

  update public.inventory_operations
  set response = jsonb_build_object(
    'cash_movement_id', v_cash_movement_id,
    'finance_movement_id', v_movement_id,
    'goal_id', v_goal.id,
    'amount', v_amount
  )
  where id = v_operation_id;

  return jsonb_build_object(
    'cash_movement_id', v_cash_movement_id,
    'finance_movement_id', v_movement_id,
    'goal_id', v_goal.id,
    'amount', v_amount
  );
end;
$$;

-- Gasto de Familia/Personal pagado directamente desde la Tienda: sale del
-- efectivo comercial y queda registrado como gasto del espacio SIN entrar a
-- su saldo disponible (account_id nulo).
create or replace function public.pay_finance_expense_from_store(p_payload jsonb)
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
    raise exception 'No tienes permisos para registrar gastos en el espacio.';
  end if;

  select operation_id, existing_response
  into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_store_id,
    'pay_finance_expense_from_store',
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
    raise exception 'Indica el concepto del gasto.';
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
  if nullif(p_payload ->> 'category_id', '') is not null and not exists (
    select 1 from public.finance_categories
    where workspace_id = v_finance_id and id = (p_payload ->> 'category_id')::uuid and kind = 'expense'
  ) then
    raise exception 'La categoría de gasto no pertenece a este espacio.';
  end if;

  v_cash_movement_id := public.add_cash_movement(
    v_store_id, v_cash_account_id, null, 'manual_out', -v_amount, v_reason
  );

  update public.cash_movements
  set outflow_kind = case v_finance_type when 'family' then 'family_expense' else 'personal_expense' end
  where id = v_cash_movement_id;

  insert into public.finance_movements (
    id, workspace_id, account_id, category_id, kind, amount, reason,
    source_cash_movement_id, created_by
  )
  values (
    v_movement_id, v_finance_id, null,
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

-- Consumo en especie de la tienda del hogar, visible desde Familia o Personal.
create or replace function public.get_family_store_consumption(p_workspace_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(row_to_json(bucket) order by bucket.occurred_at desc), '[]'::jsonb)
  from (
    select
      im.id,
      im.created_at as occurred_at,
      p.name as product_name,
      im.base_quantity as quantity,
      im.movement_type::text as kind,
      coalesce(imc.total_cost, 0) as total_cost,
      im.reason
    from public.inventory_movements im
    join public.products p
      on p.workspace_id = im.workspace_id and p.id = im.product_id
    left join public.inventory_movement_costs imc on imc.movement_id = im.id
    where im.workspace_id = (
        select sw.id from public.workspaces sw
        where sw.household_id = (select household_id from public.workspaces where id = p_workspace_id)
          and sw.type = 'store'
        limit 1
      )
      and im.movement_type = case
        when (select type from public.workspaces where id = p_workspace_id) = 'personal'
          then 'personal_consumption'::public.inventory_movement_type
        else 'family_consumption'::public.inventory_movement_type
      end
    order by im.created_at desc
    limit 50
  ) bucket
  where public.has_workspace_access(p_workspace_id)
    and (select type from public.workspaces where id = p_workspace_id) in ('family', 'personal');
$$;

revoke all on function public.transfer_finance_to_finance(jsonb) from public;
revoke all on function public.transfer_store_to_goal(jsonb) from public;
revoke all on function public.pay_finance_expense_from_store(jsonb) from public;
revoke all on function public.get_family_store_consumption(uuid) from public;

grant execute on function public.transfer_finance_to_finance(jsonb) to authenticated;
grant execute on function public.transfer_store_to_goal(jsonb) to authenticated;
grant execute on function public.pay_finance_expense_from_store(jsonb) to authenticated;
grant execute on function public.get_family_store_consumption(uuid) to authenticated;

comment on function public.transfer_finance_to_finance(jsonb) is 'Transferencia autorizada Familia <-> Personal: salida y entrada en la misma transacción, enlazadas por related_finance_movement_id.';
comment on function public.transfer_store_to_goal(jsonb) is 'Aportación del efectivo comercial compartido directo a una meta/fondo: entra a la cuenta y queda reservado, sin caja virtual ni jornada.';
comment on function public.pay_finance_expense_from_store(jsonb) is 'Gasto de Familia/Personal pagado desde la tienda: baja el efectivo comercial y registra el gasto sin aumentar el saldo disponible del espacio.';
