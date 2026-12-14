-- Fase 11 (roadmap 9): simulaciones financieras. Cada ejecución calcula un
-- resultado y lo archiva como escenario reproducible; incluye el simulador
-- de remuneraciones (porcentaje del margen del período de la tienda) y el
-- plan de ahorro hacia una meta.

create table if not exists public.finance_simulations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('savings_plan', 'remuneration', 'expense_impact')),
  params jsonb not null default '{}'::jsonb,
  result jsonb not null default '{}'::jsonb,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists finance_simulations_workspace_idx
  on public.finance_simulations (workspace_id, created_at desc);

alter table public.finance_simulations enable row level security;

drop policy if exists finance_simulations_select on public.finance_simulations;
create policy finance_simulations_select on public.finance_simulations
  for select using (public.has_workspace_access(workspace_id));

grant select on public.finance_simulations to authenticated;

-- Ejecuta y archiva una simulacion. Params por kind:
--   savings_plan: { target_amount, monthly_contribution, current_amount? }
--   remuneration: { store_workspace_id, share_percent, from?, to? }
--   expense_impact: { monthly_expense, reduction_percent, months }
create or replace function public.run_finance_simulation(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_kind text := p_payload ->> 'kind';
  v_params jsonb := coalesce(p_payload -> 'params', '{}'::jsonb);
  v_name text := btrim(coalesce(p_payload ->> 'name', ''));
  v_result jsonb;
  v_id uuid := gen_random_uuid();
  v_target numeric;
  v_monthly numeric;
  v_current numeric;
  v_months integer;
  v_share numeric;
  v_summary jsonb;
  v_expense numeric;
  v_reduction numeric;
  v_saved numeric;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  perform public.assert_finance_workspace(v_workspace_id);
  if not public.has_workspace_access(v_workspace_id) then
    raise exception 'No tienes acceso a este espacio.';
  end if;

  if v_kind = 'savings_plan' then
    v_target := (v_params ->> 'target_amount')::numeric;
    v_monthly := (v_params ->> 'monthly_contribution')::numeric;
    v_current := coalesce((v_params ->> 'current_amount')::numeric, 0);
    if coalesce(v_target, 0) <= 0 or coalesce(v_monthly, 0) <= 0 then
      raise exception 'Indica el objetivo y la aportación mensual.';
    end if;
    if v_current > v_target then
      raise exception 'El monto actual no puede exceder el objetivo.';
    end if;
    v_months := ceil((v_target - v_current) / v_monthly);
    v_result := jsonb_build_object(
      'target_amount', v_target,
      'current_amount', v_current,
      'monthly_contribution', v_monthly,
      'months_needed', v_months,
      'estimated_completion', (date_trunc('month', current_date) + (v_months || ' months')::interval)::date
    );

  elsif v_kind = 'remuneration' then
    v_share := (v_params ->> 'share_percent')::numeric;
    if coalesce(v_share, 0) <= 0 or v_share > 100 then
      raise exception 'El porcentaje debe estar entre 0 y 100.';
    end if;
    v_summary := public.get_accounting_summary(
      (v_params ->> 'store_workspace_id')::uuid,
      nullif(v_params ->> 'from', '')::timestamptz,
      nullif(v_params ->> 'to', '')::timestamptz
    );
    v_result := jsonb_build_object(
      'store_gross_profit', v_summary ->> 'gross_profit',
      'share_percent', v_share,
      'proposed_amount', round(((v_summary ->> 'gross_profit')::numeric) * v_share / 100, 2),
      'period_from', v_summary ->> 'from',
      'period_to', v_summary ->> 'to'
    );

  elsif v_kind = 'expense_impact' then
    v_expense := (v_params ->> 'monthly_expense')::numeric;
    v_reduction := (v_params ->> 'reduction_percent')::numeric;
    v_months := coalesce((v_params ->> 'months')::integer, 12);
    if coalesce(v_expense, 0) <= 0 or coalesce(v_reduction, 0) <= 0 or v_reduction > 100 or v_months <= 0 then
      raise exception 'Indica gasto mensual, porcentaje de reducción y meses válidos.';
    end if;
    v_saved := round(v_expense * v_reduction / 100 * v_months, 2);
    v_result := jsonb_build_object(
      'monthly_expense', v_expense,
      'reduction_percent', v_reduction,
      'months', v_months,
      'monthly_saving', round(v_expense * v_reduction / 100, 2),
      'total_saved', v_saved
    );
  else
    raise exception 'Tipo de simulación no soportado.';
  end if;

  if v_name = '' then
    v_name := v_kind;
  end if;

  insert into public.finance_simulations (id, workspace_id, name, kind, params, result, created_by)
  values (v_id, v_workspace_id, v_name, v_kind, v_params, v_result, auth.uid());

  return jsonb_build_object('simulation_id', v_id, 'result', v_result);
end;
$$;

revoke all on function public.run_finance_simulation(jsonb) from public;
grant execute on function public.run_finance_simulation(jsonb) to authenticated;

comment on table public.finance_simulations is 'Escenarios simulados del espacio: plan de ahorro, remuneración e impacto de reducción de gastos.';
