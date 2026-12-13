import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ClipboardList,
  Package,
  PackagePlus,
  Plus,
  ShoppingCart,
  Wallet,
} from 'lucide-react';
import { Alert, Card, Loading } from '../../components/ui';
import { formatMoney } from '../../lib/inventory';
import { CASH_ACCOUNT_LABELS, canManageCash } from '../../lib/pos';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  fetchDebts,
  fetchProductRequests,
  fetchSales,
} from '../../services/commercialService';
import { fetchInventorySummary, readableError } from '../../services/inventoryService';
import type { CashRegisterOverview, CustomerDebt, InventorySummary, ProductRequest, SaleSummary } from '../../types';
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
const SV_TZ = 'America/El_Salvador';
const svDayKey = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-CA', { timeZone: SV_TZ }) : '';
const svTodayKey = () => new Date().toLocaleDateString('en-CA', { timeZone: SV_TZ });
const fmtDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('es-SV', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null;

export function StorePage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const cash = useStoreCash();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const canMoveCash = canManageCash(role);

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
  const pendingRequests = data?.requests.filter((request) => request.status === 'active') ?? [];
  const pageLoading = loading || cash.loading;

  const registerState = (register: CashRegisterOverview): 'mine' | 'busy' | 'released' | 'closed' => {
    if (!register.cash_session_id) return 'closed';
    if (register.controlled_by === null) return 'released';
    return register.controlled_by === cash.userId ? 'mine' : 'busy';
  };

  const registerBadge = (register: CashRegisterOverview) => {
    const state = registerState(register);
    if (state === 'mine') return <span className="badge stock-available">Mi turno</span>;
    if (state === 'busy') return <span className="badge stock-low">En uso</span>;
    if (state === 'released') return <span className="badge stock-low">Turno liberado</span>;
    return <span className="badge">Cerrada</span>;
  };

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
                : 'No tienes un turno abierto.'}
            </p>
          </div>
          <span className={`badge ${openSession ? 'stock-available' : 'stock-low'}`}>{openSession ? 'Mi turno abierto' : 'Sin turno propio'}</span>
        </header>

        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para activar el panel comercial.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {cash.error ? <Alert tone="error">{cash.error}</Alert> : null}
        {pageLoading ? <Loading label="Cargando jornada…" /> : null}

        {!pageLoading ? (
          <>
            <section className="dashboard-metrics" aria-label="Resumen de la jornada">
              <Card className="metric-card"><strong>{formatMoney(todaySales)}</strong><small>Ventas de hoy · {data?.sales.length ?? 0} transacciones</small></Card>
              <Card className="metric-card"><strong>{formatMoney(expectedCash)}</strong><small>Efectivo esperado en caja</small></Card>
              <Card className="metric-card"><strong>{formatMoney(distributorFund)}</strong><small>Fondo de distribuidores</small></Card>
              <Card className="metric-card"><strong>{formatMoney(receivables)}</strong><small>Cuentas por cobrar</small></Card>
            </section>

            <section aria-label="Cajas registradoras">
              <div className="pos-section-heading">
                <h3>Cajas registradoras</h3>
                {canMoveCash ? <Link className="button button-secondary button-small" to="/app/tienda/caja"><Plus size={15} aria-hidden /> Nueva caja</Link> : null}
              </div>
              {cash.registers.length === 0 ? (
                <Card><p className="muted">Todavía no hay cajas.{canMoveCash ? ' Crea la primera desde Caja y fondos.' : ''}</p></Card>
              ) : (
                <div className="cash-register-grid">
                  {cash.registers.map((register) => {
                    const state = registerState(register);
                    const stale = register.cash_session_id && register.opened_at && svDayKey(register.opened_at) < svTodayKey();
                    return (
                      <Card key={register.cash_account_id} className="cash-register-card">
                        <div className="pos-section-heading">
                          <strong>{register.name}</strong>
                          {registerBadge(register)}
                        </div>
                        {register.description ? <p className="muted">{register.description}</p> : null}
                        <dl className="cash-register-meta">
                          {register.cash_session_id ? (
                            <>
                              <div><dt>Operador</dt><dd>{register.operator_name ?? 'Sin asignar'}</dd></div>
                              <div><dt>Turno abierto</dt><dd>{fmtDateTime(register.opened_at)}</dd></div>
                              <div><dt>Efectivo esperado</dt><dd>{formatMoney(register.expected_amount ?? register.current_balance)}</dd></div>
                            </>
                          ) : (
                            <div><dt>Último cierre</dt><dd>{register.last_closed_at ? `${fmtDateTime(register.last_closed_at)} · diferencia ${formatMoney(register.last_difference_amount)}` : 'Sin cierres'}</dd></div>
                          )}
                        </dl>
                        {stale ? (
                          <p className="cash-stale-warning">
                            Esta caja tiene un turno abierto desde el {new Date(register.opened_at!).toLocaleDateString('es-SV', { day: 'numeric', month: 'long' })}.
                          </p>
                        ) : null}
                        <div className="cash-register-actions">
                          {state === 'closed' ? <Link className="button button-primary button-small" to="/app/tienda/caja">Abrir caja</Link> : null}
                          {state === 'mine' ? (
                            <>
                              <Link className="button button-primary button-small" to="/app/tienda/venta">Continuar vendiendo</Link>
                              <Link className="button button-secondary button-small" to="/app/tienda/caja">Cerrar caja</Link>
                            </>
                          ) : null}
                          {state === 'released' ? <Link className="button button-secondary button-small" to="/app/tienda/caja">Tomar control</Link> : null}
                          {state !== 'closed' ? <Link className="button button-ghost button-small" to="/app/tienda/caja">Administrar</Link> : null}
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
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
                  <Link to="/app/tienda/venta"><ShoppingCart size={17} aria-hidden /> Nueva venta</Link>
                  <Link to="/app/tienda/catalogo"><Package size={17} aria-hidden /> Inventario</Link>
                  <Link to="/app/tienda/existencias"><PackagePlus size={17} aria-hidden /> Agregar existencias</Link>
                  <Link to="/app/tienda/caja"><Wallet size={17} aria-hidden /> Caja y fondos</Link>
                  <Link to="/app/tienda/fiado"><ClipboardList size={17} aria-hidden /> Cobrar fiado</Link>
                  <Link to="/app/tienda/agenda"><ClipboardList size={17} aria-hidden /> Pendientes</Link>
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
