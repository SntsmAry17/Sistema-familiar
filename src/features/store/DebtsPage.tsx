import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney, newIdempotencyKey } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  collectCustomerDebt,
  fetchCustomers,
  fetchDebts,
  saveCustomer,
} from '../../services/commercialService';
import { readableError } from '../../services/inventoryService';
import type { Customer, CustomerDebt } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';
import { useStoreCash } from './CashContext';

export function DebtsPage() {
  const { workspace } = useWorkspaceOutletContext();
  const cash = useStoreCash();
  const sessions = cash.ownSessions;
  const activeSession = cash.activeSession;
  const [debts, setDebts] = useState<CustomerDebt[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [debtId, setDebtId] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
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
      const [debtRows, customerRows] = await Promise.all([
        fetchDebts(workspace.id, true),
        fetchCustomers(workspace.id),
      ]);
      setDebts(debtRows);
      setCustomers(customerRows);
      setDebtId((current) => current || debtRows[0]?.id || '');
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const customerById = new Map(customers.map((customer) => [customer.id, customer]));
  const normalizedSearch = customerSearch.trim().toLowerCase();
  const filteredCustomers = customers.filter((customer) => !normalizedSearch || customer.name.toLowerCase().includes(normalizedSearch) || customer.phone?.includes(normalizedSearch));
  const filteredDebts = debts.filter((debt) => !customerId || debt.customer_id === customerId);
  const selectedDebt = debts.find((debt) => debt.id === debtId);

  const createCustomer = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await saveCustomer({ workspace_id: workspace.id, name: newCustomerName, phone: newCustomerPhone });
      setNotice('Cliente registrado.');
      setNewCustomerName('');
      setNewCustomerPhone('');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await collectCustomerDebt({
        workspace_id: workspace.id,
        debt_id: debtId,
        cash_session_id: activeSession?.id ?? '',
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
        {loading || cash.loading ? <Loading label="Cargando cuentas…" /> : null}

        {!loading && !cash.loading ? (
          <div className="settings-grid">
            <Card>
              <h3>Registrar cobro</h3>
              <form onSubmit={submit}>
                <Field label="Buscar cliente" htmlFor="debt-customer-search"><input id="debt-customer-search" value={customerSearch} onChange={(event) => setCustomerSearch(event.target.value)} placeholder="Nombre o teléfono" /></Field>
                <Field label="Cliente" htmlFor="debt-customer">
                  <select id="debt-customer" value={customerId} onChange={(event) => { const nextCustomer = event.target.value; setCustomerId(nextCustomer); const nextDebt = debts.find((debt) => debt.customer_id === nextCustomer); setDebtId(nextDebt?.id ?? ''); }}>
                    <option value="">Todos los clientes</option>
                    {filteredCustomers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
                  </select>
                </Field>
                <Field label="Cuenta pendiente" htmlFor="debt"><select id="debt" value={debtId} onChange={(event) => setDebtId(event.target.value)} required>{filteredDebts.map((debt) => <option key={debt.id} value={debt.id}>{customerById.get(debt.customer_id)?.name ?? 'Cliente'} · {formatMoney(debt.remaining_amount)}</option>)}</select></Field>
                <Field label="Caja receptora" htmlFor="cash-session"><select id="cash-session" value={activeSession?.id ?? ''} onChange={(event) => cash.selectSession(event.target.value)} required disabled={sessions.length === 0}>{sessions.map((session) => <option key={session.id} value={session.id}>{session.cash_account?.name ?? 'Caja'}</option>)}</select></Field>
                {sessions.length === 0 ? <Alert tone="info">Abre o toma control de un turno antes de cobrar.</Alert> : null}
                <Field label="Monto" htmlFor="debt-amount"><input id="debt-amount" type="number" min="0.01" max={selectedDebt?.remaining_amount} step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
                <Button type="submit" disabled={!selectedDebt || !activeSession}>Cobrar</Button>
              </form>
              <details className="filter-panel compact-form">
                <summary>Registrar cliente nuevo</summary>
                <form onSubmit={createCustomer}>
                  <Field label="Nombre" htmlFor="new-customer-name"><input id="new-customer-name" value={newCustomerName} onChange={(event) => setNewCustomerName(event.target.value)} required /></Field>
                  <Field label="Teléfono" htmlFor="new-customer-phone"><input id="new-customer-phone" value={newCustomerPhone} onChange={(event) => setNewCustomerPhone(event.target.value)} /></Field>
                  <Button type="submit" variant="secondary">Guardar cliente</Button>
                </form>
              </details>
            </Card>
            <Card>
              <h3>Cuentas pendientes</h3>
              <ul className="entity-list">
                {filteredDebts.map((debt) => <li key={debt.id}><div><strong>{customerById.get(debt.customer_id)?.name ?? 'Cliente'}</strong><span>Venta relacionada: {debt.sale_id.slice(0, 8)}</span></div><span className="badge">{formatMoney(debt.remaining_amount)}</span></li>)}
                {debts.length === 0 ? <li><div><strong>Sin cuentas pendientes</strong></div></li> : null}
              </ul>
            </Card>
          </div>
        ) : null}
      </div>
    </StoreShell>
  );
}
