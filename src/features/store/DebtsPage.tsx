import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney, newIdempotencyKey } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  collectCustomerDebt,
  fetchCashSessions,
  fetchCustomers,
  fetchDebts,
} from '../../services/commercialService';
import { readableError } from '../../services/inventoryService';
import type { CashSessionWithAccount, Customer, CustomerDebt } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

export function DebtsPage() {
  const { workspace } = useWorkspaceOutletContext();
  const [debts, setDebts] = useState<CustomerDebt[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sessions, setSessions] = useState<CashSessionWithAccount[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [debtId, setDebtId] = useState('');
  const [amount, setAmount] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [debtRows, customerRows, sessionRows] = await Promise.all([
        fetchDebts(workspace.id, true),
        fetchCustomers(workspace.id),
        fetchCashSessions(workspace.id, true),
      ]);
      setDebts(debtRows);
      setCustomers(customerRows);
      setSessions(sessionRows);
      setSessionId((current) => current || sessionRows[0]?.id || '');
      setDebtId((current) => current || debtRows[0]?.id || '');
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const customerById = new Map(customers.map((customer) => [customer.id, customer]));
  const selectedDebt = debts.find((debt) => debt.id === debtId);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await collectCustomerDebt({
        workspace_id: workspace.id,
        debt_id: debtId,
        cash_session_id: sessionId,
        amount: Number(amount || 0),
        idempotency_key: newIdempotencyKey(),
      });
      setNotice('Cobro registrado.');
      setAmount('');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  return (
    <StoreShell>
      <div className="store-page" data-scanner-dirty={Boolean(amount)}>
        <header className="page-heading">
          <div>
            <p className="eyebrow">Ventas</p>
            <h2>Cobrar fiado</h2>
            <p className="muted">Los cobros ingresan a una sesión de caja abierta.</p>
          </div>
        </header>
        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para cobrar cuentas.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {loading ? <Loading label="Cargando cuentas…" /> : null}

        {!loading ? (
          <div className="settings-grid">
            <Card>
              <h3>Registrar cobro</h3>
              <form onSubmit={submit}>
                <Field label="Cuenta pendiente" htmlFor="debt"><select id="debt" value={debtId} onChange={(event) => setDebtId(event.target.value)} required>{debts.map((debt) => <option key={debt.id} value={debt.id}>{customerById.get(debt.customer_id)?.name ?? 'Cliente'} · {formatMoney(debt.remaining_amount)}</option>)}</select></Field>
                <Field label="Caja receptora" htmlFor="cash-session"><select id="cash-session" value={sessionId} onChange={(event) => setSessionId(event.target.value)} required>{sessions.map((session) => <option key={session.id} value={session.id}>{session.cash_account?.name ?? 'Caja'}</option>)}</select></Field>
                <Field label="Monto" htmlFor="debt-amount"><input id="debt-amount" type="number" min="0.01" max={selectedDebt?.remaining_amount} step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
                <Button type="submit" disabled={!selectedDebt || sessions.length === 0}>Cobrar</Button>
              </form>
            </Card>
            <Card>
              <h3>Cuentas pendientes</h3>
              <ul className="entity-list">
                {debts.map((debt) => <li key={debt.id}><div><strong>{customerById.get(debt.customer_id)?.name ?? 'Cliente'}</strong><span>Venta relacionada: {debt.sale_id.slice(0, 8)}</span></div><span className="badge">{formatMoney(debt.remaining_amount)}</span></li>)}
                {debts.length === 0 ? <li><div><strong>Sin cuentas pendientes</strong></div></li> : null}
              </ul>
            </Card>
          </div>
        ) : null}
      </div>
    </StoreShell>
  );
}
