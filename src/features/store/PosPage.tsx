import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import {
  formatMoney,
  formatQuantity,
  getPrimaryPresentation,
  newIdempotencyKey,
} from '../../lib/inventory';
import {
  addCartLine,
  buildSalePayload,
  cartTotal,
  PAYMENT_METHOD_LABELS,
  paymentSummary,
  scannerStorageKey,
  setCartLinePrice,
  setCartQuantity,
  validateCart,
  type PosCartLine,
} from '../../lib/pos';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  completeSale,
  createProductRequest,
  fetchCashAccounts,
  fetchCashSessions,
  fetchCommercialOperation,
  fetchCustomers,
  fetchPosTiles,
  fetchSaleDetail,
  openCashSession,
} from '../../services/commercialService';
import {
  fetchCatalog,
  findProductByBarcode,
  readableError,
} from '../../services/inventoryService';
import type {
  CashAccount,
  CashSessionWithAccount,
  CompleteSaleResult,
  Customer,
  ProductPosTile,
  SaleDetail,
  SalePaymentInput,
  SalePaymentMethod,
} from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { PosProductIcon } from './PosProductIcon';
import { SaleTicket } from './SaleTicket';
import { StoreShell } from './StoreShell';
import { useStoreScanner } from './ScannerContext';
import { VoiceSearchButton } from './VoiceSearchButton';

interface PaymentRow {
  method: SalePaymentMethod;
  amount: string;
  cash_account_id: string;
}

function loadCart(workspaceId: string): PosCartLine[] {
  try {
    const raw = window.localStorage.getItem(scannerStorageKey(workspaceId));
    return raw ? JSON.parse(raw) as PosCartLine[] : [];
  } catch {
    return [];
  }
}

function saleablePresentation(product: ProductPosTile['product'], presentationId?: string | null) {
  if (!product) return undefined;
  return product.presentations.find((item) => item.id === presentationId && item.status === 'active' && item.is_for_sale)
    ?? product.presentations.find((item) => item.is_primary && item.status === 'active' && item.is_for_sale)
    ?? product.presentations.find((item) => item.status === 'active' && item.is_for_sale);
}

export function PosPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const scanner = useStoreScanner();
  const [accounts, setAccounts] = useState<CashAccount[]>([]);
  const [sessions, setSessions] = useState<CashSessionWithAccount[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [tiles, setTiles] = useState<ProductPosTile[]>([]);
  const [tilePage, setTilePage] = useState(0);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [cart, setCart] = useState<PosCartLine[]>(() => loadCart(workspace.id));
  const [search, setSearch] = useState('');
  const [barcode, setBarcode] = useState('');
  const [results, setResults] = useState<ProductPosTile['product'][]>([]);
  const [paymentRows, setPaymentRows] = useState<PaymentRow[]>([{ method: 'cash', amount: '', cash_account_id: '' }]);
  const [customerId, setCustomerId] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [unknownCode, setUnknownCode] = useState<string | null>(null);
  const [lastSale, setLastSale] = useState<SaleDetail | null>(null);
  const [pendingSale, setPendingSale] = useState<{ key: string; fingerprint: string } | null>(null);
  const [openAccountId, setOpenAccountId] = useState('');
  const [openingAmount, setOpeningAmount] = useState('0');
  const searchInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [accountRows, sessionRows, tileRows, customerRows] = await Promise.all([
        fetchCashAccounts(workspace.id),
        fetchCashSessions(workspace.id, true),
        fetchPosTiles(workspace.id),
        fetchCustomers(workspace.id),
      ]);
      setAccounts(accountRows);
      setSessions(sessionRows);
      setTiles(tileRows);
      setCustomers(customerRows);
      setSessionId((current) => current || sessionRows[0]?.id || '');
      setOpenAccountId((current) => current || accountRows.find((account) => account.account_type === 'sales_drawer')?.id || accountRows[0]?.id || '');
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    window.localStorage.setItem(scannerStorageKey(workspace.id), JSON.stringify(cart));
  }, [cart, workspace.id]);

  const addProduct = useCallback((product: NonNullable<ProductPosTile['product']>, presentationId?: string | null) => {
    const presentation = saleablePresentation(product, presentationId);
    setError(null);
    setNotice(null);
    if (!presentation) {
      setError(`${product.name} no tiene una presentación habilitada para venta.`);
      return;
    }
    setCart((current) => addCartLine(current, product, presentation));
  }, []);

  const processCode = useCallback(async (rawCode: string, allowWithoutSession = false): Promise<boolean> => {
    const code = rawCode.trim();
    if (!code) return false;
    if (sessions.length === 0 && !allowWithoutSession) {
      setBarcode(code);
      setUnknownCode(null);
      setError(null);
      setNotice('Abre una caja antes de agregar productos; el código quedó conservado.');
      return true;
    }
    setError(null);
    setNotice(null);
    try {
      const result = await findProductByBarcode(workspace.id, code, false);
      if (!result) {
        setUnknownCode(code);
        setNotice(`No existe un producto registrado con el código ${code}.`);
        return false;
      }
      addProduct(result.product, result.presentation?.id ?? null);
      setBarcode('');
      setUnknownCode(null);
      return true;
    } catch (err) {
      setError(readableError(err));
      return false;
    }
  }, [addProduct, sessions.length, workspace.id]);

  useEffect(() => {
    if (!scanner.pendingCode) return;
    const code = scanner.pendingCode;
    scanner.consumePendingScan();
    void processCode(code);
  }, [scanner, processCode]);

  const searchProducts = async (term = search) => {
    setSearching(true);
    setError(null);
    try {
      const result = await fetchCatalog(workspace.id, {
        search: term,
        status: 'active',
        pageSize: 18,
        includeCosts: false,
      });
      setResults(result.products);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSearching(false);
    }
  };

  const addUnknownRequest = async () => {
    if (!unknownCode) return;
    try {
      await createProductRequest({ workspace_id: workspace.id, barcode: unknownCode });
      setNotice(`El código ${unknownCode} quedó en la lista de solicitudes.`);
      setUnknownCode(null);
    } catch (err) {
      setError(readableError(err));
    }
  };

  const openSession = async (event: FormEvent) => {
    event.preventDefault();
    if (!openAccountId) {
      setError('Primero crea una cuenta de caja desde Caja y fondos.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await openCashSession({
        workspace_id: workspace.id,
        cash_account_id: openAccountId,
        opening_amount: Number(openingAmount || 0),
        idempotency_key: newIdempotencyKey(),
      });
      setSessionId(result.cash_session_id);
      setNotice('Caja abierta correctamente.');
      await load();
      if (barcode.trim()) await processCode(barcode, true);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const total = cartTotal(cart);
  const payments = useMemo<SalePaymentInput[]>(() => paymentRows
    .filter((row) => Number(row.amount || 0) > 0)
    .map((row) => ({
      method: row.method,
      amount: Number(row.amount),
      cash_account_id: row.cash_account_id || null,
    })), [paymentRows]);
  const summary = paymentSummary(total, payments);
  const pages = [...new Set(tiles.map((tile) => tile.page_number))].sort((a, b) => a - b);
  const currentPage = pages[Math.min(tilePage, Math.max(0, pages.length - 1))] ?? 1;
  const visibleTiles = tiles.filter((tile) => tile.page_number === currentPage);
  const activeSession = sessions.find((session) => session.id === sessionId) ?? sessions[0];

  const finishSale = async (result: CompleteSaleResult) => {
    const detail = await fetchSaleDetail(workspace.id, result.sale_id);
    setLastSale(detail);
    setCart([]);
    setSearch('');
    setBarcode('');
    setPaymentRows([{ method: 'cash', amount: '', cash_account_id: '' }]);
    setCustomerId('');
    setNotes('');
    setPendingSale(null);
    setNotice(`Venta #${result.sale_number} registrada. Cambio: ${formatMoney(result.change_amount)}.`);
    window.requestAnimationFrame(() => searchInputRef.current?.focus());
  };

  const submitSale = async (retry = false) => {
    if (!activeSession) {
      setError('Abre una caja antes de confirmar la venta.');
      return;
    }
    const validation = validateCart(cart);
    if (validation) {
      setError(validation);
      return;
    }
    if (summary.balance > 0 && !customerId) {
      setError('Selecciona un cliente para dejar un saldo pendiente.');
      return;
    }

    const key = retry && pendingSale ? pendingSale.key : newIdempotencyKey();
    const payload = buildSalePayload(
      workspace.id,
      activeSession.id,
      cart,
      payments,
      customerId || null,
      notes,
      key,
    );
    const fingerprint = JSON.stringify({ ...payload, idempotency_key: undefined });
    if (!retry || pendingSale?.fingerprint !== fingerprint) {
      setPendingSale({ key, fingerprint });
    }

    setSubmitting(true);
    setError(null);
    try {
      const result = await completeSale(payload);
      await finishSale(result);
    } catch (err) {
      try {
        const operation = await fetchCommercialOperation(workspace.id, key);
        if (operation.status === 'completed' && operation.response) {
          await finishSale(operation.response);
          return;
        }
        if (operation.status === 'processing') {
          setError('La venta sigue en proceso. Espera un momento y usa “Comprobar venta” antes de reintentar.');
        } else {
          setError(readableError(err));
        }
      } catch {
        setError(readableError(err));
      }
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    const restoreFocus = () => searchInputRef.current?.focus();
    window.addEventListener('afterprint', restoreFocus);
    return () => window.removeEventListener('afterprint', restoreFocus);
  }, []);

  const printLastSale = () => {
    if (!lastSale) return;
    window.print();
    window.setTimeout(() => searchInputRef.current?.focus(), 0);
  };

  const updatePayment = (index: number, patch: Partial<PaymentRow>) => {
    setPaymentRows((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row));
  };

  return (
    <StoreShell>
      <div className="pos-page" data-sale-workspace={workspace.id}>
        <header className="page-heading">
          <div>
            <p className="eyebrow">Punto de venta</p>
            <h2>Nueva venta</h2>
            <p className="muted">
              {activeSession
                ? `Caja: ${activeSession.cash_account?.name ?? 'Seleccionada'} · fondo ${formatMoney(activeSession.opening_amount)}`
                : 'Abre una caja antes de cobrar.'}
            </p>
          </div>
          <div className="button-row">
            <span className="badge">Escáner: {scanner.enabled ? 'activo' : 'inactivo'}</span>
            <Link className="button button-secondary" to="/app/tienda/ventas">Ventas</Link>
          </div>
        </header>

        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para registrar ventas.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {unknownCode ? (
          <Alert tone="info">
            Código desconocido: <strong>{unknownCode}</strong>. Puedes buscarlo manualmente o guardarlo como solicitud.
            <Button type="button" variant="secondary" onClick={() => void addUnknownRequest()}>Agregar a solicitudes</Button>
            {role !== 'store_cashier' ? <Link className="button button-secondary" to="/app/tienda/catalogo/nuevo">Registrar producto</Link> : null}
          </Alert>
        ) : null}

        {loading ? <Loading label="Cargando punto de venta…" /> : null}

        {!loading && accounts.length === 0 ? (
          <Card>
            <h3>Configura una caja</h3>
            <p className="muted">Primero crea una cuenta de caja de ventas.</p>
            <Link className="button button-primary" to="/app/tienda/caja">Ir a caja y fondos</Link>
          </Card>
        ) : null}

        {!loading && accounts.length > 0 && sessions.length === 0 ? (
          <Card>
            <h3>Abrir caja</h3>
            <form onSubmit={openSession} className="form-grid">
              <Field label="Cuenta" htmlFor="open-account">
                <select id="open-account" value={openAccountId} onChange={(event) => setOpenAccountId(event.target.value)} required>
                  {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
                </select>
              </Field>
              <Field label="Fondo inicial" htmlFor="opening-amount">
                <input id="opening-amount" type="number" min="0" step="0.01" value={openingAmount} onChange={(event) => setOpeningAmount(event.target.value)} required />
              </Field>
              <Button type="submit" loading={submitting}>Abrir caja</Button>
            </form>
          </Card>
        ) : null}

        {!loading && sessions.length > 0 ? (
          <div className="pos-grid">
            <section className="pos-products" aria-label="Productos para vender">
              <Card>
                <div className="search-row">
                  <input
                    ref={searchInputRef}
                    autoFocus
                    aria-label="Buscar producto para vender"
                    placeholder="Nombre, alias, marca o código"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter') return;
                      void processCode(search).then((added) => {
                        if (!added) void searchProducts();
                      });
                    }}
                  />
                  <VoiceSearchButton onResult={(text) => { setSearch(text); void searchProducts(text); }} />
                  <Button variant="secondary" loading={searching} onClick={() => void searchProducts()}>Buscar</Button>
                </div>
                <div className="search-row scanner-row">
                  <input
                    aria-label="Código de barras de venta"
                    placeholder="Escanea o escribe un código y presiona Enter"
                    value={barcode}
                    onChange={(event) => setBarcode(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Enter') void processCode(barcode); }}
                  />
                  <Button variant="secondary" onClick={() => void processCode(barcode)}>Agregar código</Button>
                </div>
              </Card>

              {results.length > 0 ? (
                <section>
                  <h3>Resultados</h3>
                  <div className="pos-card-grid">
                    {results.map((product) => {
                      if (!product) return null;
                      const presentation = getPrimaryPresentation(product);
                      return (
                        <button key={product.id} type="button" className="pos-product-card" disabled={!presentation?.is_for_sale} onClick={() => addProduct(product, presentation?.id)}>
                          <PosProductIcon icon={product.pos_icon_key} color={product.pos_color_key} shape={product.pos_shape} />
                          <strong>{product.name}</strong>
                          <span>{presentation?.name ?? 'Sin presentación'}</span>
                          <b>{formatMoney(presentation?.sale_price)}</b>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              <section>
                <div className="pos-section-heading">
                  <h3>Accesos rápidos</h3>
                  {pages.length > 1 ? (
                    <div className="button-row">
                      <Button variant="secondary" disabled={tilePage === 0} onClick={() => setTilePage((value) => value - 1)}>Anterior</Button>
                      <span>Página {tilePage + 1} de {pages.length}</span>
                      <Button variant="secondary" disabled={tilePage + 1 >= pages.length} onClick={() => setTilePage((value) => value + 1)}>Siguiente</Button>
                    </div>
                  ) : null}
                </div>
                {visibleTiles.length === 0 ? (
                  <Alert tone="info">No hay tarjetas configuradas. Usa la búsqueda o configura accesos rápidos.</Alert>
                ) : (
                  <div className="pos-card-grid">
                    {visibleTiles.map((tile) => {
                      const product = tile.product;
                      const presentation = tile.presentation ?? saleablePresentation(product);
                      return (
                        <button key={tile.id} type="button" className="pos-product-card" disabled={!product || !presentation?.is_for_sale} onClick={() => product && addProduct(product, presentation?.id)}>
                          <PosProductIcon
                            icon={tile.icon_key ?? product?.pos_icon_key}
                            color={tile.color_key ?? product?.pos_color_key}
                            shape={tile.shape ?? product?.pos_shape}
                          />
                          <strong>{product?.name ?? 'Producto'}</strong>
                          <span>{presentation?.name ?? 'Sin presentación'}</span>
                          <b>{formatMoney(presentation?.sale_price)}</b>
                          {product && product.item_type !== 'digital_service' ? <small>Stock: {formatQuantity(product.stock)}</small> : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            </section>

            <aside className="pos-ticket" aria-label="Ticket actual">
              <Card>
                <Field label="Caja de venta" htmlFor="pos-session">
                  <select id="pos-session" value={activeSession?.id ?? ''} onChange={(event) => setSessionId(event.target.value)}>
                    {sessions.map((session) => <option key={session.id} value={session.id}>{session.cash_account?.name ?? 'Caja'} · abierta {new Date(session.opened_at).toLocaleString('es-SV')}</option>)}
                  </select>
                </Field>
                <div className="pos-section-heading">
                  <h3>Ticket</h3>
                  <Button variant="ghost" disabled={cart.length === 0} onClick={() => setCart([])}>Vaciar</Button>
                </div>
                {cart.length === 0 ? <p className="muted">Escanea o selecciona productos para comenzar.</p> : null}
                <div className="cart-lines">
                  {cart.map((line) => (
                    <article key={line.key} className="cart-line">
                      <div>
                        <strong>{line.product_name}</strong>
                        <span>{line.presentation_name}</span>
                      </div>
                      <div className="cart-line-controls">
                        <input aria-label={`Cantidad de ${line.product_name}`} type="number" min="0" step={line.allows_fractional ? '0.001' : '1'} value={line.quantity} onChange={(event) => setCart((current) => setCartQuantity(current, line.key, Number(event.target.value)))} />
                        <input aria-label={`Precio de ${line.product_name}`} type="number" min="0" step="0.01" value={line.unit_price} onChange={(event) => setCart((current) => setCartLinePrice(current, line.key, Number(event.target.value)))} disabled={role === 'store_cashier'} />
                        <strong>{formatMoney(line.quantity * line.unit_price)}</strong>
                      </div>
                    </article>
                  ))}
                </div>

                <section className="payment-panel">
                  <h3>Cobro</h3>
                  {paymentRows.map((payment, index) => (
                    <div key={index} className="payment-row">
                      <select aria-label="Método de pago" value={payment.method} onChange={(event) => updatePayment(index, { method: event.target.value as SalePaymentMethod })}>
                        {Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                      <input aria-label="Monto recibido" type="number" min="0" step="0.01" value={payment.amount} onChange={(event) => updatePayment(index, { amount: event.target.value })} />
                      {payment.method !== 'cash' ? (
                        <select aria-label="Cuenta destino del pago" value={payment.cash_account_id} onChange={(event) => updatePayment(index, { cash_account_id: event.target.value })}>
                          <option value="">Sin cuenta interna</option>
                          {accounts.filter((account) => account.status === 'active').map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
                        </select>
                      ) : null}
                      <Button variant="ghost" disabled={paymentRows.length === 1} onClick={() => setPaymentRows((current) => current.filter((_, rowIndex) => rowIndex !== index))}>Quitar</Button>
                    </div>
                  ))}
                  <Button variant="secondary" onClick={() => setPaymentRows((current) => [...current, { method: 'cash', amount: '', cash_account_id: '' }])}>Agregar método</Button>

                  <Field label="Cliente para saldo pendiente" htmlFor="sale-customer">
                    <select id="sale-customer" value={customerId} onChange={(event) => setCustomerId(event.target.value)}>
                      <option value="">Sin cliente / venta pagada</option>
                      {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Observaciones" htmlFor="sale-notes">
                    <textarea id="sale-notes" value={notes} onChange={(event) => setNotes(event.target.value)} />
                  </Field>
                </section>

                <dl className="ticket-totals">
                  <div><dt>Total</dt><dd>{formatMoney(total)}</dd></div>
                  <div><dt>Recibido</dt><dd>{formatMoney(summary.received)}</dd></div>
                  <div><dt>Cambio</dt><dd>{formatMoney(summary.change)}</dd></div>
                  <div><dt>Pendiente</dt><dd>{formatMoney(summary.balance)}</dd></div>
                </dl>

                <div className="button-row">
                  <Button loading={submitting} disabled={cart.length === 0 || !activeSession} onClick={() => void submitSale(false)}>Confirmar venta</Button>
                  {pendingSale ? <Button variant="secondary" disabled={submitting} onClick={() => void submitSale(true)}>Comprobar venta</Button> : null}
                </div>
              </Card>

              {lastSale ? (
                <Card>
                  <div className="pos-section-heading">
                    <h3>Última venta</h3>
                    <Button variant="secondary" onClick={printLastSale}>Imprimir</Button>
                  </div>
                  <SaleTicket sale={lastSale} />
                </Card>
              ) : null}
            </aside>
          </div>
        ) : null}
      </div>
      {lastSale ? <div className="print-area"><SaleTicket sale={lastSale} /></div> : null}
    </StoreShell>
  );
}
