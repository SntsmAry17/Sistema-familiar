-- Fase 14 (administracion): diagnostico operativo por espacio.

create or replace function public.get_workspace_diagnostics(p_workspace_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not public.has_workspace_access(p_workspace_id) then raise exception 'No tienes acceso a este espacio'; end if;

  select jsonb_build_object(
    'generated_at', now(),
    'workspace_id', p_workspace_id,
    'is_test', (select is_test from public.workspaces where id = p_workspace_id),
    'open_cash_days', (select count(*) from public.cash_days where workspace_id = p_workspace_id and status = 'open'),
    'open_cash_sessions', (select count(*) from public.cash_sessions where workspace_id = p_workspace_id and status = 'open'),
    'receivables_pending', (select coalesce(sum(r.remaining_amount), 0) from public.customer_debts r where r.workspace_id = p_workspace_id and r.status = 'pending'),
    'supplier_debts_pending', (select coalesce(sum(d.original_amount - d.paid_amount), 0) from public.supplier_debts d where d.workspace_id = p_workspace_id and d.status = 'active'),
    'supplier_orders_pending', (select count(*) from public.supplier_orders o where o.workspace_id = p_workspace_id and o.status in ('pending','ordered')),
    'recharge_ops_pending', (select count(*) from public.recharge_operations o where o.workspace_id = p_workspace_id and o.status = 'pending'),
    'products_without_stock', (select count(*) from public.product_inventory s where s.workspace_id = p_workspace_id and s.quantity <= 0),
    'finance_movements_count', (select count(*) from public.finance_movements m where m.workspace_id = p_workspace_id),
    'obligations_pending', (select count(*) from public.finance_obligations o where o.workspace_id = p_workspace_id and o.status = 'active'),
    'backups_count', (select count(*) from public.workspace_backups b where b.workspace_id = p_workspace_id),
    'last_backup_at', (select max(created_at) from public.workspace_backups b where b.workspace_id = p_workspace_id)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.get_workspace_diagnostics(uuid) from public;
grant execute on function public.get_workspace_diagnostics(uuid) to authenticated;
