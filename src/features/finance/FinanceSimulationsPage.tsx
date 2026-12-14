import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import { useAuth } from '../auth/AuthContext';
import { fetchFinanceSimulations, runFinanceSimulation } from '../../services/financeService';
import { readableError } from '../../services/inventoryService';
import type { FinanceSimulation, FinanceSimulationKind } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';

const KIND_LABELS: Record<FinanceSimulationKind, string> = {
  savings_plan: 'Plan de ahorro',
  remuneration: 'Remuneración desde la tienda',
  expense_impact: 'Impacto de reducir gastos',
};

export function FinanceSimulationsPage() {
  const { workspace } = useWorkspaceOutletContext();
  const { workspaces } = useAuth();
  const storeWorkspace = workspaces.find((entry) => entry.type === 'store' && entry.status === 'active');
  const [simulations, setSimulations] = useState<FinanceSimulation[]>([]);
  const [kind, setKind] = useState<FinanceSimulationKind>('savings_plan');
  const [name, setName] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [currentAmount, setCurrentAmount] = useState('0');
  const [monthlyContribution, setMonthlyContribution] = useState('');
  const [sharePercent, setSharePercent] = useState('');
  const [monthlyExpense, setMonthlyExpense] = useState('');
  const [reductionPercent, setReductionPercent] = useState('');
  const [months, setMonths] = useState('12');
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<Record<string, unknown> | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setSimulations(await fetchFinanceSimulations(workspace.id));
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setRunning(true);
    try {
      const params: Record<string, unknown> =
        kind === 'savings_plan'
          ? { target_amount: Number(targetAmount || 0), current_amount: Number(currentAmount || 0), monthly_contribution: Number(monthlyContribution || 0) }
          : kind === 'remuneration'
            ? { store_workspace_id: storeWorkspace?.id, share_percent: Number(sharePercent || 0) }
            : { monthly_expense: Number(monthlyExpense || 0), reduction_percent: Number(reductionPercent || 0), months: Number(months || 0) };
      const response = await runFinanceSimulation({ workspace_id: workspace.id, kind, name: name || undefined, params });
      setLastResult(response.result);
      setNotice('Simulación ejecutada y archivada.');
      await load();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="store-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Finanzas</p>
          <h2>Simulaciones</h2>
          <p className="muted">Escenarios de ahorro, remuneraciones e impacto de reducir gastos; cada ejecución queda archivada.</p>
        </div>
      </header>
      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para simular escenarios.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {loading ? <Loading label="Cargando simulaciones…" /> : null}

      {!loading ? (
        <div className="settings-grid">
          <Card>
            <h3>Nueva simulación</h3>
            <form onSubmit={submit}>
              <Field label="Tipo" htmlFor="sim-kind">
                <select id="sim-kind" value={kind} onChange={(event) => setKind(event.target.value as FinanceSimulationKind)}>
                  {(Object.keys(KIND_LABELS) as FinanceSimulationKind[]).map((entry) => (
                    <option key={entry} value={entry} disabled={entry === 'remuneration' && !storeWorkspace}>{KIND_LABELS[entry]}</option>
                  ))}
                </select>
              </Field>
              <Field label="Nombre" htmlFor="sim-name"><input id="sim-name" value={name} onChange={(event) => setName(event.target.value)} placeholder={KIND_LABELS[kind]} /></Field>
              {kind === 'savings_plan' ? (
                <>
                  <Field label="Monto objetivo" htmlFor="sim-target"><input id="sim-target" type="number" min="0.01" step="0.01" value={targetAmount} onChange={(event) => setTargetAmount(event.target.value)} required /></Field>
                  <Field label="Ya ahorrado" htmlFor="sim-current"><input id="sim-current" type="number" min="0" step="0.01" value={currentAmount} onChange={(event) => setCurrentAmount(event.target.value)} /></Field>
                  <Field label="Aportación mensual" htmlFor="sim-monthly"><input id="sim-monthly" type="number" min="0.01" step="0.01" value={monthlyContribution} onChange={(event) => setMonthlyContribution(event.target.value)} required /></Field>
                </>
              ) : null}
              {kind === 'remuneration' ? (
                <>
                  {!storeWorkspace ? <Alert tone="info">No tienes acceso a un espacio de tienda activo.</Alert> : null}
                  <Field label="Porcentaje del margen de la tienda" htmlFor="sim-share"><input id="sim-share" type="number" min="0.01" max="100" step="0.01" value={sharePercent} onChange={(event) => setSharePercent(event.target.value)} required /></Field>
                </>
              ) : null}
              {kind === 'expense_impact' ? (
                <>
                  <Field label="Gasto mensual actual" htmlFor="sim-expense"><input id="sim-expense" type="number" min="0.01" step="0.01" value={monthlyExpense} onChange={(event) => setMonthlyExpense(event.target.value)} required /></Field>
                  <Field label="Reducción %" htmlFor="sim-reduction"><input id="sim-reduction" type="number" min="0.01" max="100" step="0.01" value={reductionPercent} onChange={(event) => setReductionPercent(event.target.value)} required /></Field>
                  <Field label="Meses" htmlFor="sim-months"><input id="sim-months" type="number" min="1" step="1" value={months} onChange={(event) => setMonths(event.target.value)} required /></Field>
                </>
              ) : null}
              <Button type="submit" disabled={running || (kind === 'remuneration' && !storeWorkspace)}>{running ? 'Calculando…' : 'Ejecutar simulación'}</Button>
            </form>
          </Card>
          {lastResult ? (
            <Card>
              <h3>Último resultado</h3>
              <ul className="entity-list">
                {Object.entries(lastResult).map(([key, value]) => (
                  <li key={key}><div><strong>{key}</strong></div><span className="badge">{typeof value === 'number' ? formatMoney(value) : String(value)}</span></li>
                ))}
              </ul>
            </Card>
          ) : null}
          <Card>
            <h3>Escenarios archivados</h3>
            <ul className="entity-list">
              {simulations.map((simulation) => (
                <li key={simulation.id}>
                  <div>
                    <strong>{simulation.name}</strong>
                    <span>{KIND_LABELS[simulation.kind]} · {new Date(simulation.created_at).toLocaleString()}</span>
                  </div>
                  <Button type="button" variant="secondary" onClick={() => setLastResult(simulation.result)}>Ver resultado</Button>
                </li>
              ))}
              {simulations.length === 0 ? <li><div><strong>Sin simulaciones archivadas</strong></div></li> : null}
            </ul>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
