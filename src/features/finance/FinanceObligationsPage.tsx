import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney, newIdempotencyKey } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  fetchFinanceAccounts,
  fetchFinanceObligations,
  payFinanceObligation,
  saveFinanceObligation,
} from '../../services/financeService';
import { readableError } from '../../services/inventoryService';
import type { FinanceAccount, FinanceObligation, FinanceObligationFrequency } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { canWriteFinance } from './FinanceNav';

const FREQUENCY_LABELS: Record<FinanceObligationFrequency, string> = {
  once: 'Único',
  weekly: 'Semanal',
  monthly: 'Mensual',
  yearly: 'Anual',
};

export function FinanceObligationsPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const canWrite = canWriteFinance(role);
  const [obligations, setObligations] = useState<FinanceObligation[]>([]);
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [frequency, setFrequency] = useState<FinanceObligationFrequency>('once');
  const [installmentAmount, setInstallmentAmount] = useState('');
  const [interestAmount, setInterestAmount] = useState('');
  const [payId, setPayId] = useState('');
  const [payAccount, setPayAccount] = useState('');
  const [payAmount, setPayAmount] = useState('');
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
      const [obligationRows, accountRows] = await Promise.all([
        fetchFinanceObligations(workspace.id),
        fetchFinanceAccounts(workspace.id),
      ]);
      setObligations(obligationRows);
      setAccounts(accountRows);
      setPayAccount((current) => current || accountRows[0]?.id || '');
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
      await saveFinanceObligation({
        workspace_id: workspace.id,
        name,
        original_amount: Number(amount || 0),
        due_date: dueDate || undefined,
        frequency,
        installment_amount: installmentAmount ? Number(installmentAmount) : undefined,
        interest_amount: interestAmount ? Number(interestAmount) : undefined,
      });
      setNotice('Obligación registrada.');
      setName('');
      setAmount('');
      setDueDate('');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const pay = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await payFinanceObligation({
        workspace_id: workspace.id,
        obligation_id: payId,
        account_id: payAccount,
        amount: Number(payAmount || 0),
        idempotency_key: newIdempotencyKey(),
      });
      setNotice('Abono registrado.');
      setPayId('');
      setPayAmount('');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const active = obligations.filter((obligation) => obligation.status === 'active');
  const settled = obligations.filter((obligation) => obligation.status !== 'active');
  const paying = obligations.find((obligation) => obligation.id === payId);

  return (
    <div className="store-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Finanzas</p>
          <h2>Obligaciones y deudas</h2>
          <p className="muted">Préstamos, cuotas y pagos pendientes; los abonos salen de una cuenta.</p>
        </div>
      </header>
      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para gestionar obligaciones.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {loading ? <Loading label="Cargando obligaciones…" /> : null}

      {!loading ? (
        <div className="settings-grid">
          {canWrite ? (
            <Card>
              <h3>Nueva obligación</h3>
              <form onSubmit={submit}>
                <Field label="Nombre" htmlFor="fo-name"><input id="fo-name" value={name} onChange={(event) => setName(event.target.value)} required /></Field>
                <Field label="Monto total" htmlFor="fo-amount"><input id="fo-amount" type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
                <Field label="Vencimiento" htmlFor="fo-due"><input id="fo-due" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></Field>
                <Field label="Frecuencia" htmlFor="fo-frequency">
                  <select id="fo-frequency" value={frequency} onChange={(event) => setFrequency(event.target.value as FinanceObligationFrequency)}>
                    {(Object.keys(FREQUENCY_LABELS) as FinanceObligationFrequency[]).map((entry) => <option key={entry} value={entry}>{FREQUENCY_LABELS[entry]}</option>)}
                  </select>
                </Field>
                <Field label="Cuota (opcional)" htmlFor="fo-installment"><input id="fo-installment" type="number" min="0.01" step="0.01" value={installmentAmount} onChange={(event) => setInstallmentAmount(event.target.value)} /></Field>
                <Field label="Intereses conocidos (opcional)" htmlFor="fo-interest"><input id="fo-interest" type="number" min="0" step="0.01" value={interestAmount} onChange={(event) => setInterestAmount(event.target.value)} /></Field>
                <Button type="submit">Registrar obligación</Button>
              </form>
            </Card>
          ) : null}
          <Card>
            <h3>Pendientes</h3>
            <ul className="entity-list">
              {active.map((obligation) => (
                <li key={obligation.id}>
                  <div>
                    <strong>{obligation.name}</strong>
                    <span>
                      Abonado {formatMoney(obligation.paid_amount)} de {formatMoney(obligation.original_amount)}
                      {obligation.due_date ? ` · vence ${obligation.due_date}` : ''}
                      {obligation.frequency ? ` · ${FREQUENCY_LABELS[obligation.frequency]}` : ''}
                      {obligation.installment_amount != null ? ` · cuota ${formatMoney(obligation.installment_amount)}` : ''}
                      {obligation.interest_amount != null ? ` · interés ${formatMoney(obligation.interest_amount)}` : ''}
                    </span>
                  </div>
                  <span className="badge badge-pending">{formatMoney(obligation.original_amount - obligation.paid_amount)}</span>
                  {canWrite ? <Button type="button" variant="secondary" onClick={() => { setPayId(obligation.id); setPayAmount(String(obligation.original_amount - obligation.paid_amount)); }}>Abonar</Button> : null}
                </li>
              ))}
              {active.length === 0 ? <li><div><strong>Sin obligaciones pendientes</strong></div></li> : null}
            </ul>
          </Card>
          {paying ? (
            <Card>
              <h3>Abonar: {paying.name}</h3>
              <p className="muted">Pendiente: {formatMoney(paying.original_amount - paying.paid_amount)}</p>
              <form onSubmit={pay}>
                <Field label="Cuenta que paga" htmlFor="fop-account">
                  <select id="fop-account" value={payAccount} onChange={(event) => setPayAccount(event.target.value)} required>
                    {accounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {formatMoney(account.current_balance)}</option>)}
                  </select>
                </Field>
                <Field label="Monto" htmlFor="fop-amount"><input id="fop-amount" type="number" min="0.01" max={paying.original_amount - paying.paid_amount} step="0.01" value={payAmount} onChange={(event) => setPayAmount(event.target.value)} required /></Field>
                <div className="button-row">
                  <Button type="submit">Abonar</Button>
                  <Button type="button" variant="secondary" onClick={() => setPayId('')}>Cancelar</Button>
                </div>
              </form>
            </Card>
          ) : null}
          <Card>
            <h3>Saldadas</h3>
            <ul className="entity-list">
              {settled.map((obligation) => (
                <li key={obligation.id}>
                  <div><strong>{obligation.name}</strong><span>{formatMoney(obligation.original_amount)}</span></div>
                  <span className="badge">Saldada</span>
                </li>
              ))}
              {settled.length === 0 ? <li><div><strong>Sin historial</strong></div></li> : null}
            </ul>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
