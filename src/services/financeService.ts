import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { readableError } from './inventoryService';
import type {
  EntityStatus,
  FinanceAccount,
  FinanceAccountType,
  FinanceBudget,
  FinanceCategory,
  FinanceCategoryKind,
  FinanceGoal,
  FinanceMovement,
  FinanceMovementKind,
  FinanceObligation,
  FinanceObligationFrequency,
  FinanceSummary,
  FinanceSimulation,
  FinanceSimulationKind,
  WorkspaceBackup,
} from '../types';

function requireSupabase() {
  if (!supabase) throw new Error('Configura Supabase antes de usar el módulo financiero.');
  return supabase;
}

function throwIfError(error: PostgrestError | null): void {
  if (error) throw error;
}

async function rpc<T>(name: string, payload: Record<string, unknown>): Promise<T> {
  const client = requireSupabase();
  const { data, error } = await client.rpc(name, payload);
  throwIfError(error);
  return data as T;
}

export { readableError };

export async function fetchFinanceAccounts(workspaceId: string, includeInactive = false): Promise<FinanceAccount[]> {
  const client = requireSupabase();
  let query = client
    .from('finance_accounts')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('name');
  if (!includeInactive) query = query.eq('status', 'active');
  const { data, error } = await query;
  throwIfError(error);
  return (data ?? []) as FinanceAccount[];
}

export async function saveFinanceAccount(input: {
  workspace_id: string;
  id?: string;
  name: string;
  account_type?: FinanceAccountType;
  opening_balance?: number;
  notes?: string;
  status?: EntityStatus;
}): Promise<{ account_id: string; current_balance: number }> {
  return rpc('save_finance_account', input);
}

export async function fetchFinanceCategories(workspaceId: string): Promise<FinanceCategory[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('finance_categories')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('status', 'active')
    .order('name');
  throwIfError(error);
  return (data ?? []) as FinanceCategory[];
}

export async function saveFinanceCategory(input: {
  workspace_id: string;
  id?: string;
  name: string;
  kind: FinanceCategoryKind;
  status?: EntityStatus;
}): Promise<{ category_id: string }> {
  return rpc('save_finance_category', input);
}

export async function fetchFinanceMovements(workspaceId: string, limit = 100): Promise<FinanceMovement[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('finance_movements')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('occurred_at', { ascending: false })
    .limit(limit);
  throwIfError(error);
  return (data ?? []) as FinanceMovement[];
}

export async function registerFinanceMovement(input: {
  workspace_id: string;
  kind: FinanceMovementKind;
  account_id: string;
  related_account_id?: string;
  category_id?: string;
  amount: number;
  reason: string;
  idempotency_key: string;
}): Promise<{ movement_id: string }> {
  return rpc('register_finance_movement', input);
}

export async function fetchFinanceBudgets(workspaceId: string): Promise<FinanceBudget[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('finance_budgets')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('period_month', { ascending: false });
  throwIfError(error);
  return (data ?? []) as FinanceBudget[];
}

export async function saveFinanceBudget(input: {
  workspace_id: string;
  category_id: string;
  period_month?: string;
  period_kind?: 'weekly' | 'monthly' | 'custom';
  period_end?: string;
  limit_amount: number;
  notes?: string;
}): Promise<{ budget_id: string; period_month: string }> {
  return rpc('save_finance_budget', input);
}

export async function fetchFinanceGoals(workspaceId: string): Promise<FinanceGoal[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('finance_goals')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('name');
  throwIfError(error);
  return (data ?? []) as FinanceGoal[];
}

export async function saveFinanceGoal(input: {
  workspace_id: string;
  id?: string;
  name?: string;
  target_amount?: number;
  target_date?: string;
  notes?: string;
  priority?: number;
  account_id?: string;
  status?: EntityStatus;
}): Promise<{ goal_id: string }> {
  return rpc('save_finance_goal', input);
}

export async function contributeFinanceGoal(input: {
  workspace_id: string;
  goal_id: string;
  account_id: string;
  amount: number;
  reason?: string;
  idempotency_key: string;
}): Promise<{ movement_id: string }> {
  return rpc('contribute_finance_goal', input);
}

export async function releaseFinanceGoal(input: {
  workspace_id: string;
  goal_id: string;
  account_id: string;
  amount: number;
  reason?: string;
  idempotency_key: string;
}): Promise<{ movement_id: string }> {
  return rpc('release_finance_goal', input);
}

export async function reverseFinanceMovement(movementId: string, reason?: string): Promise<Record<string, unknown>> {
  return rpc('reverse_finance_movement', { p_movement_id: movementId, p_reason: reason ?? null });
}

export async function deleteFinanceAccount(accountId: string): Promise<Record<string, unknown>> {
  return rpc('delete_finance_account', { p_account_id: accountId });
}

export interface StoreConsumptionItem {
  id: string;
  occurred_at: string;
  product_name: string;
  quantity: number;
  kind: string;
  total_cost: number;
  reason: string | null;
}

export async function fetchStoreConsumption(workspaceId: string): Promise<StoreConsumptionItem[]> {
  return rpc('get_family_store_consumption', { p_workspace_id: workspaceId });
}

export async function fetchFinanceObligations(workspaceId: string, activeOnly = false): Promise<FinanceObligation[]> {
  const client = requireSupabase();
  let query = client
    .from('finance_obligations')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('due_date', { ascending: true, nullsFirst: false });
  if (activeOnly) query = query.eq('status', 'active');
  const { data, error } = await query;
  throwIfError(error);
  return (data ?? []) as FinanceObligation[];
}

export async function saveFinanceObligation(input: {
  workspace_id: string;
  id?: string;
  name?: string;
  original_amount?: number;
  due_date?: string;
  frequency?: FinanceObligationFrequency;
  installment_amount?: number;
  interest_amount?: number;
  notes?: string;
  status?: EntityStatus;
}): Promise<{ obligation_id: string }> {
  return rpc('save_finance_obligation', input);
}

export async function payFinanceObligation(input: {
  workspace_id: string;
  obligation_id: string;
  account_id: string;
  amount: number;
  category_id?: string;
  reason?: string;
  idempotency_key: string;
}): Promise<{ movement_id: string }> {
  return rpc('pay_finance_obligation', input);
}

export async function fetchFinanceSummary(
  workspaceId: string,
  from?: string,
  to?: string,
): Promise<FinanceSummary> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('get_finance_summary', {
    p_workspace_id: workspaceId,
    p_from: from || null,
    p_to: to || null,
  });
  throwIfError(error);
  return data as FinanceSummary;
}

export async function transferStoreToFinance(input: {
  store_workspace_id: string;
  finance_workspace_id: string;
  cash_account_id: string;
  finance_account_id: string;
  category_id?: string;
  amount: number;
  reason: string;
  idempotency_key: string;
}): Promise<{ cash_movement_id: string; finance_movement_id: string }> {
  return rpc('transfer_store_to_finance', input);
}

export async function transferFinanceToFinance(input: {
  source_workspace_id: string;
  target_workspace_id: string;
  source_account_id: string;
  target_account_id: string;
  amount: number;
  reason?: string;
  idempotency_key: string;
}): Promise<{ source_movement_id: string; target_movement_id: string }> {
  return rpc('transfer_finance_to_finance', input);
}

export async function transferStoreToGoal(input: {
  store_workspace_id: string;
  finance_workspace_id: string;
  cash_account_id: string;
  finance_account_id: string;
  goal_id: string;
  amount: number;
  reason?: string;
  idempotency_key: string;
}): Promise<{ finance_movement_id: string; goal_id: string }> {
  return rpc('transfer_store_to_goal', input);
}

export async function payFinanceExpenseFromStore(input: {
  store_workspace_id: string;
  finance_workspace_id: string;
  cash_account_id: string;
  category_id?: string;
  amount: number;
  reason: string;
  idempotency_key: string;
}): Promise<{ cash_movement_id: string; finance_movement_id: string }> {
  return rpc('pay_finance_expense_from_store', input);
}

export async function transferFinanceToStore(input: {
  finance_workspace_id: string;
  store_workspace_id: string;
  finance_account_id: string;
  cash_account_id: string;
  category_id?: string;
  amount: number;
  reason: string;
  idempotency_key: string;
}): Promise<{ cash_movement_id: string; finance_movement_id: string }> {
  return rpc('transfer_finance_to_store', input);
}

export async function fetchFinanceSimulations(workspaceId: string, limit = 50): Promise<FinanceSimulation[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('finance_simulations')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .limit(limit);
  throwIfError(error);
  return (data ?? []) as FinanceSimulation[];
}

export async function runFinanceSimulation(input: {
  workspace_id: string;
  kind: FinanceSimulationKind;
  name?: string;
  params: Record<string, unknown>;
}): Promise<{ simulation_id: string; result: Record<string, unknown> }> {
  return rpc('run_finance_simulation', input);
}

export async function fetchWorkspaceBackups(workspaceId: string): Promise<WorkspaceBackup[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('workspace_backups')
    .select('id, workspace_id, label, created_by, created_at')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false });
  throwIfError(error);
  return (data ?? []) as WorkspaceBackup[];
}

export async function createWorkspaceBackup(workspaceId: string, label?: string): Promise<{ backup_id: string; label: string }> {
  return rpc('create_workspace_backup', { workspace_id: workspaceId, label });
}

export async function downloadWorkspaceBackup(backupId: string): Promise<Record<string, unknown>> {
  return rpc('get_workspace_backup', { p_backup_id: backupId });
}

export async function deleteWorkspaceBackup(backupId: string): Promise<void> {
  await rpc('delete_workspace_backup', { p_backup_id: backupId });
}

export async function fetchWorkspaceDiagnostics(workspaceId: string): Promise<Record<string, string | number | boolean | null>> {
  return rpc('get_workspace_diagnostics', { p_workspace_id: workspaceId });
}

export interface StorageStats {
  row_counts: Record<string, number>;
  table_sizes: Record<string, string>;
  database_size: string;
  monthly_reference: string;
}

export async function fetchStorageStats(workspaceId: string): Promise<StorageStats> {
  return rpc('get_storage_stats', { p_workspace_id: workspaceId });
}
