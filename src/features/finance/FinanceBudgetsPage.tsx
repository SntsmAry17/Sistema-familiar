import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  fetchFinanceBudgets,
  fetchFinanceCategories,
  fetchFinanceSummary,
  saveFinanceBudget,
} from '../../services/financeService';
import { readableError } from '../../services/inventoryService';
import type { FinanceBudget, FinanceCategory, FinanceSummary } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { canWriteFinance } from './FinanceNav';

export function FinanceBudgetsPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const canWrite = canWriteFinance(role);
  const [budgets, setBudgets] = useState<FinanceBudget[]>([]);
  const [categories, setCategories] = useState<FinanceCategory[]>([]);
  const [spent, setSpent] = useState<Record<string, number>>({});
  const [categoryId, setCategoryId] = useState('');
  const [periodMonth, setPeriodMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [periodKind, setPeriodKind] = useState<'weekly' | 'monthly' | 'custom'>('monthly');
  const [periodEnd, setPeriodEnd] = useState('');
  const [periodStart, setPeriodStart] = useState('');
  const [limitAmount, setLimitAmount] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [budgetRows, categoryRows, summary] = await Promise.all([
        fetchFinanceBudgets(workspace.id),
        fetchFinanceCategories(workspace.id),
        fetchFinanceSummary(workspace.id),
      ]);
      setBudgets(budgetRows);
      setCategories(categoryRows.filter((category) => category.kind === 'expense'));
      setSpent(Object.fromEntries((summary as FinanceSummary).budgets.map((budget) => [budget.category_name, budget.spent_amount])));
      setCategoryId((current) => current || categoryRows.find((category) => category.kind === 'expense')?.id || '');
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const categoryById = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await saveFinanceBudget({
        workspace_id: workspace.id,
        category_id: categoryId,
        period_month: periodKind === 'custom' ? periodStart : `${periodMonth}-01`,
        period_kind: periodKind,
        period_end: periodKind === 'custom' ? periodEnd : undefined,
        limit_amount: Number(limitAmount || 0),
      });
      setNotice('Presupuesto guardado.');
      setLimitAmount('');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  return (
    <div className="store-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Finanzas</p>
          <h2>Presupuestos</h2>
          <p className="muted">Límite de gasto mensual por categoría; el gasto acumulado se compara contra el límite.</p>
        </div>
      </header>
      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para gestionar presupuestos.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {loading ? <Loading label="Cargando presupuestos…" /> : null}

      {!loading ? (
        <div className="settings-grid">
          {canWrite ? (
            <Card>
              <h3>Nuevo presupuesto</h3>
              <form onSubmit={submit}>
                <Field label="Categoría de gasto" htmlFor="fb-category">
                  <select id="fb-category" value={categoryId} onChange={(event) => setCategoryId(event.target.value)} required>
                    {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                  </select>
                </Field>
                {categories.length === 0 ? <Alert tone="info">Crea primero una categoría de gasto.</Alert> : null}
                <Field label="Tipo de periodo" htmlFor="fb-kind">
                  <select id="fb-kind" value={periodKind} onChange={(event) => setPeriodKind(event.target.value as 'weekly' | 'monthly' | 'custom')}>
                    <option value="weekly">Semanal</option>
                    <option value="monthly">Mensual</option>
                    <option value="custom">Personalizado</option>
                  </select>
                </Field>
                {periodKind === 'custom' ? (
                  <>
                    <Field label="Desde" htmlFor="fb-start"><input id="fb-start" type="date" value={periodStart} onChange={(event) => setPeriodStart(event.target.value)} required /></Field>
                    <Field label="Hasta" htmlFor="fb-end"><input id="fb-end" type="date" value={periodEnd} onChange={(event) => setPeriodEnd(event.target.value)} required /></Field>
                  </>
                ) : (
                  <Field label={periodKind === 'weekly' ? 'Semana que inicia en' : 'Mes'} htmlFor="fb-month"><input id="fb-month" type={periodKind === 'weekly' ? 'date' : 'month'} value={periodMonth} onChange={(event) => setPeriodMonth(event.target.value)} required /></Field>
                )}
                <Field label="Límite" htmlFor="fb-limit"><input id="fb-limit" type="number" min="0.01" step="0.01" value={limitAmount} onChange={(event) => setLimitAmount(event.target.value)} required /></Field>
                <Button type="submit" disabled={!categoryId}>Guardar presupuesto</Button>
              </form>
            </Card>
          ) : null}
          <Card>
            <h3>Presupuestos</h3>
            <ul className="entity-list">
              {budgets.map((budget) => {
                const categoryName = categoryById.get(budget.category_id)?.name ?? 'Categoría';
                const currentMonth = budget.period_month === `${new Date().toISOString().slice(0, 7)}-01`;
                const spentAmount = currentMonth ? spent[categoryName] ?? 0 : null;
                return (
                  <li key={budget.id}>
                    <div>
                      <strong>{categoryName}</strong>
                      <span>
                        {budget.period_month}
                        {spentAmount !== null ? ` · gastado ${formatMoney(spentAmount)}` : ''}
                      </span>
                    </div>
                    <span className="badge">{formatMoney(budget.limit_amount)}</span>
                  </li>
                );
              })}
              {budgets.length === 0 ? <li><div><strong>Sin presupuestos</strong></div></li> : null}
            </ul>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
