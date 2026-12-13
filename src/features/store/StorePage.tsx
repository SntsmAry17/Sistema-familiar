import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ClipboardList,
  Package,
  PackagePlus,
  ShoppingCart,
  Wallet,
} from 'lucide-react';
import { Alert, Card, Loading } from '../../components/ui';
import { formatMoney } from '../../lib/inventory';
import { CASH_ACCOUNT_LABELS } from '../../lib/pos';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  fetchDebts,
  fetchProductRequests,
  fetchSales,
} from '../../services/commercialService';
import { fetchInventorySummary, readableError } from '../../services/inventoryService';
import type { CustomerDebt, InventorySummary, ProductRequest, SaleSummary } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';
import { useStoreCash } from './CashContext';

interface DashboardData {
  summary: InventorySummary | null;
  sales: SaleSummary[];
  debts: CustomerDebt[];
  requests: ProductRequest[];
}

const todayKey = () => new Date().toISOString().slice(0, 10);

export function StorePage() {
  const { workspace } = useWorkspaceOutletContext();
  const cash = useStoreCash();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void Promise.all([
      fetchInventorySummary(workspace.id),
      fetchSales(workspace.id, { dateFrom: todayKey(), pageSize: 500 }),
      fetchDebts(workspace.id, true),
      fetchProductRequests(workspace.id),
    ]).then(([summary, sales, debts, requests]) => {
      if (!active) return;
      setData({ summary, sales: sales.sales, debts, requests });
    }).catch((err: unknown) => {
      if (active) setError(readableError(err));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [workspace.id]);

  const todaySales = data?.sales.reduce((sum, sale) => sum + sale.total_amount, 0) ?? 0;
  const expectedCash = cash.registers.reduce((sum, register) => sum + (register.expected_amount ?? register.current_balance), 0);
  const distributorFund = cash.accounts
    .filter((account) => account.account_type === 'distributor_fund')
    .reduce((sum, account) => sum + account.current_balance, 0);
  const receivables = data?.debts.reduce((sum, debt) => sum + debt.remaining_amount, 0) ?? 0;
  const openSession = cash.activeSession;
  const occupiedRegisters = cash.registers.filter((register) => register.cash_session_id && register.controlled_by !== null && register.controlled_by !== cash.userId);
  const releasedRegisters = cash.registers.filter((register) => register.cash_session_id && register.controlled_by === null);
  const pendingRequests = data?.requests.filter((request) => request.status === 'active') ?? [];
  const pageLoading = loading || cash.loading;

  return (
    <StoreShell>
      <div className="store-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">{new Date().toLocaleDateString('es-SV', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <h2>Panel de la tienda</h2>
            <p className="muted">
              {openSession
                ? `Turno activo: ${openSession.cash_account?.name ?? 'Caja de ventas'} · ${cash.userName}`
                : occupiedRegisters.length > 0
                  ? `${occupiedRegisters.length} caja${occupiedRegisters.length === 1 ? '' : 's'} en uso por otro operador.`
                  : releasedRegisters.length > 0
                    ? `${releasedRegisters.length} turno${releasedRegisters.length === 1 ? '' : 's'} liberado${releasedRegisters.length === 1 ? '' : 's'}; puedes tomar control desde Caja y fondos.`
                    : 'No tienes un turno abierto.'}
            </p>
          </div>
          <span className={`badge ${openSession ? 'stock-available' : 'stock-low'}`}>{openSession ? 'Mi turno abierto' : 'Sin turno propio'}</span>
        </header>

        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para activar el panel comercial.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {pageLoading ? <Loading label="Cargando jornada…" /> : null}

        {!pageLoading ? (
          <>
            <Link className="card dashboard-sale-action" to="/app/tienda/venta">
              <div>
                <p className="eyebrow" style={{ color: 'rgba(255,255,255,.78)' }}>Atención al cliente</p>
                <h3>Iniciar una nueva venta</h3>
                <p className="muted">Cobra con tarjetas rápidas, escáner, efectivo o saldo pendiente.</p>
              </div>
              <span className="button"><ShoppingCart size={20} aria-hidden /> Iniciar nueva venta</span>
            </Link>

            <section className="dashboard-metrics" aria-label="Resumen de la jornada">
              <Card className="metric-card"><strong>{formatMoney(todaySales)}</strong><small>Ventas de hoy · {data?.sales.length ?? 0} transacciones</small></Card>
              <Card className="metric-card"><strong>{formatMoney(expectedCash)}</strong><small>Efectivo esperado en caja</small></Card>
              <Card className="metric-card"><strong>{formatMoney(distributorFund)}</strong><small>Fondo de distribuidores</small></Card>
              <Card className="metric-card"><strong>{formatMoney(receivables)}</strong><small>Cuentas por cobrar</small></Card>
            </section>

            <div className="dashboard-columns">
              <Card>
                <div className="pos-section-heading">
                  <h3>Pendientes de hoy</h3>
                  <Link className="button button-ghost button-small" to="/app/tienda/agenda">Ver agenda</Link>
                </div>
                <div className="pending-list">
                  {data?.summary && data.summary.out_of_stock > 0 ? (
                    <div className="pending-item"><div><strong>{data.summary.out_of_stock} productos agotados</strong><p className="muted">Revisa existencias antes de continuar vendiendo.</p></div><span className="badge stock-out">Urgente</span></div>
                  ) : null}
                  {data?.summary && data.summary.low_stock > 0 ? (
                    <div className="pending-item"><div><strong>{data.summary.low_stock} productos con existencias bajas</strong><p className="muted">Considera agregarlos a la lista de compras.</p></div><span className="badge stock-low">Prioritario</span></div>
                  ) : null}
                  {pendingRequests.slice(0, 4).map((request) => (
                    <div className="pending-item" key={request.id}><div><strong>{request.barcode ?? request.requested_name ?? 'Solicitud'}</strong><p className="muted">Solicitud registrada {new Date(request.created_at).toLocaleDateString('es-SV')}</p></div><span className="badge">Pendiente</span></div>
                  ))}
                  {pendingRequests.length === 0 && (data?.summary?.out_of_stock ?? 0) === 0 && (data?.summary?.low_stock ?? 0) === 0 ? (
                    <p className="muted">No hay pendientes detectados con los datos disponibles.</p>
                  ) : null}
                </div>
              </Card>

              <Card>
                <h3>Accesos rápidos</h3>
                <div className="quick-link-grid">
                  <Link to="/app/tienda/catalogo"><Package size={17} aria-hidden /> Inventario</Link>
                  <Link to="/app/tienda/existencias"><PackagePlus size={17} aria-hidden /> Agregar existencias</Link>
                  <Link to="/app/tienda/caja"><Wallet size={17} aria-hidden /> Caja y fondos</Link>
                  <Link to="/app/tienda/fiado"><ClipboardList size={17} aria-hidden /> Cobrar fiado</Link>
                  <Link to="/app/tienda/agenda"><ClipboardList size={17} aria-hidden /> Pendientes</Link>
                  <Link to="/app/tienda/pendiente/compras"><ShoppingCart size={17} aria-hidden /> Lista de compras</Link>
                </div>
              </Card>
            </div>

            <section className="summary-grid" aria-label="Cuentas configuradas">
              {cash.accounts.map((account) => (
                <Card key={account.id} className="metric-card"><strong>{formatMoney(account.current_balance)}</strong><small>{account.name}</small><span className="badge">{CASH_ACCOUNT_LABELS[account.account_type]}</span></Card>
              ))}
            </section>
          </>
        ) : null}
      </div>
    </StoreShell>
  );
}
