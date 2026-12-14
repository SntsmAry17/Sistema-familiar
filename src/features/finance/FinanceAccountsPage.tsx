import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import { deleteFinanceAccount, fetchFinanceAccounts, saveFinanceAccount } from '../../services/financeService';
import { readableError } from '../../services/inventoryService';
import type { FinanceAccount, FinanceAccountType } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { canWriteFinance } from './FinanceNav';

const TYPE_LABELS: Record<FinanceAccountType, string> = {
  cash: 'Efectivo',
  bank: 'Banco',
  savings: 'Ahorro',
  digital_wallet: 'Billetera digital',
  other: 'Otra',
};

export function FinanceAccountsPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const canWrite = canWriteFinance(role);
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [editingId, setEditingId] = useState('');
  const [name, setName] = useState('');
  const [accountType, setAccountType] = useState<FinanceAccountType>('cash');
  const [openingBalance, setOpeningBalance] = useState('');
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
      setAccounts(await fetchFinanceAccounts(workspace.id, true));
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const edit = (account: FinanceAccount) => {
    setEditingId(account.id);
    setName(account.name);
    setAccountType(account.account_type);
    setNotes(account.notes ?? '');
    setOpeningBalance('');
  };

  const reset = () => {
    setEditingId('');
    setName('');
    setAccountType('cash');
    setOpeningBalance('');
    setNotes('');
  };

  const removeAccount = async (account: FinanceAccount) => {
    setError(null);
    try {
      await deleteFinanceAccount(account.id);
      setNotice('Cuenta eliminada.');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const toggleStatus = async (account: FinanceAccount) => {
    setError(null);
    try {
      await saveFinanceAccount({
        workspace_id: workspace.id,
        id: account.id,
        name: account.name,
        status: account.status === 'active' ? 'inactive' : 'active',
      });
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await saveFinanceAccount({
        workspace_id: workspace.id,
        id: editingId || undefined,
        name,
        account_type: accountType,
        opening_balance: editingId ? undefined : Number(openingBalance || 0),
        notes,
      });
      setNotice(editingId ? 'Cuenta actualizada.' : 'Cuenta creada.');
      reset();
      await load();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="store-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Finanzas</p>
          <h2>Cuentas monetarias</h2>
          <p className="muted">Efectivo, cuentas bancarias y fondos de ahorro del espacio.</p>
        </div>
      </header>
      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para gestionar cuentas.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {loading ? <Loading label="Cargando cuentas…" /> : null}

      {!loading ? (
        <div className="settings-grid">
          {canWrite ? (
            <Card>
              <h3>{editingId ? 'Editar cuenta' : 'Nueva cuenta'}</h3>
              <form onSubmit={submit}>
                <Field label="Nombre" htmlFor="fa-name"><input id="fa-name" value={name} onChange={(event) => setName(event.target.value)} required /></Field>
                <Field label="Tipo" htmlFor="fa-type">
                  <select id="fa-type" value={accountType} onChange={(event) => setAccountType(event.target.value as FinanceAccountType)}>
                    {(Object.keys(TYPE_LABELS) as FinanceAccountType[]).map((type) => <option key={type} value={type}>{TYPE_LABELS[type]}</option>)}
                  </select>
                </Field>
                {!editingId ? (
                  <Field label="Saldo inicial" htmlFor="fa-opening"><input id="fa-opening" type="number" min="0" step="0.01" value={openingBalance} onChange={(event) => setOpeningBalance(event.target.value)} /></Field>
                ) : null}
                <Field label="Notas" htmlFor="fa-notes"><input id="fa-notes" value={notes} onChange={(event) => setNotes(event.target.value)} /></Field>
                <div className="button-row">
                  <Button type="submit" disabled={saving}>{saving ? 'Guardando…' : 'Guardar cuenta'}</Button>
                  {editingId ? <Button type="button" variant="secondary" onClick={reset}>Cancelar</Button> : null}
                </div>
              </form>
            </Card>
          ) : null}
          <Card>
            <h3>Cuentas</h3>
            <ul className="entity-list">
              {accounts.map((account) => (
                <li key={account.id}>
                  <div>
                    <strong>{account.name}</strong>
                    <span>{TYPE_LABELS[account.account_type]}{account.status === 'inactive' ? ' · inactiva' : ''}</span>
                  </div>
                  <span className="badge">{formatMoney(account.current_balance)}</span>
                  {canWrite ? (
                    <div className="button-row">
                      <Button type="button" variant="secondary" onClick={() => edit(account)}>Editar</Button>
                      <Button type="button" variant="secondary" onClick={() => void toggleStatus(account)}>{account.status === 'active' ? 'Desactivar' : 'Activar'}</Button>
                      <Button type="button" variant="secondary" onClick={() => void removeAccount(account)}>Eliminar</Button>
                    </div>
                  ) : null}
                </li>
              ))}
              {accounts.length === 0 ? <li><div><strong>Sin cuentas registradas</strong></div></li> : null}
            </ul>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
