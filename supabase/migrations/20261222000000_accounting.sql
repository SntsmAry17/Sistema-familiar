-- Fase 6 (roadmap Fase 5): contabilidad comercial. Resumen agregado del
-- período: ventas netas, coste de ventas, margen, flujo de efectivo por
-- tipo de movimiento, desglose de salidas, compras, saldo electrónico y
-- posición de cuentas por cobrar/pagar.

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
  v_cogs numeric := 0;
  v_inflows jsonb;
  v_outflows jsonb;
  v_purchases record;
  v_ebalance record;
  v_cxc numeric := 0;
  v_cxp numeric := 0;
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

  -- Coste de ventas: precio de coste del movimiento asociado a cada línea,
  -- neto de las unidades devueltas.
  select coalesce(sum(
    greatest(si.base_quantity - si.returned_quantity * si.conversion_factor, 0)
      * coalesce(cost.unit_cost, 0)
  ), 0)
  into v_cogs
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

  return jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'sales_count', v_sales.count,
    'gross_sales', v_sales.gross,
    'credit_sales', v_sales.credit,
    'cogs', round(v_cogs, 2),
    'gross_profit', round(v_sales.gross - v_cogs, 2),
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
    'payables_pending', v_cxp
  );
end;
$$;

revoke all on function public.get_accounting_summary(uuid, timestamptz, timestamptz) from public;
grant execute on function public.get_accounting_summary(uuid, timestamptz, timestamptz) to authenticated;

comment on function public.get_accounting_summary(uuid, timestamptz, timestamptz) is 'Resumen contable del período: ventas, coste, margen, flujo de efectivo, compras y posición de cuentas.';
