import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney, newIdempotencyKey } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import { useAuth } from '../auth/AuthContext';
import { fetchCashAccounts } from '../../services/commercialService';
import {
  contributeFinanceGoal,
  fetchFinanceAccounts,
  fetchFinanceGoals,
  releaseFinanceGoal,
  saveFinanceGoal,
  transferStoreToGoal,
} from '../../services/financeService';
import { readableError } from '../../services/inventoryService';
import type { CashAccount, FinanceAccount, FinanceGoal } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { canWriteFinance } from './FinanceNav';

export function FinanceGoalsPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const { workspaces } = useAuth();
  const canWrite = canWriteFinance(role);
  const storeWorkspace = workspaces.find((entry) => entry.type === 'store' && entry.status === 'active');
  const [goals, setGoals] = useState<FinanceGoal[]>([]);
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [storeAccounts, setStoreAccounts] = useState<CashAccount[]>([]);
  const [name, setName] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [goalAccount, setGoalAccount] = useState('');
  const [priority, setPriority] = useState('0');
  const [contributeId, setContributeId] = useState('');
  const [contributeMode, setContributeMode] = useState<'contribute' | 'release'>('contribute');
  const [contributeAccount, setContributeAccount] = useState('');
  const [contributeOrigin, setContributeOrigin] = useState<'account' | 'store'>('account');
  const [contributeCashAccount, setContributeCashAccount] = useState('');
  const [contributeAmount, setContributeAmount] = useState('');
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
      const [goalRows, accountRows] = await Promise.all([
        fetchFinanceGoals(workspace.id),
        fetchFinanceAccounts(workspace.id),
      ]);
      setGoals(goalRows);
      setAccounts(accountRows);
      setContributeAccount((current) => current || accountRows[0]?.id || '');
      if (storeWorkspace) {
        try {
          const cashRows = await fetchCashAccounts(storeWorkspace.id);
          const usable = cashRows.filter((account) => account.status === 'active' && (account.is_shared_cash || account.account_type !== 'sales_drawer'));
          setStoreAccounts(usable);
          setContributeCashAccount((current) => current || usable.find((account) => account.is_shared_cash)?.id || usable[0]?.id || '');
        } catch {
          setStoreAccounts([]);
        }
      }
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id, storeWorkspace]);

  useEffect(() => { void load(); }, [load]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await saveFinanceGoal({
        workspace_id: workspace.id,
        name,
        target_amount: targetAmount ? Number(targetAmount) : undefined,
        target_date: targetDate || undefined,
        priority: Number(priority || 0),
        account_id: goalAccount || undefined,
      });
      setNotice('Meta creada.');
      setName('');
      setTargetAmount('');
      setTargetDate('');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const contribute = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      const payload = {
        workspace_id: workspace.id,
        goal_id: contributeId,
        account_id: contributeAccount,
        amount: Number(contributeAmount || 0),
        idempotency_key: newIdempotencyKey(),
      };
      if (contributeMode === 'release') {
        await releaseFinanceGoal(payload);
        setNotice('Dinero liberado de la meta.');
      } else if (contributeOrigin === 'store' && storeWorkspace) {
        await transferStoreToGoal({
          store_workspace_id: storeWorkspace.id,
          finance_workspace_id: workspace.id,
          cash_account_id: contributeCashAccount,
          finance_account_id: contributeAccount,
          goal_id: contributeId,
          amount: Number(contributeAmount || 0),
          idempotency_key: newIdempotencyKey(),
        });
        setNotice('Aportación recibida desde la tienda y reservada en la meta.');
      } else {
        await contributeFinanceGoal(payload);
        setNotice('Aportación registrada.');
      }
      setContributeId('');
      setContributeAmount('');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const closeGoal = async (goal: FinanceGoal) => {
    setError(null);
    try {
      await saveFinanceGoal({ workspace_id: workspace.id, id: goal.id, status: 'inactive' });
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
          <h2>Metas y ahorros</h2>
          <p className="muted">Las aportaciones salen de una cuenta y acumulan en la meta.</p>
        </div>
      </header>
      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para gestionar metas.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {loading ? <Loading label="Cargando metas…" /> : null}

      {!loading ? (
        <div className="settings-grid">
          {canWrite ? (
            <Card>
              <h3>Nueva meta</h3>
              <form onSubmit={submit}>
                <Field label="Nombre" htmlFor="fg-name"><input id="fg-name" value={name} onChange={(event) => setName(event.target.value)} required /></Field>
                <Field label="Monto objetivo (opcional)" htmlFor="fg-target"><input id="fg-target" type="number" min="0.01" step="0.01" value={targetAmount} onChange={(event) => setTargetAmount(event.target.value)} /></Field>
                <Field label="Fecha objetivo" htmlFor="fg-date"><input id="fg-date" type="date" value={targetDate} onChange={(event) => setTargetDate(event.target.value)} /></Field>
                <Field label="Prioridad" htmlFor="fg-priority">
                  <select id="fg-priority" value={priority} onChange={(event) => setPriority(event.target.value)}>
                    <option value="0">Normal</option>
                    <option value="1">Alta</option>
                    <option value="2">Urgente</option>
                  </select>
                </Field>
                <Field label="Cuenta o fondo asociado (opcional)" htmlFor="fg-account">
                  <select id="fg-account" value={goalAccount} onChange={(event) => setGoalAccount(event.target.value)}>
                    <option value="">Ninguna</option>
                    {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
                  </select>
                </Field>
                <Button type="submit">Crear meta</Button>
              </form>
            </Card>
          ) : null}
          <Card>
            <h3>Metas</h3>
            <ul className="entity-list">
              {goals.map((goal) => (
                <li key={goal.id}>
                  <div>
                    <strong>{goal.name}</strong>
                    <span>{formatMoney(goal.current_amount)}{goal.target_amount != null ? ` de ${formatMoney(goal.target_amount)}` : ' · sin objetivo'}{goal.target_date ? ` · ${goal.target_date}` : ''}{goal.priority > 0 ? ` · ${goal.priority === 2 ? 'Urgente' : 'Prioridad alta'}` : ''}</span>
                    {goal.target_amount != null ? <div className="stats-bar"><span style={{ width: `${Math.min(100, Math.round((goal.current_amount / goal.target_amount) * 100))}%` }} /></div> : null}
                  </div>
                  {goal.target_amount != null ? <span className="badge">{Math.round((goal.current_amount / goal.target_amount) * 100)}%</span> : <span className="badge">Libre</span>}
                  {canWrite && goal.status === 'active' ? (
                    <div className="button-row">
                      <Button type="button" variant="secondary" onClick={() => { setContributeId(goal.id); setContributeMode('contribute'); }}>Aportar</Button>
                      {goal.current_amount > 0 ? <Button type="button" variant="secondary" onClick={() => { setContributeId(goal.id); setContributeMode('release'); }}>Liberar</Button> : null}
                      <Button type="button" variant="secondary" onClick={() => void closeGoal(goal)}>Cerrar</Button>
                    </div>
                  ) : null}
                </li>
              ))}
              {goals.length === 0 ? <li><div><strong>Sin metas definidas</strong></div></li> : null}
            </ul>
          </Card>
          {contributeId ? (
            <Card>
              <h3>{contributeMode === 'release' ? 'Liberar dinero de la meta' : 'Aportar a meta'}</h3>
              <form onSubmit={contribute}>
                {contributeMode === 'contribute' && storeAccounts.length > 0 ? (
                  <Field label="Procedencia" htmlFor="fgc-origin">
                    <select id="fgc-origin" value={contributeOrigin} onChange={(event) => setContributeOrigin(event.target.value as 'account' | 'store')}>
                      <option value="account">Cuenta de este espacio</option>
                      <option value="store">Tienda (efectivo general)</option>
                    </select>
                  </Field>
                ) : null}
                {contributeMode === 'contribute' && contributeOrigin === 'store' ? (
                  <Field label="Cuenta de la tienda" htmlFor="fgc-cash">
                    <select id="fgc-cash" value={contributeCashAccount} onChange={(event) => setContributeCashAccount(event.target.value)} required>
                      {storeAccounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {formatMoney(account.current_balance)}</option>)}
                    </select>
                  </Field>
                ) : null}
                <Field label={contributeMode === 'release' ? 'Cuenta que recibe' : contributeOrigin === 'store' ? 'Cuenta donde queda reservado' : 'Cuenta de origen'} htmlFor="fgc-account">
                  <select id="fgc-account" value={contributeAccount} onChange={(event) => setContributeAccount(event.target.value)} required>
                    {accounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {formatMoney(account.current_balance)}</option>)}
                  </select>
                </Field>
                <Field label="Monto" htmlFor="fgc-amount"><input id="fgc-amount" type="number" min="0.01" step="0.01" value={contributeAmount} onChange={(event) => setContributeAmount(event.target.value)} required /></Field>
                <div className="button-row">
                  <Button type="submit">{contributeMode === 'release' ? 'Liberar' : 'Aportar'}</Button>
                  <Button type="button" variant="secondary" onClick={() => setContributeId('')}>Cancelar</Button>
                </div>
              </form>
            </Card>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
