-- Fase 6 (espacio Familia): metas sin objetivo monetario, presupuestos
-- semanales/personalizados, categorias semilla, aportaciones desde la
-- tienda y consumo familiar de mercancia visible desde Familia.

-- Metas sin objetivo obligatorio ni fecha límite.
alter table public.finance_goals alter column target_amount drop not null;
alter table public.finance_goals drop constraint if exists finance_goals_target_amount_check;
alter table public.finance_goals add constraint finance_goals_target_amount_check
  check (target_amount is null or target_amount > 0);
alter table public.finance_goals drop constraint if exists finance_goals_check;
alter table public.finance_goals add constraint finance_goals_check
  check (target_amount is null or current_amount <= target_amount);

-- Presupuestos semanales, mensuales y personalizados.
alter table public.finance_budgets
  add column if not exists period_kind text not null default 'monthly'
    check (period_kind in ('weekly', 'monthly', 'custom')),
  add column if not exists period_end date;

-- Categorias semilla para espacios family/personal existentes.
insert into public.finance_categories (workspace_id, name, kind, created_by)
select w.id, v.name, v.kind::public.finance_category_kind, m.user_id
from public.workspaces w
cross join lateral (
  select wm.user_id
  from public.workspace_memberships wm
  where wm.workspace_id = w.id
  order by wm.created_at
  limit 1
) m
cross join (values
  ('Alimentación', 'expense'), ('Vivienda', 'expense'), ('Servicios', 'expense'),
  ('Educación', 'expense'), ('Transporte', 'expense'), ('Salud', 'expense'),
  ('Compras', 'expense'), ('Otros', 'expense'),
  ('Salario', 'income'), ('Aportación de tienda', 'income'),
  ('Aportación de integrante', 'income'), ('Ingreso externo', 'income'), ('Otros ingresos', 'income')
) v(name, kind)
where w.type in ('family', 'personal')
on conflict (workspace_id, kind, name) do nothing;

-- Metas: objetivo opcional al crear.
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
  v_target numeric := nullif(p_payload ->> 'target_amount', '')::numeric;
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
      target_amount = case
        when (p_payload ? 'target_amount') then greatest(coalesce(v_target, target_amount), current_amount)
        else target_amount
      end,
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
    if v_name = '' then
      raise exception 'Introduce el nombre de la meta.';
    end if;
    if v_target is not null and v_target <= 0 then
      raise exception 'El monto objetivo debe ser mayor que cero.';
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

-- Aportacion a meta: solo limita cuando existe objetivo.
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

  if coalesce(v_amount, 0) <= 0
     or (v_goal.target_amount is not null and v_amount > v_goal.target_amount - v_goal.current_amount) then
    raise exception 'La aportación debe ser mayor que cero y no exceder lo pendiente de la meta.';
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

-- Presupuestos con tipo de periodo.
create or replace function public.save_finance_budget(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_category_id uuid := (p_payload ->> 'category_id')::uuid;
  v_kind text := coalesce(nullif(btrim(p_payload ->> 'period_kind'), ''), 'monthly');
  v_month date := coalesce(
    nullif(p_payload ->> 'period_month', '')::date,
    case v_kind
      when 'weekly' then date_trunc('week', current_date)::date
      else date_trunc('month', current_date)::date
    end
  );
  v_end date := nullif(p_payload ->> 'period_end', '')::date;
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
  if v_kind not in ('weekly', 'monthly', 'custom') then
    raise exception 'Tipo de periodo no válido.';
  end if;
  if v_category_id is null or coalesce(v_limit, 0) <= 0 then
    raise exception 'Indica la categoría y un límite mayor que cero.';
  end if;
  if v_kind = 'custom' and (v_end is null or v_end < v_month) then
    raise exception 'Indica la fecha final del presupuesto personalizado.';
  end if;
  if not exists (
    select 1 from public.finance_categories
    where workspace_id = v_workspace_id and id = v_category_id and kind = 'expense'
  ) then
    raise exception 'El presupuesto solo aplica a categorías de gasto.';
  end if;

  insert into public.finance_budgets (
    workspace_id, category_id, period_month, period_kind, period_end, limit_amount, notes, created_by
  )
  values (
    v_workspace_id, v_category_id, v_month, v_kind, v_end, v_limit,
    nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''), auth.uid()
  )
  on conflict (workspace_id, category_id, period_month) do update
    set limit_amount = excluded.limit_amount,
        period_kind = excluded.period_kind,
        period_end = excluded.period_end,
        notes = coalesce(excluded.notes, public.finance_budgets.notes),
        updated_at = now()
  returning id into v_budget_id;

  return jsonb_build_object('budget_id', v_budget_id, 'period_month', v_month);
end;
$$;

-- Resumen: presupuestos evaluados en su propio periodo y aportaciones
-- que llegaron desde la tienda.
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
  v_store_contributions numeric := 0;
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
      b.period_kind,
      b.period_month,
      b.period_end,
      coalesce((
        select round(sum(m.amount), 2)
        from public.finance_movements m
        where m.workspace_id = b.workspace_id
          and m.kind = 'expense'
          and m.category_id = b.category_id
          and m.occurred_at >= b.period_month::timestamptz
          and m.occurred_at < (case b.period_kind
            when 'weekly' then b.period_month + 7
            when 'custom' then b.period_end + 1
            else (b.period_month + interval '1 month')::date
          end)::timestamptz
      ), 0) as spent_amount
    from public.finance_budgets b
    join public.finance_categories c on c.id = b.category_id
    where b.workspace_id = p_workspace_id
      and b.period_month <= current_date
      and current_date < case b.period_kind
        when 'weekly' then b.period_month + 7
        when 'custom' then coalesce(b.period_end, b.period_month) + 1
        else (b.period_month + interval '1 month')::date
      end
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

  -- Dinero que llegó desde la tienda en el período (transferencias
  -- registradas con referencia al movimiento de caja comercial).
  select coalesce(sum(m.amount), 0)
  into v_store_contributions
  from public.finance_movements m
  where m.workspace_id = p_workspace_id
    and m.kind = 'income'
    and m.source_cash_movement_id is not null
    and m.occurred_at >= v_from and m.occurred_at < v_to;

  return jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'accounts', v_accounts,
    'income_by_category', v_income,
    'expense_by_category', v_expense,
    'budgets', v_budgets,
    'goals', v_goals,
    'obligations', v_obligations,
    'store_contributions', v_store_contributions
  );
end;
$$;

-- Consumo familiar de mercancia de la tienda del hogar: vista de solo
-- lectura con valor económico cuando se conoce. No genera venta ni
-- salida monetaria adicional.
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
      and im.movement_type = 'family_consumption'
    order by im.created_at desc
    limit 50
  ) bucket
  where public.has_workspace_access(p_workspace_id)
    and (select type from public.workspaces where id = p_workspace_id) = 'family';
$$;

revoke all on function public.save_finance_goal(jsonb) from public;
revoke all on function public.contribute_finance_goal(jsonb) from public;
revoke all on function public.save_finance_budget(jsonb) from public;
revoke all on function public.get_finance_summary(uuid, timestamptz, timestamptz) from public;
revoke all on function public.get_family_store_consumption(uuid) from public;
grant execute on function public.save_finance_goal(jsonb) to authenticated;
grant execute on function public.contribute_finance_goal(jsonb) to authenticated;
grant execute on function public.save_finance_budget(jsonb) to authenticated;
grant execute on function public.get_finance_summary(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function public.get_family_store_consumption(uuid) to authenticated;
