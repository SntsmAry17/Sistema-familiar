import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney, newIdempotencyKey } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import { useAuth } from '../auth/AuthContext';
import { fetchCashAccounts } from '../../services/commercialService';
import {
  fetchFinanceAccounts,
  fetchFinanceCategories,
  fetchFinanceMovements,
  payFinanceExpenseFromStore,
  transferFinanceToFinance,
  transferFinanceToStore,
  transferStoreToFinance,
} from '../../services/financeService';
import { readableError } from '../../services/inventoryService';
import type { CashAccount, FinanceAccount, FinanceCategory, FinanceMovement } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { canWriteFinance } from './FinanceNav';

export function FinanceTransfersPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const { workspaces } = useAuth();
  const canWrite = canWriteFinance(role);
  const storeWorkspace = workspaces.find((entry) => entry.type === 'store' && entry.status === 'active');
  const otherFinanceWorkspace = workspaces.find((entry) => entry.id !== workspace.id && (entry.type === 'family' || entry.type === 'personal') && entry.status === 'active');

  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [storeAccounts, setStoreAccounts] = useState<CashAccount[]>([]);
  const [otherAccounts, setOtherAccounts] = useState<FinanceAccount[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<FinanceCategory[]>([]);
  const [movements, setMovements] = useState<FinanceMovement[]>([]);
  const [direction, setDirection] = useState<'in' | 'out' | 'space' | 'expense'>('in');
  const [financeAccountId, setFinanceAccountId] = useState('');
  const [targetAccountId, setTargetAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [cashAccountId, setCashAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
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
      const [accountRows, movementRows, categoryRows] = await Promise.all([
        fetchFinanceAccounts(workspace.id),
        fetchFinanceMovements(workspace.id),
        fetchFinanceCategories(workspace.id),
      ]);
      setAccounts(accountRows);
      setMovements(movementRows);
      setExpenseCategories(categoryRows.filter((category) => category.kind === 'expense'));
      setFinanceAccountId((current) => current || accountRows[0]?.id || '');
      if (otherFinanceWorkspace) {
        try {
          const targetRows = await fetchFinanceAccounts(otherFinanceWorkspace.id);
          setOtherAccounts(targetRows);
          setTargetAccountId((current) => current || targetRows[0]?.id || '');
        } catch {
          setOtherAccounts([]);
        }
      }
      if (storeWorkspace) {
        try {
          const cashRows = await fetchCashAccounts(storeWorkspace.id);
          const usable = cashRows.filter((account) => account.status === 'active' && (account.is_shared_cash || account.account_type !== 'sales_drawer'));
          setStoreAccounts(usable);
          setCashAccountId((current) => current || usable.find((account) => account.is_shared_cash)?.id || usable[0]?.id || '');
        } catch {
          setStoreAccounts([]);
        }
      }
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id, storeWorkspace, otherFinanceWorkspace]);

  useEffect(() => { void load(); }, [load]);

  const accountById = useMemo(() => new Map(accounts.map((account) => [account.id, account])), [accounts]);
  const linkedMovements = movements.filter((movement) => movement.source_cash_movement_id || movement.related_finance_movement_id);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!storeWorkspace && direction !== 'space') return;
    setError(null);
    setSaving(true);
    try {
      if (direction === 'in') {
        await transferStoreToFinance({
          store_workspace_id: storeWorkspace!.id,
          finance_workspace_id: workspace.id,
          cash_account_id: cashAccountId,
          finance_account_id: financeAccountId,
          amount: Number(amount || 0),
          reason,
          idempotency_key: newIdempotencyKey(),
        });
        setNotice('Aportación recibida desde la tienda.');
      } else if (direction === 'out') {
        await transferFinanceToStore({
          finance_workspace_id: workspace.id,
          store_workspace_id: storeWorkspace!.id,
          finance_account_id: financeAccountId,
          cash_account_id: cashAccountId,
          amount: Number(amount || 0),
          reason,
          idempotency_key: newIdempotencyKey(),
        });
        setNotice('Dinero devuelto a la tienda.');
      } else if (direction === 'space' && otherFinanceWorkspace) {
        await transferFinanceToFinance({
          source_workspace_id: workspace.id,
          target_workspace_id: otherFinanceWorkspace.id,
          source_account_id: financeAccountId,
          target_account_id: targetAccountId,
          amount: Number(amount || 0),
          reason,
          idempotency_key: newIdempotencyKey(),
        });
        setNotice(`Transferido a ${otherFinanceWorkspace.name}.`);
      } else {
        await payFinanceExpenseFromStore({
          store_workspace_id: storeWorkspace!.id,
          finance_workspace_id: workspace.id,
          cash_account_id: cashAccountId,
          category_id: categoryId || undefined,
          amount: Number(amount || 0),
          reason,
          idempotency_key: newIdempotencyKey(),
        });
        setNotice('Gasto registrado y pagado desde la tienda.');
      }
      setAmount('');
      setReason('');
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
          <h2>Transferencias con la tienda</h2>
          <p className="muted">Aportaciones desde el efectivo comercial y devoluciones de dinero hacia la tienda. El efectivo se actualiza aunque la jornada esté cerrada.</p>
        </div>
      </header>
      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para transferir fondos.</Alert> : null}
      {!storeWorkspace ? <Alert tone="info">No tienes acceso a un espacio de tienda activo.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {loading ? <Loading label="Cargando transferencias…" /> : null}

      {!loading ? (
        <div className="settings-grid">
          {canWrite && (storeWorkspace || otherFinanceWorkspace) ? (
            <Card>
              <h3>Nueva transferencia</h3>
              <form onSubmit={submit}>
                <Field label="Dirección" htmlFor="ft-direction">
                  <select id="ft-direction" value={direction} onChange={(event) => setDirection(event.target.value as 'in' | 'out' | 'space' | 'expense')}>
                    {storeWorkspace ? <option value="in">Tienda → este espacio</option> : null}
                    {storeWorkspace ? <option value="out">Este espacio → Tienda (devolución)</option> : null}
                    {otherFinanceWorkspace ? <option value="space">Este espacio → {otherFinanceWorkspace.name}</option> : null}
                    {storeWorkspace ? <option value="expense">Gasto pagado directo desde Tienda</option> : null}
                  </select>
                </Field>
                {direction !== 'expense' ? (
                  <Field label={direction === 'in' ? 'Cuenta receptora' : 'Cuenta de origen'} htmlFor="ft-account">
                    <select id="ft-account" value={financeAccountId} onChange={(event) => setFinanceAccountId(event.target.value)} required>
                      {accounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {formatMoney(account.current_balance)}</option>)}
                    </select>
                  </Field>
                ) : (
                  <Field label="Categoría del gasto" htmlFor="ft-category">
                    <select id="ft-category" value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
                      <option value="">Sin categoría</option>
                      {expenseCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                    </select>
                  </Field>
                )}
                {direction === 'space' && otherFinanceWorkspace ? (
                  <Field label={`Cuenta destino en ${otherFinanceWorkspace.name}`} htmlFor="ft-target">
                    <select id="ft-target" value={targetAccountId} onChange={(event) => setTargetAccountId(event.target.value)} required>
                      {otherAccounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {formatMoney(account.current_balance)}</option>)}
                    </select>
                  </Field>
                ) : null}
                {direction !== 'space' ? (
                  <Field label={direction === 'in' ? 'Cuenta de la tienda que entrega' : 'Cuenta de la tienda'} htmlFor="ft-cash">
                    <select id="ft-cash" value={cashAccountId} onChange={(event) => setCashAccountId(event.target.value)} required>
                      {storeAccounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {formatMoney(account.current_balance)}</option>)}
                    </select>
                  </Field>
                ) : null}
                <Field label="Monto" htmlFor="ft-amount"><input id="ft-amount" type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
                <Field label="Motivo" htmlFor="ft-reason"><input id="ft-reason" value={reason} onChange={(event) => setReason(event.target.value)} placeholder={direction === 'in' ? 'Aportación al espacio' : direction === 'expense' ? 'Concepto del gasto' : 'Devolución o transferencia'} required={direction === 'expense'} /></Field>
                <Button type="submit" disabled={saving || (direction !== 'expense' && !financeAccountId) || (direction !== 'space' && !cashAccountId) || (direction === 'space' && !targetAccountId)}>{saving ? 'Procesando…' : direction === 'expense' ? 'Registrar gasto' : 'Transferir'}</Button>
              </form>
            </Card>
          ) : null}
          <Card>
            <h3>Historial de transferencias</h3>
            <ul className="entity-list">
              {linkedMovements.map((movement) => (
                <li key={movement.id}>
                  <div>
                    <strong>{movement.reason}</strong>
                    <span>
                      {movement.related_finance_movement_id ? (movement.kind === 'income' ? 'Desde otro espacio' : 'Hacia otro espacio') : movement.kind === 'income' ? 'Desde la tienda' : movement.account_id ? 'Hacia la tienda' : 'Gasto pagado desde la tienda'}
                      {` · ${movement.account_id ? (accountById.get(movement.account_id)?.name ?? 'Cuenta') : 'Sin cargo a cuenta'} · ${new Date(movement.occurred_at).toLocaleString()}`}
                    </span>
                  </div>
                  <span className="badge">{movement.kind === 'income' ? '+' : '-'}{formatMoney(movement.amount)}</span>
                </li>
              ))}
              {linkedMovements.length === 0 ? <li><div><strong>Sin transferencias registradas</strong></div></li> : null}
            </ul>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
