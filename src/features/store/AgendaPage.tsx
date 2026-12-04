import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Loading } from '../../components/ui';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchProductRequests, updateProductRequestStatus } from '../../services/commercialService';
import { readableError } from '../../services/inventoryService';
import type { ProductRequest } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

export function AgendaPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const canManage = role === 'store_admin' || role === 'store_manager';
  const [requests, setRequests] = useState<ProductRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setRequests(await fetchProductRequests(workspace.id));
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  return (
    <StoreShell>
      <div className="store-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Agenda</p>
            <h2>Solicitudes de productos</h2>
            <p className="muted">Códigos no registrados que aparecen durante las ventas.</p>
          </div>
        </header>
        {error ? <Alert tone="error">{error}</Alert> : null}
        {loading ? <Loading label="Cargando solicitudes…" /> : null}
        {!loading ? (
          <Card>
            <ul className="entity-list">
              {requests.map((request) => (
                <li key={request.id}>
                  <div><strong>{request.barcode ?? request.requested_name ?? 'Solicitud'}</strong><span>{new Date(request.created_at).toLocaleString('es-SV')}{request.notes ? ` · ${request.notes}` : ''}</span></div>
                  <span className="badge">{request.status === 'active' ? 'Pendiente' : 'Atendida'}</span>
                  {canManage && request.status === 'active' ? <Button variant="secondary" onClick={() => void updateProductRequestStatus(workspace.id, request.id, 'inactive').then(load)}>Atender</Button> : null}
                </li>
              ))}
              {requests.length === 0 ? <li><div><strong>No hay solicitudes pendientes</strong><span>Los códigos desconocidos escaneados aparecerán aquí si se registran.</span></div></li> : null}
            </ul>
          </Card>
        ) : null}
      </div>
    </StoreShell>
  );
}
