import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney, formatQuantity } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchSalesStatistics } from '../../services/commercialService';
import { readableError } from '../../services/inventoryService';
import type { SalesStatistics } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

const METHOD_LABELS: Record<string, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  other: 'Otro',
};

function monthStart(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function StatisticsPage() {
  const { workspace } = useWorkspaceOutletContext();
  const [stats, setStats] = useState<SalesStatistics | null>(null);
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
      setStats(await fetchSalesStatistics(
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

  const maxRevenue = Math.max(0, ...(stats?.top_products ?? []).map((product) => product.revenue));
  const maxDayTotal = Math.max(0, ...(stats?.sales_by_day ?? []).map((day) => day.total));
  const methodEntries = Object.entries(stats?.payments_by_method ?? {});

  return (
    <StoreShell>
      <div className="store-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Control financiero</p>
            <h2>Estadísticas</h2>
            <p className="muted">Productos más vendidos, ventas por día y por hora, y métodos de pago del período.</p>
          </div>
        </header>
        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para consultar estadísticas.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}

        <Card>
          <form className="button-row" onSubmit={submit}>
            <Field label="Desde" htmlFor="stats-from"><input id="stats-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></Field>
            <Field label="Hasta" htmlFor="stats-to"><input id="stats-to" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></Field>
            <Button type="submit" variant="secondary">Actualizar</Button>
          </form>
        </Card>

        {loading ? <Loading label="Calculando estadísticas…" /> : null}
        {stats && !loading ? (
          <div className="settings-grid">
            <Card>
              <h3>Resumen del período</h3>
              <ul className="entity-list">
                <li><div><strong>Transacciones</strong></div><span className="badge">{stats.sales_count}</span></li>
                <li><div><strong>Total vendido</strong></div><span className="badge">{formatMoney(stats.sales_total)}</span></li>
                <li><div><strong>Ticket promedio</strong></div><span className="badge">{formatMoney(stats.average_ticket)}</span></li>
              </ul>
            </Card>
            <Card>
              <h3>Productos más vendidos</h3>
              <ul className="entity-list">
                {stats.top_products.map((product) => (
                  <li key={product.name}>
                    <div>
                      <strong>{product.name}</strong>
                      <span>{formatQuantity(product.quantity)} unidades base</span>
                      <div className="stats-bar"><span style={{ width: `${maxRevenue ? Math.round((product.revenue / maxRevenue) * 100) : 0}%` }} /></div>
                    </div>
                    <span className="badge">{formatMoney(product.revenue)}</span>
                  </li>
                ))}
                {stats.top_products.length === 0 ? <li><div><strong>Sin ventas en el período</strong></div></li> : null}
              </ul>
            </Card>
            <Card>
              <h3>Ventas por día</h3>
              <ul className="entity-list">
                {stats.sales_by_day.map((day) => (
                  <li key={day.day}>
                    <div>
                      <strong>{day.day}</strong>
                      <span>{day.sales} ventas</span>
                      <div className="stats-bar"><span style={{ width: `${maxDayTotal ? Math.round((day.total / maxDayTotal) * 100) : 0}%` }} /></div>
                    </div>
                    <span className="badge">{formatMoney(day.total)}</span>
                  </li>
                ))}
                {stats.sales_by_day.length === 0 ? <li><div><strong>Sin ventas en el período</strong></div></li> : null}
              </ul>
            </Card>
            <Card>
              <h3>Ventas por hora</h3>
              <ul className="entity-list">
                {stats.sales_by_hour.map((row) => (
                  <li key={row.hour}>
                    <div><strong>{String(row.hour).padStart(2, '0')}:00</strong><span>{row.sales} ventas</span></div>
                    <span className="badge">{formatMoney(row.total)}</span>
                  </li>
                ))}
                {stats.sales_by_hour.length === 0 ? <li><div><strong>Sin datos por hora</strong></div></li> : null}
              </ul>
            </Card>
            <Card>
              <h3>Métodos de pago</h3>
              <ul className="entity-list">
                {methodEntries.map(([method, total]) => (
                  <li key={method}><div><strong>{METHOD_LABELS[method] ?? method}</strong></div><span className="badge">{formatMoney(total)}</span></li>
                ))}
                {methodEntries.length === 0 ? <li><div><strong>Sin pagos registrados</strong></div></li> : null}
              </ul>
            </Card>
          </div>
        ) : null}
      </div>
    </StoreShell>
  );
}
