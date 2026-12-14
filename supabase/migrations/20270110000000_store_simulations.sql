-- Fase 10: simulaciones comerciales sobre la misma tabla finance_simulations
-- (workspace-scoped). Las simulaciones nunca tocan datos reales: solo calculan
-- y archivan el escenario. No se inventan tasas ni condiciones.

alter table public.finance_simulations
  drop constraint if exists finance_simulations_kind_check;
alter table public.finance_simulations
  add constraint finance_simulations_kind_check check (kind in (
    'savings_plan', 'remuneration', 'expense_impact',
    'price_margin', 'purchase_plan', 'sales_variation'
  ));

-- Permitir eliminar escenarios guardados (solo miembros del espacio).
drop policy if exists finance_simulations_delete on public.finance_simulations;
create policy finance_simulations_delete on public.finance_simulations
  for delete using (public.has_workspace_access(workspace_id));
grant delete on public.finance_simulations to authenticated;

-- Simulaciones comerciales. Params por kind:
--   price_margin:    { cost, current_price, new_price, monthly_quantity }
--   purchase_plan:   { quantity, unit_cost, sale_price, expected_sales_quantity? }
--   sales_variation: { base_sales, variation_percent, margin_percent }
create or replace function public.run_store_simulation(p_payload jsonb)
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
  v_cost numeric;
  v_price numeric;
  v_new_price numeric;
  v_qty numeric;
  v_amount numeric;
  v_percent numeric;
  v_expected numeric;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  perform public.assert_store_workspace(v_workspace_id);
  if not public.has_workspace_access(v_workspace_id) then
    raise exception 'No tienes acceso a este espacio.';
  end if;

  if v_kind = 'price_margin' then
    v_cost := (v_params ->> 'cost')::numeric;
    v_price := (v_params ->> 'current_price')::numeric;
    v_new_price := (v_params ->> 'new_price')::numeric;
    v_qty := coalesce((v_params ->> 'monthly_quantity')::numeric, 0);
    if v_cost is null or v_cost < 0 or coalesce(v_new_price, 0) <= 0 or v_qty < 0 then
      raise exception 'Indica coste, precio nuevo y cantidad válidos.';
    end if;
    v_result := jsonb_build_object(
      'cost', v_cost,
      'current_price', v_price,
      'new_price', v_new_price,
      'monthly_quantity', v_qty,
      'unit_margin', round(v_new_price - v_cost, 2),
      'margin_percent', case when v_new_price > 0 then round((v_new_price - v_cost) / v_new_price * 100, 2) else 0 end,
      'monthly_profit', round((v_new_price - v_cost) * v_qty, 2),
      'current_monthly_profit', case when v_price is not null then round((v_price - v_cost) * v_qty, 2) else null end,
      'profit_delta', case when v_price is not null then round((v_new_price - v_price) * v_qty, 2) else null end,
      'profitable', v_new_price > v_cost
    );

  elsif v_kind = 'purchase_plan' then
    v_qty := (v_params ->> 'quantity')::numeric;
    v_cost := (v_params ->> 'unit_cost')::numeric;
    v_price := coalesce((v_params ->> 'sale_price')::numeric, 0);
    v_expected := coalesce((v_params ->> 'expected_sales_quantity')::numeric, v_qty);
    if coalesce(v_qty, 0) <= 0 or coalesce(v_cost, 0) <= 0 or v_expected < 0 then
      raise exception 'Indica cantidad, coste unitario y ventas esperadas válidas.';
    end if;
    v_result := jsonb_build_object(
      'quantity', v_qty,
      'unit_cost', v_cost,
      'sale_price', v_price,
      'expected_sales_quantity', v_expected,
      'investment', round(v_qty * v_cost, 2),
      'projected_revenue', round(v_expected * v_price, 2),
      'projected_profit', round(v_expected * v_price - v_qty * v_cost, 2),
      'margin_percent', case when v_price > 0 then round((v_price - v_cost) / v_price * 100, 2) else null end,
      'breakeven_units', case when v_price > v_cost then ceil(v_qty * v_cost / v_price) else null end
    );

  elsif v_kind = 'sales_variation' then
    v_amount := (v_params ->> 'base_sales')::numeric;
    v_percent := (v_params ->> 'variation_percent')::numeric;
    v_cost := (v_params ->> 'margin_percent')::numeric;
    if coalesce(v_amount, 0) <= 0 or v_percent is null or v_percent < -100 or coalesce(v_cost, 0) < 0 or v_cost > 100 then
      raise exception 'Indica ventas base, variación (-100 a +∞) y margen (0-100) válidos.';
    end if;
    v_result := jsonb_build_object(
      'base_sales', v_amount,
      'variation_percent', v_percent,
      'margin_percent', v_cost,
      'projected_sales', round(v_amount * (1 + v_percent / 100), 2),
      'sales_delta', round(v_amount * v_percent / 100, 2),
      'base_profit', round(v_amount * v_cost / 100, 2),
      'projected_profit', round(v_amount * (1 + v_percent / 100) * v_cost / 100, 2),
      'profit_delta', round(v_amount * v_percent / 100 * v_cost / 100, 2)
    );

  else
    raise exception 'Tipo de simulación comercial no soportado.';
  end if;

  if v_name = '' then
    v_name := v_kind;
  end if;

  insert into public.finance_simulations (id, workspace_id, name, kind, params, result, created_by)
  values (v_id, v_workspace_id, v_name, v_kind, v_params, v_result, auth.uid());

  return jsonb_build_object('simulation_id', v_id, 'result', v_result);
end;
$$;

revoke all on function public.run_store_simulation(jsonb) from public;
grant execute on function public.run_store_simulation(jsonb) to authenticated;

comment on function public.run_store_simulation(jsonb) is 'Escenarios comerciales estimados (precio/margen, compra, variación de ventas). Solo calcula y archiva; nunca modifica datos reales.';
