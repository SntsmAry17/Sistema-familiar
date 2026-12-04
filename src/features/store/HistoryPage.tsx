import { useEffect, useState } from 'react';
import { Alert, Button, Card, Loading } from '../../components/ui';
import { canViewInventoryCosts, formatMoney, formatQuantity, MOVEMENT_LABELS } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchCatalog, fetchMovements, readableError, type MovementListResult } from '../../services/inventoryService';
import type { Product } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

const PAGE_SIZE = 30;

export function HistoryPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const [result, setResult] = useState<MovementListResult | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [productId, setProductId] = useState('');
  const [movementType, setMovementType] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [userId, setUserId] = useState('');
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const includeCosts = canViewInventoryCosts(role);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [movements, catalog] = await Promise.all([
        fetchMovements(workspace.id, { productId, movementType, dateFrom, dateTo, userId, page, pageSize: PAGE_SIZE }, includeCosts),
        fetchCatalog(workspace.id, { status: 'all', pageSize: 200, includeCosts: false }),
      ]);
      setResult(movements);
      setProducts(catalog.products);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); /* eslint-disable-line react-hooks/exhaustive-deps */ }, [workspace.id, page, includeCosts]);

  const totalPages = Math.max(1, Math.ceil((result?.total ?? 0) / PAGE_SIZE));

  return (
    <StoreShell>
      <div className="store-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Auditoría</p>
          <h2>Historial de inventario</h2>
          <p className="muted">Los movimientos confirmados no pueden modificarse ni eliminarse desde la interfaz.</p>
        </div>
      </header>
      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para consultar el historial.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}

      <section className="catalog-toolbar filter-grid history-filters">
        <select aria-label="Producto" value={productId} onChange={(event) => setProductId(event.target.value)}>
          <option value="">Todos los productos</option>
          {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
        </select>
        <select aria-label="Tipo" value={movementType} onChange={(event) => setMovementType(event.target.value)}>
          <option value="">Todos los tipos</option>
          {Object.entries(MOVEMENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <input aria-label="Desde" type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
        <input aria-label="Hasta" type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
        <input aria-label="Usuario responsable" placeholder="ID de usuario" value={userId} onChange={(event) => setUserId(event.target.value)} />
        <Button variant="secondary" onClick={() => { setPage(0); void load(); }}>Filtrar</Button>
      </section>

      {loading ? <Loading label="Cargando movimientos…" /> : null}
      {!loading && result ? (
        <Card>
          <div className="table-wrap"><table>
            <thead><tr><th>Fecha</th><th>Producto</th><th>Tipo</th><th>Presentación</th><th>Cantidad</th><th>Base</th><th>Antes</th><th>Después</th>{includeCosts ? <th>Coste</th> : null}<th>Motivo</th><th>Usuario</th></tr></thead>
            <tbody>
              {result.movements.map((movement) => (
                <tr key={movement.id}>
                  <td>{new Date(movement.created_at).toLocaleString('es-SV')}</td>
                  <td>{result.products[movement.product_id]?.name ?? 'Producto'}</td>
                  <td>{MOVEMENT_LABELS[movement.movement_type]}</td>
                  <td>{movement.presentation_id ? result.presentations[movement.presentation_id]?.name : 'Unidad base'}</td>
                  <td>{formatQuantity(movement.quantity_entered)}</td>
                  <td>{formatQuantity(movement.base_quantity)}</td>
                  <td>{formatQuantity(movement.stock_before)}</td>
                  <td>{formatQuantity(movement.stock_after)}</td>
                  {includeCosts ? <td>{formatMoney(result.costs[movement.id]?.unit_cost)}</td> : null}
                  <td>{movement.reason}</td>
                  <td title={movement.created_by}>{movement.created_by.slice(0, 8)}</td>
                </tr>
              ))}
              {result.movements.length === 0 ? <tr><td colSpan={11}>No hay movimientos con estos filtros.</td></tr> : null}
            </tbody>
          </table></div>
        </Card>
      ) : null}

      <footer className="pagination">
        <Button variant="secondary" disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}>Anterior</Button>
        <span>Página {page + 1} de {totalPages} · {result?.total ?? 0} movimientos</span>
        <Button variant="secondary" disabled={page + 1 >= totalPages} onClick={() => setPage((value) => value + 1)}>Siguiente</Button>
      </footer>
      </div>
    </StoreShell>
  );
}
