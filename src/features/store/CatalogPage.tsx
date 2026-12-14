import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AlertTriangle, Eye, History, PackagePlus, Pencil, Scale, Utensils } from 'lucide-react';
import { Alert, Button, Card, Loading } from '../../components/ui';
import {
  canManageInventory,
  canViewInventoryCosts,
  formatMoney,
  formatQuantity,
  getPrimaryPresentation,
  getStockState,
  getStockStateLabel,
  grossMargin,
  ITEM_TYPE_LABELS,
} from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  fetchCatalog,
  fetchCategories,
  findProductByBarcode,
  readableError,
} from '../../services/inventoryService';
import type { CatalogProduct, InventoryMovementType, ProductCategory } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { InventoryMovementModal } from './InventoryMovementModal';
import { StoreShell } from './StoreShell';
import { VoiceSearchButton } from './VoiceSearchButton';

const PAGE_SIZE = 20;
type QuickAction = Exclude<InventoryMovementType, 'initial_inventory'>;
type ActionOptions = Array<{ value: QuickAction; label: string }>;
const CONSUMPTION_OPTIONS: ActionOptions = [
  { value: 'family_consumption', label: 'Consumo familiar' },
  { value: 'personal_consumption', label: 'Consumo personal' },
];
const LOSS_OPTIONS: ActionOptions = [
  { value: 'damaged', label: 'Producto dañado' },
  { value: 'expired', label: 'Producto vencido' },
  { value: 'lost', label: 'Producto perdido' },
];

export function CatalogPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const location = useLocation();
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [search, setSearch] = useState('');
  const [barcode, setBarcode] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [itemType, setItemType] = useState('');
  const [status, setStatus] = useState('active');
  const [stockState, setStockState] = useState<'all' | 'available' | 'low' | 'out'>('all');
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [action, setAction] = useState<{ product: CatalogProduct; mode: QuickAction; options?: ActionOptions } | null>(null);
  const includeCosts = canViewInventoryCosts(role);
  const canManage = canManageInventory(role);

  useEffect(() => {
    const routeNotice = (location.state as { notice?: string } | null)?.notice;
    if (!routeNotice) return;
    setNotice(routeNotice);
    window.history.replaceState({}, document.title);
  }, [location.state]);

  const load = async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [catalog, categoryRows] = await Promise.all([
        fetchCatalog(workspace.id, {
          search,
          categoryId,
          itemType,
          status: status as 'active' | 'inactive' | 'all',
          stockState,
          page,
          pageSize: PAGE_SIZE,
          includeCosts,
        }),
        fetchCategories(workspace.id),
      ]);
      setProducts(catalog.products);
      setTotal(catalog.total);
      setCategories(categoryRows);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace.id, categoryId, itemType, status, stockState, page, includeCosts]);

  const runSearch = () => {
    setPage(0);
    void load();
  };

  const scan = async () => {
    const code = barcode.trim();
    if (!code) return;
    setError(null);
    setNotice(null);
    try {
      const result = await findProductByBarcode(workspace.id, code, includeCosts);
      if (!result) {
        setNotice(`No existe un producto con el código ${code}.`);
        return;
      }
      setProducts([result.product]);
      setTotal(1);
      setNotice(`Código encontrado: ${result.presentation ? `${result.product.name} · ${result.presentation.name}` : result.product.name}`);
    } catch (err) {
      setError(readableError(err));
    }
  };

  const totalPages = useMemo(() => Math.max(1, Math.ceil(total / PAGE_SIZE)), [total]);

  return (
    <StoreShell>
      <div className="store-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Catálogo</p>
          <h2>Productos</h2>
          <p className="muted">Búsqueda por texto, voz o escáner de códigos.</p>
        </div>
        <div className="cash-actions">
          {canManage ? <Link className="button button-secondary" to="/app/tienda/existencias">Agregar existencias</Link> : null}
          {canManage ? <Link className="button button-secondary" to="/app/tienda/catalogo/herramientas">Herramientas</Link> : null}
          {canManage ? <Link className="button button-secondary" to="/app/tienda/categorias">Categorías</Link> : null}
          <Link className="button button-secondary" to="/app/tienda/historial">Historial</Link>
          {canManage ? <Link className="button button-primary" to="/app/tienda/catalogo/nuevo">Nuevo producto</Link> : null}
        </div>
      </header>

      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para consultar el catálogo.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="info">{notice}</Alert> : null}

      <section className="catalog-toolbar" aria-label="Búsqueda y filtros">
        <div className="search-row">
          <input
            aria-label="Buscar producto"
            placeholder="Buscar por nombre, alias, marca, código o presentación"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') runSearch(); }}
          />
          <VoiceSearchButton onResult={(text) => { setSearch(text); setPage(0); void fetchCatalog(workspace.id, { search: text, categoryId, itemType, status: status as 'active' | 'inactive' | 'all', stockState, page: 0, pageSize: PAGE_SIZE, includeCosts }).then((result) => { setProducts(result.products); setTotal(result.total); }); }} />
          <Button type="button" variant="secondary" onClick={runSearch}>Buscar</Button>
        </div>
        <details className="filter-panel">
          <summary>Código de barras y filtros avanzados</summary>
          <div className="filter-grid">
            <input
              aria-label="Escanear código de barras"
              placeholder="Código de barras"
              value={barcode}
              onChange={(event) => setBarcode(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') void scan(); }}
            />
            <Button type="button" variant="secondary" onClick={() => void scan()}>Buscar código</Button>
            <select aria-label="Categoría" value={categoryId} onChange={(event) => { setCategoryId(event.target.value); setPage(0); }}>
              <option value="">Todas las categorías</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
            <select aria-label="Tipo" value={itemType} onChange={(event) => { setItemType(event.target.value); setPage(0); }}>
              <option value="">Todos los tipos</option>
              <option value="physical_discrete">Productos normales</option>
              <option value="physical_divisible">Productos a granel</option>
              <option value="digital_service">Servicios digitales</option>
            </select>
            <select aria-label="Estado" value={status} onChange={(event) => { setStatus(event.target.value); setPage(0); }}>
              <option value="active">Activos</option>
              <option value="inactive">Archivados</option>
              <option value="all">Todos</option>
            </select>
            <select aria-label="Existencias" value={stockState} onChange={(event) => { setStockState(event.target.value as typeof stockState); setPage(0); }}>
              <option value="all">Todas las existencias</option>
              <option value="available">Disponibles</option>
              <option value="low">Existencias bajas</option>
              <option value="out">Agotados</option>
            </select>
          </div>
          <p className="muted">El reconocimiento de voz puede procesar audio mediante servicios del navegador; no se guardan grabaciones.</p>
        </details>
      </section>

      {loading ? <Loading label="Cargando catálogo…" /> : null}
      {!loading && products.length === 0 ? <Alert tone="info">No se encontraron productos.</Alert> : null}

      <Card className="catalog-table-card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Producto</th>
                <th>Presentación y precio</th>
                <th>Existencias</th>
                <th>Estado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {products.map((product) => {
                const presentation = getPrimaryPresentation(product);
                const stock = getStockState(product);
                const margin = presentation ? grossMargin(presentation, product.valuation?.average_cost) : null;
                return (
                  <tr key={product.id}>
                    <td>
                      <p className="product-sku">{product.sku}</p>
                      <strong><Link to={`/app/tienda/catalogo/${product.id}`}>{product.name}</Link></strong>
                      <p className="muted">{product.category?.name ?? 'Sin categoría'} · {ITEM_TYPE_LABELS[product.item_type]}</p>
                    </td>
                    <td>
                      <strong>{presentation?.name ?? 'No definida'}</strong>
                      <p className="muted">{formatMoney(presentation?.sale_price)}{includeCosts ? ` · margen ${margin === null ? 'no disponible' : `${margin.toFixed(1)}%`}` : ''}</p>
                    </td>
                    <td>{product.item_type === 'digital_service' ? 'No aplica' : `${formatQuantity(product.stock)} ${product.unit?.code ?? ''}`}</td>
                    <td><span className={`badge stock-${stock}`}>{getStockStateLabel(stock)}</span></td>
                    <td>
                      <details className="actions-menu">
                        <summary className="button button-secondary button-small">Acciones</summary>
                        <div className="actions-menu-list">
                          <Link className="button button-ghost button-small" to={`/app/tienda/catalogo/${product.id}`}><Eye size={15} aria-hidden /> Ver producto</Link>
                          {canManage ? <Link className="button button-ghost button-small" to={`/app/tienda/catalogo/${product.id}/editar`}><Pencil size={15} aria-hidden /> Editar producto</Link> : null}
                          <button type="button" className="button button-ghost button-small" disabled={!canManage || product.item_type === 'digital_service' || product.status !== 'active'} onClick={() => setAction({ product, mode: 'stock_in' })}><PackagePlus size={15} aria-hidden /> Agregar existencias</button>
                          <button type="button" className="button button-ghost button-small" disabled={!canManage || product.item_type === 'digital_service' || product.status !== 'active'} onClick={() => setAction({ product, mode: 'family_consumption', options: CONSUMPTION_OPTIONS })}><Utensils size={15} aria-hidden /> Registrar consumo</button>
                          <button type="button" className="button button-ghost button-small" disabled={!canManage || product.item_type === 'digital_service' || product.status !== 'active'} onClick={() => setAction({ product, mode: 'damaged', options: LOSS_OPTIONS })}><AlertTriangle size={15} aria-hidden /> Registrar pérdida</button>
                          <button type="button" className="button button-ghost button-small" disabled={!canManage || product.item_type === 'digital_service' || product.status !== 'active'} onClick={() => setAction({ product, mode: 'physical_count' })}><Scale size={15} aria-hidden /> Ajustar existencias</button>
                          <Link className="button button-ghost button-small" to={`/app/tienda/catalogo/${product.id}#movimientos`}><History size={15} aria-hidden /> Ver movimientos</Link>
                        </div>
                      </details>
                    </td>
                  </tr>
                );
              })}
              {products.length === 0 && !loading ? <tr><td colSpan={5}>No se encontraron productos.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </Card>

      <footer className="pagination">
        <Button variant="secondary" disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}>Anterior</Button>
        <span>Página {page + 1} de {totalPages} · {total} productos</span>
        <Button variant="secondary" disabled={page + 1 >= totalPages} onClick={() => setPage((value) => value + 1)}>Siguiente</Button>
      </footer>

      {action ? (
        <InventoryMovementModal
          workspaceId={workspace.id}
          product={action.product}
          mode={action.mode}
          modeOptions={action.options}
          role={role}
          onClose={() => setAction(null)}
          onSaved={() => { setAction(null); setNotice('Movimiento registrado.'); void load(); }}
        />
      ) : null}
      </div>
    </StoreShell>
  );
}
