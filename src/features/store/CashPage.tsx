import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney, newIdempotencyKey } from '../../lib/inventory';
import { CASH_ACCOUNT_LABELS, CASH_MOVEMENT_LABELS, canManageCash, canOperateSales } from '../../lib/pos';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  claimCashSessionControl,
  closeCashSession,
  fetchCashMovements,
  fetchCashOperators,
  openCashRegister,
  recordCashMovement,
  releaseCashSessionControl,
  saveCashAccount,
  transferCashSessionControl,
} from '../../services/commercialService';
import { readableError } from '../../services/inventoryService';
import type {
  CashAccountType,
  CashFundAllocation,
  CashMovement,
  CashOpeningEntry,
  CashOperator,
  CashRegisterOverview,
} from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { useStoreCash } from './CashContext';
import { StoreShell } from './StoreShell';

type CashOperation = 'create' | 'open' | 'close' | 'movement' | 'control';
type OpeningEntryDraft = CashOpeningEntry & { key: string };
type FundAllocationDraft = CashFundAllocation & { key: string };

const nextKey = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const optionalAmount = (value: string) => value.trim() === '' ? null : Number(value);

export function CashPage({
  movementsOnly = false,
  initialOperation = null,
  initialMovementKind = 'manual_in',
}: {
  movementsOnly?: boolean;
  initialOperation?: CashOperation | null;
  initialMovementKind?: 'manual_in' | 'manual_out' | 'transfer';
}) {
  const { workspace, role } = useWorkspaceOutletContext();
  const cash = useStoreCash();
  const canManage = canManageCash(role);
  const canOperate = canOperateSales(role);
  const [movements, setMovements] = useState<CashMovement[]>([]);
  const [operators, setOperators] = useState<CashOperator[]>([]);
  const [loadingMovements, setLoadingMovements] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [operation, setOperation] = useState<CashOperation | null>(initialOperation);
  const [accountName, setAccountName] = useState('');
  const [accountDescription, setAccountDescription] = useState('');
  const [accountType, setAccountType] = useState<CashAccountType>('sales_drawer');
  const [accountBalance, setAccountBalance] = useState('0');
  const [selectedRegisterId, setSelectedRegisterId] = useState('');
  const [countedAmount, setCountedAmount] = useState('0');
  const [openNotes, setOpenNotes] = useState('');
  const [cashEntries, setCashEntries] = useState<OpeningEntryDraft[]>([]);
  const [fundAllocations, setFundAllocations] = useState<FundAllocationDraft[]>([]);
  const [closeCountedAmount, setCloseCountedAmount] = useState('');
  const [closeNotes, setCloseNotes] = useState('');
  const [movementKind, setMovementKind] = useState<'manual_in' | 'manual_out' | 'transfer'>(initialMovementKind);
  const [sourceAccountId, setSourceAccountId] = useState('');
  const [destinationAccountId, setDestinationAccountId] = useState('');
  const [movementAmount, setMovementAmount] = useState('');
  const [movementReason, setMovementReason] = useState('');
  const [controlReason, setControlReason] = useState('');
  const [targetOperatorId, setTargetOperatorId] = useState('');

  const registers = cash.registers;
  const accounts = cash.accounts;
  const funds = accounts.filter((account) => account.account_type !== 'sales_drawer');
  const requestedRegister = registers.find((register) => register.cash_account_id === selectedRegisterId) ?? null;
  const selectedRegister = (requestedRegister
      && (operation !== 'open' || !requestedRegister.cash_session_id)
      && (operation !== 'close' || requestedRegister.cash_session_id === cash.activeSession?.id)
      ? requestedRegister
      : null)
    ?? (operation === 'open' ? registers.find((register) => !register.cash_session_id) : null)
    ?? (operation === 'close' ? registers.find((register) => register.cash_session_id === cash.activeSession?.id) : null)
    ?? (operation === 'open' || operation === 'close' || operation === 'control' ? null : registers[0])
    ?? null;
  const registerByAccountId = useMemo(() => new Map(registers.map((register) => [register.cash_account_id, register])), [registers]);
  const accountNameById = useMemo(() => new Map(accounts.map((account) => [account.id, account.name])), [accounts]);
  const pageLoading = cash.loading || loadingMovements;

  const loadMovements = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoadingMovements(false);
      return;
    }
    setLoadingMovements(true);
    try {
      const [movementRows, operatorRows] = await Promise.all([
        fetchCashMovements(workspace.id, 100),
        canManage ? fetchCashOperators(workspace.id).catch(() => []) : Promise.resolve([]),
      ]);
      setMovements(movementRows);
      setOperators(operatorRows);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoadingMovements(false);
    }
  }, [canManage, workspace.id]);

  useEffect(() => { void loadMovements(); }, [loadMovements]);

  useEffect(() => {
    setSelectedRegisterId((current) => current || registers.find((register) => register.cash_session_id === cash.activeSession?.id)?.cash_account_id || registers[0]?.cash_account_id || '');
    setSourceAccountId((current) => current || accounts[0]?.id || '');
    setDestinationAccountId((current) => current || accounts.find((account) => account.account_type !== 'sales_drawer')?.id || accounts[1]?.id || '');
    setTargetOperatorId((current) => current || operators.find((operator) => operator.user_id !== cash.userId)?.user_id || '');
  }, [accounts, cash.userId, operators, registers]);

  const refreshAll = async () => {
    await Promise.all([cash.refresh(), loadMovements()]);
  };

  const beginOperation = (nextOperation: CashOperation, register?: CashRegisterOverview | null) => {
    setSelectedRegisterId(register?.cash_account_id ?? '');
    setError(null);
    setNotice(null);
    setOperation(nextOperation);
  };

  const createAccount = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await saveCashAccount({
        workspace_id: workspace.id,
        name: accountName,
        description: accountDescription,
        account_type: accountType,
        current_balance: Number(accountBalance || 0),
      });
      setAccountName('');
      setAccountDescription('');
      setAccountBalance('0');
      setOperation(null);
      setNotice('Cuenta creada.');
      await refreshAll();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const openingPreview = useMemo(() => {
    const counted = Number(countedAmount || 0);
    const addedOutsideCount = cashEntries.reduce((sum, entry) => sum + (entry.included_in_count ? 0 : Number(entry.amount || 0)), 0);
    const allocatedCash = fundAllocations.reduce((sum, allocation) => sum + (allocation.source === 'cash' ? Number(allocation.amount || 0) : 0), 0);
    return counted + addedOutsideCount - allocatedCash;
  }, [cashEntries, countedAmount, fundAllocations]);

  const openSession = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedRegister || selectedRegister.cash_session_id) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await openCashRegister({
        workspace_id: workspace.id,
        cash_account_id: selectedRegister.cash_account_id,
        counted_amount: Number(countedAmount || 0),
        opening_amount: Number(openingPreview.toFixed(2)),
        cash_entries: cashEntries.map(({ key: _key, ...entry }) => entry),
        fund_allocations: fundAllocations.map(({ key: _key, ...allocation }) => allocation),
        notes: openNotes,
        idempotency_key: newIdempotencyKey(),
      });
      cash.selectSession(result.cash_session_id);
      setCountedAmount('0');
      setOpenNotes('');
      setCashEntries([]);
      setFundAllocations([]);
      setOperation(null);
      setNotice(`Turno abierto. Efectivo final en caja: ${formatMoney(result.opening_amount)}.`);
      await refreshAll();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const closeSession = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedRegister?.cash_session_id) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await closeCashSession({
        workspace_id: workspace.id,
        cash_session_id: selectedRegister.cash_session_id,
        counted_amount: Number(closeCountedAmount || 0),
        notes: closeNotes,
        idempotency_key: newIdempotencyKey(),
      });
      setOperation(null);
      setCloseCountedAmount('');
      setCloseNotes('');
      setNotice(`Turno cerrado. Esperado ${formatMoney(result.expected_amount)} · diferencia ${formatMoney(result.difference_amount)}.`);
      await refreshAll();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const submitMovement = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await recordCashMovement({
        workspace_id: workspace.id,
        kind: movementKind,
        source_account_id: sourceAccountId,
        destination_account_id: movementKind === 'transfer' ? destinationAccountId : null,
        cash_session_id: registerByAccountId.get(sourceAccountId)?.cash_session_id ?? null,
        amount: Number(movementAmount || 0),
        reason: movementReason,
        idempotency_key: newIdempotencyKey(),
      });
      setMovementAmount('');
      setMovementReason('');
      setOperation(null);
      setNotice('Movimiento registrado.');
      await refreshAll();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const runControlAction = async (action: 'claim' | 'release' | 'recover' | 'transfer') => {
    const sessionId = selectedRegister?.cash_session_id;
    if (!sessionId) return;
    setSubmitting(true);
    setError(null);
    try {
      if (action === 'release' || action === 'recover') {
        await releaseCashSessionControl({ workspace_id: workspace.id, cash_session_id: sessionId, reason: controlReason || (action === 'recover' ? 'Recuperación administrativa' : 'Liberación de turno') });
      }
      if (action === 'claim' || action === 'recover') {
        const result = await claimCashSessionControl({ workspace_id: workspace.id, cash_session_id: sessionId, reason: controlReason || 'Retoma operativa del turno' });
        cash.selectSession(result.cash_session_id);
      }
      if (action === 'transfer') {
        await transferCashSessionControl({ workspace_id: workspace.id, cash_session_id: sessionId, target_user_id: targetOperatorId, reason: controlReason || 'Cambio de operador' });
      }
      setOperation(null);
      setControlReason('');
      setNotice('Control de caja actualizado.');
      await refreshAll();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const closeDifference = optionalAmount(closeCountedAmount) !== null && selectedRegister?.expected_amount !== null && selectedRegister?.expected_amount !== undefined
    ? Number(closeCountedAmount || 0) - selectedRegister.expected_amount
    : null;

  const renderRegisterCard = (register: CashRegisterOverview) => {
    const isMine = register.controlled_by === cash.userId;
    const operatorLabel = register.controlled_by === null ? 'Sin asignar' : register.operator_name ?? (isMine ? cash.userName : 'Operador asignado');
    return (
      <Card key={register.cash_account_id} className="cash-account-card">
        <div className="pos-section-heading">
          <h3>{register.name}</h3>
          <span className={`badge ${register.cash_session_id ? register.controlled_by === null ? '' : 'stock-available' : ''}`}>{register.cash_session_id ? register.controlled_by === null ? 'Turno liberado' : 'Turno abierto' : 'Disponible'}</span>
        </div>
        {register.description ? <p className="muted">{register.description}</p> : null}
        <span className="summary-value">{formatMoney(register.expected_amount ?? register.current_balance)}</span>
        <span className="summary-label">{register.cash_session_id ? 'Efectivo esperado' : 'Saldo actual'}</span>
        {register.cash_session_id ? (
          <p className="muted">Operador: <strong>{operatorLabel}</strong> · apertura {formatMoney(register.opening_amount)}</p>
        ) : <p className="muted">Último cierre: {register.last_closed_at ? new Date(register.last_closed_at).toLocaleString('es-SV') : 'sin cierres'}</p>}
        <div className="cash-actions">
          {!register.cash_session_id ? <Button variant="secondary" disabled={!canOperate} onClick={() => beginOperation('open', register)}>Abrir turno</Button> : null}
          {register.cash_session_id && isMine ? <Button variant="secondary" onClick={() => { cash.selectSession(register.cash_session_id!); beginOperation('close', register); }}>Cerrar turno</Button> : null}
          {register.cash_session_id && register.control_available !== false ? <Button variant="ghost" onClick={() => beginOperation('control', register)}>Control</Button> : null}
        </div>
      </Card>
    );
  };

  return (
    <StoreShell>
      <div className="store-page" data-scanner-dirty={Boolean(accountName || accountDescription || countedAmount !== '0' || closeCountedAmount || movementAmount || movementReason || openNotes || controlReason || cashEntries.length || fundAllocations.length)}>
        <header className="page-heading">
          <div>
            <p className="eyebrow">Caja y fondos</p>
            <h2>{movementsOnly ? 'Historial y movimientos' : 'Operación de caja'}</h2>
            <p className="muted">
              {cash.activeSession ? `Turno activo: ${cash.activeSession.cash_account?.name ?? 'Caja'} · ${cash.userName}` : 'Selecciona una caja para iniciar o recuperar un turno.'}
            </p>
          </div>
          <div className="cash-actions">
            {canManage ? <Button variant="secondary" onClick={() => beginOperation('create')}>Crear cuenta</Button> : null}
            {canManage ? <Button variant="secondary" disabled={accounts.length === 0} onClick={() => beginOperation('movement')}>Entradas y retiros</Button> : null}
            {cash.activeSession ? <Button onClick={() => beginOperation('close', registers.find((register) => register.cash_session_id === cash.activeSession?.id) ?? null)}>Cerrar mi turno</Button> : null}
          </div>
        </header>

        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para administrar caja.</Alert> : null}
        {!canOperate ? <Alert tone="info">Tu rol permite consultar caja, pero no operar turnos.</Alert> : null}
        {error || cash.error ? <Alert tone="error">{error ?? cash.error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {pageLoading ? <Loading label="Cargando caja…" /> : null}

        {!pageLoading && !movementsOnly ? (
          <>
            <section className="cash-account-grid" aria-label="Cajas de venta">
              {registers.map(renderRegisterCard)}
              {registers.length === 0 ? (
                <Card className="cash-account-card">
                  <h3>No hay cajas de venta</h3>
                  <p className="muted">Crea una cuenta con tipo “Caja de ventas” para iniciar el flujo diario.</p>
                  {canManage ? <Button onClick={() => beginOperation('create')}>Crear caja</Button> : null}
                </Card>
              ) : null}
            </section>

            <Card>
              <div className="pos-section-heading">
                <h3>Fondos separados</h3>
                <span className="badge">{funds.length} cuentas</span>
              </div>
              <div className="summary-grid">
                {funds.map((account) => <Card key={account.id} className="metric-card"><strong>{formatMoney(account.current_balance)}</strong><small>{account.name}</small><span className="badge">{CASH_ACCOUNT_LABELS[account.account_type]}</span></Card>)}
                {funds.length === 0 ? <p className="muted">Crea fondos de distribuidores, reserva o banco para apartar dinero fuera de la caja.</p> : null}
              </div>
            </Card>
          </>
        ) : null}

        {!pageLoading ? (
          <Card>
            <div className="pos-section-heading"><h3>Historial monetario</h3><span className="badge">{movements.length} movimientos</span></div>
            <div className="table-wrap"><table>
              <thead><tr><th>Fecha</th><th>Cuenta</th><th>Tipo</th><th>Monto</th><th>Relacionada</th><th>Motivo</th></tr></thead>
              <tbody>
                {movements.map((movement) => <tr key={movement.id}><td>{new Date(movement.created_at).toLocaleString('es-SV')}</td><td>{accountNameById.get(movement.cash_account_id) ?? 'Cuenta'}</td><td>{CASH_MOVEMENT_LABELS[movement.movement_type]}</td><td>{formatMoney(movement.amount)}</td><td>{movement.related_account_id ? accountNameById.get(movement.related_account_id) : '—'}</td><td>{movement.reason}</td></tr>)}
                {movements.length === 0 ? <tr><td colSpan={6}>No hay movimientos monetarios.</td></tr> : null}
              </tbody>
            </table></div>
          </Card>
        ) : null}

        {operation ? (
          <div className="modal-backdrop" role="presentation">
            <section className="modal-card" role="dialog" aria-modal="true" aria-label="Operación de caja">
              <div className="modal-header">
                <div>
                  <h2>{operation === 'create' ? 'Crear cuenta' : operation === 'open' ? 'Abrir turno' : operation === 'close' ? 'Conteo y cierre' : operation === 'control' ? 'Control del turno' : 'Entradas, retiros y transferencias'}</h2>
                  <p className="muted">{operation === 'open' ? 'Cuenta el efectivo físico y, si hace falta, registra entradas o apartados antes de vender.' : operation === 'close' ? 'Confirma el efectivo físico; la diferencia queda auditada.' : 'Completa solo los datos necesarios.'}</p>
                </div>
                <Button variant="ghost" onClick={() => setOperation(null)}>Cerrar</Button>
              </div>

              {operation === 'create' ? (
                canManage ? (
                  <form onSubmit={createAccount} className="modal-form">
                    <Field label="Nombre" htmlFor="account-name"><input id="account-name" value={accountName} onChange={(event) => setAccountName(event.target.value)} required /></Field>
                    <Field label="Descripción" htmlFor="account-description"><input id="account-description" value={accountDescription} onChange={(event) => setAccountDescription(event.target.value)} placeholder="Ubicación, turno o propósito" /></Field>
                    <Field label="Tipo" htmlFor="account-type"><select id="account-type" value={accountType} onChange={(event) => setAccountType(event.target.value as CashAccountType)}>{Object.entries(CASH_ACCOUNT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
                    <Field label="Saldo físico inicial" htmlFor="account-balance"><input id="account-balance" type="number" min="0" step="0.01" value={accountBalance} onChange={(event) => setAccountBalance(event.target.value)} required /></Field>
                    <Button type="submit" loading={submitting}>Crear cuenta</Button>
                  </form>
                ) : <Alert tone="error">Solo administración puede crear cuentas.</Alert>
              ) : null}

              {operation === 'open' && !selectedRegister ? <Alert tone="info">No hay cajas libres para abrir un turno.</Alert> : null}

              {operation === 'open' && selectedRegister ? (
                <form onSubmit={openSession} className="modal-form">
                  <Field label="Caja" htmlFor="open-register"><select id="open-register" value={selectedRegister.cash_account_id} onChange={(event) => setSelectedRegisterId(event.target.value)}>{registers.filter((register) => !register.cash_session_id).map((register) => <option key={register.cash_account_id} value={register.cash_account_id}>{register.name}</option>)}</select></Field>
                  <Field label="Efectivo físico contado" htmlFor="counted-opening"><input id="counted-opening" type="number" min="0" step="0.01" value={countedAmount} onChange={(event) => setCountedAmount(event.target.value)} required /></Field>

                  <div className="pos-section-heading"><h3>Entradas durante apertura</h3><Button type="button" variant="secondary" onClick={() => setCashEntries((current) => [...current, { key: nextKey(), amount: 0, source_account_id: null, reason: 'Entrada adicional', included_in_count: true }])}>Agregar entrada</Button></div>
                  {cashEntries.map((entry, index) => (
                    <div className="cash-session-strip" key={entry.key}>
                      <input aria-label="Monto de entrada" type="number" min="0.01" step="0.01" value={entry.amount} onChange={(event) => setCashEntries((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, amount: Number(event.target.value || 0) } : item))} />
                      <select aria-label="Origen" value={entry.source_account_id ?? ''} onChange={(event) => setCashEntries((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, source_account_id: event.target.value || null } : item))}><option value="">Efectivo externo</option>{canManage ? accounts.filter((account) => account.id !== selectedRegister.cash_account_id).map((account) => <option key={account.id} value={account.id}>{account.name}</option>) : null}</select>
                      <label><input type="checkbox" checked={entry.included_in_count} onChange={(event) => setCashEntries((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, included_in_count: event.target.checked } : item))} /> Ya estaba contada</label>
                      <Button type="button" variant="ghost" onClick={() => setCashEntries((current) => current.filter((item) => item.key !== entry.key))}>Quitar</Button>
                    </div>
                  ))}

                  <div className="pos-section-heading"><h3>Apartar en fondos</h3><Button type="button" variant="secondary" disabled={funds.length === 0} onClick={() => setFundAllocations((current) => [...current, { key: nextKey(), destination_account_id: funds[0]?.id ?? '', amount: 0, source: 'cash', reason: 'Apartado de apertura' }])}>Agregar apartado</Button></div>
                  {fundAllocations.map((allocation, index) => (
                    <div className="cash-session-strip" key={allocation.key}>
                      <input aria-label="Monto apartado" type="number" min="0.01" step="0.01" value={allocation.amount} onChange={(event) => setFundAllocations((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, amount: Number(event.target.value || 0) } : item))} />
                      <select aria-label="Fondo destino" value={allocation.destination_account_id} onChange={(event) => setFundAllocations((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, destination_account_id: event.target.value } : item))}>{funds.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select>
                      <select aria-label="Origen del apartado" value={allocation.source} onChange={(event) => setFundAllocations((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, source: event.target.value as 'cash' | 'external' } : item))}><option value="cash">Desde la caja</option><option value="external">Dinero externo</option></select>
                      <Button type="button" variant="ghost" onClick={() => setFundAllocations((current) => current.filter((item) => item.key !== allocation.key))}>Quitar</Button>
                    </div>
                  ))}

                  <Field label="Notas" htmlFor="open-notes"><input id="open-notes" value={openNotes} onChange={(event) => setOpenNotes(event.target.value)} /></Field>
                  <div className="summary-line"><span>Efectivo final para operar</span><strong>{formatMoney(openingPreview)}</strong></div>
                  <Button type="submit" loading={submitting} disabled={!canOperate || openingPreview < 0}>Abrir turno</Button>
                </form>
              ) : null}

              {operation === 'close' && !selectedRegister ? <Alert tone="info">No hay un turno disponible para cerrar.</Alert> : null}

              {operation === 'close' && selectedRegister ? (
                <form onSubmit={closeSession} className="modal-form">
                  <dl className="definition-list">
                    <div><dt>Caja</dt><dd>{selectedRegister.name}</dd></div>
                    <div><dt>Operador</dt><dd>{selectedRegister.operator_name ?? 'Sin asignar'}</dd></div>
                    <div><dt>Apertura</dt><dd>{formatMoney(selectedRegister.opening_amount)}</dd></div>
                    <div><dt>Esperado</dt><dd>{formatMoney(selectedRegister.expected_amount)}</dd></div>
                  </dl>
                  <Field label="Efectivo físico contado" htmlFor="close-counted"><input id="close-counted" type="number" min="0" step="0.01" value={closeCountedAmount} onChange={(event) => setCloseCountedAmount(event.target.value)} required /></Field>
                  {closeDifference !== null ? <div className={`summary-line ${closeDifference === 0 ? '' : 'text-danger'}`}><span>Diferencia</span><strong>{formatMoney(closeDifference)}</strong></div> : null}
                  <Field label="Notas del cierre" htmlFor="close-notes"><input id="close-notes" value={closeNotes} onChange={(event) => setCloseNotes(event.target.value)} /></Field>
                  <Button type="submit" loading={submitting} disabled={!canOperate}>Cerrar turno</Button>
                </form>
              ) : null}

              {operation === 'control' && !selectedRegister ? <Alert tone="info">No hay un turno disponible para administrar.</Alert> : null}

              {operation === 'control' && selectedRegister ? (
                <div className="modal-form">
                  <dl className="definition-list">
                    <div><dt>Caja</dt><dd>{selectedRegister.name}</dd></div>
                    <div><dt>Operador actual</dt><dd>{selectedRegister.operator_name ?? 'Sin asignar'}</dd></div>
                  </dl>
                  <Field label="Motivo" htmlFor="control-reason"><input id="control-reason" value={controlReason} onChange={(event) => setControlReason(event.target.value)} placeholder="Cambio de turno, recuperación, revisión…" /></Field>
                  <div className="cash-actions">
                    {selectedRegister.controlled_by === null ? <Button loading={submitting} disabled={!canOperate} onClick={() => void runControlAction('claim')}>Tomar control</Button> : null}
                    {selectedRegister.controlled_by !== null && (selectedRegister.controlled_by === cash.userId || canManage) ? <Button variant="secondary" loading={submitting} onClick={() => void runControlAction('release')}>Liberar</Button> : null}
                    {canManage && selectedRegister.controlled_by && selectedRegister.controlled_by !== cash.userId ? <Button variant="secondary" loading={submitting} onClick={() => void runControlAction('recover')}>Recuperar para mí</Button> : null}
                  </div>
                  {canManage ? (
                    <>
                      <Field label="Transferir a" htmlFor="target-operator"><select id="target-operator" value={targetOperatorId} onChange={(event) => setTargetOperatorId(event.target.value)}>{operators.filter((operator) => operator.user_id !== cash.userId).map((operator) => <option key={operator.user_id} value={operator.user_id}>{operator.display_name} · {operator.role}</option>)}</select></Field>
                      <Button variant="secondary" loading={submitting} disabled={!targetOperatorId} onClick={() => void runControlAction('transfer')}>Transferir control</Button>
                    </>
                  ) : null}
                </div>
              ) : null}

              {operation === 'movement' ? (
                canManage ? (
                  <form onSubmit={submitMovement} className="modal-form">
                    <Field label="Tipo" htmlFor="movement-kind"><select id="movement-kind" value={movementKind} onChange={(event) => setMovementKind(event.target.value as typeof movementKind)}><option value="manual_in">Entrada</option><option value="manual_out">Retiro</option><option value="transfer">Transferencia</option></select></Field>
                    <Field label={movementKind === 'transfer' ? 'Cuenta origen' : 'Cuenta'} htmlFor="source-account"><select id="source-account" value={sourceAccountId} onChange={(event) => setSourceAccountId(event.target.value)} required>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></Field>
                    {movementKind === 'transfer' ? <Field label="Cuenta destino" htmlFor="destination-account"><select id="destination-account" value={destinationAccountId} onChange={(event) => setDestinationAccountId(event.target.value)} required>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></Field> : null}
                    <Field label="Monto" htmlFor="movement-amount"><input id="movement-amount" type="number" min="0.01" step="0.01" value={movementAmount} onChange={(event) => setMovementAmount(event.target.value)} required /></Field>
                    <Field label="Motivo" htmlFor="movement-reason"><input id="movement-reason" value={movementReason} onChange={(event) => setMovementReason(event.target.value)} required /></Field>
                    <Button type="submit" loading={submitting}>Registrar movimiento</Button>
                  </form>
                ) : <Alert tone="error">Los movimientos de fondos requieren permisos administrativos.</Alert>
              ) : null}
            </section>
          </div>
        ) : null}
      </div>
    </StoreShell>
  );
}
