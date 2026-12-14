import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney } from '../../lib/inventory';
import { CASH_MOVEMENT_LABELS, CASH_OUTFLOW_LABELS } from '../../lib/pos';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  fetchAccountingSummary,
  fetchExpenseCategories,
  fetchExpenseObligations,
  saveExpenseObligation,
} from '../../services/commercialService';
import { readableError } from '../../services/inventoryService';
import type {
  AccountingSummary,
  CashMovementType,
  CashOutflowKind,
  StoreExpenseCategory,
  StoreExpenseObligation,
} from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

// America/El_Salvador: UTC-6 fijo (sin horario de verano).
const SV_OFFSET = '-06:00';

function svToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/El_Salvador' }).format(new Date());
}

function shiftDay(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00${SV_OFFSET}`);
  d.setDate(d.getDate() + days);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/El_Salvador' }).format(d);
}

type Period = 'day' | 'week' | 'month' | 'year' | 'custom';

function periodRange(period: Period, today: string): { from: string; to: string } {
  switch (period) {
    case 'day':
      return { from: today, to: today };
    case 'week': {
      const d = new Date(`${today}T12:00:00${SV_OFFSET}`);
      const dow = (d.getDay() + 6) % 7; // lunes = 0
      return { from: shiftDay(today, -dow), to: today };
    }
    case 'month':
      return { from: `${today.slice(0, 8)}01`, to: today };
    case 'year':
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    default:
      return { from: today, to: today };
  }
}

const SECTIONS = [
  { key: 'resumen', label: 'Resumen' },
  { key: 'ventas', label: 'Ventas y cobros' },
  { key: 'gastos', label: 'Gastos' },
  { key: 'costes', label: 'Costes y ganancias' },
  { key: 'flujo', label: 'Flujo de efectivo' },
  { key: 'activos', label: 'Activos y obligaciones' },
  { key: 'transferencias', label: 'Transferencias y retiros' },
] as const;

type Section = (typeof SECTIONS)[number]['key'];

const FREQUENCY_LABELS: Record<StoreExpenseObligation['frequency'], string> = {
  weekly: 'Semanal', biweekly: 'Quincenal', monthly: 'Mensual', quarterly: 'Trimestral', yearly: 'Anual',
};

export function AccountingPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const canManage = role === 'store_admin' || role === 'store_manager';
  const [summary, setSummary] = useState<AccountingSummary | null>(null);
  const [categories, setCategories] = useState<StoreExpenseCategory[]>([]);
  const [obligations, setObligations] = useState<StoreExpenseObligation[]>([]);
  const [period, setPeriod] = useState<Period>('month');
  const [from, setFrom] = useState(() => periodRange('month', svToday()).from);
  const [to, setTo] = useState(svToday());
  const [section, setSection] = useState<Section>('resumen');
  const [oblName, setOblName] = useState('');
  const [oblAmount, setOblAmount] = useState('');
  const [oblFreq, setOblFreq] = useState<StoreExpenseObligation['frequency']>('monthly');
  const [oblDue, setOblDue] = useState('');
  const [oblCategory, setOblCategory] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const toExclusive = `${shiftDay(to, 1)}T00:00:00${SV_OFFSET}`;
      const [summaryRows, categoryRows, obligationRows] = await Promise.all([
        fetchAccountingSummary(workspace.id, `${from}T00:00:00${SV_OFFSET}`, toExclusive),
        fetchExpenseCategories(workspace.id),
        fetchExpenseObligations(workspace.id),
      ]);
      setSummary(summaryRows);
      setCategories(categoryRows);
      setObligations(obligationRows);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id, from, to]);

  useEffect(() => { void load(); }, [load]);

  const applyPeriod = (next: Period) => {
    setPeriod(next);
    if (next !== 'custom') {
      const range = periodRange(next, svToday());
      setFrom(range.from);
      setTo(range.to);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void load();
  };

  const submitObligation = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await saveExpenseObligation({
        workspace_id: workspace.id,
        name: oblName,
        category: oblCategory || undefined,
        expected_amount: Number(oblAmount),
        frequency: oblFreq,
        next_due_date: oblDue || undefined,
      });
      setNotice('Obligación registrada. No se descuenta dinero hasta pagarla desde Caja.');
      setOblName(''); setOblAmount(''); setOblDue(''); setOblCategory('');
      await load();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSaving(false);
    }
  };

  const closeObligation = async (obligation: StoreExpenseObligation) => {
    setError(null);
    try {
      await saveExpenseObligation({ workspace_id: workspace.id, id: obligation.id, status: 'inactive' });
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const label = (key: string) =>
    CASH_OUTFLOW_LABELS[key as CashOutflowKind] ?? CASH_MOVEMENT_LABELS[key as CashMovementType] ?? key;

  const inflowEntries = Object.entries(summary?.cash_inflows ?? {});
  const outflowEntries = Object.entries(summary?.cash_outflows ?? {});
  const totalInflows = inflowEntries.reduce((sum, [, value]) => sum + value, 0);
  const totalOutflows = outflowEntries.reduce((sum, [, value]) => sum + value, 0);
  const netFlow = totalInflows - totalOutflows;
  const expenseEntries = Object.entries(summary?.expense_by_category ?? {});
  const transferKeys = new Set(['transfer_in', 'transfer_out']);
  const withdrawalKeys = new Set(['supplier_payment', 'other_withdrawal', 'family_expense', 'personal_expense']);
  const transferEntries = [...inflowEntries, ...outflowEntries].filter(([key]) => transferKeys.has(key) || withdrawalKeys.has(key));
  const collected = (summary?.cash_inflows?.sale_payment ?? 0) + (summary?.cash_inflows?.debt_collection ?? 0);
  const activeObligations = obligations.filter((obligation) => obligation.status === 'active');

  const row = (labelText: string, amount: number, hint?: string, pending = false) => (
    <li key={labelText}><div><strong>{labelText}</strong>{hint ? <span>{hint}</span> : null}</div><span className={`badge${pending ? ' badge-pending' : ''}`}>{formatMoney(amount)}</span></li>
  );

  return (
    <StoreShell>
      <div className="store-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Control financiero</p>
            <h2>Contabilidad</h2>
            <p className="muted">Ventas, costes, gastos, flujo de efectivo y posición. Estimado operativo, no es un estado financiero certificado.</p>
          </div>
        </header>
        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para consultar la contabilidad.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}

        <Card>
          <div className="button-row" role="tablist" aria-label="Secciones de contabilidad">
            {SECTIONS.map((item) => (
              <Button key={item.key} type="button" variant={section === item.key ? 'primary' : 'secondary'} onClick={() => setSection(item.key)}>
                {item.label}
              </Button>
            ))}
          </div>
          <form className="button-row" onSubmit={submit}>
            {(['day', 'week', 'month', 'year', 'custom'] as Period[]).map((item) => (
              <Button key={item} type="button" variant={period === item ? 'primary' : 'secondary'} onClick={() => applyPeriod(item)}>
                {{ day: 'Día', week: 'Semana', month: 'Mes', year: 'Año', custom: 'Rango' }[item]}
              </Button>
            ))}
            <Field label="Desde" htmlFor="acc-from"><input id="acc-from" type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPeriod('custom'); }} /></Field>
            <Field label="Hasta" htmlFor="acc-to"><input id="acc-to" type="date" value={to} onChange={(event) => { setTo(event.target.value); setPeriod('custom'); }} /></Field>
            <Button type="submit" variant="secondary">Actualizar</Button>
          </form>
        </Card>

        {loading ? <Loading label="Calculando…" /> : null}
        {summary && !loading ? (
          <div className="settings-grid">
            {section === 'resumen' ? (
              <Card>
                <h3>Resumen del período</h3>
                <ul className="entity-list">
                  {row('Ventas netas', summary.net_sales, `${summary.sales_count} ventas · devoluciones ${formatMoney(summary.returns_total)}`)}
                  {row('Ganancia bruta', summary.gross_profit, `coste de ventas ${formatMoney(summary.cogs)}`)}
                  {row('Resultado operativo estimado', summary.operating_result, `gastos ${formatMoney(summary.operating_expenses)}`)}
                  {row('Flujo neto de efectivo', netFlow, 'no equivale a ganancia')}
                  {row('Por cobrar', summary.receivables_pending, 'fiado activo', true)}
                  {row('Por pagar', summary.payables_pending, 'deudas con proveedores', true)}
                </ul>
                {summary.uncosted_items > 0 ? <Alert tone="info">Resultado incompleto: {summary.uncosted_items} líneas vendidas sin coste conocido no se contaron en el coste de ventas.</Alert> : null}
              </Card>
            ) : null}

            {section === 'ventas' ? (
              <Card>
                <h3>Ventas y cobros</h3>
                <ul className="entity-list">
                  {row('Ventas brutas', summary.gross_sales, `${summary.sales_count} ventas`)}
                  {row('Devoluciones', summary.returns_total)}
                  {row('Ventas netas', summary.net_sales)}
                  {row('Efectivo cobrado en el período', collected, 'cobros de venta + abonos de fiado')}
                  {row('Deuda generada (fiado)', summary.credit_sales, 'los abonos no son nuevas ventas')}
                </ul>
              </Card>
            ) : null}

            {section === 'gastos' ? (
              <>
                <Card>
                  <h3>Gastos operativos del período</h3>
                  <ul className="entity-list">
                    {expenseEntries.map(([category, amount]) => row(category, amount))}
                    {expenseEntries.length === 0 ? <li><div><strong>Sin gastos operativos</strong><span>Regístralos desde Caja con tipo «Gasto del negocio».</span></div></li> : null}
                    {row('Total gastos operativos', summary.operating_expenses)}
                  </ul>
                </Card>
                <Card>
                  <h3>Gastos recurrentes</h3>
                  <ul className="entity-list">
                    {activeObligations.map((obligation) => (
                      <li key={obligation.id}>
                        <div>
                          <strong>{obligation.name}</strong>
                          <span>{FREQUENCY_LABELS[obligation.frequency]}{obligation.category ? ` · ${obligation.category}` : ''}{obligation.next_due_date ? ` · próximo ${obligation.next_due_date}` : ''}</span>
                        </div>
                        <div className="button-row">
                          <span className="badge">{formatMoney(obligation.expected_amount)}</span>
                          {canManage ? <Button type="button" variant="secondary" onClick={() => void closeObligation(obligation)}>Finalizar</Button> : null}
                        </div>
                      </li>
                    ))}
                    {activeObligations.length === 0 ? <li><div><strong>Sin obligaciones periódicas</strong></div></li> : null}
                  </ul>
                  {canManage ? (
                    <form onSubmit={submitObligation}>
                      <Field label="Concepto" htmlFor="obl-name"><input id="obl-name" value={oblName} onChange={(event) => setOblName(event.target.value)} required /></Field>
                      <Field label="Importe esperado" htmlFor="obl-amount"><input id="obl-amount" type="number" min="0.01" step="0.01" value={oblAmount} onChange={(event) => setOblAmount(event.target.value)} required /></Field>
                      <Field label="Categoría" htmlFor="obl-category">
                        <select id="obl-category" value={oblCategory} onChange={(event) => setOblCategory(event.target.value)}>
                          <option value="">Sin categoría</option>
                          {categories.map((category) => <option key={category.id} value={category.name}>{category.name}</option>)}
                        </select>
                      </Field>
                      <Field label="Frecuencia" htmlFor="obl-freq">
                        <select id="obl-freq" value={oblFreq} onChange={(event) => setOblFreq(event.target.value as StoreExpenseObligation['frequency'])}>
                          {(Object.keys(FREQUENCY_LABELS) as StoreExpenseObligation['frequency'][]).map((freq) => <option key={freq} value={freq}>{FREQUENCY_LABELS[freq]}</option>)}
                        </select>
                      </Field>
                      <Field label="Próxima fecha" htmlFor="obl-due"><input id="obl-due" type="date" value={oblDue} onChange={(event) => setOblDue(event.target.value)} /></Field>
                      <Button type="submit" disabled={saving}>{saving ? 'Guardando…' : 'Agregar obligación'}</Button>
                    </form>
                  ) : null}
                </Card>
              </>
            ) : null}

            {section === 'costes' ? (
              <Card>
                <h3>Costes y ganancias</h3>
                <ul className="entity-list">
                  {row('Coste de ventas', summary.cogs, 'coste histórico de lo vendido')}
                  {row('Ganancia bruta', summary.gross_profit)}
                  {row('Gastos operativos', summary.operating_expenses)}
                  {row('Resultado operativo estimado', summary.operating_result)}
                  {row('Compras del período', summary.purchases_total, `${summary.purchases_count} compras · pagado ${formatMoney(summary.purchases_paid)}`)}
                  {row('Saldo electrónico invertido', summary.ebalance_invested_cost || summary.ebalance_invested, 'a coste real cuando se conoce')}
                  {row('Saldo electrónico consumido', summary.ebalance_consumed, 'recargas vendidas')}
                </ul>
                {summary.uncosted_items > 0 ? <Alert tone="info">{summary.uncosted_items} líneas vendidas sin coste conocido: la ganancia está subestimada en la parte desconocida.</Alert> : null}
              </Card>
            ) : null}

            {section === 'flujo' ? (
              <Card>
                <h3>Flujo de efectivo del período</h3>
                <ul className="entity-list">
                  {inflowEntries.map(([kind, amount]) => row(label(kind), amount))}
                  {outflowEntries.map(([kind, amount]) => row(label(kind), amount, undefined, true))}
                  {row('Flujo neto', netFlow)}
                </ul>
              </Card>
            ) : null}

            {section === 'activos' ? (
              <Card>
                <h3>Activos y obligaciones</h3>
                <ul className="entity-list">
                  {row('Efectivo compartido', summary.shared_cash, 'cajón principal')}
                  {row('Cajones de venta abiertos', summary.drawers_cash)}
                  {row('Fondos', summary.funds_total, 'reservas, distribuidores, banco')}
                  {row('Inventario valorado', summary.inventory_value, 'a coste promedio')}
                  {row('Saldo electrónico', summary.ebalance_value, 'recargas disponibles')}
                  {row('Cuentas por cobrar', summary.receivables_pending, undefined, true)}
                  {row('Cuentas por pagar', summary.payables_pending, undefined, true)}
                  {row('Obligaciones periódicas', summary.recurring_obligations_amount, `${summary.recurring_obligations_count} activas`)}
                </ul>
              </Card>
            ) : null}

            {section === 'transferencias' ? (
              <Card>
                <h3>Transferencias y retiros</h3>
                <ul className="entity-list">
                  {transferEntries.map(([kind, amount]) => row(label(kind), amount, undefined, outflowEntries.some(([key]) => key === kind)))}
                  {transferEntries.length === 0 ? <li><div><strong>Sin transferencias ni retiros</strong></div></li> : null}
                </ul>
                <p className="muted">Los retiros personales y familiares no son gastos operativos; se listan aquí, no en «Gastos».</p>
              </Card>
            ) : null}
          </div>
        ) : null}
      </div>
    </StoreShell>
  );
}
