import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Loading } from '../../components/ui';
import { formatMoney, formatQuantity } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  fetchProductRequests,
  fetchSupplierOrders,
  fetchSuppliers,
  updateProductRequestStatus,
} from '../../services/commercialService';
import { fetchCatalog, readableError } from '../../services/inventoryService';
import type { CatalogProduct, ProductRequest, Supplier, SupplierOrder } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

export function AgendaPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const canManage = role === 'store_admin' || role === 'store_manager';
  const [requests, setRequests] = useState<ProductRequest[]>([]);
  const [lowStock, setLowStock] = useState<CatalogProduct[]>([]);
  const [outStock, setOutStock] = useState<CatalogProduct[]>([]);
  const [orders, setOrders] = useState<SupplierOrder[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [requestRows, low, out, orderRows, supplierRows] = await Promise.all([
        fetchProductRequests(workspace.id),
        fetchCatalog(workspace.id, { status: 'active', stockState: 'low', pageSize: 10, includeCosts: false }),
        fetchCatalog(workspace.id, { status: 'active', stockState: 'out', pageSize: 10, includeCosts: false }),
        fetchSupplierOrders(workspace.id),
        fetchSuppliers(workspace.id),
      ]);
      setRequests(requestRows);
      setLowStock(low.products);
      setOutStock(out.products);
      setOrders(orderRows);
      setSuppliers(supplierRows);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const pendingRequests = requests.filter((request) => request.status === 'active');
  const openOrders = orders.filter((order) => order.status === 'pending' || order.status === 'ordered');
  const suppliersById = new Map(suppliers.map((supplier) => [supplier.id, supplier]));
  const scheduledSuppliers = suppliers.filter((supplier) => supplier.visit_days || supplier.order_days || supplier.delivery_days);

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
              <div className="pos-section-heading"><h3>Pedidos a proveedores</h3><span className="badge">{openOrders.length}</span></div>
              <ul className="entity-list">
                {openOrders.map((order) => {
                  const estimate = (order.items ?? []).reduce((sum, item) => sum + item.quantity * (item.unit_cost ?? 0), 0);
                  return (
                    <li key={order.id}>
                      <div>
                        <strong>{suppliersById.get(order.supplier_id ?? '')?.name ?? 'Sin proveedor'}</strong>
                        <span>
                          {`${order.items?.length ?? 0} líneas · estimado ${formatMoney(estimate)}`}
                          {order.expected_date ? ` · esperado ${order.expected_date}` : ''}
                        </span>
                      </div>
                      <span className="badge">{order.status === 'ordered' ? 'Ordenado' : 'Pendiente'}</span>
                    </li>
                  );
                })}
                {openOrders.length === 0 ? <li><div><strong>No hay pedidos abiertos</strong><span>Registra pedidos desde la sección Compras.</span></div></li> : null}
              </ul>
              <Link className="button button-secondary" to="/app/tienda/pedidos">Ir a pedidos</Link>
            </Card>

            <Card>
              <div className="pos-section-heading"><h3>Calendario de proveedores</h3><span className="badge">{scheduledSuppliers.length}</span></div>
              <ul className="entity-list">
                {scheduledSuppliers.map((supplier) => (
                  <li key={supplier.id}>
                    <div>
                      <strong>{supplier.name}</strong>
                      <span>
                        {[
                          supplier.visit_days ? `Visita: ${supplier.visit_days}` : null,
                          supplier.order_days ? `Pedido: ${supplier.order_days}` : null,
                          supplier.delivery_days ? `Entrega: ${supplier.delivery_days}` : null,
                        ].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                    <span className="badge">{supplier.payment_terms ?? 'Contado'}</span>
                  </li>
                ))}
                {scheduledSuppliers.length === 0 ? <li><div><strong>Sin calendario de proveedores</strong><span>Agrega días de visita, pedido o entrega al editar cada proveedor.</span></div></li> : null}
              </ul>
            </Card>
          </div>
        ) : null}
      </div>
    </StoreShell>
  );
}
