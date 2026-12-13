import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney, newIdempotencyKey } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  fetchCashAccounts,
  fetchSupplierDebts,
  fetchSupplierPayments,
  fetchSuppliers,
  registerSupplierPayment,
} from '../../services/commercialService';
import { readableError } from '../../services/inventoryService';
import type { CashAccount, Supplier, SupplierDebt, SupplierPayment } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

export function SupplierDebtsPage() {
  const { workspace } = useWorkspaceOutletContext();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [accounts, setAccounts] = useState<CashAccount[]>([]);
  const [debts, setDebts] = useState<SupplierDebt[]>([]);
  const [payments, setPayments] = useState<SupplierPayment[]>([]);
  const [debtId, setDebtId] = useState('');
  const [amount, setAmount] = useState('');
  const [cashAccountId, setCashAccountId] = useState('');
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
      const [supplierRows, accountRows, debtRows, paymentRows] = await Promise.all([
        fetchSuppliers(workspace.id, true),
        fetchCashAccounts(workspace.id),
        fetchSupplierDebts(workspace.id),
        fetchSupplierPayments(workspace.id),
      ]);
      setSuppliers(supplierRows);
      setAccounts(accountRows);
      setDebts(debtRows);
      setPayments(paymentRows);
      setDebtId((current) => current || debtRows.find((debt) => debt.status === 'active')?.id || '');
      setCashAccountId((current) => current || accountRows.find((account) => account.is_shared_cash)?.id || accountRows[0]?.id || '');
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const supplierById = useMemo(() => new Map(suppliers.map((supplier) => [supplier.id, supplier])), [suppliers]);
  const activeDebts = debts.filter((debt) => debt.status === 'active');
  const selectedDebt = debts.find((debt) => debt.id === debtId);
  const remaining = selectedDebt ? selectedDebt.original_amount - selectedDebt.paid_amount : 0;
  const payableAccounts = accounts.filter((account) => account.status === 'active' && (account.is_shared_cash || account.account_type !== 'sales_drawer'));
  const totalPending = activeDebts.reduce((sum, debt) => sum + (debt.original_amount - debt.paid_amount), 0);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await registerSupplierPayment({
        workspace_id: workspace.id,
        supplier_debt_id: debtId,
        amount: Number(amount || 0),
        cash_account_id: cashAccountId,
        notes,
        idempotency_key: newIdempotencyKey(),
      });
      setNotice('Abono registrado.');
      setAmount('');
      setNotes('');
      await load();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <StoreShell>
      <div className="store-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Compras</p>
            <h2>Cuentas por pagar</h2>
            <p className="muted">Total pendiente a proveedores: {formatMoney(totalPending)}. Los abonos salen de una cuenta física, nunca de una caja virtual.</p>
          </div>
        </header>
        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para gestionar deudas.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {loading ? <Loading label="Cargando cuentas…" /> : null}

        {!loading ? (
          <div className="settings-grid">
            <Card>
              <h3>Registrar abono</h3>
              <form onSubmit={submit}>
                <Field label="Deuda" htmlFor="supplier-debt">
                  <select id="supplier-debt" value={debtId} onChange={(event) => setDebtId(event.target.value)} required>
                    {activeDebts.map((debt) => (
                      <option key={debt.id} value={debt.id}>
                        {supplierById.get(debt.supplier_id)?.name ?? 'Proveedor'} · pendiente {formatMoney(debt.original_amount - debt.paid_amount)}
                      </option>
                    ))}
                  </select>
                </Field>
                {activeDebts.length === 0 ? <Alert tone="info">No hay deudas pendientes.</Alert> : null}
                <Field label="Monto del abono" htmlFor="supplier-payment-amount">
                  <input id="supplier-payment-amount" type="number" min="0.01" max={remaining || undefined} step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} required />
                </Field>
                <Field label="Cuenta que paga" htmlFor="supplier-payment-account">
                  <select id="supplier-payment-account" value={cashAccountId} onChange={(event) => setCashAccountId(event.target.value)} required>
                    {payableAccounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {formatMoney(account.current_balance)}</option>)}
                  </select>
                </Field>
                <Field label="Notas" htmlFor="supplier-payment-notes"><input id="supplier-payment-notes" value={notes} onChange={(event) => setNotes(event.target.value)} /></Field>
                <Button type="submit" disabled={saving || !selectedDebt || !cashAccountId}>{saving ? 'Registrando…' : 'Abonar'}</Button>
              </form>
            </Card>
            <Card>
              <h3>Deudas</h3>
              <ul className="entity-list">
                {debts.map((debt) => (
                  <li key={debt.id}>
                    <div>
                      <strong>{supplierById.get(debt.supplier_id)?.name ?? 'Proveedor'}</strong>
                      <span>
                        {`Original ${formatMoney(debt.original_amount)} · abonado ${formatMoney(debt.paid_amount)}`}
                        {debt.due_date ? ` · vence ${debt.due_date}` : ''}
                      </span>
                    </div>
                    {debt.status === 'active'
                      ? <span className="badge badge-pending">Pendiente {formatMoney(debt.original_amount - debt.paid_amount)}</span>
                      : <span className="badge">Saldada</span>}
                  </li>
                ))}
                {debts.length === 0 ? <li><div><strong>Sin deudas registradas</strong></div></li> : null}
              </ul>
            </Card>
            <Card>
              <h3>Historial de abonos</h3>
              <ul className="entity-list">
                {payments.map((payment) => (
                  <li key={payment.id}>
                    <div>
                      <strong>{supplierById.get(payment.supplier_id)?.name ?? 'Proveedor'}</strong>
                      <span>{new Date(payment.created_at).toLocaleString()}{payment.notes ? ` · ${payment.notes}` : ''}</span>
                    </div>
                    <span className="badge">{formatMoney(payment.amount)}</span>
                  </li>
                ))}
                {payments.length === 0 ? <li><div><strong>Sin abonos registrados</strong></div></li> : null}
              </ul>
            </Card>
          </div>
        ) : null}
      </div>
    </StoreShell>
  );
}
