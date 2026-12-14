import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney, newIdempotencyKey } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  fetchCashAccounts,
  fetchSupplierOrders,
  fetchSuppliers,
  markSupplierOrderOrdered,
  receiveSupplierOrder,
  saveSupplierOrder,
} from '../../services/commercialService';
import { fetchCatalog, readableError } from '../../services/inventoryService';
import type { CashAccount, CatalogProduct, Supplier, SupplierOrder } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

const STATUS_LABELS: Record<SupplierOrder['status'], string> = {
  pending: 'Pendiente',
  ordered: 'Ordenado',
  partially_received: 'Recibido parcial',
  received: 'Recibido',
  cancelled: 'Cancelado',
};

interface OrderLine {
  key: number;
  product_id: string;
  quantity: string;
  unit_cost: string;
}

let lineKey = 0;
const newLine = (): OrderLine => ({ key: ++lineKey, product_id: '', quantity: '', unit_cost: '' });

export function SupplierOrdersPage() {
  const { workspace } = useWorkspaceOutletContext();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [accounts, setAccounts] = useState<CashAccount[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [orders, setOrders] = useState<SupplierOrder[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [expectedDate, setExpectedDate] = useState('');
  const [lines, setLines] = useState<OrderLine[]>([newLine()]);
  const [notes, setNotes] = useState('');
  const [receivingId, setReceivingId] = useState('');
  const [receiveQty, setReceiveQty] = useState<Record<string, string>>({});
  const [paidAmount, setPaidAmount] = useState('');
  const [cashAccountId, setCashAccountId] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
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
    try {
      const [supplierRows, accountRows, orderRows] = await Promise.all([
        fetchSuppliers(workspace.id),
        fetchCashAccounts(workspace.id),
        fetchSupplierOrders(workspace.id),
      ]);
      setSuppliers(supplierRows);
      setAccounts(accountRows);
      setOrders(orderRows);
      setCashAccountId((current) => current || accountRows.find((account) => account.is_shared_cash)?.id || accountRows[0]?.id || '');

      const catalogProducts: CatalogProduct[] = [];
      let page = 0;
      for (;;) {
        const result = await fetchCatalog(workspace.id, { page, pageSize: 200, status: 'active' });
        catalogProducts.push(...result.products.filter((product) => product.item_type !== 'digital_service'));
        if (catalogProducts.length >= result.total || result.products.length < 200) break;
        page += 1;
      }
      setProducts(catalogProducts);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const supplierById = useMemo(() => new Map(suppliers.map((supplier) => [supplier.id, supplier])), [suppliers]);
  const productById = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);

  const payableAccounts = accounts.filter((account) => account.status === 'active' && (account.is_shared_cash || account.account_type !== 'sales_drawer'));
  const openOrders = orders.filter((order) => order.status === 'pending' || order.status === 'ordered' || order.status === 'partially_received');
  const closedOrders = orders.filter((order) => order.status === 'received' || order.status === 'cancelled');

  const updateLine = (key: number, patch: Partial<OrderLine>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await saveSupplierOrder({
        workspace_id: workspace.id,
        supplier_id: supplierId || undefined,
        expected_date: expectedDate || undefined,
        notes,
        items: lines
          .filter((line) => line.product_id)
          .map((line) => ({
            product_id: line.product_id,
            quantity: Number(line.quantity || 0),
            unit_cost: line.unit_cost === '' ? undefined : Number(line.unit_cost),
          })),
      });
      setNotice('Pedido registrado.');
      setLines([newLine()]);
      setSupplierId('');
      setExpectedDate('');
      setNotes('');
      await load();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSaving(false);
    }
  };

  const markOrdered = async (order: SupplierOrder) => {
    setError(null);
    try {
      await markSupplierOrderOrdered({ workspace_id: workspace.id, order_id: order.id });
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const cancel = async (order: SupplierOrder) => {
    setError(null);
    try {
      await saveSupplierOrder({ workspace_id: workspace.id, id: order.id, status: 'cancelled' });
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const receive = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const items = (receivingOrder?.items ?? [])
        .map((item) => ({
          order_item_id: item.id,
          quantity: Number(receiveQty[item.id] ?? item.quantity - item.received_quantity),
        }));
      if (!items.length || items.every((item) => item.quantity <= 0)) {
        setError('Indica al menos una cantidad a recibir.');
        setSaving(false);
        return;
      }
      const result = await receiveSupplierOrder({
        workspace_id: workspace.id,
        order_id: receivingId,
        items,
        paid_amount: Number(paidAmount || 0),
        cash_account_id: cashAccountId || undefined,
        invoice_ref: invoiceRef,
        idempotency_key: newIdempotencyKey(),
      });
      setNotice(result.status === 'received'
        ? `Pedido recibido: compra por ${formatMoney(Number(result.total_amount ?? 0))}.`
        : `Recepción parcial registrada: compra por ${formatMoney(Number(result.total_amount ?? 0))}.`);
      setReceivingId('');
      setReceiveQty({});
      setPaidAmount('');
      setInvoiceRef('');
      await load();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSaving(false);
    }
  };

  const orderEstimate = (order: SupplierOrder) =>
    (order.items ?? []).reduce((sum, item) => sum + item.quantity * (item.unit_cost ?? 0), 0);

  const receivingOrder = orders.find((order) => order.id === receivingId);

  return (
    <StoreShell>
      <div className="store-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Compras</p>
            <h2>Pedidos a proveedores</h2>
            <p className="muted">Al recibir un pedido se genera la compra: sube el stock, descuenta el pago y crea deuda por el saldo.</p>
          </div>
        </header>
        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para gestionar pedidos.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {loading ? <Loading label="Cargando pedidos…" /> : null}

        {!loading ? (
          <div className="settings-grid">
            <Card>
              <h3>Nuevo pedido</h3>
              <form onSubmit={submit}>
                <Field label="Proveedor" htmlFor="order-supplier">
                  <select id="order-supplier" value={supplierId} onChange={(event) => setSupplierId(event.target.value)}>
                    <option value="">Sin proveedor definido</option>
                    {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
                  </select>
                </Field>
                <Field label="Fecha esperada" htmlFor="order-date"><input id="order-date" type="date" value={expectedDate} onChange={(event) => setExpectedDate(event.target.value)} /></Field>
                {lines.map((line) => (
                  <div className="purchase-line" key={line.key}>
                    <Field label="Producto" htmlFor={`ol-product-${line.key}`}>
                      <select id={`ol-product-${line.key}`} value={line.product_id} onChange={(event) => updateLine(line.key, { product_id: event.target.value })} required>
                        <option value="">Selecciona…</option>
                        {products.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                      </select>
                    </Field>
                    <Field label="Cantidad" htmlFor={`ol-qty-${line.key}`}>
                      <input id={`ol-qty-${line.key}`} type="number" min="0.0001" step="any" value={line.quantity} onChange={(event) => updateLine(line.key, { quantity: event.target.value })} required />
                    </Field>
                    <Field label="Costo estimado" htmlFor={`ol-cost-${line.key}`}>
                      <input id={`ol-cost-${line.key}`} type="number" min="0" step="0.0001" value={line.unit_cost} onChange={(event) => updateLine(line.key, { unit_cost: event.target.value })} placeholder="Opcional" />
                    </Field>
                    <div className="purchase-line-footer">
                      {lines.length > 1 ? <Button type="button" variant="secondary" onClick={() => setLines((current) => current.filter((entry) => entry.key !== line.key))}>Quitar</Button> : null}
                    </div>
                  </div>
                ))}
                <Button type="button" variant="secondary" onClick={() => setLines((current) => [...current, newLine()])}>Agregar línea</Button>
                <Field label="Notas" htmlFor="order-notes"><textarea id="order-notes" value={notes} onChange={(event) => setNotes(event.target.value)} /></Field>
                <Button type="submit" disabled={saving || !lines.some((line) => line.product_id)}>{saving ? 'Guardando…' : 'Guardar pedido'}</Button>
              </form>
            </Card>
            <Card>
              <h3>Pedidos abiertos</h3>
              <ul className="entity-list">
                {openOrders.map((order) => (
                  <li key={order.id}>
                    <div>
                      <strong>{supplierById.get(order.supplier_id ?? '')?.name ?? 'Sin proveedor'}</strong>
                      <span>
                        {`${order.items?.length ?? 0} líneas · estimado ${formatMoney(orderEstimate(order))}`}
                        {order.expected_date ? ` · esperado ${order.expected_date}` : ''}
                      </span>
                    </div>
                    <span className="badge">{STATUS_LABELS[order.status]}</span>
                    <div className="button-row">
                      {order.status === 'pending' ? <Button type="button" variant="secondary" onClick={() => void markOrdered(order)}>Marcar ordenado</Button> : null}
                      <Button type="button" variant="secondary" onClick={() => { setReceivingId(order.id); setReceiveQty({}); }}>Recibir</Button>
                      <Button type="button" variant="secondary" onClick={() => void cancel(order)}>Cancelar</Button>
                    </div>
                  </li>
                ))}
                {openOrders.length === 0 ? <li><div><strong>Sin pedidos abiertos</strong></div></li> : null}
              </ul>
            </Card>
            {receivingOrder ? (
              <Card>
                <h3>Recibir pedido</h3>
                <p className="muted">{supplierById.get(receivingOrder.supplier_id ?? '')?.name ?? 'Sin proveedor'} · estimado {formatMoney(orderEstimate(receivingOrder))}</p>
                <form onSubmit={receive}>
                  {(receivingOrder.items ?? []).map((item) => (
                    <Field
                      key={item.id}
                      label={`${productById.get(item.product_id)?.name ?? 'Producto'} · pendiente ${item.quantity - item.received_quantity} de ${item.quantity}`}
                      htmlFor={`receive-qty-${item.id}`}
                    >
                      <input
                        id={`receive-qty-${item.id}`}
                        type="number"
                        min="0"
                        max={item.quantity - item.received_quantity}
                        step="any"
                        value={receiveQty[item.id] ?? String(item.quantity - item.received_quantity)}
                        onChange={(event) => setReceiveQty((current) => ({ ...current, [item.id]: event.target.value }))}
                      />
                    </Field>
                  ))}
                  <Field label="Importe pagado ahora" htmlFor="receive-paid"><input id="receive-paid" type="number" min="0" step="0.01" value={paidAmount} onChange={(event) => setPaidAmount(event.target.value)} required /></Field>
                  <Field label="Cuenta que paga" htmlFor="receive-account">
                    <select id="receive-account" value={cashAccountId} onChange={(event) => setCashAccountId(event.target.value)} required={Number(paidAmount || 0) > 0}>
                      <option value="">Sin desembolso</option>
                      {payableAccounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {formatMoney(account.current_balance)}</option>)}
                    </select>
                  </Field>
                  <Field label="Referencia de factura" htmlFor="receive-invoice"><input id="receive-invoice" value={invoiceRef} onChange={(event) => setInvoiceRef(event.target.value)} /></Field>
                  <div className="button-row">
                    <Button type="submit" disabled={saving}>{saving ? 'Recibiendo…' : 'Confirmar recepción'}</Button>
                    <Button type="button" variant="secondary" onClick={() => setReceivingId('')}>Cerrar</Button>
                  </div>
                </form>
              </Card>
            ) : null}
            <Card>
              <h3>Historial</h3>
              <ul className="entity-list">
                {closedOrders.map((order) => (
                  <li key={order.id}>
                    <div>
                      <strong>{supplierById.get(order.supplier_id ?? '')?.name ?? 'Sin proveedor'}</strong>
                      <span>{new Date(order.created_at).toLocaleDateString()}{order.purchase_id ? ` · compra ${order.purchase_id.slice(0, 8)}` : ''}</span>
                    </div>
                    <span className="badge">{STATUS_LABELS[order.status]}</span>
                  </li>
                ))}
                {closedOrders.length === 0 ? <li><div><strong>Sin historial de pedidos</strong></div></li> : null}
              </ul>
            </Card>
          </div>
        ) : null}
      </div>
    </StoreShell>
  );
}
