import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney, newIdempotencyKey } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  fetchCashAccounts,
  fetchProductSuppliers,
  fetchPurchaseReturns,
  fetchPurchases,
  fetchSupplierDebts,
  fetchSupplierPayments,
  fetchSuppliers,
  returnPurchase,
} from '../../services/commercialService';
import { readableError } from '../../services/inventoryService';
import type { CashAccount, ProductSupplier, Purchase, PurchaseReturn, Supplier, SupplierDebt, SupplierPayment } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

const DAY_INDEX: Record<string, number> = {
  domingo: 0, lunes: 1, martes: 2, 'miércoles': 3, miercoles: 3, jueves: 4, viernes: 5, 'sábado': 6, sabado: 6,
};

function nextVisit(visitDays: string | null): string | null {
  if (!visitDays) return null;
  const text = visitDays.toLowerCase();
  const days = Object.entries(DAY_INDEX)
    .filter(([name]) => text.includes(name))
    .map(([, index]) => index);
  if (!days.length) return null;
  const today = new Date();
  for (let offset = 0; offset < 8; offset += 1) {
    const candidate = new Date(today);
    candidate.setDate(today.getDate() + offset);
    if (days.includes(candidate.getDay())) {
      return candidate.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'short' });
    }
  }
  return null;
}

export function SupplierDetailPage() {
  const { supplierId = '' } = useParams();
  const { workspace, role } = useWorkspaceOutletContext();
  const canManage = role === 'store_admin' || role === 'store_manager';
  const [supplier, setSupplier] = useState<Supplier | null>(null);
  const [products, setProducts] = useState<ProductSupplier[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [debts, setDebts] = useState<SupplierDebt[]>([]);
  const [payments, setPayments] = useState<SupplierPayment[]>([]);
  const [returns, setReturns] = useState<PurchaseReturn[]>([]);
  const [accounts, setAccounts] = useState<CashAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [returnPurchaseId, setReturnPurchaseId] = useState('');
  const [returnQty, setReturnQty] = useState<Record<string, string>>({});
  const [refund, setRefund] = useState('');
  const [debtReduction, setDebtReduction] = useState('');
  const [cashAccountId, setCashAccountId] = useState('');
  const [returnReason, setReturnReason] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured || !supplierId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [supplierRows, productRows, purchaseRows, debtRows, returnRows, accountRows] = await Promise.all([
        fetchSuppliers(workspace.id, true),
        fetchProductSuppliers(workspace.id, supplierId),
        fetchPurchases(workspace.id, 100),
        fetchSupplierDebts(workspace.id),
        fetchPurchaseReturns(workspace.id, supplierId),
        fetchCashAccounts(workspace.id),
      ]);
      setSupplier(supplierRows.find((row) => row.id === supplierId) ?? null);
      setProducts(productRows);
      const mine = purchaseRows.filter((purchase) => purchase.supplier_id === supplierId);
      setPurchases(mine);
      const myDebts = debtRows.filter((debt) => debt.supplier_id === supplierId);
      setDebts(myDebts);
      setAccounts(accountRows);
      setCashAccountId((current) => current || accountRows.find((account) => account.is_shared_cash)?.id || accountRows[0]?.id || '');
      const paymentRows = myDebts.length ? await fetchSupplierPayments(workspace.id, myDebts.map((debt) => debt.id)) : [];
      setPayments(paymentRows);
      setReturns(returnRows);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id, supplierId]);

  useEffect(() => { void load(); }, [load]);

  const returnPurchaseData = useMemo(() => purchases.find((purchase) => purchase.id === returnPurchaseId) ?? null, [purchases, returnPurchaseId]);
  const returnTotal = useMemo(() => (returnPurchaseData?.items ?? []).reduce(
    (sum, item) => sum + (Number(returnQty[item.id] || 0)) * item.unit_cost, 0,
  ), [returnPurchaseData, returnQty]);
  const activeDebts = debts.filter((debt) => debt.status === 'active');
  const outstanding = activeDebts.reduce((sum, debt) => sum + (debt.original_amount - debt.paid_amount), 0);

  const submitReturn = async (event: FormEvent) => {
    event.preventDefault();
    if (!returnPurchaseData) return;
    setError(null);
    setSaving(true);
    try {
      const items = (returnPurchaseData.items ?? [])
        .map((item) => ({ purchase_item_id: item.id, quantity: Number(returnQty[item.id] || 0) }))
        .filter((item) => item.quantity > 0);
      if (!items.length) {
        setError('Indica al menos una cantidad a devolver.');
        return;
      }
      await returnPurchase({
        workspace_id: workspace.id,
        purchase_id: returnPurchaseData.id,
        items,
        refund_amount: Number(refund || 0),
        debt_reduction: Number(debtReduction || 0),
        cash_account_id: cashAccountId || undefined,
        reason: returnReason || 'Devolución a proveedor',
        idempotency_key: newIdempotencyKey(),
      });
      setNotice('Devolución registrada: inventario y deuda actualizados.');
      setReturnPurchaseId('');
      setReturnQty({});
      setRefund('');
      setDebtReduction('');
      setReturnReason('');
      await load();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <StoreShell>
      <div className="store-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow"><Link to="/app/tienda/proveedores">Proveedores</Link></p>
            <h2>{supplier?.name ?? 'Ficha del distribuidor'}</h2>
            <p className="muted">Datos, productos, compras, deudas y devoluciones.</p>
          </div>
        </header>
        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para ver la ficha.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {loading ? <Loading label="Cargando ficha…" /> : null}

        {!loading && !supplier ? <Alert tone="error">El distribuidor no existe.</Alert> : null}

        {!loading && supplier ? (
          <div className="settings-grid">
            <Card>
              <h3>Datos principales</h3>
              <ul className="entity-list">
                <li><div><strong>Contacto</strong><span>{supplier.contact_name ?? '—'}{supplier.phone ? ` · ${supplier.phone}` : ''}{supplier.email ? ` · ${supplier.email}` : ''}</span></div></li>
                <li><div><strong>Dirección</strong><span>{supplier.address ?? '—'}</span></div></li>
                <li><div><strong>Visitas</strong><span>{supplier.visit_days ?? '—'}{nextVisit(supplier.visit_days) ? ` · próxima: ${nextVisit(supplier.visit_days)}` : ''}</span></div></li>
                <li><div><strong>Pedido / entrega</strong><span>{[supplier.order_days && `Pedido: ${supplier.order_days}`, supplier.delivery_days && `Entrega: ${supplier.delivery_days}`].filter(Boolean).join(' · ') || '—'}</span></div></li>
                <li><div><strong>Condiciones</strong><span>{supplier.payment_terms ?? 'Contado'}</span></div><span className="badge">{supplier.status === 'active' ? 'Activo' : 'Inactivo'}</span></li>
                {supplier.notes ? <li><div><strong>Notas</strong><span>{supplier.notes}</span></div></li> : null}
              </ul>
              <div className="button-row">
                <Link to="/app/tienda/compras">Registrar compra</Link>
                <Link to="/app/tienda/pedidos">Crear pedido</Link>
                <Link to="/app/tienda/cuentas-por-pagar">Registrar pago</Link>
              </div>
            </Card>

            <Card>
              <h3>Productos suministrados</h3>
              <ul className="entity-list">
                {products.map((row) => (
                  <li key={row.id}>
                    <div>
                      <strong>{row.product_name ?? row.product_id.slice(0, 8)}</strong>
                      <span>
                        {row.last_unit_cost != null ? `último coste ${formatMoney(row.last_unit_cost)}` : 'sin coste registrado'}
                        {row.offered_price != null ? ` · ofrecido ${formatMoney(row.offered_price)}` : ''}
                        {row.last_purchased_at ? ` · ${new Date(row.last_purchased_at).toLocaleDateString()}` : ''}
                      </span>
                    </div>
                    {row.is_preferred ? <span className="badge">Preferido</span> : null}
                  </li>
                ))}
                {products.length === 0 ? <li><div><strong>Sin productos asociados</strong><span>Se vinculan al registrar compras.</span></div></li> : null}
              </ul>
            </Card>

            <Card>
              <h3>Compras</h3>
              <ul className="entity-list">
                {purchases.map((purchase) => (
                  <li key={purchase.id}>
                    <div>
                      <strong>{new Date(purchase.purchased_at).toLocaleDateString()} · {formatMoney(purchase.total_amount)}</strong>
                      <span>
                        pagado {formatMoney(purchase.paid_amount)}
                        {purchase.total_amount > purchase.paid_amount ? ` · pendiente ${formatMoney(purchase.total_amount - purchase.paid_amount)}` : ''}
                        {purchase.invoice_ref ? ` · ${purchase.invoice_ref}` : ''}
                      </span>
                    </div>
                    {canManage ? <Button type="button" variant="secondary" onClick={() => { setReturnPurchaseId(purchase.id); setReturnQty({}); }}>Devolver</Button> : null}
                  </li>
                ))}
                {purchases.length === 0 ? <li><div><strong>Sin compras registradas</strong></div></li> : null}
              </ul>
            </Card>

            {returnPurchaseData ? (
              <Card>
                <h3>Registrar devolución</h3>
                <p className="muted">Compra del {new Date(returnPurchaseData.purchased_at).toLocaleDateString()} por {formatMoney(returnPurchaseData.total_amount)}. La devolución descuenta inventario y repone dinero o reduce deuda.</p>
                <form onSubmit={submitReturn}>
                  {(returnPurchaseData.items ?? []).map((item) => (
                    <Field key={item.id} label={`${products.find((p) => p.product_id === item.product_id)?.product_name ?? item.product_id.slice(0, 8)} · comprado ${item.quantity} × ${formatMoney(item.unit_cost)}`} htmlFor={`ret-${item.id}`}>
                      <input id={`ret-${item.id}`} type="number" min="0" max={item.quantity} step="any" value={returnQty[item.id] ?? ''} onChange={(event) => setReturnQty((current) => ({ ...current, [item.id]: event.target.value }))} placeholder="0" />
                    </Field>
                  ))}
                  <Field label="Reembolso en efectivo" htmlFor="ret-refund"><input id="ret-refund" type="number" min="0" step="0.01" value={refund} onChange={(event) => setRefund(event.target.value)} /></Field>
                  {Number(refund || 0) > 0 ? (
                    <Field label="Cuenta que recibe" htmlFor="ret-account">
                      <select id="ret-account" value={cashAccountId} onChange={(event) => setCashAccountId(event.target.value)} required>
                        {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
                      </select>
                    </Field>
                  ) : null}
                  <Field label="Reducción de deuda" htmlFor="ret-debt"><input id="ret-debt" type="number" min="0" step="0.01" value={debtReduction} onChange={(event) => setDebtReduction(event.target.value)} /></Field>
                  <Field label="Motivo" htmlFor="ret-reason"><input id="ret-reason" value={returnReason} onChange={(event) => setReturnReason(event.target.value)} /></Field>
                  <p className="muted">Valor de la devolución: {formatMoney(returnTotal)}</p>
                  <div className="button-row">
                    <Button type="submit" disabled={saving}>{saving ? 'Registrando…' : 'Confirmar devolución'}</Button>
                    <Button type="button" variant="secondary" onClick={() => setReturnPurchaseId('')}>Cancelar</Button>
                  </div>
                </form>
              </Card>
            ) : null}

            <Card>
              <h3>Deudas y pagos</h3>
              <ul className="entity-list">
                {debts.map((debt) => (
                  <li key={debt.id}>
                    <div>
                      <strong>{formatMoney(debt.original_amount)} · pagado {formatMoney(debt.paid_amount)}</strong>
                      <span>{debt.due_date ? `vence ${debt.due_date}` : 'sin vencimiento'}{debt.notes ? ` · ${debt.notes}` : ''}</span>
                    </div>
                    <span className="badge">{debt.status === 'active' ? `Debe ${formatMoney(debt.original_amount - debt.paid_amount)}` : 'Saldada'}</span>
                  </li>
                ))}
                {debts.length === 0 ? <li><div><strong>Sin deudas</strong></div></li> : null}
              </ul>
              <p className="muted">Pendiente total: {formatMoney(outstanding)} · pagos registrados: {payments.length}</p>
            </Card>

            <Card>
              <h3>Devoluciones registradas</h3>
              <ul className="entity-list">
                {returns.map((ret) => (
                  <li key={ret.id}>
                    <div>
                      <strong>{new Date(ret.created_at).toLocaleDateString()}</strong>
                      <span>
                        {ret.items.length} líneas
                        {ret.refund_amount > 0 ? ` · reembolso ${formatMoney(ret.refund_amount)}` : ''}
                        {ret.debt_reduction > 0 ? ` · deuda reducida ${formatMoney(ret.debt_reduction)}` : ''}
                        {ret.reason ? ` · ${ret.reason}` : ''}
                      </span>
                    </div>
                  </li>
                ))}
                {returns.length === 0 ? <li><div><strong>Sin devoluciones</strong></div></li> : null}
              </ul>
            </Card>
          </div>
        ) : null}
      </div>
    </StoreShell>
  );
}
