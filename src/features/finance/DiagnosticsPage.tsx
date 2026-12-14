import { useCallback, useEffect, useState } from 'react';
import { Alert, Card, Loading } from '../../components/ui';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchStorageStats, fetchWorkspaceDiagnostics, type StorageStats } from '../../services/financeService';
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
  const [storage, setStorage] = useState<StorageStats | null>(null);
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
      try {
        setStorage(await fetchStorageStats(workspace.id));
      } catch {
        setStorage(null);
      }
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
      {!loading && storage ? (
        <Card>
          <h3>Almacenamiento</h3>
          <ul className="entity-list">
            <li><div><strong>Tamaño de la base de datos</strong><span>{storage.database_size}</span></div></li>
            {Object.entries(storage.row_counts ?? {}).map(([name, count]) => (
              <li key={name}><div><strong>Registros · {name}</strong><span>{count}</span></div></li>
            ))}
            {Object.entries(storage.table_sizes ?? {}).map(([name, size]) => (
              <li key={`sz-${name}`}><div><strong>Tamaño tabla · {name}</strong><span>{size}</span></div></li>
            ))}
            <li><div><strong>Referencia de crecimiento</strong><span>{storage.monthly_reference}</span></div></li>
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
