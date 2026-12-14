-- Fase 12 (continuacion): el reinicio cubre tablas posteriores
-- (purchase_returns, store_expense_obligations), vista previa de registros
-- afectados y generador de datos ficticios. Todo limitado a is_test.

create or replace function public.reset_test_workspace(p_workspace_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace public.workspaces%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  select * into v_workspace
  from public.workspaces
  where id = p_workspace_id;

  if v_workspace.id is null or not v_workspace.is_test then
    raise exception 'El reinicio seguro solo aplica a espacios de pruebas.';
  end if;

  if v_workspace.type = 'store' then
    if not public.has_store_manage_access(p_workspace_id) then
      raise exception 'No tienes permisos para reiniciar este espacio.';
    end if;

    delete from public.sale_return_items where workspace_id = p_workspace_id;
    delete from public.sale_returns where workspace_id = p_workspace_id;
    delete from public.sale_refunds where workspace_id = p_workspace_id;
    delete from public.sale_payments where workspace_id = p_workspace_id;
    delete from public.sale_items where workspace_id = p_workspace_id;
    delete from public.sales where workspace_id = p_workspace_id;
    delete from public.debt_payments where workspace_id = p_workspace_id;
    delete from public.customer_debts where workspace_id = p_workspace_id;
    delete from public.product_requests where workspace_id = p_workspace_id;
    delete from public.recharge_operations where workspace_id = p_workspace_id;
    delete from public.recharge_ebalance_movements where workspace_id = p_workspace_id;
    delete from public.recharge_ebalances where workspace_id = p_workspace_id;
    delete from public.purchase_returns where workspace_id = p_workspace_id;
    delete from public.supplier_payments where workspace_id = p_workspace_id;
    delete from public.supplier_debts where workspace_id = p_workspace_id;
    delete from public.purchase_items where workspace_id = p_workspace_id;
    delete from public.purchases where workspace_id = p_workspace_id;
    delete from public.supplier_order_items where workspace_id = p_workspace_id;
    delete from public.supplier_orders where workspace_id = p_workspace_id;
    delete from public.cash_movements where workspace_id = p_workspace_id;
    delete from public.cash_session_control_events where workspace_id = p_workspace_id;
    delete from public.cash_sessions where workspace_id = p_workspace_id;
    delete from public.cash_days where workspace_id = p_workspace_id;
    delete from public.inventory_movement_costs
    where movement_id in (
      select id from public.inventory_movements where workspace_id = p_workspace_id
    );
    delete from public.inventory_movements where workspace_id = p_workspace_id;
    delete from public.product_cost_changes where workspace_id = p_workspace_id;
    delete from public.product_price_changes where workspace_id = p_workspace_id;
    update public.product_inventory
    set quantity = 0, open_quantity = 0, updated_at = now()
    where workspace_id = p_workspace_id;
    update public.cash_accounts
    set current_balance = 0, updated_at = now()
    where workspace_id = p_workspace_id;
    delete from public.inventory_operations where workspace_id = p_workspace_id;
  else
    if not public.has_finance_write_access(p_workspace_id) then
      raise exception 'No tienes permisos para reiniciar este espacio.';
    end if;

    delete from public.finance_movements where workspace_id = p_workspace_id;
    delete from public.finance_budgets where workspace_id = p_workspace_id;
    delete from public.finance_goals where workspace_id = p_workspace_id;
    delete from public.finance_obligations where workspace_id = p_workspace_id;
    delete from public.finance_simulations where workspace_id = p_workspace_id;
    update public.finance_accounts
    set current_balance = 0, updated_at = now()
    where workspace_id = p_workspace_id;
    delete from public.inventory_operations where workspace_id = p_workspace_id;
  end if;

  return jsonb_build_object('workspace_id', p_workspace_id, 'reset', true);
end;
$$;

-- Vista previa del reinicio: entorno afectado, conteos que se borraran y
-- datos que se conservan (configuracion). Solo lectura.
create or replace function public.preview_test_reset(p_workspace_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace public.workspaces%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  select * into v_workspace from public.workspaces where id = p_workspace_id;
  if v_workspace.id is null or not v_workspace.is_test then
    raise exception 'La vista previa solo aplica a espacios de pruebas.';
  end if;
  if not public.has_workspace_access(p_workspace_id) then
    raise exception 'No tienes acceso a este espacio.';
  end if;

  return jsonb_build_object(
    'workspace_id', v_workspace.id,
    'workspace_name', v_workspace.name,
    'workspace_type', v_workspace.type,
    'will_delete', (
      select jsonb_object_agg(bucket.name, bucket.total) from (
        select 'Ventas' as name, count(*) as total from public.sales where workspace_id = p_workspace_id
        union all select 'Pagos de venta', count(*) from public.sale_payments where workspace_id = p_workspace_id
        union all select 'Devoluciones', count(*) from public.sale_returns where workspace_id = p_workspace_id
        union all select 'Deudas de clientes', count(*) from public.customer_debts where workspace_id = p_workspace_id
        union all select 'Compras', count(*) from public.purchases where workspace_id = p_workspace_id
        union all select 'Deudas a proveedores', count(*) from public.supplier_debts where workspace_id = p_workspace_id
        union all select 'Pedidos', count(*) from public.supplier_orders where workspace_id = p_workspace_id
        union all select 'Movimientos de caja', count(*) from public.cash_movements where workspace_id = p_workspace_id
        union all select 'Jornadas', count(*) from public.cash_days where workspace_id = p_workspace_id
        union all select 'Movimientos de inventario', count(*) from public.inventory_movements where workspace_id = p_workspace_id
        union all select 'Operaciones de recarga', count(*) from public.recharge_operations where workspace_id = p_workspace_id
        union all select 'Movimientos financieros', count(*) from public.finance_movements where workspace_id = p_workspace_id
        union all select 'Metas', count(*) from public.finance_goals where workspace_id = p_workspace_id
        union all select 'Presupuestos', count(*) from public.finance_budgets where workspace_id = p_workspace_id
        union all select 'Obligaciones', count(*) from public.finance_obligations where workspace_id = p_workspace_id
      ) bucket
      where bucket.total > 0
    ),
    'will_keep', jsonb_build_array(
      'Catálogo de productos y categorías',
      'Proveedores y clientes',
      'Cuentas monetarias (saldo a cero)',
      'Configuración de recargas',
      'Membresías y permisos'
    )
  );
end;
$$;

-- Datos ficticios minimos para probar flujos sin tocar el negocio real.
create or replace function public.seed_test_workspace(p_workspace_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace public.workspaces%rowtype;
  v_account uuid;
  v_goal uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  select * into v_workspace from public.workspaces where id = p_workspace_id;
  if v_workspace.id is null or not v_workspace.is_test then
    raise exception 'Los datos ficticios solo pueden generarse en espacios de pruebas.';
  end if;

  if v_workspace.type = 'store' then
    if not public.has_store_manage_access(p_workspace_id) then
      raise exception 'No tienes permisos para generar datos de prueba.';
    end if;
    -- Producto de ejemplo con inventario, si no hay productos activos.
    if not exists (select 1 from public.products where workspace_id = p_workspace_id and status = 'active') then
      insert into public.product_categories (workspace_id, name)
      select p_workspace_id, 'Pruebas'
      where not exists (select 1 from public.product_categories where workspace_id = p_workspace_id and status = 'active');
      insert into public.inventory_units (workspace_id, code, name, allows_fractional)
      select p_workspace_id, 'unidad', 'Unidad', false
      where not exists (select 1 from public.inventory_units where workspace_id = p_workspace_id);
      insert into public.products (workspace_id, category_id, sku, name, item_type, base_unit_id, status, created_by)
      select p_workspace_id, c.id, 'TEST-1', 'Producto de prueba', 'physical_discrete', u.id, 'active', auth.uid()
      from public.product_categories c
      cross join lateral (select id from public.inventory_units where workspace_id = p_workspace_id order by created_at limit 1) u
      where c.workspace_id = p_workspace_id and c.status = 'active'
      order by c.created_at limit 1;
    end if;
    -- Cuenta de efectivo compartida con saldo inicial ficticio.
    select id into v_account from public.cash_accounts
    where workspace_id = p_workspace_id and is_shared_cash and status = 'active' limit 1;
    if v_account is null then
      insert into public.cash_accounts (workspace_id, name, account_type, is_shared_cash, current_balance, status, created_by)
      values (p_workspace_id, 'Efectivo general', 'other', true, 100, 'active', auth.uid())
      returning id into v_account;
    elsif (select current_balance from public.cash_accounts where id = v_account) = 0 then
      update public.cash_accounts set current_balance = 100 where id = v_account;
    end if;
  else
    if not public.has_finance_write_access(p_workspace_id) then
      raise exception 'No tienes permisos para generar datos de prueba.';
    end if;
    select id into v_account from public.finance_accounts
    where workspace_id = p_workspace_id and status = 'active' limit 1;
    if v_account is null then
      insert into public.finance_accounts (workspace_id, name, account_type, current_balance, status, created_by)
      values (p_workspace_id, 'Efectivo de prueba', 'cash', 150, 'active', auth.uid())
      returning id into v_account;
    end if;
    if not exists (select 1 from public.finance_goals where workspace_id = p_workspace_id) then
      insert into public.finance_goals (workspace_id, name, target_amount, created_by)
      values (p_workspace_id, 'Meta de prueba', 300, auth.uid())
      returning id into v_goal;
    end if;
  end if;

  return jsonb_build_object('workspace_id', p_workspace_id, 'seeded', true);
end;
$$;

revoke all on function public.reset_test_workspace(uuid) from public;
revoke all on function public.preview_test_reset(uuid) from public;
revoke all on function public.seed_test_workspace(uuid) from public;
grant execute on function public.reset_test_workspace(uuid) to authenticated;
grant execute on function public.preview_test_reset(uuid) to authenticated;
grant execute on function public.seed_test_workspace(uuid) to authenticated;
