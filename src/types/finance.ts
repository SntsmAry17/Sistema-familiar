import type { EntityStatus } from './index';

export type FinanceMovementKind = 'income' | 'expense' | 'transfer';
export type FinanceCategoryKind = 'income' | 'expense';
export type FinanceAccountType = 'cash' | 'bank' | 'savings' | 'digital_wallet' | 'other';
export type FinanceObligationFrequency = 'once' | 'weekly' | 'monthly' | 'yearly';

export interface FinanceAccount {
  id: string;
  workspace_id: string;
  name: string;
  account_type: FinanceAccountType;
  current_balance: number;
  notes: string | null;
  status: EntityStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface FinanceCategory {
  id: string;
  workspace_id: string;
  name: string;
  kind: FinanceCategoryKind;
  status: EntityStatus;
  created_by: string;
  created_at: string;
}

export interface FinanceMovement {
  id: string;
  workspace_id: string;
  account_id: string | null;
  related_account_id: string | null;
  related_finance_movement_id: string | null;
  goal_id: string | null;
  obligation_id: string | null;
  category_id: string | null;
  kind: FinanceMovementKind;
  amount: number;
  reason: string;
  occurred_at: string;
  source_cash_movement_id: string | null;
  reversal_of_movement_id: string | null;
  reversed_by_movement_id: string | null;
  created_by: string;
  created_at: string;
}

export interface FinanceGoal {
  id: string;
  workspace_id: string;
  name: string;
  target_amount: number | null;
  current_amount: number;
  target_date: string | null;
  notes: string | null;
  priority: number;
  account_id: string | null;
  status: EntityStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface FinanceObligation {
  id: string;
  workspace_id: string;
  name: string;
  original_amount: number;
  paid_amount: number;
  due_date: string | null;
  frequency: FinanceObligationFrequency | null;
  installment_amount: number | null;
  interest_amount: number | null;
  notes: string | null;
  status: EntityStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface FinanceBudget {
  id: string;
  workspace_id: string;
  category_id: string;
  period_month: string;
  period_kind: 'weekly' | 'monthly' | 'custom';
  period_end: string | null;
  limit_amount: number;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface FinanceSummary {
  from: string;
  to: string;
  accounts: { id: string; name: string; account_type: FinanceAccountType; current_balance: number; status: EntityStatus }[];
  income_by_category: Record<string, number>;
  expense_by_category: Record<string, number>;
  budgets: { category_name: string; limit_amount: number; spent_amount: number; period_kind: 'weekly' | 'monthly' | 'custom'; period_month: string; period_end: string | null }[];
  goals: { id: string; name: string; target_amount: number | null; current_amount: number; target_date: string | null; status: EntityStatus }[];
  store_contributions: number;
  obligations: { id: string; name: string; original_amount: number; paid_amount: number; due_date: string | null; frequency: string | null; status: EntityStatus }[];
}

export type FinanceSimulationKind = 'savings_plan' | 'remuneration' | 'expense_impact';

export interface FinanceSimulation {
  id: string;
  workspace_id: string;
  name: string;
  kind: FinanceSimulationKind;
  params: Record<string, unknown>;
  result: Record<string, unknown>;
  created_by: string;
  created_at: string;
}
