import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, Field } from '../../components/ui';
import { formatMoney, formatQuantity, newIdempotencyKey } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  fetchCashSessions,
  fetchSaleByNumber,
  processSaleReturn,
} from '../../services/commercialService';
import { readableError } from '../../services/inventoryService';
import type { CashSessionWithAccount, SaleDetail } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

export function ReturnsPage() {
  const { workspace } = useWorkspaceOutletContext();
  const [searchParams] = useSearchParams();
  const [saleNumber, setSaleNumber] = useState(searchParams.get('venta') ?? '');
  const [sale, setSale] = useState<SaleDetail | null>(null);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [sessions, setSessions] = useState<CashSessionWithAccount[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    const rows = await fetchCashSessions(workspace.id, true);
    setSessions(rows);
    setSessionId((current) => current || rows[0]?.id || '');
  }, [workspace.id]);

  useEffect(() => { void loadSessions().catch((err) => setError(readableError(err))); }, [loadSessions]);

  const openSale = useCallback(async (number: string) => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const detail = await fetchSaleByNumber(workspace.id, Number(number));
      setSale(detail);
      setQuantities({});
    } catch (err) {
      setSale(null);
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => {
    const initialNumber = searchParams.get('venta');
    if (initialNumber && isSupabaseConfigured) void openSale(initialNumber);
  }, [openSale, searchParams]);

  const findSale = async (event: FormEvent) => {
    event.preventDefault();
    await openSale(saleNumber);
  };

  const selectedItems = Object.entries(quantities)
    .map(([sale_item_id, quantity]) => ({ sale_item_id, quantity: Number(quantity || 0) }))
    .filter((item) => item.quantity > 0);
  const returnAmount = sale ? sale.items.reduce((amount, item) => {
    const requested = Number(quantities[item.id] || 0);
    return requested > 0 ? amount + Math.round(((item.line_total / item.quantity) * requested) * 100) / 100 : amount;
  }, 0) : 0;
  const previousReturns = sale?.returns.reduce((amount, item) => amount + item.total_return_amount, 0) ?? 0;
  const estimatedDebtReduction = sale ? Math.min(returnAmount, sale.balance_due) : 0;
  const estimatedCashRefund = returnAmount - estimatedDebtReduction;
  const hasSelection = selectedItems.length > 0;

  const returnEntireTicket = () => {
    if (!sale) return;
    setQuantities(Object.fromEntries(
      sale.items
        .map((item) => [item.id, item.quantity - item.returned_quantity] as const)
        .filter(([, quantity]) => quantity > 0)
        .map(([id, quantity]) => [id, String(quantity)]),
    ));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!sale || !hasSelection) {
      setError('Selecciona al menos una cantidad disponible para devolver.');
      return;
    }
    setError(null);
    try {
      const result = await processSaleReturn({
        workspace_id: workspace.id,
        sale_id: sale.id,
        cash_session_id: sessionId || null,
        reason,
        items: selectedItems,
        idempotency_key: newIdempotencyKey(),
      });
      setNotice(`Devolución registrada: ${formatMoney(result.total_return_amount)}. Reembolso ${formatMoney(result.cash_refund_amount)} · ajuste de deuda ${formatMoney(result.credit_reduction_amount)}.`);
      setSale(await fetchSaleByNumber(workspace.id, sale.sale_number));
      setQuantities({});
      setReason('');
    } catch (err) {
      setError(readableError(err));
    }
  };

  return (
    <StoreShell>
      <div className="store-page" data-scanner-dirty={Boolean(reason || Object.values(quantities).some(Boolean))}>
        <header className="page-heading">
          <div>
            <p className="eyebrow">Ventas</p>
            <h2>Devoluciones</h2>
            <p className="muted">Restaura inventario y registra la salida de efectivo o reducción de fiado.</p>
          </div>
        </header>
        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para procesar devoluciones.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}

        <Card>
          <form onSubmit={findSale} className="search-row">
            <input aria-label="Número de venta" type="number" min="1" placeholder="Número de venta" value={saleNumber} onChange={(event) => setSaleNumber(event.target.value)} required />
            <Button type="submit" loading={loading}>Buscar venta</Button>
          </form>
        </Card>

        {sale ? (
          <Card>
            <div className="pos-section-heading">
              <div>
                <h3>Venta #{sale.sale_number}</h3>
                <p className="muted">Total original {formatMoney(sale.total_amount)} · {new Date(sale.completed_at).toLocaleString('es-SV')}</p>
              </div>
              <Button type="button" variant="secondary" onClick={returnEntireTicket}>Devolver todo el ticket</Button>
            </div>
            <form onSubmit={submit}>
              <div className="table-wrap"><table>
                <thead><tr><th>Producto</th><th>Precio histórico</th><th>Vendido</th><th>Devuelto</th><th>Disponible</th><th>Cantidad a devolver</th></tr></thead>
                <tbody>
                  {sale.items.map((item) => {
                    const available = item.quantity - item.returned_quantity;
                    return <tr key={item.id}><td>{item.product_name} · {item.presentation_name}</td><td>{formatMoney(item.line_total / item.quantity)}</td><td>{formatQuantity(item.quantity)}</td><td>{formatQuantity(item.returned_quantity)}</td><td>{formatQuantity(available)}</td><td><input aria-label={`Cantidad a devolver de ${item.product_name}`} type="number" min="0" max={available} step="0.001" value={quantities[item.id] ?? ''} disabled={available <= 0} onChange={(event) => setQuantities((current) => ({ ...current, [item.id]: event.target.value }))} /></td></tr>;
                  })}
                </tbody>
              </table></div>
              <dl className="ticket-totals return-summary">
                <div><dt>Total original</dt><dd>{formatMoney(sale.total_amount)}</dd></div>
                <div><dt>Devoluciones anteriores</dt><dd>{formatMoney(previousReturns)}</dd></div>
                <div><dt>Devolución actual</dt><dd>{formatMoney(returnAmount)}</dd></div>
                <div><dt>Nuevo total neto</dt><dd>{formatMoney(sale.total_amount - previousReturns - returnAmount)}</dd></div>
                <div><dt>Reembolso estimado</dt><dd>{formatMoney(estimatedCashRefund)}</dd></div>
                <div><dt>Ajuste de deuda estimado</dt><dd>{formatMoney(estimatedDebtReduction)}</dd></div>
              </dl>
              <div className="form-grid">
                <Field label="Caja para reembolso" htmlFor="refund-session"><select id="refund-session" value={sessionId} onChange={(event) => setSessionId(event.target.value)}>{sessions.map((session) => <option key={session.id} value={session.id}>{session.cash_account?.name ?? 'Caja'}</option>)}</select></Field>
                <Field label="Motivo" htmlFor="return-reason"><input id="return-reason" value={reason} onChange={(event) => setReason(event.target.value)} required /></Field>
              </div>
              <Button type="submit" disabled={!hasSelection}>Registrar devolución</Button>
            </form>
          </Card>
        ) : null}
      </div>
    </StoreShell>
  );
}
