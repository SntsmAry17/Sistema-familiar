import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney, newIdempotencyKey } from '../../lib/inventory';
import { CASH_ACCOUNT_LABELS, CASH_MOVEMENT_LABELS, canManageCash } from '../../lib/pos';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  closeCashSession,
  fetchCashAccounts,
  fetchCashMovements,
  fetchCashSessions,
  openCashSession,
  recordCashMovement,
  saveCashAccount,
} from '../../services/commercialService';
import { readableError } from '../../services/inventoryService';
import type { CashAccount, CashAccountType, CashMovement, CashSessionWithAccount } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

export function CashPage({ movementsOnly = false }: { movementsOnly?: boolean }) {
  const { workspace, role } = useWorkspaceOutletContext();
  const canManage = canManageCash(role);
  const [accounts, setAccounts] = useState<CashAccount[]>([]);
  const [sessions, setSessions] = useState<CashSessionWithAccount[]>([]);
  const [movements, setMovements] = useState<CashMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [accountName, setAccountName] = useState('');
  const [accountType, setAccountType] = useState<CashAccountType>('sales_drawer');
  const [accountBalance, setAccountBalance] = useState('0');
  const [openAccountId, setOpenAccountId] = useState('');
  const [openingAmount, setOpeningAmount] = useState('0');
  const [closeSessionId, setCloseSessionId] = useState('');
  const [countedAmount, setCountedAmount] = useState('');
  const [movementKind, setMovementKind] = useState<'manual_in' | 'manual_out' | 'transfer'>('manual_in');
  const [sourceAccountId, setSourceAccountId] = useState('');
  const [destinationAccountId, setDestinationAccountId] = useState('');
  const [movementAmount, setMovementAmount] = useState('');
  const [movementReason, setMovementReason] = useState('');

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [accountRows, sessionRows, movementRows] = await Promise.all([
        fetchCashAccounts(workspace.id),
        fetchCashSessions(workspace.id, false),
        fetchCashMovements(workspace.id, 100),
      ]);
      setAccounts(accountRows);
      setSessions(sessionRows);
      setMovements(movementRows);
      setOpenAccountId((current) => current || accountRows[0]?.id || '');
      setSourceAccountId((current) => current || accountRows[0]?.id || '');
      setDestinationAccountId((current) => current || accountRows[1]?.id || '');
      setCloseSessionId((current) => current || sessionRows.find((session) => session.status === 'open')?.id || '');
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const openSessions = sessions.filter((session) => session.status === 'open');

  const createAccount = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await saveCashAccount({
        workspace_id: workspace.id,
        name: accountName,
        account_type: accountType,
        current_balance: Number(accountBalance || 0),
      });
      setAccountName('');
      setAccountBalance('0');
      setNotice('Cuenta creada.');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const openSession = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      const result = await openCashSession({
        workspace_id: workspace.id,
        cash_account_id: openAccountId,
        opening_amount: Number(openingAmount || 0),
        idempotency_key: newIdempotencyKey(),
      });
      setCloseSessionId(result.cash_session_id);
      setNotice('Sesión de caja abierta.');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const closeSession = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      const result = await closeCashSession({
        workspace_id: workspace.id,
        cash_session_id: closeSessionId,
        counted_amount: Number(countedAmount || 0),
        idempotency_key: newIdempotencyKey(),
      });
      setNotice(`Caja cerrada. Diferencia: ${formatMoney(result.difference_amount)}.`);
      setCountedAmount('');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const submitMovement = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await recordCashMovement({
        workspace_id: workspace.id,
        kind: movementKind,
        source_account_id: sourceAccountId,
        destination_account_id: movementKind === 'transfer' ? destinationAccountId : null,
        amount: Number(movementAmount || 0),
        reason: movementReason,
        idempotency_key: newIdempotencyKey(),
      });
      setMovementAmount('');
      setMovementReason('');
      setNotice('Movimiento de fondos registrado.');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const accountNameById = new Map(accounts.map((account) => [account.id, account.name]));

  return (
    <StoreShell>
      <div className="store-page" data-scanner-dirty={Boolean(accountName || accountBalance !== '0' || openingAmount !== '0' || countedAmount || movementAmount || movementReason)}>
        <header className="page-heading">
          <div>
            <p className="eyebrow">Caja y fondos</p>
            <h2>{movementsOnly ? 'Movimientos de efectivo' : 'Estado de caja'}</h2>
            <p className="muted">Cuentas separadas, sesiones abiertas, transferencias y conciliación.</p>
          </div>
        </header>

        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para administrar caja.</Alert> : null}
        {!canManage ? <Alert tone="info">Puedes consultar caja y operar ventas; solo administración puede mover fondos.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {loading ? <Loading label="Cargando caja…" /> : null}

        {!loading ? (
          <>
            <section className="summary-grid">
              {accounts.map((account) => (
                <Card key={account.id}>
                  <span className="summary-value">{formatMoney(account.current_balance)}</span>
                  <span className="summary-label">{account.name}</span>
                  <span className="badge">{CASH_ACCOUNT_LABELS[account.account_type]}</span>
                </Card>
              ))}
              {accounts.length === 0 ? <Card><span className="summary-value">0</span><span className="summary-label">Cuentas configuradas</span></Card> : null}
            </section>

            {!movementsOnly ? (
              <div className="settings-grid">
                <Card>
                  <h3>Nueva cuenta</h3>
                  {canManage ? (
                    <form onSubmit={createAccount}>
                      <Field label="Nombre" htmlFor="account-name"><input id="account-name" value={accountName} onChange={(event) => setAccountName(event.target.value)} required /></Field>
                      <Field label="Tipo" htmlFor="account-type">
                        <select id="account-type" value={accountType} onChange={(event) => setAccountType(event.target.value as CashAccountType)}>
                          {Object.entries(CASH_ACCOUNT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </Field>
                      <Field label="Saldo físico inicial" htmlFor="account-balance"><input id="account-balance" type="number" min="0" step="0.01" value={accountBalance} onChange={(event) => setAccountBalance(event.target.value)} required /></Field>
                      <Button type="submit">Crear cuenta</Button>
                    </form>
                  ) : <p className="muted">Solo administración puede crear cuentas.</p>}
                </Card>

                <Card>
                  <h3>Apertura de caja</h3>
                  <form onSubmit={openSession}>
                    <Field label="Cuenta" htmlFor="cash-account"><select id="cash-account" value={openAccountId} onChange={(event) => setOpenAccountId(event.target.value)} required>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></Field>
                    <Field label="Fondo contado" htmlFor="opening"><input id="opening" type="number" min="0" step="0.01" value={openingAmount} onChange={(event) => setOpeningAmount(event.target.value)} required /></Field>
                    <Button type="submit" disabled={accounts.length === 0}>Abrir sesión</Button>
                  </form>
                </Card>

                <Card>
                  <h3>Cierre y arqueo</h3>
                  <form onSubmit={closeSession}>
                    <Field label="Sesión abierta" htmlFor="close-session"><select id="close-session" value={closeSessionId} onChange={(event) => setCloseSessionId(event.target.value)} required>{openSessions.map((session) => <option key={session.id} value={session.id}>{session.cash_account?.name} · abierta {new Date(session.opened_at).toLocaleString('es-SV')}</option>)}</select></Field>
                    <Field label="Efectivo contado" htmlFor="counted"><input id="counted" type="number" min="0" step="0.01" value={countedAmount} onChange={(event) => setCountedAmount(event.target.value)} required /></Field>
                    <Button type="submit" disabled={openSessions.length === 0}>Cerrar caja</Button>
                  </form>
                </Card>

                <Card>
                  <h3>Entradas, retiros y transferencias</h3>
                  {canManage ? (
                    <form onSubmit={submitMovement}>
                      <Field label="Tipo" htmlFor="movement-kind"><select id="movement-kind" value={movementKind} onChange={(event) => setMovementKind(event.target.value as typeof movementKind)}><option value="manual_in">Entrada</option><option value="manual_out">Retiro</option><option value="transfer">Transferencia</option></select></Field>
                      <Field label={movementKind === 'transfer' ? 'Cuenta origen' : 'Cuenta'} htmlFor="source-account"><select id="source-account" value={sourceAccountId} onChange={(event) => setSourceAccountId(event.target.value)} required>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></Field>
                      {movementKind === 'transfer' ? <Field label="Cuenta destino" htmlFor="destination-account"><select id="destination-account" value={destinationAccountId} onChange={(event) => setDestinationAccountId(event.target.value)} required>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></Field> : null}
                      <Field label="Monto" htmlFor="movement-amount"><input id="movement-amount" type="number" min="0.01" step="0.01" value={movementAmount} onChange={(event) => setMovementAmount(event.target.value)} required /></Field>
                      <Field label="Motivo" htmlFor="movement-reason"><input id="movement-reason" value={movementReason} onChange={(event) => setMovementReason(event.target.value)} required /></Field>
                      <Button type="submit">Registrar movimiento</Button>
                    </form>
                  ) : <p className="muted">Los movimientos de fondos requieren permisos administrativos.</p>}
                </Card>
              </div>
            ) : null}

            <Card>
              <h3>Sesiones</h3>
              <div className="table-wrap"><table>
                <thead><tr><th>Cuenta</th><th>Estado</th><th>Apertura</th><th>Fondo</th><th>Esperado</th><th>Contado</th><th>Diferencia</th></tr></thead>
                <tbody>
                  {sessions.map((session) => <tr key={session.id}><td>{session.cash_account?.name}</td><td>{session.status === 'open' ? 'Abierta' : 'Cerrada'}</td><td>{new Date(session.opened_at).toLocaleString('es-SV')}</td><td>{formatMoney(session.opening_amount)}</td><td>{formatMoney(session.expected_amount)}</td><td>{formatMoney(session.counted_amount)}</td><td>{formatMoney(session.difference_amount)}</td></tr>)}
                  {sessions.length === 0 ? <tr><td colSpan={7}>No hay sesiones registradas.</td></tr> : null}
                </tbody>
              </table></div>
            </Card>

            <Card>
              <h3>Historial monetario</h3>
              <div className="table-wrap"><table>
                <thead><tr><th>Fecha</th><th>Cuenta</th><th>Tipo</th><th>Monto</th><th>Relacionada</th><th>Motivo</th></tr></thead>
                <tbody>
                  {movements.map((movement) => <tr key={movement.id}><td>{new Date(movement.created_at).toLocaleString('es-SV')}</td><td>{accountNameById.get(movement.cash_account_id) ?? 'Cuenta'}</td><td>{CASH_MOVEMENT_LABELS[movement.movement_type]}</td><td>{formatMoney(movement.amount)}</td><td>{movement.related_account_id ? accountNameById.get(movement.related_account_id) : '—'}</td><td>{movement.reason}</td></tr>)}
                  {movements.length === 0 ? <tr><td colSpan={6}>No hay movimientos monetarios.</td></tr> : null}
                </tbody>
              </table></div>
            </Card>
          </>
        ) : null}
      </div>
    </StoreShell>
  );
}
