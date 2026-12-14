import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney, newIdempotencyKey } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  fetchFinanceAccounts,
  fetchFinanceCategories,
  fetchFinanceMovements,
  registerFinanceMovement,
  reverseFinanceMovement,
} from '../../services/financeService';
import { readableError } from '../../services/inventoryService';
import type { FinanceAccount, FinanceCategory, FinanceMovement, FinanceMovementKind } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { canWriteFinance } from './FinanceNav';

const KIND_LABELS: Record<FinanceMovementKind, string> = {
  income: 'Ingreso',
  expense: 'Gasto',
  transfer: 'Transferencia',
};

export function FinanceMovementsPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const canWrite = canWriteFinance(role);
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [categories, setCategories] = useState<FinanceCategory[]>([]);
  const [movements, setMovements] = useState<FinanceMovement[]>([]);
  const [kind, setKind] = useState<FinanceMovementKind>('income');
  const [accountId, setAccountId] = useState('');
  const [relatedAccountId, setRelatedAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [filter, setFilter] = useState<FinanceMovementKind | ''>('');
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
      const [accountRows, categoryRows, movementRows] = await Promise.all([
        fetchFinanceAccounts(workspace.id),
        fetchFinanceCategories(workspace.id),
        fetchFinanceMovements(workspace.id),
      ]);
      setAccounts(accountRows);
      setCategories(categoryRows);
      setMovements(movementRows);
      setAccountId((current) => current || accountRows[0]?.id || '');
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const accountById = useMemo(() => new Map(accounts.map((account) => [account.id, account])), [accounts]);
  const categoryById = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories]);
  const usableCategories = categories.filter((category) => kind !== 'transfer' && category.kind === kind);
  const filteredMovements = movements.filter((movement) => !filter || movement.kind === filter);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await registerFinanceMovement({
        workspace_id: workspace.id,
        kind,
        account_id: accountId,
        related_account_id: kind === 'transfer' ? relatedAccountId : undefined,
        category_id: categoryId || undefined,
        amount: Number(amount || 0),
        reason,
        idempotency_key: newIdempotencyKey(),
      });
      setNotice(`${KIND_LABELS[kind]} registrado.`);
      setAmount('');
      setReason('');
      setCategoryId('');
      await load();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSaving(false);
    }
  };

  const revertMovement = async (movement: FinanceMovement) => {
    setError(null);
    try {
      await reverseFinanceMovement(movement.id);
      setNotice('Movimiento revertido; el original se conserva enlazado.');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  return (
    <div className="store-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Finanzas</p>
          <h2>Movimientos</h2>
          <p className="muted">Ingresos, gastos y transferencias entre cuentas del espacio.</p>
        </div>
      </header>
      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para registrar movimientos.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {loading ? <Loading label="Cargando movimientos…" /> : null}

      {!loading ? (
        <div className="settings-grid">
          {canWrite ? (
            <Card>
              <h3>Nuevo movimiento</h3>
              {accounts.length === 0 ? <Alert tone="info">Crea una cuenta primero desde la sección Cuentas.</Alert> : null}
              <form onSubmit={submit}>
                <Field label="Tipo" htmlFor="fm-kind">
                  <select id="fm-kind" value={kind} onChange={(event) => { setKind(event.target.value as FinanceMovementKind); setCategoryId(''); }}>
                    {(Object.keys(KIND_LABELS) as FinanceMovementKind[]).map((entry) => <option key={entry} value={entry}>{KIND_LABELS[entry]}</option>)}
                  </select>
                </Field>
                <Field label={kind === 'transfer' ? 'Cuenta de origen' : 'Cuenta'} htmlFor="fm-account">
                  <select id="fm-account" value={accountId} onChange={(event) => setAccountId(event.target.value)} required>
                    {accounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {formatMoney(account.current_balance)}</option>)}
                  </select>
                </Field>
                {kind === 'transfer' ? (
                  <Field label="Cuenta de destino" htmlFor="fm-related">
                    <select id="fm-related" value={relatedAccountId} onChange={(event) => setRelatedAccountId(event.target.value)} required>
                      <option value="">Selecciona…</option>
                      {accounts.filter((account) => account.id !== accountId).map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
                    </select>
                  </Field>
                ) : null}
                {kind !== 'transfer' ? (
                  <Field label="Categoría" htmlFor="fm-category">
                    <select id="fm-category" value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
                      <option value="">Sin categoría</option>
                      {usableCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                    </select>
                  </Field>
                ) : null}
                <Field label="Monto" htmlFor="fm-amount"><input id="fm-amount" type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
                <Field label="Motivo" htmlFor="fm-reason"><input id="fm-reason" value={reason} onChange={(event) => setReason(event.target.value)} required /></Field>
                <Button type="submit" disabled={saving || !accountId}>{saving ? 'Registrando…' : 'Registrar'}</Button>
              </form>
            </Card>
          ) : null}
          <Card>
            <div className="card-heading-row">
              <h3>Historial</h3>
              <Field label="Filtrar" htmlFor="fm-filter">
                <select id="fm-filter" value={filter} onChange={(event) => setFilter(event.target.value as FinanceMovementKind | '')}>
                  <option value="">Todos</option>
                  {(Object.keys(KIND_LABELS) as FinanceMovementKind[]).map((entry) => <option key={entry} value={entry}>{KIND_LABELS[entry]}</option>)}
                </select>
              </Field>
            </div>
            <ul className="entity-list">
              {filteredMovements.map((movement) => (
                <li key={movement.id}>
                  <div>
                    <strong>{movement.reason}</strong>
                    <span>
                      {movement.account_id ? (accountById.get(movement.account_id)?.name ?? 'Cuenta') : 'Pagado desde la tienda'}
                      {movement.related_account_id ? ` → ${accountById.get(movement.related_account_id)?.name ?? 'Cuenta'}` : ''}
                      {movement.category_id ? ` · ${categoryById.get(movement.category_id)?.name ?? 'Categoría'}` : ''}
                      {` · ${new Date(movement.occurred_at).toLocaleString()}`}
                    </span>
                  </div>
                  <span className="badge">{KIND_LABELS[movement.kind]} {movement.kind === 'expense' ? '-' : '+'}{formatMoney(movement.amount)}</span>
                  {canWrite && !movement.reversed_by_movement_id && !movement.reversal_of_movement_id ? (
                    <Button type="button" variant="secondary" onClick={() => void revertMovement(movement)}>Revertir</Button>
                  ) : null}
                  {movement.reversed_by_movement_id ? <span className="badge">Revertido</span> : null}
                  {movement.reversal_of_movement_id ? <span className="badge">Reversión</span> : null}
                </li>
              ))}
              {filteredMovements.length === 0 ? <li><div><strong>Sin movimientos registrados</strong></div></li> : null}
            </ul>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
