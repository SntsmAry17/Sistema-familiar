import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  createWorkspaceBackup,
  deleteWorkspaceBackup,
  downloadWorkspaceBackup,
  fetchWorkspaceBackups,
} from '../../services/financeService';
import { readableError } from '../../services/inventoryService';
import type { WorkspaceBackup } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { canWriteFinance } from './FinanceNav';
import { canManageInventory } from '../../lib/inventory';

export function BackupPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const canWrite = workspace.type === 'store' ? canManageInventory(role) : canWriteFinance(role);
  const [backups, setBackups] = useState<WorkspaceBackup[]>([]);
  const [label, setLabel] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setBackups(await fetchWorkspaceBackups(workspace.id));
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
    setBusy(true);
    try {
      const result = await createWorkspaceBackup(workspace.id, label || undefined);
      setNotice(`Respaldo «${result.label}» archivado.`);
      setLabel('');
      await load();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setBusy(false);
    }
  };

  const download = async (backup: WorkspaceBackup) => {
    setError(null);
    try {
      const snapshot = await downloadWorkspaceBackup(backup.id);
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${backup.label.replace(/[^a-z0-9_-]+/gi, '_')}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(readableError(err));
    }
  };

  const remove = async (backup: WorkspaceBackup) => {
    if (!window.confirm(`Eliminar el respaldo «${backup.label}»?`)) return;
    setError(null);
    try {
      await deleteWorkspaceBackup(backup.id);
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  return (
    <div className="store-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Administración</p>
          <h2>Respaldos</h2>
          <p className="muted">Snapshots archivados del espacio, descargables como archivo JSON.</p>
        </div>
      </header>
      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para gestionar respaldos.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {loading ? <Loading label="Cargando respaldos…" /> : null}

      {!loading ? (
        <div className="settings-grid">
          {canWrite ? (
            <Card>
              <h3>Nuevo respaldo</h3>
              <form onSubmit={submit}>
                <Field label="Etiqueta" htmlFor="bk-label"><input id="bk-label" value={label} onChange={(event) => setLabel(event.target.value)} placeholder={`Respaldo ${new Date().toISOString().slice(0, 10)}`} /></Field>
                <Button type="submit" disabled={busy}>{busy ? 'Generando…' : 'Crear respaldo'}</Button>
              </form>
            </Card>
          ) : null}
          <Card>
            <h3>Respaldos archivados</h3>
            <ul className="entity-list">
              {backups.map((backup) => (
                <li key={backup.id}>
                  <div>
                    <strong>{backup.label}</strong>
                    <span>{new Date(backup.created_at).toLocaleString()}</span>
                  </div>
                  {canWrite ? (
                    <div className="button-row">
                      <Button type="button" variant="secondary" onClick={() => void download(backup)}>Descargar</Button>
                      <Button type="button" variant="secondary" onClick={() => void remove(backup)}>Eliminar</Button>
                    </div>
                  ) : null}
                </li>
              ))}
              {backups.length === 0 ? <li><div><strong>Sin respaldos archivados</strong></div></li> : null}
            </ul>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
