-- Fase 12 (§182-193): entorno de pruebas aislado y reinicio seguro. Los
-- espacios marcados is_test no comparten los limites de unicidad de los
-- espacios reales y pueden reiniciarse por completo desde la interfaz.

alter table public.workspaces
  add column if not exists is_test boolean not null default false;

drop index if exists public.workspaces_one_store_per_household;
create unique index workspaces_one_store_per_household
  on public.workspaces (household_id)
  where type = 'store' and not is_test;

drop index if exists public.workspaces_one_family_per_household;
create unique index workspaces_one_family_per_household
  on public.workspaces (household_id)
  where type = 'family' and not is_test;

drop index if exists public.workspaces_one_personal_per_owner_per_household;
create unique index workspaces_one_personal_per_owner_per_household
  on public.workspaces (household_id, owner_user_id)
  where type = 'personal' and owner_user_id is not null and not is_test;

-- Un unico espacio de pruebas por tipo y hogar.
create unique index if not exists workspaces_one_test_per_household_type
  on public.workspaces (household_id, type, coalesce(owner_user_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where is_test;

-- Crea el espacio de pruebas del tipo indicado dentro del hogar del usuario.
create or replace function public.create_test_workspace(
  p_type public.workspace_type,
  p_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_household_id uuid;
  v_workspace_id uuid := gen_random_uuid();
  v_name text := coalesce(nullif(btrim(p_name), ''), 'Espacio de pruebas');
  v_role public.workspace_role;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  if p_type not in ('store', 'family', 'personal') then
    raise exception 'Tipo de espacio no válido.';
  end if;

  select household_id into v_household_id
  from public.household_memberships
  where user_id = auth.uid() and status = 'active'
  limit 1;
  if v_household_id is null then
    raise exception 'No perteneces a un hogar activo.';
  end if;

  v_role := case p_type
    when 'store' then 'store_admin'::public.workspace_role
    when 'family' then 'family_admin'::public.workspace_role
    else 'personal_owner'::public.workspace_role
  end;

  insert into public.workspaces (
    id, household_id, owner_user_id, name, type, status, is_test
  )
  values (
    v_workspace_id, v_household_id,
    case when p_type = 'personal' then auth.uid() else null end,
    v_name, p_type, 'active', true
  );

  insert into public.workspace_memberships (workspace_id, user_id, role, status)
  values (v_workspace_id, auth.uid(), v_role, 'active');

  return jsonb_build_object('workspace_id', v_workspace_id);
end;
$$;

-- Reinicio seguro: borra los datos operativos del espacio de pruebas y deja
-- intacta la configuracion (catalogo, proveedores, clientes, categorias,
-- cuentas). Solo funciona sobre espacios marcados is_test.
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
    update public.recharge_ebalances
    set current_balance = 0, total_invested = 0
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

revoke all on function public.create_test_workspace(public.workspace_type, text) from public;
revoke all on function public.reset_test_workspace(uuid) from public;
grant execute on function public.create_test_workspace(public.workspace_type, text) to authenticated;
grant execute on function public.reset_test_workspace(uuid) to authenticated;

comment on column public.workspaces.is_test is 'Espacio de pruebas aislado: datos reiniciables, sin efecto sobre los espacios reales.';
comment on function public.reset_test_workspace(uuid) is 'Borra los datos operativos de un espacio de pruebas conservando su configuración.';
