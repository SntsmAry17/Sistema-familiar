import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Loading } from '../../components/ui';
import { formatQuantity } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchProductRequests, updateProductRequestStatus } from '../../services/commercialService';
import { fetchCatalog, readableError } from '../../services/inventoryService';
import type { CatalogProduct, ProductRequest } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

export function AgendaPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const canManage = role === 'store_admin' || role === 'store_manager';
  const [requests, setRequests] = useState<ProductRequest[]>([]);
  const [lowStock, setLowStock] = useState<CatalogProduct[]>([]);
  const [outStock, setOutStock] = useState<CatalogProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [requestRows, low, out] = await Promise.all([
        fetchProductRequests(workspace.id),
        fetchCatalog(workspace.id, { status: 'active', stockState: 'low', pageSize: 10, includeCosts: false }),
        fetchCatalog(workspace.id, { status: 'active', stockState: 'out', pageSize: 10, includeCosts: false }),
      ]);
      setRequests(requestRows);
      setLowStock(low.products);
      setOutStock(out.products);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const pendingRequests = requests.filter((request) => request.status === 'active');

  return (
    <StoreShell>
      <div className="store-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Agenda comercial</p>
            <h2>Pendientes</h2>
            <p className="muted">Productos por conseguir, existencias bajas y solicitudes registradas durante ventas.</p>
          </div>
        </header>
        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para consultar pendientes.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {loading ? <Loading label="Cargando pendientes…" /> : null}
        {!loading ? (
          <div className="agenda-grid">
            <Card>
              <div className="pos-section-heading"><h3>Productos agotados</h3><span className="badge stock-out">{outStock.length}</span></div>
              <ul className="entity-list">
                {outStock.map((product) => <li key={product.id}><div><strong>{product.name}</strong><span>{product.category?.name ?? 'Sin categoría'}</span></div><span className="badge stock-out">Agotado</span></li>)}
                {outStock.length === 0 ? <li><div><strong>No hay productos agotados</strong><span>La lista se actualiza con el inventario.</span></div></li> : null}
              </ul>
            </Card>

            <Card>
              <div className="pos-section-heading"><h3>Existencias bajas</h3><span className="badge stock-low">{lowStock.length}</span></div>
              <ul className="entity-list">
                {lowStock.map((product) => <li key={product.id}><div><strong>{product.name}</strong><span>{formatQuantity(product.stock)} {product.unit?.code ?? ''} disponibles</span></div><span className="badge stock-low">Prioritario</span></li>)}
                {lowStock.length === 0 ? <li><div><strong>No hay productos con existencias bajas</strong><span>Los productos por debajo del mínimo aparecerán aquí.</span></div></li> : null}
              </ul>
            </Card>

            <Card>
              <div className="pos-section-heading"><h3>Solicitudes de clientes</h3><span className="badge">{pendingRequests.length}</span></div>
              <ul className="entity-list">
                {pendingRequests.map((request) => (
                  <li key={request.id}>
                    <div><strong>{request.barcode ?? request.requested_name ?? 'Solicitud'}</strong><span>{new Date(request.created_at).toLocaleString('es-SV')}{request.notes ? ` · ${request.notes}` : ''}</span></div>
                    <span className="badge">Pendiente</span>
                    {canManage ? <Button variant="secondary" onClick={() => void updateProductRequestStatus(workspace.id, request.id, 'inactive').then(load)}>Atender</Button> : null}
                  </li>
                ))}
                {pendingRequests.length === 0 ? <li><div><strong>No hay solicitudes pendientes</strong><span>Los códigos desconocidos aparecerán aquí si se registran.</span></div></li> : null}
              </ul>
            </Card>

            <Card>
              <h3>Lista de compras</h3>
              <p className="muted">La lista consolidada por proveedor y día de visita se implementará en la Fase 4. Por ahora, revisa agotados y existencias bajas.</p>
              <span className="badge badge-pending">Pendiente</span>
            </Card>
          </div>
        ) : null}
      </div>
    </StoreShell>
  );
}
