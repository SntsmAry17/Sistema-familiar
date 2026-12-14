import { useCallback, useEffect, useState } from 'react';
import { Alert, Card, Loading } from '../../components/ui';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchWorkspaceDiagnostics } from '../../services/financeService';
import { readableError } from '../../services/inventoryService';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';

const LABELS: Record<string, string> = {
  is_test: 'Espacio de pruebas',
  open_cash_days: 'Jornadas abiertas',
  open_cash_sessions: 'Turnos abiertos',
  receivables_pending: 'Cuentas por cobrar pendientes',
  supplier_debts_pending: 'Cuentas por pagar pendientes',
  supplier_orders_pending: 'Pedidos pendientes',
  recharge_ops_pending: 'Recargas pendientes',
  products_without_stock: 'Productos sin existencias',
  finance_movements_count: 'Movimientos financieros',
  obligations_pending: 'Obligaciones pendientes',
  backups_count: 'Respaldos archivados',
  last_backup_at: 'Último respaldo',
};

export function DiagnosticsPage() {
  const { workspace } = useWorkspaceOutletContext();
  const [diagnostics, setDiagnostics] = useState<Record<string, string | number | boolean | null> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setDiagnostics(await fetchWorkspaceDiagnostics(workspace.id));
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="store-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Administración</p>
          <h2>Diagnóstico</h2>
          <p className="muted">Estado operativo y pendientes del espacio actual.</p>
        </div>
      </header>
      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para ejecutar diagnósticos.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {loading ? <Loading label="Ejecutando diagnóstico…" /> : null}
      {!loading && diagnostics ? (
        <Card>
          <h3>Resultados</h3>
          <ul className="entity-list">
            {Object.entries(LABELS).map(([key, label]) => (
              <li key={key}>
                <div>
                  <strong>{label}</strong>
                  <span>{diagnostics[key] === null || diagnostics[key] === undefined ? '—' : String(diagnostics[key])}</span>
                </div>
              </li>
            ))}
            <li>
              <div>
                <strong>Generado</strong>
                <span>{String(diagnostics.generated_at)}</span>
              </div>
            </li>
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
