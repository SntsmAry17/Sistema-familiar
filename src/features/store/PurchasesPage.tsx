import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney, newIdempotencyKey } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  fetchCashAccounts,
  fetchPurchaseList,
  fetchPurchases,
  fetchSuppliers,
  registerPurchase,
} from '../../services/commercialService';
import { fetchCatalog, readableError } from '../../services/inventoryService';
import type { CashAccount, CatalogProduct, Purchase, PurchaseList, Supplier } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

interface PurchaseLine {
  key: number;
  product_id: string;
  presentation_id: string;
  quantity: string;
  unit_cost: string;
}

let lineKey = 0;
const newLine = (): PurchaseLine => ({ key: ++lineKey, product_id: '', presentation_id: '', quantity: '', unit_cost: '' });

export function PurchasesPage() {
  const { workspace } = useWorkspaceOutletContext();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [accounts, setAccounts] = useState<CashAccount[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [purchaseList, setPurchaseList] = useState<PurchaseList | null>(null);
  const [supplierId, setSupplierId] = useState('');
  const [lines, setLines] = useState<PurchaseLine[]>([newLine()]);
  const [paidAmount, setPaidAmount] = useState('');
  const [cashAccountId, setCashAccountId] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [notes, setNotes] = useState('');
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
      const [supplierRows, accountRows, purchaseRows, listRows] = await Promise.all([
        fetchSuppliers(workspace.id),
        fetchCashAccounts(workspace.id),
        fetchPurchases(workspace.id),
        fetchPurchaseList(workspace.id).catch(() => null),
      ]);
      setSuppliers(supplierRows);
      setAccounts(accountRows);
      setPurchases(purchaseRows);
      setPurchaseList(listRows);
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

  const productById = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);
  const supplierById = useMemo(() => new Map(suppliers.map((supplier) => [supplier.id, supplier])), [suppliers]);
  const payableAccounts = accounts.filter((account) => account.status === 'active' && (account.is_shared_cash || account.account_type !== 'sales_drawer'));

  const lineTotal = (line: PurchaseLine): number => {
    const product = productById.get(line.product_id);
    const presentation = product?.presentations.find((entry) => entry.id === line.presentation_id);
    const qty = Number(line.quantity || 0);
    const cost = Number(line.unit_cost || 0);
    return qty * (presentation?.conversion_factor ?? 1) * cost;
  };
  const total = lines.reduce((sum, line) => sum + lineTotal(line), 0);
  const credit = Math.max(0, total - Number(paidAmount || 0));

  const updateLine = (key: number, patch: Partial<PurchaseLine>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const items = lines
        .filter((line) => line.product_id)
        .map((line) => ({
          product_id: line.product_id,
          presentation_id: line.presentation_id || undefined,
          quantity: Number(line.quantity || 0),
          unit_cost: Number(line.unit_cost || 0),
        }));
      const result = await registerPurchase({
        workspace_id: workspace.id,
        supplier_id: supplierId || undefined,
        items,
        paid_amount: Number(paidAmount || 0),
        cash_account_id: cashAccountId || undefined,
        invoice_ref: invoiceRef,
        notes,
        idempotency_key: newIdempotencyKey(),
      });
      setNotice(result.supplier_debt_id
        ? `Compra registrada por ${formatMoney(result.total_amount)}; quedó un saldo pendiente de ${formatMoney(result.total_amount - result.paid_amount)}.`
        : `Compra registrada y pagada por ${formatMoney(result.total_amount)}.`);
      setLines([newLine()]);
      setSupplierId('');
      setPaidAmount('');
      setInvoiceRef('');
      setNotes('');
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
            <p className="eyebrow">Compras</p>
            <h2>Compras y reposiciones</h2>
            <p className="muted">Cada compra sube el inventario, descuenta el efectivo pagado y genera deuda por el saldo.</p>
          </div>
        </header>
        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para registrar compras.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {loading ? <Loading label="Cargando compras…" /> : null}

        {!loading ? (
          <div className="settings-grid">
            <Card>
              <h3>Nueva compra</h3>
              <form onSubmit={submit}>
                <Field label="Proveedor" htmlFor="purchase-supplier">
                  <select id="purchase-supplier" value={supplierId} onChange={(event) => setSupplierId(event.target.value)}>
                    <option value="">Sin proveedor (compra menor)</option>
                    {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
                  </select>
                </Field>
                {lines.map((line) => {
                  const product = productById.get(line.product_id);
                  const purchasePresentations = product?.presentations.filter((presentation) => presentation.is_for_purchase && presentation.status === 'active') ?? [];
                  return (
                    <div className="purchase-line" key={line.key}>
                      <Field label="Producto" htmlFor={`pl-product-${line.key}`}>
                        <select
                          id={`pl-product-${line.key}`}
                          value={line.product_id}
                          onChange={(event) => updateLine(line.key, { product_id: event.target.value, presentation_id: '' })}
                          required
                        >
                          <option value="">Selecciona…</option>
                          {products.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                        </select>
                      </Field>
                      <Field label="Presentación" htmlFor={`pl-presentation-${line.key}`}>
                        <select
                          id={`pl-presentation-${line.key}`}
                          value={line.presentation_id}
                          onChange={(event) => updateLine(line.key, { presentation_id: event.target.value })}
                        >
                          <option value="">Unidad base</option>
                          {purchasePresentations.map((presentation) => <option key={presentation.id} value={presentation.id}>{presentation.name} ×{presentation.conversion_factor}</option>)}
                        </select>
                      </Field>
                      <Field label="Cantidad" htmlFor={`pl-qty-${line.key}`}>
                        <input id={`pl-qty-${line.key}`} type="number" min="0.0001" step="any" value={line.quantity} onChange={(event) => updateLine(line.key, { quantity: event.target.value })} required />
                      </Field>
                      <Field label="Costo unitario" htmlFor={`pl-cost-${line.key}`}>
                        <input id={`pl-cost-${line.key}`} type="number" min="0" step="0.0001" value={line.unit_cost} onChange={(event) => updateLine(line.key, { unit_cost: event.target.value })} required />
                      </Field>
                      <div className="purchase-line-footer">
                        <span className="muted">Subtotal: {formatMoney(lineTotal(line))}</span>
                        {lines.length > 1 ? <Button type="button" variant="secondary" onClick={() => setLines((current) => current.filter((entry) => entry.key !== line.key))}>Quitar</Button> : null}
                      </div>
                    </div>
                  );
                })}
                <Button type="button" variant="secondary" onClick={() => setLines((current) => [...current, newLine()])}>Agregar línea</Button>
                <p><strong>Total: {formatMoney(total)}</strong></p>
                <Field label="Importe pagado ahora" htmlFor="purchase-paid">
                  <input id="purchase-paid" type="number" min="0" max={total} step="0.01" value={paidAmount} onChange={(event) => setPaidAmount(event.target.value)} required />
                </Field>
                {credit > 0 ? <Alert tone="info">Se generará una deuda de {formatMoney(credit)} a cargo del proveedor seleccionado.</Alert> : null}
                <Field label="Cuenta que paga" htmlFor="purchase-account">
                  <select id="purchase-account" value={cashAccountId} onChange={(event) => setCashAccountId(event.target.value)} required={Number(paidAmount || 0) > 0}>
                    <option value="">Sin desembolso</option>
                    {payableAccounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {formatMoney(account.current_balance)}</option>)}
                  </select>
                </Field>
                <Field label="Referencia de factura" htmlFor="purchase-invoice"><input id="purchase-invoice" value={invoiceRef} onChange={(event) => setInvoiceRef(event.target.value)} /></Field>
                <Field label="Notas" htmlFor="purchase-notes"><textarea id="purchase-notes" value={notes} onChange={(event) => setNotes(event.target.value)} /></Field>
                <Button type="submit" disabled={saving || !lines.some((line) => line.product_id)}>{saving ? 'Registrando…' : 'Registrar compra'}</Button>
              </form>
            </Card>
            {purchaseList && (purchaseList.low_stock.length > 0 || purchaseList.requests.length > 0 || purchaseList.pending_orders.length > 0) ? (
              <Card>
                <h3>Lista por comprar</h3>
                <p className="muted">Sugerida por bajo stock, solicitudes de clientes y pedidos pendientes. Las cantidades son sugeridas, no confirmadas.</p>
                <ul className="entity-list">
                  {purchaseList.low_stock.map((item) => (
                    <li key={item.product_id}>
                      <div>
                        <strong>{item.name}</strong>
                        <span>
                          existencias {item.stock} · mínimo {item.min_stock} · sugerido {item.suggested}
                          {item.supplier ? ` · ${item.supplier.name}` : ''}
                        </span>
                      </div>
                      <Button type="button" variant="secondary" onClick={() => {
                        if (item.supplier) setSupplierId(item.supplier.id);
                        setLines((current) => {
                          const rest = current.filter((line) => line.product_id || line.quantity);
                          return [...rest, { key: ++lineKey, product_id: item.product_id, presentation_id: '', quantity: String(item.suggested), unit_cost: '' }];
                        });
                      }}>Agregar</Button>
                    </li>
                  ))}
                  {purchaseList.requests.map((request) => (
                    <li key={request.id}>
                      <div>
                        <strong>{request.product_name ?? request.barcode ?? 'Solicitud'}</strong>
                        <span>Solicitud de cliente{request.notes ? ` · ${request.notes}` : ''}</span>
                      </div>
                      <span className="badge">Solicitado</span>
                    </li>
                  ))}
                  {purchaseList.pending_orders.map((order) => (
                    <li key={order.id}>
                      <div>
                        <strong>{order.supplier ?? 'Pedido sin proveedor'}</strong>
                        <span>{order.status === 'partially_received' ? 'recepción parcial pendiente' : 'pedido pendiente'}{order.expected_date ? ` · esperado ${order.expected_date}` : ''}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}
            <Card>
              <h3>Historial de compras</h3>
              <ul className="entity-list">
                {purchases.map((purchase) => {
                  const pending = purchase.total_amount - purchase.paid_amount;
                  return (
                    <li key={purchase.id}>
                      <div>
                        <strong>{supplierById.get(purchase.supplier_id ?? '')?.name ?? 'Compra sin proveedor'}</strong>
                        <span>
                          {new Date(purchase.purchased_at).toLocaleString()}
                          {purchase.invoice_ref ? ` · ${purchase.invoice_ref}` : ''}
                          {` · ${purchase.items?.length ?? 0} líneas`}
                        </span>
                      </div>
                      <div>
                        <span className="badge">{formatMoney(purchase.total_amount)}</span>
                        {pending > 0 ? <span className="badge badge-pending">Debe {formatMoney(pending)}</span> : null}
                      </div>
                    </li>
                  );
                })}
                {purchases.length === 0 ? <li><div><strong>Sin compras registradas</strong></div></li> : null}
              </ul>
            </Card>
          </div>
        ) : null}
      </div>
    </StoreShell>
  );
}
