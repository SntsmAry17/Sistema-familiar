-- Fase 4: contabilidad comercial. Categorias de gasto configurables,
-- obligaciones periodicas comerciales, reversiones autorizadas de
-- movimientos de efectivo y resumen contable ampliado (devoluciones,
-- gastos operativos, resultado operativo, activos valorados).

create table if not exists public.store_expense_categories (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  status public.entity_status not null default 'active',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (workspace_id, name)
);
alter table public.store_expense_categories enable row level security;
drop policy if exists store_expense_categories_select on public.store_expense_categories;
create policy store_expense_categories_select on public.store_expense_categories
  for select using (public.has_workspace_access(workspace_id));
drop policy if exists store_expense_categories_write on public.store_expense_categories;
create policy store_expense_categories_write on public.store_expense_categories
  for all using (public.has_store_manage_access(workspace_id))
  with check (public.has_store_manage_access(workspace_id));

insert into public.store_expense_categories (workspace_id, name)
select w.id, v.name
from public.workspaces w
cross join (values
  ('Electricidad'), ('Transporte'), ('Limpieza'), ('Mantenimiento'),
  ('Servicios'), ('Materiales'), ('Otros')
) v(name)
where w.type = 'store'
on conflict (workspace_id, name) do nothing;

create table if not exists public.store_expense_obligations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  category text,
  expected_amount numeric(14, 2) not null check (expected_amount > 0),
  frequency text not null default 'monthly'
    check (frequency in ('weekly', 'biweekly', 'monthly', 'quarterly', 'yearly')),
  next_due_date date,
  status public.entity_status not null default 'active',
  notes text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.store_expense_obligations enable row level security;
drop policy if exists store_expense_obligations_select on public.store_expense_obligations;
create policy store_expense_obligations_select on public.store_expense_obligations
  for select using (public.has_workspace_access(workspace_id));
drop policy if exists store_expense_obligations_write on public.store_expense_obligations;
create policy store_expense_obligations_write on public.store_expense_obligations
  for all using (public.has_store_manage_access(workspace_id))
  with check (public.has_store_manage_access(workspace_id));

alter table public.cash_movements
  add column if not exists expense_category text,
  add column if not exists expense_obligation_id uuid references public.store_expense_obligations(id),
  add column if not exists reversal_of_movement_id uuid references public.cash_movements(id),
  add column if not exists reversed_by_movement_id uuid;

-- Alta/edicion de obligaciones periodicas comerciales.
create or replace function public.save_store_expense_obligation(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_id uuid := nullif(p_payload ->> 'id', '')::uuid;
  v_row public.store_expense_obligations%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  perform public.assert_store_workspace(v_workspace_id);
  if not public.has_store_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para gestionar obligaciones.';
  end if;

  if v_id is not null then
    update public.store_expense_obligations
    set name = coalesce(nullif(btrim(p_payload ->> 'name'), ''), name),
        category = coalesce(nullif(btrim(p_payload ->> 'category'), ''), category),
        expected_amount = coalesce(nullif(p_payload ->> 'expected_amount', '')::numeric, expected_amount),
        frequency = coalesce(nullif(btrim(p_payload ->> 'frequency'), ''), frequency),
        next_due_date = coalesce(nullif(p_payload ->> 'next_due_date', '')::date, next_due_date),
        status = coalesce((p_payload ->> 'status')::public.entity_status, status),
        notes = coalesce(nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''), notes),
        updated_at = now()
    where workspace_id = v_workspace_id and id = v_id
    returning * into v_row;
    if v_row.id is null then
      raise exception 'La obligación no existe.';
    end if;
  else
    insert into public.store_expense_obligations (
      workspace_id, name, category, expected_amount, frequency, next_due_date, notes, created_by
    ) values (
      v_workspace_id,
      btrim(p_payload ->> 'name'),
      nullif(btrim(p_payload ->> 'category'), ''),
      (p_payload ->> 'expected_amount')::numeric,
      coalesce(nullif(btrim(p_payload ->> 'frequency'), ''), 'monthly'),
      nullif(p_payload ->> 'next_due_date', '')::date,
      nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''),
      auth.uid()
    )
    returning * into v_row;
  end if;

  return jsonb_build_object('obligation_id', v_row.id);
end;
$$;

-- Reversion autorizada de un movimiento de efectivo: crea el asiento
-- contrario y enlaza ambos. El original nunca se elimina.
create or replace function public.reverse_cash_movement(
  p_movement_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_movement public.cash_movements%rowtype;
  v_reversal_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  select * into v_movement
  from public.cash_movements
  where id = p_movement_id
  for update;

  if v_movement.id is null then
    raise exception 'El movimiento no existe.';
  end if;
  if not public.has_store_manage_access(v_movement.workspace_id) then
    raise exception 'No tienes permisos para revertir movimientos.';
  end if;
  if v_movement.reversed_by_movement_id is not null then
    raise exception 'Este movimiento ya fue revertido.';
  end if;
  if v_movement.reversal_of_movement_id is not null then
    raise exception 'No puedes revertir una reversión.';
  end if;

  v_reversal_id := public.add_cash_movement(
    v_movement.workspace_id,
    v_movement.cash_account_id,
    null,
    case when v_movement.amount < 0 then 'manual_in'::public.cash_movement_type else 'manual_out'::public.cash_movement_type end,
    -v_movement.amount,
    concat_ws(' · ', 'Reversión', v_movement.reason, nullif(btrim(coalesce(p_reason, '')), ''))
  );

  update public.cash_movements
  set reversal_of_movement_id = v_movement.id
  where id = v_reversal_id;

  update public.cash_movements
  set reversed_by_movement_id = v_reversal_id
  where id = v_movement.id;

  return jsonb_build_object(
    'original_movement_id', v_movement.id,
    'reversal_movement_id', v_reversal_id,
    'amount', -v_movement.amount
  );
end;
$$;

-- Salidas de caja con categoria de gasto y obligacion periodica.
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
  v_category text := nullif(btrim(p_payload ->> 'expense_category'), '');
  v_obligation_id uuid := nullif(p_payload ->> 'expense_obligation_id', '')::uuid;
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
    v_category,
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
  set outflow_kind = v_kind,
      expense_category = case when v_kind = 'business_expense' then v_category else null end,
      expense_obligation_id = v_obligation_id
  where id = v_movement_id;

  -- La categoria usada queda disponible para futuras salidas.
  if v_kind = 'business_expense' and v_category is not null then
    insert into public.store_expense_categories (workspace_id, name, created_by)
    values (v_workspace_id, v_category, auth.uid())
    on conflict (workspace_id, name) do nothing;
  end if;

  -- Registrar el pago real avanza la proxima fecha de la obligacion.
  if v_obligation_id is not null then
    update public.store_expense_obligations
    set next_due_date = (coalesce(next_due_date, current_date) + case frequency
          when 'weekly' then interval '7 days'
          when 'biweekly' then interval '14 days'
          when 'monthly' then interval '1 month'
          when 'quarterly' then interval '3 months'
          when 'yearly' then interval '1 year'
        end)::date,
        updated_at = now()
    where workspace_id = v_workspace_id
      and id = v_obligation_id
      and status = 'active';
  end if;

  update public.inventory_operations
  set response = jsonb_build_object('cash_movement_id', v_movement_id)
  where id = v_operation_id;

  return jsonb_build_object('cash_movement_id', v_movement_id);
end;
$$;

-- Resumen contable ampliado: devoluciones, ventas netas, gastos operativos
-- por categoria, resultado operativo y posicion de activos/obligaciones.
create or replace function public.get_accounting_summary(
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
  v_sales record;
  v_returns numeric := 0;
  v_cogs numeric := 0;
  v_uncosted bigint := 0;
  v_inflows jsonb;
  v_outflows jsonb;
  v_expense_by_category jsonb;
  v_operating_expenses numeric := 0;
  v_purchases record;
  v_ebalance record;
  v_cxc numeric := 0;
  v_cxp numeric := 0;
  v_assets record;
  v_obligations record;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  if p_workspace_id is null or not public.has_store_sales_access(p_workspace_id) then
    raise exception 'No tienes permisos para consultar la contabilidad.';
  end if;
  if v_to <= v_from then
    raise exception 'El rango de fechas no es válido.';
  end if;

  -- Ventas brutas y devoluciones del período.
  select
    count(*) as count,
    coalesce(sum(total_amount), 0) as gross,
    coalesce(sum(balance_due), 0) as credit
  into v_sales
  from public.sales
  where workspace_id = p_workspace_id
    and completed_at >= v_from
    and completed_at < v_to;

  select coalesce(sum(total_return_amount), 0)
  into v_returns
  from public.sale_returns
  where workspace_id = p_workspace_id
    and created_at >= v_from
    and created_at < v_to;

  -- Coste de ventas: precio de coste del movimiento asociado a cada línea,
  -- neto de las unidades devueltas. Líneas sin coste marcan el resultado
  -- como incompleto en lugar de contarse a cero.
  select
    coalesce(sum(greatest(si.base_quantity - si.returned_quantity * si.conversion_factor, 0) * cost.unit_cost), 0),
    count(*) filter (where cost.movement_id is null)
  into v_cogs, v_uncosted
  from public.sale_items si
  join public.sales s on s.workspace_id = si.workspace_id and s.id = si.sale_id
  left join public.inventory_movement_costs cost on cost.movement_id = si.movement_id
  where si.workspace_id = p_workspace_id
    and s.completed_at >= v_from
    and s.completed_at < v_to;

  -- Entradas de efectivo por tipo de movimiento.
  select coalesce(jsonb_object_agg(bucket.movement_type, bucket.total), '{}'::jsonb)
  into v_inflows
  from (
    select movement_type, round(sum(amount), 2) as total
    from public.cash_movements
    where workspace_id = p_workspace_id
      and amount > 0
      and created_at >= v_from
      and created_at < v_to
    group by movement_type
  ) bucket;

  -- Salidas de efectivo clasificadas (outflow_kind) o por tipo.
  select coalesce(jsonb_object_agg(bucket.kind, bucket.total), '{}'::jsonb)
  into v_outflows
  from (
    select coalesce(outflow_kind, movement_type::text) as kind, round(sum(-amount), 2) as total
    from public.cash_movements
    where workspace_id = p_workspace_id
      and amount < 0
      and created_at >= v_from
      and created_at < v_to
    group by coalesce(outflow_kind, movement_type::text)
  ) bucket;

  -- Gastos operativos por categoría.
  select coalesce(jsonb_object_agg(bucket.category, bucket.total), '{}'::jsonb),
         coalesce(sum(bucket.total), 0)
  into v_expense_by_category, v_operating_expenses
  from (
    select coalesce(nullif(btrim(expense_category), ''), 'Sin categoría') as category,
           round(sum(-amount), 2) as total
    from public.cash_movements
    where workspace_id = p_workspace_id
      and amount < 0
      and outflow_kind = 'business_expense'
      and created_at >= v_from
      and created_at < v_to
    group by 1
  ) bucket;

  -- Compras del período.
  select
    count(*) as count,
    coalesce(sum(total_amount), 0) as total,
    coalesce(sum(paid_amount), 0) as paid
  into v_purchases
  from public.purchases
  where workspace_id = p_workspace_id
    and purchased_at >= v_from
    and purchased_at < v_to;

  -- Saldo electrónico: inversión y consumo del período.
  select
    coalesce(sum(case when kind = 'purchase' then balance_amount else 0 end), 0) as invested,
    coalesce(sum(case when kind = 'purchase' then coalesce(cost_amount, 0) else 0 end), 0) as invested_cost,
    coalesce(sum(case when kind = 'consumption' then balance_amount else 0 end), 0) as consumed,
    coalesce(sum(case when kind = 'consumption' then coalesce(cost_amount, 0) else 0 end), 0) as consumed_cost
  into v_ebalance
  from public.recharge_ebalance_movements
  where workspace_id = p_workspace_id
    and created_at >= v_from
    and created_at < v_to;

  -- Posición actual de cuentas.
  select coalesce(sum(remaining_amount), 0) into v_cxc
  from public.customer_debts
  where workspace_id = p_workspace_id and status = 'pending';

  select coalesce(sum(original_amount - paid_amount), 0) into v_cxp
  from public.supplier_debts
  where workspace_id = p_workspace_id and status = 'active';

  -- Activos: efectivo compartido, fondos, inventario y saldo electrónico
  -- valorados. El efectivo de cajones de venta cuenta dentro del cajón.
  select
    coalesce(sum(ca.current_balance) filter (where ca.is_shared_cash), 0) as shared_cash,
    coalesce(sum(ca.current_balance) filter (where ca.account_type = 'sales_drawer'), 0) as drawers,
    coalesce(sum(ca.current_balance) filter (where not ca.is_shared_cash and ca.account_type <> 'sales_drawer'), 0) as funds,
    (select coalesce(sum(pi.quantity * coalesce(pv.average_cost, 0)), 0)
     from public.product_inventory pi
     join public.products p on p.workspace_id = pi.workspace_id and p.id = pi.product_id and p.status = 'active'
     left join public.product_valuations pv on pv.workspace_id = pi.workspace_id and pv.product_id = pi.product_id
     where pi.workspace_id = p_workspace_id) as inventory_value,
    (select coalesce(sum(re.current_balance), 0)
     from public.recharge_ebalances re
     where re.workspace_id = p_workspace_id and re.status = 'active') as ebalance_value
  into v_assets
  from public.cash_accounts ca
  where ca.workspace_id = p_workspace_id
    and ca.status = 'active';

  select count(*) as count, coalesce(sum(expected_amount), 0) as amount
  into v_obligations
  from public.store_expense_obligations
  where workspace_id = p_workspace_id and status = 'active';

  return jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'sales_count', v_sales.count,
    'gross_sales', v_sales.gross,
    'returns_total', v_returns,
    'net_sales', v_sales.gross - v_returns,
    'credit_sales', v_sales.credit,
    'cogs', round(v_cogs, 2),
    'uncosted_items', v_uncosted,
    'gross_profit', round(v_sales.gross - v_returns - v_cogs, 2),
    'operating_expenses', v_operating_expenses,
    'expense_by_category', v_expense_by_category,
    'operating_result', round(v_sales.gross - v_returns - v_cogs - v_operating_expenses, 2),
    'cash_inflows', v_inflows,
    'cash_outflows', v_outflows,
    'purchases_count', v_purchases.count,
    'purchases_total', v_purchases.total,
    'purchases_paid', v_purchases.paid,
    'ebalance_invested', v_ebalance.invested,
    'ebalance_invested_cost', v_ebalance.invested_cost,
    'ebalance_consumed', v_ebalance.consumed,
    'ebalance_consumed_cost', v_ebalance.consumed_cost,
    'receivables_pending', v_cxc,
    'payables_pending', v_cxp,
    'shared_cash', v_assets.shared_cash,
    'drawers_cash', v_assets.drawers,
    'funds_total', v_assets.funds,
    'inventory_value', v_assets.inventory_value,
    'ebalance_value', v_assets.ebalance_value,
    'recurring_obligations_count', v_obligations.count,
    'recurring_obligations_amount', v_obligations.amount
  );
end;
$$;

revoke all on function public.save_store_expense_obligation(jsonb) from public;
revoke all on function public.reverse_cash_movement(uuid, text) from public;
revoke all on function public.register_cash_outflow(jsonb) from public;
revoke all on function public.get_accounting_summary(uuid, timestamptz, timestamptz) from public;
grant execute on function public.save_store_expense_obligation(jsonb) to authenticated;
grant execute on function public.reverse_cash_movement(uuid, text) to authenticated;
grant execute on function public.register_cash_outflow(jsonb) to authenticated;
grant execute on function public.get_accounting_summary(uuid, timestamptz, timestamptz) to authenticated;
