-- Fase 9: estadisticas agregadas por seccion. Todo se calcula en Postgres
-- (nada de descargar tablas al navegador) y respeta los permisos existentes.

-- Ventas: amplia la funcion existente con netas, devoluciones, fiados,
-- operadores, cajas virtuales, categorias y ganancia bruta.
create or replace function public.get_sales_statistics(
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
  v_count integer;
  v_total numeric;
  v_returns numeric;
  v_credit numeric;
  v_cogs numeric;
  v_uncosted integer;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  if p_workspace_id is null or not public.has_store_sales_access(p_workspace_id) then
    raise exception 'No tienes permisos para consultar estadísticas.';
  end if;
  if v_to <= v_from then
    raise exception 'El rango de fechas no es válido.';
  end if;

  select count(*), coalesce(sum(total_amount), 0),
    coalesce(sum(balance_due), 0)
  into v_count, v_total, v_credit
  from public.sales
  where workspace_id = p_workspace_id
    and completed_at >= v_from
    and completed_at < v_to;

  select coalesce(sum(sr.total_return_amount), 0)
  into v_returns
  from public.sale_returns sr
  where sr.workspace_id = p_workspace_id
    and sr.created_at >= v_from
    and sr.created_at < v_to;

  select coalesce(sum(imc.total_cost), 0),
    count(*) filter (where imc.cost_status = 'pending')
  into v_cogs, v_uncosted
  from public.inventory_movement_costs imc
  join public.inventory_movements im on im.id = imc.movement_id
  where im.workspace_id = p_workspace_id
    and im.movement_type = 'sale'
    and im.created_at >= v_from
    and im.created_at < v_to;

  return jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'sales_count', v_count,
    'sales_total', v_total,
    'returns_total', v_returns,
    'net_sales', v_total - v_returns,
    'credit_sales_total', v_credit,
    'cogs', v_cogs,
    'gross_profit', v_total - v_returns - v_cogs,
    'uncosted_sales', v_uncosted,
    'average_ticket', case when v_count > 0 then round(v_total / v_count, 2) else 0 end,
    'top_products', (
      select coalesce(jsonb_agg(row_to_json(b)), '[]'::jsonb) from (
        select si.product_name as name,
          round(sum(si.base_quantity - si.returned_quantity * si.conversion_factor), 3) as quantity,
          count(distinct si.sale_id) as tickets,
          round(sum(si.line_total - si.line_total * (si.returned_quantity / si.quantity)), 2) as revenue
        from public.sale_items si
        join public.sales s on s.workspace_id = si.workspace_id and s.id = si.sale_id
        where si.workspace_id = p_workspace_id and s.completed_at >= v_from and s.completed_at < v_to
        group by si.product_id, si.product_name
        order by revenue desc limit 10
      ) b
    ),
    'sales_by_day', (
      select coalesce(jsonb_agg(row_to_json(b) order by b.day), '[]'::jsonb) from (
        select completed_at::date as day, count(*) as sales, round(sum(total_amount), 2) as total
        from public.sales
        where workspace_id = p_workspace_id and completed_at >= v_from and completed_at < v_to
        group by completed_at::date
      ) b
    ),
    'sales_by_hour', (
      select coalesce(jsonb_agg(row_to_json(b) order by b.hour), '[]'::jsonb) from (
        select extract(hour from completed_at)::int as hour, count(*) as sales, round(sum(total_amount), 2) as total
        from public.sales
        where workspace_id = p_workspace_id and completed_at >= v_from and completed_at < v_to
        group by extract(hour from completed_at)
      ) b
    ),
    'sales_by_operator', (
      select coalesce(jsonb_agg(row_to_json(b)), '[]'::jsonb) from (
        select coalesce(pr.display_name, 'Sin nombre') as operator, count(*) as sales, round(sum(s.total_amount), 2) as total
        from public.sales s
        left join public.profiles pr on pr.id = s.created_by
        where s.workspace_id = p_workspace_id and s.completed_at >= v_from and s.completed_at < v_to
        group by pr.display_name order by total desc
      ) b
    ),
    'sales_by_drawer', (
      select coalesce(jsonb_agg(row_to_json(b)), '[]'::jsonb) from (
        select ca.name as drawer, count(distinct sp.sale_id) as sales, round(sum(sp.amount), 2) as total
        from public.sale_payments sp
        join public.sales s on s.workspace_id = sp.workspace_id and s.id = sp.sale_id
        join public.cash_accounts ca on ca.id = sp.cash_account_id
        where sp.workspace_id = p_workspace_id and s.completed_at >= v_from and s.completed_at < v_to
        group by ca.name order by total desc
      ) b
    ),
    'sales_by_category', (
      select coalesce(jsonb_agg(row_to_json(b)), '[]'::jsonb) from (
        select coalesce(c.name, 'Sin categoría') as category, round(sum(si.line_total - si.line_total * (si.returned_quantity / si.quantity)), 2) as total
        from public.sale_items si
        join public.sales s on s.workspace_id = si.workspace_id and s.id = si.sale_id
        left join public.products p on p.id = si.product_id
        left join public.product_categories c on c.id = p.category_id
        where si.workspace_id = p_workspace_id and s.completed_at >= v_from and s.completed_at < v_to
        group by c.name order by total desc
      ) b
    ),
    'payments_by_method', (
      select coalesce(jsonb_object_agg(b.method, b.total), '{}'::jsonb) from (
        select sp.method::text as method, round(sum(sp.amount), 2) as total
        from public.sale_payments sp
        join public.sales s on s.workspace_id = sp.workspace_id and s.id = sp.sale_id
        where sp.workspace_id = p_workspace_id and s.completed_at >= v_from and s.completed_at < v_to
        group by sp.method
      ) b
    )
  );
end;
$$;

-- Inventario: agotados, bajos, valoracion, rotacion y movimientos del periodo.
create or replace function public.get_inventory_stats(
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
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  if p_workspace_id is null or not public.has_workspace_access(p_workspace_id) then
    raise exception 'No tienes permisos para consultar el inventario.';
  end if;

  return jsonb_build_object(
    'out_of_stock', (
      select count(*) from public.product_inventory pi
      join public.products p on p.id = pi.product_id and p.workspace_id = pi.workspace_id
      where pi.workspace_id = p_workspace_id and p.status = 'active' and pi.quantity <= 0
    ),
    'low_stock', (
      select count(*) from public.product_inventory pi
      join public.products p on p.id = pi.product_id and p.workspace_id = pi.workspace_id
      where pi.workspace_id = p_workspace_id and p.status = 'active'
        and p.min_stock is not null and pi.quantity > 0 and pi.quantity <= p.min_stock
    ),
    'inventory_value', (
      select coalesce(sum(pi.quantity * coalesce(pv.average_cost, 0)), 0)
      from public.product_inventory pi
      join public.products p on p.workspace_id = pi.workspace_id and p.id = pi.product_id and p.status = 'active'
      left join public.product_valuations pv on pv.workspace_id = pi.workspace_id and pv.product_id = pi.product_id
      where pi.workspace_id = p_workspace_id
    ),
    'movements_by_type', (
      select coalesce(jsonb_object_agg(b.kind, b.total), '{}'::jsonb) from (
        select im.movement_type::text as kind, count(*) as total
        from public.inventory_movements im
        where im.workspace_id = p_workspace_id and im.created_at >= v_from and im.created_at < v_to
        group by im.movement_type
      ) b
    ),
    'loss_cost', (
      select coalesce(sum(imc.total_cost), 0)
      from public.inventory_movement_costs imc
      join public.inventory_movements im on im.id = imc.movement_id
      where im.workspace_id = p_workspace_id
        and im.movement_type in ('damaged', 'expired', 'lost')
        and im.created_at >= v_from and im.created_at < v_to
    ),
    'consumption_cost', (
      select coalesce(sum(imc.total_cost), 0)
      from public.inventory_movement_costs imc
      join public.inventory_movements im on im.id = imc.movement_id
      where im.workspace_id = p_workspace_id
        and im.movement_type in ('family_consumption', 'personal_consumption', 'internal_consumption')
        and im.created_at >= v_from and im.created_at < v_to
    ),
    'top_rotated', (
      select coalesce(jsonb_agg(row_to_json(b)), '[]'::jsonb) from (
        select p.name, round(sum(im.base_quantity), 3) as quantity
        from public.inventory_movements im
        join public.products p on p.id = im.product_id
        where im.workspace_id = p_workspace_id and im.movement_type = 'sale'
          and im.created_at >= v_from and im.created_at < v_to
        group by p.id, p.name order by quantity desc limit 10
      ) b
    ),
    'low_rotation', (
      select coalesce(jsonb_agg(row_to_json(b)), '[]'::jsonb) from (
        select p.name, round(pi.quantity, 3) as stock
        from public.products p
        join public.product_inventory pi on pi.product_id = p.id and pi.workspace_id = p.workspace_id
        where p.workspace_id = p_workspace_id and p.status = 'active' and pi.quantity > 0
          and not exists (
            select 1 from public.inventory_movements im
            where im.workspace_id = p_workspace_id and im.product_id = p.id
              and im.movement_type = 'sale' and im.created_at >= v_from and im.created_at < v_to
          )
        order by pi.quantity desc limit 10
      ) b
    )
  );
end;
$$;

-- Proveedores: compras, pagos, deudas, entregas y mas utilizados.
create or replace function public.get_supplier_stats(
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
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  if p_workspace_id is null or not public.has_workspace_access(p_workspace_id) then
    raise exception 'No tienes permisos para consultar proveedores.';
  end if;

  return jsonb_build_object(
    'purchases_count', (select count(*) from public.purchases where workspace_id = p_workspace_id and created_at >= v_from and created_at < v_to),
    'purchases_total', (select coalesce(sum(total_amount), 0) from public.purchases where workspace_id = p_workspace_id and created_at >= v_from and created_at < v_to),
    'payments_total', (select coalesce(sum(amount), 0) from public.supplier_payments where workspace_id = p_workspace_id and created_at >= v_from and created_at < v_to),
    'open_debt', (select coalesce(sum(original_amount - paid_amount), 0) from public.supplier_debts where workspace_id = p_workspace_id and status = 'active'),
    'delivered_orders', (select count(*) from public.supplier_orders where workspace_id = p_workspace_id and status in ('received', 'partially_received') and created_at >= v_from and created_at < v_to),
    'top_suppliers', (
      select coalesce(jsonb_agg(row_to_json(b)), '[]'::jsonb) from (
        select s.name, count(p.id) as purchases, round(coalesce(sum(p.total_amount), 0), 2) as total
        from public.suppliers s
        left join public.purchases p on p.supplier_id = s.id and p.workspace_id = s.workspace_id
          and p.created_at >= v_from and p.created_at < v_to
        where s.workspace_id = p_workspace_id and s.status = 'active'
        group by s.id, s.name order by total desc limit 10
      ) b
    )
  );
end;
$$;

-- Recargas: compañias, saldo, consumos, reposiciones, costes, fallos y reversiones.
create or replace function public.get_recharge_stats(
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
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  if p_workspace_id is null or not public.has_workspace_access(p_workspace_id) then
    raise exception 'No tienes permisos para consultar recargas.';
  end if;

  return jsonb_build_object(
    'operations_count', (select count(*) from public.recharge_operations where workspace_id = p_workspace_id and created_at >= v_from and created_at < v_to and status <> 'reverted'),
    'sold_total', (select coalesce(sum(sale_price), 0) from public.recharge_operations where workspace_id = p_workspace_id and created_at >= v_from and created_at < v_to and status <> 'reverted'),
    'consumed_total', (select coalesce(sum(ebalance_consumed), 0) from public.recharge_operations where workspace_id = p_workspace_id and created_at >= v_from and created_at < v_to and status <> 'reverted'),
    'gross_profit', (select coalesce(sum(sale_price - ebalance_consumed), 0) from public.recharge_operations where workspace_id = p_workspace_id and created_at >= v_from and created_at < v_to and status <> 'reverted'),
    'failed_count', (select count(*) from public.recharge_operations where workspace_id = p_workspace_id and created_at >= v_from and created_at < v_to and status = 'failed'),
    'reverted_count', (select count(*) from public.recharge_operations where workspace_id = p_workspace_id and created_at >= v_from and created_at < v_to and status = 'reverted'),
    'ebalance_total', (select coalesce(sum(current_balance), 0) from public.recharge_ebalances where workspace_id = p_workspace_id and status = 'active'),
    'replenishments_total', (select coalesce(sum(balance_amount), 0) from public.recharge_ebalance_movements where workspace_id = p_workspace_id and kind = 'purchase' and created_at >= v_from and created_at < v_to),
    'bonus_total', (select coalesce(sum(balance_amount), 0) from public.recharge_ebalance_movements where workspace_id = p_workspace_id and kind = 'bonus' and created_at >= v_from and created_at < v_to),
    'by_company', (
      select coalesce(jsonb_agg(row_to_json(b)), '[]'::jsonb) from (
        select coalesce(p.name, 'Compañía') as name, count(ro.id) as operations,
          round(coalesce(sum(ro.sale_price), 0), 2) as sold,
          round(coalesce(sum(ro.ebalance_consumed), 0), 2) as consumed,
          round(coalesce(sum(ro.sale_price - ro.ebalance_consumed), 0), 2) as profit
        from public.recharge_companies rc
        left join public.products p on p.id = rc.product_id
        left join public.recharge_operations ro on ro.recharge_company_id = rc.id and ro.workspace_id = rc.workspace_id
          and ro.created_at >= v_from and ro.created_at < v_to and ro.status <> 'reverted'
        where rc.workspace_id = p_workspace_id
        group by rc.id, p.name order by sold desc
      ) b
    )
  );
end;
$$;

revoke all on function public.get_sales_statistics(uuid, timestamptz, timestamptz) from public;
revoke all on function public.get_inventory_stats(uuid, timestamptz, timestamptz) from public;
revoke all on function public.get_supplier_stats(uuid, timestamptz, timestamptz) from public;
revoke all on function public.get_recharge_stats(uuid, timestamptz, timestamptz) from public;

grant execute on function public.get_sales_statistics(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function public.get_inventory_stats(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function public.get_supplier_stats(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function public.get_recharge_stats(uuid, timestamptz, timestamptz) to authenticated;
