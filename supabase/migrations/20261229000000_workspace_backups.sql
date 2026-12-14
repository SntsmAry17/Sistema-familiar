-- Fase 13 (§95-102): respaldos y archivado. Exporta los datos operativos del
-- espacio a un snapshot JSONB archivado y descargable desde la interfaz.
-- La restauración queda pendiente (requiere mapeo transaccional de llaves).

create table if not exists public.workspace_backups (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  label text not null,
  snapshot jsonb not null,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists workspace_backups_workspace_idx
  on public.workspace_backups (workspace_id, created_at desc);

alter table public.workspace_backups enable row level security;

drop policy if exists workspace_backups_select on public.workspace_backups;
create policy workspace_backups_select on public.workspace_backups
  for select using (
    public.has_store_manage_access(workspace_id)
    or public.has_finance_write_access(workspace_id)
  );

grant select on public.workspace_backups to authenticated;

-- Serializa las tablas operativas del espacio a un jsonb.
create or replace function public.build_workspace_snapshot(p_workspace_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_type public.workspace_type;
begin
  select type into v_type from public.workspaces where id = p_workspace_id;

  if v_type = 'store' then
    return jsonb_build_object(
      'workspace', (select row_to_json(w) from public.workspaces w where w.id = p_workspace_id),
      'products', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.products t where t.workspace_id = p_workspace_id),
      'product_presentations', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.product_presentations t where t.workspace_id = p_workspace_id),
      'product_barcodes', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.product_barcodes t where t.workspace_id = p_workspace_id),
      'product_inventory', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.product_inventory t where t.workspace_id = p_workspace_id),
      'inventory_movements', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.inventory_movements t where t.workspace_id = p_workspace_id),
      'customers', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.customers t where t.workspace_id = p_workspace_id),
      'customer_debts', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.customer_debts t where t.workspace_id = p_workspace_id),
      'sales', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.sales t where t.workspace_id = p_workspace_id),
      'sale_items', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.sale_items t where t.workspace_id = p_workspace_id),
      'sale_payments', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.sale_payments t where t.workspace_id = p_workspace_id),
      'cash_accounts', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.cash_accounts t where t.workspace_id = p_workspace_id),
      'cash_movements', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.cash_movements t where t.workspace_id = p_workspace_id),
      'cash_sessions', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.cash_sessions t where t.workspace_id = p_workspace_id),
      'cash_days', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.cash_days t where t.workspace_id = p_workspace_id),
      'suppliers', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.suppliers t where t.workspace_id = p_workspace_id),
      'purchases', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.purchases t where t.workspace_id = p_workspace_id),
      'purchase_items', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.purchase_items t where t.workspace_id = p_workspace_id),
      'supplier_debts', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.supplier_debts t where t.workspace_id = p_workspace_id),
      'supplier_payments', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.supplier_payments t where t.workspace_id = p_workspace_id),
      'supplier_orders', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.supplier_orders t where t.workspace_id = p_workspace_id),
      'supplier_order_items', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.supplier_order_items t where t.workspace_id = p_workspace_id),
      'recharge_companies', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.recharge_companies t where t.workspace_id = p_workspace_id),
      'recharge_ebalances', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.recharge_ebalances t where t.workspace_id = p_workspace_id),
      'recharge_operations', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.recharge_operations t where t.workspace_id = p_workspace_id)
    );
  elsif v_type in ('family', 'personal') then
    return jsonb_build_object(
      'workspace', (select row_to_json(w) from public.workspaces w where w.id = p_workspace_id),
      'finance_accounts', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.finance_accounts t where t.workspace_id = p_workspace_id),
      'finance_categories', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.finance_categories t where t.workspace_id = p_workspace_id),
      'finance_movements', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.finance_movements t where t.workspace_id = p_workspace_id),
      'finance_budgets', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.finance_budgets t where t.workspace_id = p_workspace_id),
      'finance_goals', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.finance_goals t where t.workspace_id = p_workspace_id),
      'finance_obligations', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.finance_obligations t where t.workspace_id = p_workspace_id),
      'finance_simulations', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.finance_simulations t where t.workspace_id = p_workspace_id)
    );
  end if;

  raise exception 'Tipo de espacio no soportado para respaldo.';
end;
$$;

-- Crea y archiva un respaldo del espacio.
create or replace function public.create_workspace_backup(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_label text := coalesce(nullif(btrim(coalesce(p_payload ->> 'label', '')), ''), 'Respaldo ' || to_char(now(), 'YYYY-MM-DD HH24:MI'));
  v_snapshot jsonb;
  v_id uuid := gen_random_uuid();
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  if v_workspace_id is null or not (
    public.has_store_manage_access(v_workspace_id)
    or public.has_finance_write_access(v_workspace_id)
  ) then
    raise exception 'No tienes permisos para respaldar este espacio.';
  end if;

  v_snapshot := public.build_workspace_snapshot(v_workspace_id);

  insert into public.workspace_backups (id, workspace_id, label, snapshot, created_by)
  values (v_id, v_workspace_id, v_label, v_snapshot, auth.uid());

  return jsonb_build_object('backup_id', v_id, 'label', v_label);
end;
$$;

-- Descarga el snapshot completo de un respaldo.
create or replace function public.get_workspace_backup(p_backup_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_backup public.workspace_backups%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  select * into v_backup from public.workspace_backups where id = p_backup_id;
  if v_backup.id is null then
    raise exception 'El respaldo no existe.';
  end if;
  if not (
    public.has_store_manage_access(v_backup.workspace_id)
    or public.has_finance_write_access(v_backup.workspace_id)
  ) then
    raise exception 'No tienes permisos para descargar este respaldo.';
  end if;
  return v_backup.snapshot;
end;
$$;

create or replace function public.delete_workspace_backup(p_backup_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  select workspace_id into v_workspace_id
  from public.workspace_backups where id = p_backup_id;
  if v_workspace_id is null then
    raise exception 'El respaldo no existe.';
  end if;
  if not (
    public.has_store_manage_access(v_workspace_id)
    or public.has_finance_write_access(v_workspace_id)
  ) then
    raise exception 'No tienes permisos para eliminar este respaldo.';
  end if;
  delete from public.workspace_backups where id = p_backup_id;
  return jsonb_build_object('deleted', true);
end;
$$;

revoke all on function public.build_workspace_snapshot(uuid) from public;
revoke all on function public.create_workspace_backup(jsonb) from public;
revoke all on function public.get_workspace_backup(uuid) from public;
revoke all on function public.delete_workspace_backup(uuid) from public;
grant execute on function public.create_workspace_backup(jsonb) to authenticated;
grant execute on function public.get_workspace_backup(uuid) to authenticated;
grant execute on function public.delete_workspace_backup(uuid) to authenticated;

comment on table public.workspace_backups is 'Snapshots JSONB archivados del espacio; descargables como archivo JSON desde la interfaz.';
