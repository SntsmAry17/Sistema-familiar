import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney } from '../../lib/inventory';
import { CASH_MOVEMENT_LABELS, CASH_OUTFLOW_LABELS } from '../../lib/pos';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchAccountingSummary } from '../../services/commercialService';
import { readableError } from '../../services/inventoryService';
import type { AccountingSummary, CashMovementType, CashOutflowKind } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

function monthStart(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function AccountingPage() {
  const { workspace } = useWorkspaceOutletContext();
  const [summary, setSummary] = useState<AccountingSummary | null>(null);
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const toExclusive = new Date(`${to}T00:00:00`);
      toExclusive.setDate(toExclusive.getDate() + 1);
      setSummary(await fetchAccountingSummary(
        workspace.id,
        from ? `${from}T00:00:00` : undefined,
        toExclusive.toISOString(),
      ));
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id, from, to]);

  useEffect(() => { void load(); }, [load]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void load();
  };

  const inflowEntries = Object.entries(summary?.cash_inflows ?? {});
  const outflowEntries = Object.entries(summary?.cash_outflows ?? {});
  const totalInflows = inflowEntries.reduce((sum, [, value]) => sum + value, 0);
  const totalOutflows = outflowEntries.reduce((sum, [, value]) => sum + value, 0);
  const netFlow = totalInflows - totalOutflows;
  const outflowLabel = (key: string) =>
    CASH_OUTFLOW_LABELS[key as CashOutflowKind] ?? CASH_MOVEMENT_LABELS[key as CashMovementType] ?? key;

  return (
    <StoreShell>
      <div className="store-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Control financiero</p>
            <h2>Contabilidad</h2>
            <p className="muted">Ventas, coste de mercancía, flujo de efectivo y posición de cuentas del período.</p>
          </div>
        </header>
        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para consultar la contabilidad.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}

        <Card>
          <form className="button-row" onSubmit={submit}>
            <Field label="Desde" htmlFor="acc-from"><input id="acc-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></Field>
            <Field label="Hasta" htmlFor="acc-to"><input id="acc-to" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></Field>
            <Button type="submit" variant="secondary">Actualizar</Button>
          </form>
        </Card>

        {loading ? <Loading label="Calculando resumen…" /> : null}
        {summary && !loading ? (
          <div className="settings-grid">
            <Card>
              <h3>Resultado del período</h3>
              <ul className="entity-list">
                <li><div><strong>Ventas brutas</strong><span>{summary.sales_count} ventas</span></div><span className="badge">{formatMoney(summary.gross_sales)}</span></li>
                <li><div><strong>Ventas a crédito (fiado)</strong><span>Saldo pendiente de cobrar del período</span></div><span className="badge">{formatMoney(summary.credit_sales)}</span></li>
                <li><div><strong>Coste de ventas</strong><span>Mercancía vendida a coste</span></div><span className="badge">{formatMoney(summary.cogs)}</span></li>
                <li><div><strong>Margen bruto</strong><span>Ventas menos coste</span></div><span className="badge">{formatMoney(summary.gross_profit)}</span></li>
              </ul>
            </Card>
            <Card>
              <h3>Flujo de efectivo</h3>
              <ul className="entity-list">
                {inflowEntries.map(([kind, amount]) => (
                  <li key={kind}><div><strong>{outflowLabel(kind)}</strong></div><span className="badge">+{formatMoney(amount)}</span></li>
                ))}
                {outflowEntries.map(([kind, amount]) => (
                  <li key={kind}><div><strong>{outflowLabel(kind)}</strong></div><span className="badge badge-pending">-{formatMoney(amount)}</span></li>
                ))}
                <li><div><strong>Flujo neto del período</strong></div><span className="badge">{formatMoney(netFlow)}</span></li>
              </ul>
            </Card>
            <Card>
              <h3>Compras e inventario</h3>
              <ul className="entity-list">
                <li><div><strong>Compras del período</strong><span>{summary.purchases_count} compras</span></div><span className="badge">{formatMoney(summary.purchases_total)}</span></li>
                <li><div><strong>Pagado a proveedores</strong><span>Desembolso inicial de compras</span></div><span className="badge">{formatMoney(summary.purchases_paid)}</span></li>
                <li><div><strong>Saldo electrónico invertido</strong><span>Compras de saldo de recargas</span></div><span className="badge">{formatMoney(summary.ebalance_invested_cost || summary.ebalance_invested)}</span></li>
                <li><div><strong>Saldo electrónico consumido</strong><span>Recargas vendidas</span></div><span className="badge">{formatMoney(summary.ebalance_consumed)}</span></li>
              </ul>
            </Card>
            <Card>
              <h3>Posición de cuentas</h3>
              <ul className="entity-list">
                <li><div><strong>Por cobrar (fiado)</strong><span>Cuentas de clientes activas</span></div><span className="badge badge-pending">{formatMoney(summary.receivables_pending)}</span></li>
                <li><div><strong>Por pagar (proveedores)</strong><span>Deudas activas</span></div><span className="badge badge-pending">{formatMoney(summary.payables_pending)}</span></li>
              </ul>
            </Card>
          </div>
        ) : null}
      </div>
    </StoreShell>
  );
}
