-- Fase 13 (continuacion): el snapshot incorpora manifiesto con fecha,
-- version y conteos de integridad, y cubre todas las tablas operativas
-- creadas despues (devoluciones, unidades, categorias, recargas, gastos).
-- Nueva vista de almacenamiento por espacio para administradores.

create or replace function public.build_workspace_snapshot(p_workspace_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_type public.workspace_type;
  v_data jsonb;
  v_manifest jsonb;
begin
  select type into v_type from public.workspaces where id = p_workspace_id;

  if v_type = 'store' then
    v_data := jsonb_build_object(
      'workspace', (select row_to_json(w) from public.workspaces w where w.id = p_workspace_id),
      'product_categories', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.product_categories t where t.workspace_id = p_workspace_id),
      'inventory_units', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.inventory_units t where t.workspace_id = p_workspace_id),
      'products', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.products t where t.workspace_id = p_workspace_id),
      'product_presentations', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.product_presentations t where t.workspace_id = p_workspace_id),
      'product_barcodes', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.product_barcodes t where t.workspace_id = p_workspace_id),
      'product_inventory', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.product_inventory t where t.workspace_id = p_workspace_id),
      'product_suppliers', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.product_suppliers t where t.workspace_id = p_workspace_id),
      'product_cost_changes', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.product_cost_changes t where t.workspace_id = p_workspace_id),
      'product_price_changes', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.product_price_changes t where t.workspace_id = p_workspace_id),
      'inventory_movements', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.inventory_movements t where t.workspace_id = p_workspace_id),
      'inventory_movement_costs', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.inventory_movement_costs t where t.movement_id in (select id from public.inventory_movements where workspace_id = p_workspace_id)),
      'customers', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.customers t where t.workspace_id = p_workspace_id),
      'customer_debts', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.customer_debts t where t.workspace_id = p_workspace_id),
      'debt_payments', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.debt_payments t where t.workspace_id = p_workspace_id),
      'product_requests', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.product_requests t where t.workspace_id = p_workspace_id),
      'sales', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.sales t where t.workspace_id = p_workspace_id),
      'sale_items', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.sale_items t where t.workspace_id = p_workspace_id),
      'sale_payments', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.sale_payments t where t.workspace_id = p_workspace_id),
      'sale_returns', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.sale_returns t where t.workspace_id = p_workspace_id),
      'sale_return_items', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.sale_return_items t where t.workspace_id = p_workspace_id),
      'sale_refunds', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.sale_refunds t where t.workspace_id = p_workspace_id),
      'cash_accounts', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.cash_accounts t where t.workspace_id = p_workspace_id),
      'cash_movements', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.cash_movements t where t.workspace_id = p_workspace_id),
      'cash_sessions', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.cash_sessions t where t.workspace_id = p_workspace_id),
      'cash_session_control_events', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.cash_session_control_events t where t.workspace_id = p_workspace_id),
      'cash_days', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.cash_days t where t.workspace_id = p_workspace_id),
      'suppliers', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.suppliers t where t.workspace_id = p_workspace_id),
      'purchases', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.purchases t where t.workspace_id = p_workspace_id),
      'purchase_items', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.purchase_items t where t.workspace_id = p_workspace_id),
      'purchase_returns', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.purchase_returns t where t.workspace_id = p_workspace_id),
      'supplier_debts', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.supplier_debts t where t.workspace_id = p_workspace_id),
      'supplier_payments', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.supplier_payments t where t.workspace_id = p_workspace_id),
      'supplier_orders', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.supplier_orders t where t.workspace_id = p_workspace_id),
      'supplier_order_items', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.supplier_order_items t where t.workspace_id = p_workspace_id),
      'store_expense_categories', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.store_expense_categories t where t.workspace_id = p_workspace_id),
      'store_expense_obligations', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.store_expense_obligations t where t.workspace_id = p_workspace_id),
      'recharge_companies', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.recharge_companies t where t.workspace_id = p_workspace_id),
      'recharge_ebalances', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.recharge_ebalances t where t.workspace_id = p_workspace_id),
      'recharge_ebalance_movements', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.recharge_ebalance_movements t where t.workspace_id = p_workspace_id),
      'recharge_operations', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.recharge_operations t where t.workspace_id = p_workspace_id)
    );
  elsif v_type in ('family', 'personal') then
    v_data := jsonb_build_object(
      'workspace', (select row_to_json(w) from public.workspaces w where w.id = p_workspace_id),
      'finance_accounts', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.finance_accounts t where t.workspace_id = p_workspace_id),
      'finance_categories', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.finance_categories t where t.workspace_id = p_workspace_id),
      'finance_movements', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.finance_movements t where t.workspace_id = p_workspace_id),
      'finance_budgets', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.finance_budgets t where t.workspace_id = p_workspace_id),
      'finance_goals', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.finance_goals t where t.workspace_id = p_workspace_id),
      'finance_obligations', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.finance_obligations t where t.workspace_id = p_workspace_id),
      'finance_simulations', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.finance_simulations t where t.workspace_id = p_workspace_id)
    );
  else
    raise exception 'Tipo de espacio no soportado para respaldo.';
  end if;

  v_manifest := jsonb_build_object(
    'format_version', 2,
    'created_at', now(),
    'workspace_type', v_type,
    'record_counts', (
      select jsonb_object_agg(key, jsonb_array_length(value))
      from jsonb_each(v_data) t(key, value)
      where jsonb_typeof(value) = 'array'
    )
  );

  return jsonb_build_object('manifest', v_manifest, 'data', v_data);
end;
$$;

-- Almacenamiento y crecimiento por espacio: conteos de registros por tabla
-- mas el tamano logico de las tablas del sistema. Solo administradores.
create or replace function public.get_storage_stats(p_workspace_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_type public.workspace_type;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  select type into v_type from public.workspaces where id = p_workspace_id;
  if not (
    public.has_store_manage_access(p_workspace_id)
    or public.has_finance_write_access(p_workspace_id)
  ) then
    raise exception 'No tienes permisos para consultar el almacenamiento.';
  end if;

  return jsonb_build_object(
    'workspace_id', p_workspace_id,
    'row_counts', (
      select jsonb_object_agg(bucket.name, bucket.total) from (
        select 'products' as name, count(*) as total from public.products where workspace_id = p_workspace_id
        union all select 'sales', count(*) from public.sales where workspace_id = p_workspace_id
        union all select 'sale_items', count(*) from public.sale_items where workspace_id = p_workspace_id
        union all select 'sale_payments', count(*) from public.sale_payments where workspace_id = p_workspace_id
        union all select 'cash_movements', count(*) from public.cash_movements where workspace_id = p_workspace_id
        union all select 'inventory_movements', count(*) from public.inventory_movements where workspace_id = p_workspace_id
        union all select 'purchases', count(*) from public.purchases where workspace_id = p_workspace_id
        union all select 'recharge_operations', count(*) from public.recharge_operations where workspace_id = p_workspace_id
        union all select 'finance_movements', count(*) from public.finance_movements where workspace_id = p_workspace_id
        union all select 'workspace_backups', count(*) from public.workspace_backups where workspace_id = p_workspace_id
      ) bucket
      where bucket.total > 0
    ),
    'table_sizes', (
      select jsonb_object_agg(relname, pg_size_pretty(pg_total_relation_size(c.oid)))
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relkind = 'r'
        and c.relname in (
          'sales', 'sale_items', 'sale_payments', 'cash_movements',
          'inventory_movements', 'purchases', 'finance_movements',
          'workspace_backups', 'products', 'audit_log'
        )
    ),
    'database_size', pg_size_pretty(pg_database_size(current_database())),
    'monthly_reference', '~3.000-3.500 tickets/mes ≈ 9.000-11.000 lineas + ~3.500 pagos + ~4.000 movimientos de caja + ~2.000 movimientos de inventario'
  );
end;
$$;

revoke all on function public.build_workspace_snapshot(uuid) from public;
revoke all on function public.get_storage_stats(uuid) from public;
grant execute on function public.get_storage_stats(uuid) to authenticated;
