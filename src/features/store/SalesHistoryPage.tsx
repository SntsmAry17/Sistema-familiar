import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Loading } from '../../components/ui';
import { formatMoney } from '../../lib/inventory';
import { SALE_STATUS_LABELS } from '../../lib/pos';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchSaleDetail, fetchSales } from '../../services/commercialService';
import { readableError } from '../../services/inventoryService';
import type { SaleDetail, SaleSummary } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { SaleTicket } from './SaleTicket';
import { StoreShell } from './StoreShell';

const PAGE_SIZE = 30;

export function SalesHistoryPage() {
  const { workspace } = useWorkspaceOutletContext();
  const [sales, setSales] = useState<SaleSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState<SaleDetail | null>(null);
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
      const result = await fetchSales(workspace.id, { dateFrom, dateTo, status, page, pageSize: PAGE_SIZE });
      setSales(result.sales);
      setTotal(result.total);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, page, status, workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const openDetail = async (saleId: string) => {
    try {
      setSelected(await fetchSaleDetail(workspace.id, saleId));
    } catch (err) {
      setError(readableError(err));
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <StoreShell>
      <div className="store-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Ventas</p>
            <h2>Historial de ventas</h2>
            <p className="muted">Consulta, imprime y revisa devoluciones.</p>
          </div>
        </header>
        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para consultar ventas.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}

        <section className="catalog-toolbar filter-grid">
          <input type="date" aria-label="Desde" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
          <input type="date" aria-label="Hasta" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
          <select aria-label="Estado" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">Todos</option>
            {Object.entries(SALE_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <Button variant="secondary" onClick={() => { setPage(0); void load(); }}>Filtrar</Button>
        </section>

        {loading ? <Loading label="Cargando ventas…" /> : null}
        {!loading ? (
          <Card>
            <div className="table-wrap"><table>
              <thead><tr><th>Número</th><th>Fecha</th><th>Cliente</th><th>Total</th><th>Recibido</th><th>Cambio</th><th>Pendiente</th><th>Estado</th><th></th></tr></thead>
              <tbody>
                {sales.map((sale) => <tr key={sale.id}><td>#{sale.sale_number}</td><td>{new Date(sale.completed_at).toLocaleString('es-SV')}</td><td>{sale.customer?.name ?? '—'}</td><td>{formatMoney(sale.total_amount)}</td><td>{formatMoney(sale.received_amount)}</td><td>{formatMoney(sale.change_amount)}</td><td>{formatMoney(sale.balance_due)}</td><td>{SALE_STATUS_LABELS[sale.status]}</td><td><span className="table-actions"><Button variant="secondary" onClick={() => void openDetail(sale.id)}>Ticket</Button><Link className="button button-secondary" to={`/app/tienda/devoluciones?venta=${sale.sale_number}`}>Registrar devolución</Link></span></td></tr>)}
                {sales.length === 0 ? <tr><td colSpan={9}>No hay ventas registradas.</td></tr> : null}
              </tbody>
            </table></div>
          </Card>
        ) : null}

        <footer className="pagination">
          <Button variant="secondary" disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}>Anterior</Button>
          <span>Página {page + 1} de {totalPages} · {total} ventas</span>
          <Button variant="secondary" disabled={page + 1 >= totalPages} onClick={() => setPage((value) => value + 1)}>Siguiente</Button>
        </footer>

        {selected ? (
          <div className="modal-backdrop" role="dialog" aria-modal="true">
            <div className="modal-card">
              <header className="modal-header">
                <h2>Ticket #{selected.sale_number}</h2>
                <Button variant="ghost" onClick={() => setSelected(null)}>Cerrar</Button>
              </header>
              <SaleTicket sale={selected} />
              <div className="button-row"><Button variant="secondary" onClick={() => window.print()}>Imprimir</Button></div>
            </div>
          </div>
        ) : null}
      </div>
      {selected ? <div className="print-area"><SaleTicket sale={selected} /></div> : null}
    </StoreShell>
  );
}
