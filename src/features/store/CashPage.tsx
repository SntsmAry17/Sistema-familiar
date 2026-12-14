import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney, newIdempotencyKey } from '../../lib/inventory';
import { CASH_ACCOUNT_LABELS, CASH_MOVEMENT_LABELS, CASH_OUTFLOW_LABELS, canManageCash, canOperateSales } from '../../lib/pos';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  claimCashSessionControl,
  closeCashDay,
  closeVirtualShift,
  fetchCashMovements,
  fetchCashOperators,
  fetchExpenseCategories,
  openCashDay,
  openVirtualShift,
  recordCashMovement,
  registerCashOutflow,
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
  CashOutflowKind,
  CashRegisterOverview,
  StoreExpenseCategory,
} from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { useStoreCash } from './CashContext';
import { StoreShell } from './StoreShell';

type CashOperation = 'create' | 'openDay' | 'closeDay' | 'openShift' | 'closeShift' | 'outflow' | 'movement' | 'control';
type LegacyOperation = 'open' | 'close';
type OpeningEntryDraft = CashOpeningEntry & { key: string };
type FundAllocationDraft = CashFundAllocation & { key: string };

const nextKey = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const OPERATION_TITLES: Record<CashOperation, string> = {
  create: 'Nueva cuenta',
  openDay: 'Abrir la jornada',
  closeDay: 'Arqueo y cierre de jornada',
  openShift: 'Abrir turno',
  closeShift: 'Cerrar turno',
  outflow: 'Registrar salida de efectivo',
  movement: 'Transferencias y movimientos de fondos',
  control: 'Control del turno',
};

export function CashPage({
  movementsOnly = false,
  initialOperation = null,
  initialMovementKind = 'transfer',
}: {
  movementsOnly?: boolean;
  initialOperation?: CashOperation | LegacyOperation | null;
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
  const [operation, setOperation] = useState<CashOperation | null>(
    initialOperation === 'open' ? 'openDay' : initialOperation === 'close' ? 'closeDay' : initialOperation,
  );
  const [accountName, setAccountName] = useState('');
  const [accountDescription, setAccountDescription] = useState('');
  const [accountType, setAccountType] = useState<CashAccountType>('sales_drawer');
  const [selectedRegisterId, setSelectedRegisterId] = useState('');
  const [countedAmount, setCountedAmount] = useState('');
  const [dayNotes, setDayNotes] = useState('');
  const [cashEntries, setCashEntries] = useState<OpeningEntryDraft[]>([]);
  const [fundAllocations, setFundAllocations] = useState<FundAllocationDraft[]>([]);
  const [shiftNotes, setShiftNotes] = useState('');
  const [outflowKind, setOutflowKind] = useState<CashOutflowKind>('business_expense');
  const [outflowAmount, setOutflowAmount] = useState('');
  const [outflowBeneficiary, setOutflowBeneficiary] = useState('');
  const [outflowDescription, setOutflowDescription] = useState('');
  const [outflowCategory, setOutflowCategory] = useState('');
  const [expenseCategories, setExpenseCategories] = useState<StoreExpenseCategory[]>([]);
  const [movementKind, setMovementKind] = useState<'manual_in' | 'manual_out' | 'transfer'>(initialMovementKind);
  const [sourceAccountId, setSourceAccountId] = useState('');
  const [destinationAccountId, setDestinationAccountId] = useState('');
  const [movementAmount, setMovementAmount] = useState('');
  const [movementReason, setMovementReason] = useState('');
  const [controlReason, setControlReason] = useState('');
  const [targetOperatorId, setTargetOperatorId] = useState('');

  const registers = cash.registers;
  const accounts = cash.accounts;
  const dayState = cash.dayState;
  const funds = accounts.filter((account) => account.account_type !== 'sales_drawer' && !account.is_shared_cash);
  const movableAccounts = accounts.filter((account) => account.account_type !== 'sales_drawer' || account.is_shared_cash);
  const requestedRegister = registers.find((register) => register.cash_account_id === selectedRegisterId) ?? null;
  const selectedRegister = (requestedRegister
      && (operation !== 'openShift' || !requestedRegister.cash_session_id)
      && (operation !== 'closeShift' || requestedRegister.cash_session_id)
      ? requestedRegister
      : null)
    ?? (operation === 'openShift' ? registers.find((register) => !register.cash_session_id) : null)
    ?? (operation === 'closeShift' ? registers.find((register) => register.cash_session_id === cash.activeSession?.id) : null)
    ?? (operation === 'openShift' || operation === 'closeShift' || operation === 'control' ? null : registers[0])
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
      const [movementRows, operatorRows, categoryRows] = await Promise.all([
        fetchCashMovements(workspace.id, 100),
        canManage ? fetchCashOperators(workspace.id).catch(() => []) : Promise.resolve([]),
        fetchExpenseCategories(workspace.id).catch(() => []),
      ]);
      setMovements(movementRows);
      setOperators(operatorRows);
      setExpenseCategories(categoryRows);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoadingMovements(false);
    }
  }, [canManage, workspace.id]);

  useEffect(() => { void loadMovements(); }, [loadMovements]);

  useEffect(() => {
    setSelectedRegisterId((current) => current || registers.find((register) => register.cash_session_id === cash.activeSession?.id)?.cash_account_id || registers[0]?.cash_account_id || '');
    setSourceAccountId((current) => current || cash.sharedAccount?.id || movableAccounts[0]?.id || '');
    setDestinationAccountId((current) => current || funds[0]?.id || movableAccounts[1]?.id || '');
    setTargetOperatorId((current) => current || operators.find((operator) => operator.user_id !== cash.userId)?.user_id || '');
  }, [accounts, cash.activeSession?.id, cash.sharedAccount?.id, cash.userId, funds.length, movableAccounts.length, operators, registers]);

  const refreshAll = async () => {
    await Promise.all([cash.refresh(), loadMovements()]);
  };

  const beginOperation = (nextOperation: CashOperation, register?: CashRegisterOverview | null) => {
    setSelectedRegisterId(register?.cash_account_id ?? '');
    setCountedAmount('');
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
        current_balance: 0,
      });
      setAccountName('');
      setAccountDescription('');
      setOperation(null);
      setNotice(accountType === 'sales_drawer' ? 'Caja virtual creada.' : 'Fondo creado.');
      await refreshAll();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const submitOpenDay = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const result = await openCashDay({
        workspace_id: workspace.id,
        counted_amount: Number(countedAmount || 0),
        cash_entries: cashEntries.map(({ key: _key, ...entry }) => entry),
        fund_allocations: fundAllocations.map(({ key: _key, ...allocation }) => allocation),
        notes: dayNotes,
        idempotency_key: newIdempotencyKey(),
      });
      setCountedAmount('');
      setDayNotes('');
      setCashEntries([]);
      setFundAllocations([]);
      setOperation(null);
      setNotice(`Jornada abierta. Físico contado ${formatMoney(result.counted_amount)}${result.difference_amount ? ` · diferencia ${formatMoney(result.difference_amount)}` : ''}.`);
      await refreshAll();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const submitCloseDay = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const result = await closeCashDay({
        workspace_id: workspace.id,
        counted_amount: Number(countedAmount || 0),
        notes: dayNotes,
        idempotency_key: newIdempotencyKey(),
      });
      setCountedAmount('');
      setDayNotes('');
      setOperation(null);
      setNotice(`Jornada cerrada. Esperado ${formatMoney(result.expected_amount)} · diferencia ${formatMoney(result.difference_amount)}.`);
      await refreshAll();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const submitOpenShift = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedRegister || selectedRegister.cash_session_id) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await openVirtualShift({
        workspace_id: workspace.id,
        cash_account_id: selectedRegister.cash_account_id,
        notes: shiftNotes,
        idempotency_key: newIdempotencyKey(),
      });
      cash.selectSession(result.cash_session_id);
      setShiftNotes('');
      setOperation(null);
      setNotice(`Turno abierto en ${selectedRegister.name}. Todo el efectivo entra al cajón común de la tienda.`);
      await refreshAll();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const submitCloseShift = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedRegister?.cash_session_id) return;
    setSubmitting(true);
    setError(null);
    try {
      const summary = await closeVirtualShift({
        workspace_id: workspace.id,
        cash_session_id: selectedRegister.cash_session_id,
        notes: shiftNotes,
        idempotency_key: newIdempotencyKey(),
      });
      setShiftNotes('');
      setOperation(null);
      setNotice(`Turno cerrado. Neto del turno ${formatMoney(summary.net)} en ${summary.transaction_count} movimientos.`);
      await refreshAll();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const submitOutflow = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await registerCashOutflow({
        workspace_id: workspace.id,
        outflow_kind: outflowKind,
        amount: Number(outflowAmount || 0),
        beneficiary: outflowBeneficiary,
        description: outflowDescription,
        expense_category: outflowKind === 'business_expense' ? outflowCategory || undefined : undefined,
        cash_session_id: cash.activeSession?.id ?? null,
        idempotency_key: newIdempotencyKey(),
      });
      setOutflowAmount('');
      setOutflowBeneficiary('');
      setOutflowDescription('');
      setOperation(null);
      setNotice('Salida registrada sobre el efectivo general.');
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
        {register.cash_session_id ? (
          <>
            <span className="summary-value">{formatMoney(register.expected_amount)}</span>
            <span className="summary-label">Neto del turno</span>
            <p className="muted">Operador: <strong>{operatorLabel}</strong></p>
          </>
        ) : (
          <p className="muted">Último cierre: {register.last_closed_at ? new Date(register.last_closed_at).toLocaleString('es-SV') : 'sin turnos cerrados'}</p>
        )}
        <div className="cash-actions">
          {!register.cash_session_id ? <Button variant="secondary" disabled={!canOperate || !cash.dayOpen} onClick={() => beginOperation('openShift', register)}>Abrir turno</Button> : null}
          {register.cash_session_id && (isMine || canManage) ? <Button variant="secondary" onClick={() => { if (isMine) cash.selectSession(register.cash_session_id!); beginOperation('closeShift', register); }}>Cerrar turno</Button> : null}
          {register.cash_session_id && register.control_available !== false ? <Button variant="ghost" onClick={() => beginOperation('control', register)}>Control</Button> : null}
        </div>
      </Card>
    );
  };

  const fundAccountOptions = funds.map((account) => <option key={account.id} value={account.id}>{account.name}</option>);

  return (
    <StoreShell>
      <div className="store-page" data-scanner-dirty={Boolean(accountName || accountDescription || countedAmount || movementAmount || movementReason || dayNotes || shiftNotes || outflowAmount || outflowDescription || controlReason || cashEntries.length || fundAllocations.length)}>
        <header className="page-heading">
          <div>
            <p className="eyebrow">Caja y fondos</p>
            <h2>{movementsOnly ? 'Historial y movimientos' : 'Caja de la tienda'}</h2>
            <p className="muted">
              {cash.dayOpen
                ? `Jornada abierta${cash.activeSession ? ` · Turno: ${cash.activeSession.cash_account?.name ?? 'Caja'} · ${cash.userName}` : ''}`
                : 'La jornada está cerrada. Ábrela para operar las cajas virtuales.'}
            </p>
          </div>
          <div className="cash-actions">
            {!movementsOnly && canManage ? <Button variant="secondary" onClick={() => beginOperation('create')}>Nueva caja o fondo</Button> : null}
            {!movementsOnly && canManage ? <Button variant="secondary" disabled={movableAccounts.length === 0} onClick={() => beginOperation('movement')}>Transferencias</Button> : null}
            {!movementsOnly && canOperate ? <Button variant="secondary" onClick={() => beginOperation('outflow')}>Registrar salida</Button> : null}
            {!movementsOnly && canOperate && !cash.dayOpen ? <Button onClick={() => beginOperation('openDay')}>Abrir jornada</Button> : null}
            {!movementsOnly && canOperate && cash.dayOpen ? <Button onClick={() => beginOperation('closeDay')}>Cerrar jornada</Button> : null}
          </div>
        </header>

        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para administrar caja.</Alert> : null}
        {!canOperate ? <Alert tone="info">Tu rol permite consultar caja, pero no operar turnos.</Alert> : null}
        {error || cash.error ? <Alert tone="error">{error ?? cash.error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {pageLoading ? <Loading label="Cargando caja…" /> : null}

        {!pageLoading && !movementsOnly ? (
          <>
            <section className="dashboard-metrics" aria-label="Efectivo físico de la tienda">
              <Card className="metric-card"><strong>{formatMoney(dayState?.available ?? cash.sharedAccount?.current_balance ?? 0)}</strong><small>Disponible (efectivo general)</small></Card>
              <Card className="metric-card"><strong>{formatMoney(dayState?.reserved ?? 0)}</strong><small>Reservado en fondos</small></Card>
              <Card className="metric-card"><strong>{formatMoney(dayState?.physical ?? 0)}</strong><small>Efectivo físico total</small></Card>
              <Card className="metric-card"><strong>{dayState?.day ? (dayState.day.is_quick ? 'Adicional' : 'Abierta') : 'Cerrada'}</strong><small>Jornada{dayState?.day ? ` desde ${new Date(dayState.day.opened_at).toLocaleTimeString('es-SV', { hour: '2-digit', minute: '2-digit' })}` : ''}</small></Card>
            </section>

            <section className="cash-account-grid" aria-label="Cajas virtuales">
              {registers.map(renderRegisterCard)}
              {registers.length === 0 ? (
                <Card className="cash-account-card">
                  <h3>No hay cajas virtuales</h3>
                  <p className="muted">Las cajas virtuales identifican al operador y su turno; el dinero siempre cae al efectivo común.</p>
                  {canManage ? <Button onClick={() => beginOperation('create')}>Nueva caja virtual</Button> : null}
                </Card>
              ) : null}
            </section>

            <Card>
              <div className="pos-section-heading">
                <h3>Fondos reservados</h3>
                <span className="badge">{funds.length} fondos</span>
              </div>
              <div className="summary-grid">
                {funds.map((account) => <Card key={account.id} className="metric-card"><strong>{formatMoney(account.current_balance)}</strong><small>{account.name}</small><span className="badge">{CASH_ACCOUNT_LABELS[account.account_type]}</span></Card>)}
                {funds.length === 0 ? <p className="muted">Crea fondos de distribuidores, reserva o banco para apartar dinero del efectivo disponible.</p> : null}
              </div>
            </Card>
          </>
        ) : null}

        {!pageLoading ? (
          <Card>
            <div className="pos-section-heading"><h3>Historial monetario</h3><span className="badge">{movements.length} movimientos</span></div>
            <div className="table-wrap"><table>
              <thead><tr><th>Fecha</th><th>Cuenta</th><th>Turno</th><th>Tipo</th><th>Monto</th><th>Relacionada</th><th>Motivo</th></tr></thead>
              <tbody>
                {movements.map((movement) => (
                  <tr key={movement.id}>
                    <td>{new Date(movement.created_at).toLocaleString('es-SV')}</td>
                    <td>{accountNameById.get(movement.cash_account_id) ?? 'Cuenta'}</td>
                    <td>{movement.register_account_id ? accountNameById.get(movement.register_account_id) : '—'}</td>
                    <td>{movement.outflow_kind ? CASH_OUTFLOW_LABELS[movement.outflow_kind] : CASH_MOVEMENT_LABELS[movement.movement_type]}</td>
                    <td>{formatMoney(movement.amount)}</td>
                    <td>{movement.related_account_id ? accountNameById.get(movement.related_account_id) : '—'}</td>
                    <td>{movement.reason}</td>
                  </tr>
                ))}
                {movements.length === 0 ? <tr><td colSpan={7}>No hay movimientos monetarios.</td></tr> : null}
              </tbody>
            </table></div>
          </Card>
        ) : null}

        {operation ? (
          <div className="modal-backdrop" role="presentation">
            <section className="modal-card" role="dialog" aria-modal="true" aria-label={OPERATION_TITLES[operation]}>
              <div className="modal-header">
                <div>
                  <h2>{OPERATION_TITLES[operation]}</h2>
                  <p className="muted">
                    {operation === 'openDay' ? 'Cuenta todo el efectivo físico de la tienda (cajón + fondos) una sola vez.'
                      : operation === 'closeDay' ? 'Conteo único del efectivo físico total; la diferencia queda auditada.'
                      : operation === 'openShift' ? 'El turno solo identifica quién opera la caja; no requiere conteo.'
                      : operation === 'closeShift' ? 'El cierre de turno es informativo: no hay conteo de efectivo.'
                      : 'Completa solo los datos necesarios.'}
                  </p>
                </div>
                <Button variant="ghost" onClick={() => setOperation(null)}>Cerrar</Button>
              </div>

              {operation === 'create' ? (
                canManage ? (
                  <form onSubmit={createAccount} className="modal-form">
                    <Field label="Nombre" htmlFor="account-name"><input id="account-name" value={accountName} onChange={(event) => setAccountName(event.target.value)} required /></Field>
                    <Field label="Descripción" htmlFor="account-description"><input id="account-description" value={accountDescription} onChange={(event) => setAccountDescription(event.target.value)} placeholder="Ubicación, turno o propósito" /></Field>
                    <Field label="Tipo" htmlFor="account-type"><select id="account-type" value={accountType} onChange={(event) => setAccountType(event.target.value as CashAccountType)}>{Object.entries(CASH_ACCOUNT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
                    <p className="muted">{accountType === 'sales_drawer' ? 'La caja virtual no guarda dinero: identifica al operador y su turno.' : 'El fondo aparta dinero del efectivo disponible.'}</p>
                    <Button type="submit" loading={submitting}>Crear cuenta</Button>
                  </form>
                ) : <Alert tone="error">Solo administración puede crear cuentas.</Alert>
              ) : null}

              {operation === 'openDay' ? (
                <form onSubmit={submitOpenDay} className="modal-form">
                  {dayState?.last_closed_day ? (
                    <dl className="definition-list">
                      <div><dt>Último cierre</dt><dd>{new Date(dayState.last_closed_day.closed_at).toLocaleString('es-SV')}</dd></div>
                      <div><dt>Contado al cerrar</dt><dd>{formatMoney(dayState.last_closed_day.closing_counted)}</dd></div>
                      <div><dt>Movimientos tras el cierre</dt><dd>{formatMoney(dayState.post_close_movements ?? 0)}</dd></div>
                      <div><dt>Esperado ahora</dt><dd>{formatMoney(dayState.expected_physical)}</dd></div>
                    </dl>
                  ) : null}
                  <Field label="Efectivo físico total contado" htmlFor="day-counted"><input id="day-counted" type="number" min="0" step="0.01" value={countedAmount} onChange={(event) => setCountedAmount(event.target.value)} required autoFocus /></Field>

                  <div className="pos-section-heading"><h3>Dinero adicional</h3><Button type="button" variant="secondary" onClick={() => setCashEntries((current) => [...current, { key: nextKey(), amount: 0, source_account_id: null, reason: 'Entrada adicional', included_in_count: true }])}>Agregar entrada</Button></div>
                  {cashEntries.map((entry, index) => (
                    <div className="cash-session-strip" key={entry.key}>
                      <input aria-label="Monto de entrada" type="number" min="0.01" step="0.01" value={entry.amount} onChange={(event) => setCashEntries((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, amount: Number(event.target.value || 0) } : item))} />
                      <select aria-label="Origen" value={entry.source_account_id ?? ''} onChange={(event) => setCashEntries((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, source_account_id: event.target.value || null } : item))}><option value="">Efectivo externo</option>{canManage ? funds.map((account) => <option key={account.id} value={account.id}>{account.name}</option>) : null}</select>
                      <label><input type="checkbox" checked={entry.included_in_count} onChange={(event) => setCashEntries((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, included_in_count: event.target.checked } : item))} /> Ya estaba contada</label>
                      <Button type="button" variant="ghost" onClick={() => setCashEntries((current) => current.filter((item) => item.key !== entry.key))}>Quitar</Button>
                    </div>
                  ))}

                  <div className="pos-section-heading"><h3>Reservar en fondos</h3><Button type="button" variant="secondary" disabled={funds.length === 0} onClick={() => setFundAllocations((current) => [...current, { key: nextKey(), destination_account_id: funds[0]?.id ?? '', amount: 0, source: 'cash', reason: 'Reserva de apertura' }])}>Agregar reserva</Button></div>
                  {fundAllocations.map((allocation, index) => (
                    <div className="cash-session-strip" key={allocation.key}>
                      <input aria-label="Monto reservado" type="number" min="0.01" step="0.01" value={allocation.amount} onChange={(event) => setFundAllocations((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, amount: Number(event.target.value || 0) } : item))} />
                      <select aria-label="Fondo destino" value={allocation.destination_account_id} onChange={(event) => setFundAllocations((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, destination_account_id: event.target.value } : item))}>{fundAccountOptions}</select>
                      <select aria-label="Origen de la reserva" value={allocation.source} onChange={(event) => setFundAllocations((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, source: event.target.value as 'cash' | 'external' } : item))}><option value="cash">Desde el efectivo</option><option value="external">Dinero externo</option></select>
                      <Button type="button" variant="ghost" onClick={() => setFundAllocations((current) => current.filter((item) => item.key !== allocation.key))}>Quitar</Button>
                    </div>
                  ))}

                  <Field label="Notas" htmlFor="day-open-notes"><input id="day-open-notes" value={dayNotes} onChange={(event) => setDayNotes(event.target.value)} /></Field>
                  <Button type="submit" loading={submitting} disabled={!canOperate}>Abrir jornada</Button>
                </form>
              ) : null}

              {operation === 'closeDay' ? (
                <form onSubmit={submitCloseDay} className="modal-form">
                  <dl className="definition-list">
                    <div><dt>Disponible (efectivo general)</dt><dd>{formatMoney(dayState?.available ?? 0)}</dd></div>
                    <div><dt>Reservado en fondos</dt><dd>{formatMoney(dayState?.reserved ?? 0)}</dd></div>
                    <div><dt>Esperado físico total</dt><dd>{formatMoney(dayState?.physical ?? 0)}</dd></div>
                  </dl>
                  <Field label="Efectivo físico total contado" htmlFor="day-close-counted"><input id="day-close-counted" type="number" min="0" step="0.01" value={countedAmount} onChange={(event) => setCountedAmount(event.target.value)} required autoFocus /></Field>
                  {countedAmount !== '' && dayState ? <div className={`summary-line ${Number(countedAmount) === dayState.physical ? '' : 'text-danger'}`}><span>Diferencia</span><strong>{formatMoney(Number(countedAmount) - dayState.physical)}</strong></div> : null}
                  <Field label="Notas del cierre" htmlFor="day-close-notes"><input id="day-close-notes" value={dayNotes} onChange={(event) => setDayNotes(event.target.value)} /></Field>
                  <Button type="submit" loading={submitting} disabled={!canOperate}>Cerrar jornada</Button>
                </form>
              ) : null}

              {operation === 'openShift' && !cash.dayOpen ? <Alert tone="info">Abre primero la jornada comercial para poder abrir turnos.</Alert> : null}
              {operation === 'openShift' && cash.dayOpen && !selectedRegister ? <Alert tone="info">No hay cajas virtuales libres para abrir un turno.</Alert> : null}

              {operation === 'openShift' && cash.dayOpen && selectedRegister ? (
                <form onSubmit={submitOpenShift} className="modal-form">
                  <Field label="Caja virtual" htmlFor="shift-register"><select id="shift-register" value={selectedRegister.cash_account_id} onChange={(event) => setSelectedRegisterId(event.target.value)}>{registers.filter((register) => !register.cash_session_id).map((register) => <option key={register.cash_account_id} value={register.cash_account_id}>{register.name}</option>)}</select></Field>
                  <p className="muted">Operador: <strong>{cash.userName}</strong>. Las ventas de este turno se registran a tu nombre y el efectivo cae al cajón común.</p>
                  <Field label="Notas" htmlFor="shift-notes"><input id="shift-notes" value={shiftNotes} onChange={(event) => setShiftNotes(event.target.value)} /></Field>
                  <Button type="submit" loading={submitting} disabled={!canOperate}>Abrir turno</Button>
                </form>
              ) : null}

              {operation === 'closeShift' && !selectedRegister?.cash_session_id ? <Alert tone="info">No hay un turno disponible para cerrar.</Alert> : null}

              {operation === 'closeShift' && selectedRegister?.cash_session_id ? (
                <form onSubmit={submitCloseShift} className="modal-form">
                  <dl className="definition-list">
                    <div><dt>Caja virtual</dt><dd>{selectedRegister.name}</dd></div>
                    <div><dt>Operador</dt><dd>{selectedRegister.operator_name ?? 'Sin asignar'}</dd></div>
                    <div><dt>Neto del turno</dt><dd>{formatMoney(selectedRegister.expected_amount)}</dd></div>
                  </dl>
                  <p className="muted">El efectivo físico se cuadra al cerrar la jornada, no por turno.</p>
                  <Field label="Notas del cierre" htmlFor="shift-close-notes"><input id="shift-close-notes" value={shiftNotes} onChange={(event) => setShiftNotes(event.target.value)} /></Field>
                  <Button type="submit" loading={submitting} disabled={!canOperate}>Cerrar turno</Button>
                </form>
              ) : null}

              {operation === 'outflow' ? (
                canOperate ? (
                  <form onSubmit={submitOutflow} className="modal-form">
                    <Field label="Tipo de salida" htmlFor="outflow-kind"><select id="outflow-kind" value={outflowKind} onChange={(event) => setOutflowKind(event.target.value as CashOutflowKind)}>{Object.entries(CASH_OUTFLOW_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
                    <Field label="Monto" htmlFor="outflow-amount"><input id="outflow-amount" type="number" min="0.01" step="0.01" value={outflowAmount} onChange={(event) => setOutflowAmount(event.target.value)} required autoFocus /></Field>
                    {outflowKind === 'business_expense' ? (
                      <Field label="Categoría de gasto" htmlFor="outflow-category">
                        <input id="outflow-category" list="expense-categories" value={outflowCategory} onChange={(event) => setOutflowCategory(event.target.value)} placeholder="Electricidad, Transporte…" />
                        <datalist id="expense-categories">
                          {expenseCategories.map((category) => <option key={category.id} value={category.name} />)}
                        </datalist>
                      </Field>
                    ) : null}
                    <Field label="Beneficiario (opcional)" htmlFor="outflow-beneficiary"><input id="outflow-beneficiary" value={outflowBeneficiary} onChange={(event) => setOutflowBeneficiary(event.target.value)} placeholder="Proveedor, familiar, dueño…" /></Field>
                    <Field label="Descripción (opcional)" htmlFor="outflow-description"><input id="outflow-description" value={outflowDescription} onChange={(event) => setOutflowDescription(event.target.value)} placeholder="Para qué sale el dinero" /></Field>
                    <p className="muted">La salida descuenta del efectivo general disponible ({formatMoney(dayState?.available ?? 0)}).</p>
                    <Button type="submit" loading={submitting}>Registrar salida</Button>
                  </form>
                ) : <Alert tone="error">Tu rol no permite registrar salidas.</Alert>
              ) : null}

              {operation === 'control' && !selectedRegister?.cash_session_id ? <Alert tone="info">No hay un turno disponible para administrar.</Alert> : null}

              {operation === 'control' && selectedRegister?.cash_session_id ? (
                <div className="modal-form">
                  <dl className="definition-list">
                    <div><dt>Caja virtual</dt><dd>{selectedRegister.name}</dd></div>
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
                    <Field label="Tipo" htmlFor="movement-kind"><select id="movement-kind" value={movementKind} onChange={(event) => setMovementKind(event.target.value as typeof movementKind)}><option value="manual_in">Entrada externa</option><option value="manual_out">Retiro de fondo</option><option value="transfer">Transferencia</option></select></Field>
                    <Field label={movementKind === 'transfer' ? 'Cuenta origen' : 'Cuenta'} htmlFor="source-account"><select id="source-account" value={sourceAccountId} onChange={(event) => setSourceAccountId(event.target.value)} required>{movableAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}{account.is_shared_cash ? ' (efectivo general)' : ''}</option>)}</select></Field>
                    {movementKind === 'transfer' ? <Field label="Cuenta destino" htmlFor="destination-account"><select id="destination-account" value={destinationAccountId} onChange={(event) => setDestinationAccountId(event.target.value)} required>{movableAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}{account.is_shared_cash ? ' (efectivo general)' : ''}</option>)}</select></Field> : null}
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
