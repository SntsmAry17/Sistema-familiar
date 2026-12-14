import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Card, Loading } from '../../components/ui';
import { formatMoney, formatQuantity } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchFinanceSummary, fetchStoreConsumption, StoreConsumptionItem } from '../../services/financeService';
import { readableError } from '../../services/inventoryService';
import type { FinanceSummary } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  cash: 'Efectivo',
  bank: 'Banco',
  savings: 'Ahorro',
  other: 'Otra',
};

export function FinanceHomePage() {
  const { workspace } = useWorkspaceOutletContext();
  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [consumption, setConsumption] = useState<StoreConsumptionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setSummary(await fetchFinanceSummary(workspace.id));
      setConsumption(await fetchStoreConsumption(workspace.id).catch(() => []));
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const totalBalance = (summary?.accounts ?? []).filter((account) => account.status === 'active').reduce((sum, account) => sum + account.current_balance, 0);
  const totalIncome = Object.values(summary?.income_by_category ?? {}).reduce((sum, value) => sum + value, 0);
  const totalExpense = Object.values(summary?.expense_by_category ?? {}).reduce((sum, value) => sum + value, 0);

  return (
    <div className="store-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">{workspace.type === 'family' ? 'Finanzas familiares' : 'Finanzas personales'}</p>
          <h2>Resumen del mes</h2>
          <p className="muted">Cuentas, ingresos, gastos, presupuestos, metas y obligaciones.</p>
        </div>
      </header>
      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para usar las finanzas.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {loading ? <Loading label="Cargando resumen…" /> : null}

      <div className="button-row">
        <Link to="./movimientos" relative="path">Agregar ingreso</Link>
        <Link to="./movimientos" relative="path">Registrar gasto</Link>
        <Link to="./metas" relative="path">Agregar ahorro</Link>
        <Link to="./transferencias" relative="path">Transferir</Link>
        <Link to="./obligaciones" relative="path">Registrar pago</Link>
      </div>

      {summary && !loading ? (
        <div className="settings-grid">
          <Card>
            <h3>Cuentas</h3>
            <ul className="entity-list">
              {summary.accounts.map((account) => (
                <li key={account.id}>
                  <div><strong>{account.name}</strong><span>{ACCOUNT_TYPE_LABELS[account.account_type] ?? account.account_type}</span></div>
                  <span className="badge">{formatMoney(account.current_balance)}</span>
                </li>
              ))}
              <li><div><strong>Total disponible</strong></div><span className="badge">{formatMoney(totalBalance)}</span></li>
            </ul>
          </Card>
          <Card>
            <h3>Resultado del período</h3>
            <ul className="entity-list">
              <li><div><strong>Ingresos</strong></div><span className="badge">+{formatMoney(totalIncome)}</span></li>
              {Object.entries(summary.income_by_category).map(([name, total]) => (
                <li key={name}><div><strong>{name}</strong></div><span>{formatMoney(total)}</span></li>
              ))}
              <li><div><strong>Gastos</strong></div><span className="badge badge-pending">-{formatMoney(totalExpense)}</span></li>
              {Object.entries(summary.expense_by_category).map(([name, total]) => (
                <li key={name}><div><strong>{name}</strong></div><span>{formatMoney(total)}</span></li>
              ))}
              <li><div><strong>Neto del período</strong></div><span className="badge">{formatMoney(totalIncome - totalExpense)}</span></li>
              {summary.store_contributions > 0 ? <li><div><strong>Aportaciones desde Tienda</strong><span>Incluidas en los ingresos</span></div><span className="badge">{formatMoney(summary.store_contributions)}</span></li> : null}
            </ul>
          </Card>
          <Card>
            <h3>Presupuestos del mes</h3>
            <ul className="entity-list">
              {summary.budgets.map((budget) => (
                <li key={budget.category_name}>
                  <div>
                    <strong>{budget.category_name}</strong>
                    <span>{formatMoney(budget.spent_amount)} de {formatMoney(budget.limit_amount)}</span>
                    <div className="stats-bar"><span style={{ width: `${Math.min(100, Math.round((budget.spent_amount / budget.limit_amount) * 100))}%` }} /></div>
                  </div>
                  {budget.spent_amount > budget.limit_amount ? <span className="badge badge-pending">Excedido</span> : <span className="badge">Dentro</span>}
                </li>
              ))}
              {summary.budgets.length === 0 ? <li><div><strong>Sin presupuestos este mes</strong><span>Define límites por categoría de gasto.</span></div></li> : null}
            </ul>
          </Card>
          <Card>
            <h3>Metas de ahorro</h3>
            <ul className="entity-list">
              {summary.goals.map((goal) => (
                <li key={goal.id}>
                  <div>
                    <strong>{goal.name}</strong>
                    <span>{formatMoney(goal.current_amount)}{goal.target_amount != null ? ` de ${formatMoney(goal.target_amount)}` : ' · sin objetivo'}</span>
                    {goal.target_amount != null ? <div className="stats-bar"><span style={{ width: `${Math.min(100, Math.round((goal.current_amount / goal.target_amount) * 100))}%` }} /></div> : null}
                  </div>
                  {goal.target_amount != null ? <span className="badge">{Math.round((goal.current_amount / goal.target_amount) * 100)}%</span> : <span className="badge">Libre</span>}
                </li>
              ))}
              {summary.goals.length === 0 ? <li><div><strong>Sin metas definidas</strong></div></li> : null}
            </ul>
          </Card>
          <Card>
            <h3>Obligaciones pendientes</h3>
            <ul className="entity-list">
              {summary.obligations.map((obligation) => (
                <li key={obligation.id}>
                  <div>
                    <strong>{obligation.name}</strong>
                    <span>Abonado {formatMoney(obligation.paid_amount)} de {formatMoney(obligation.original_amount)}{obligation.due_date ? ` · vence ${obligation.due_date}` : ''}</span>
                  </div>
                  <span className="badge badge-pending">{formatMoney(obligation.original_amount - obligation.paid_amount)}</span>
                </li>
              ))}
              {summary.obligations.length === 0 ? <li><div><strong>Sin obligaciones pendientes</strong></div></li> : null}
            </ul>
          </Card>
          {workspace.type === 'family' || workspace.type === 'personal' ? (
            <Card>
              <h3>{workspace.type === 'family' ? 'Consumo familiar desde Tienda' : 'Consumo desde Tienda'}</h3>
              <ul className="entity-list">
                {consumption.map((item) => (
                  <li key={item.id}>
                    <div>
                      <strong>{item.product_name}</strong>
                      <span>{formatQuantity(item.quantity)} · {item.occurred_at.slice(0, 10)}{item.reason ? ` · ${item.reason}` : ''}</span>
                    </div>
                    <span className="badge">{item.total_cost > 0 ? formatMoney(item.total_cost) : 'Sin coste'}</span>
                  </li>
                ))}
                {consumption.length === 0 ? <li><div><strong>Sin consumos recientes</strong><span>Mercancía de Tienda usada por la familia</span></div></li> : null}
              </ul>
            </Card>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
