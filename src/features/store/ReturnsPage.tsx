import { FormEvent, useCallback, useEffect, useState } from 'react';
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
  const [saleNumber, setSaleNumber] = useState('');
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

  const findSale = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const detail = await fetchSaleByNumber(workspace.id, Number(saleNumber));
      setSale(detail);
      setQuantities({});
    } catch (err) {
      setSale(null);
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!sale) return;
    const items = Object.entries(quantities)
      .map(([sale_item_id, quantity]) => ({ sale_item_id, quantity: Number(quantity || 0) }))
      .filter((item) => item.quantity > 0);
    setError(null);
    try {
      await processSaleReturn({
        workspace_id: workspace.id,
        sale_id: sale.id,
        cash_session_id: sessionId || null,
        reason,
        items,
        idempotency_key: newIdempotencyKey(),
      });
      setNotice('Devolución registrada.');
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
            <h3>Venta #{sale.sale_number}</h3>
            <p className="muted">Total {formatMoney(sale.total_amount)} · {new Date(sale.completed_at).toLocaleString('es-SV')}</p>
            <form onSubmit={submit}>
              <div className="table-wrap"><table>
                <thead><tr><th>Producto</th><th>Vendido</th><th>Devuelto</th><th>Disponible</th><th>Cantidad a devolver</th></tr></thead>
                <tbody>
                  {sale.items.map((item) => {
                    const available = item.quantity - item.returned_quantity;
                    return <tr key={item.id}><td>{item.product_name} · {item.presentation_name}</td><td>{formatQuantity(item.quantity)}</td><td>{formatQuantity(item.returned_quantity)}</td><td>{formatQuantity(available)}</td><td><input type="number" min="0" max={available} step="0.001" value={quantities[item.id] ?? ''} onChange={(event) => setQuantities((current) => ({ ...current, [item.id]: event.target.value }))} /></td></tr>;
                  })}
                </tbody>
              </table></div>
              <div className="form-grid">
                <Field label="Caja para reembolso" htmlFor="refund-session"><select id="refund-session" value={sessionId} onChange={(event) => setSessionId(event.target.value)}>{sessions.map((session) => <option key={session.id} value={session.id}>{session.cash_account?.name ?? 'Caja'}</option>)}</select></Field>
                <Field label="Motivo" htmlFor="return-reason"><input id="return-reason" value={reason} onChange={(event) => setReason(event.target.value)} required /></Field>
              </div>
              <Button type="submit">Registrar devolución</Button>
            </form>
          </Card>
        ) : null}
      </div>
    </StoreShell>
  );
}
