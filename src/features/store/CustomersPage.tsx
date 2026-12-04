import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchCustomers, fetchDebts, saveCustomer } from '../../services/commercialService';
import { readableError } from '../../services/inventoryService';
import type { Customer, CustomerDebt } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

export function CustomersPage() {
  const { workspace } = useWorkspaceOutletContext();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [debts, setDebts] = useState<CustomerDebt[]>([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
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
      const [customerRows, debtRows] = await Promise.all([
        fetchCustomers(workspace.id),
        fetchDebts(workspace.id, true),
      ]);
      setCustomers(customerRows);
      setDebts(debtRows);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await saveCustomer({ workspace_id: workspace.id, name, phone, notes });
      setName('');
      setPhone('');
      setNotes('');
      setNotice('Cliente registrado.');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const debtByCustomer = debts.reduce<Record<string, number>>((result, debt) => {
    result[debt.customer_id] = (result[debt.customer_id] ?? 0) + debt.remaining_amount;
    return result;
  }, {});

  return (
    <StoreShell>
      <div className="store-page" data-scanner-dirty={Boolean(name || phone || notes)}>
        <header className="page-heading">
          <div>
            <p className="eyebrow">Clientes</p>
            <h2>Clientes y fiado</h2>
            <p className="muted">Registra solo los datos necesarios para identificar cuentas pendientes.</p>
          </div>
        </header>
        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para administrar clientes.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {loading ? <Loading label="Cargando clientes…" /> : null}

        {!loading ? (
          <div className="settings-grid">
            <Card>
              <h3>Nuevo cliente</h3>
              <form onSubmit={submit}>
                <Field label="Nombre" htmlFor="customer-name"><input id="customer-name" value={name} onChange={(event) => setName(event.target.value)} required /></Field>
                <Field label="Teléfono" htmlFor="customer-phone"><input id="customer-phone" value={phone} onChange={(event) => setPhone(event.target.value)} /></Field>
                <Field label="Notas" htmlFor="customer-notes"><textarea id="customer-notes" value={notes} onChange={(event) => setNotes(event.target.value)} /></Field>
                <Button type="submit">Registrar cliente</Button>
              </form>
            </Card>
            <Card>
              <h3>Clientes</h3>
              <ul className="entity-list">
                {customers.map((customer) => <li key={customer.id}><div><strong>{customer.name}</strong><span>{customer.phone ?? 'Sin teléfono'}</span></div><span className="badge">{formatMoney(debtByCustomer[customer.id] ?? 0)} pendiente</span></li>)}
                {customers.length === 0 ? <li><div><strong>Sin clientes</strong><span>Registra clientes cuando necesites ventas a crédito.</span></div></li> : null}
              </ul>
            </Card>
          </div>
        ) : null}
      </div>
    </StoreShell>
  );
}
