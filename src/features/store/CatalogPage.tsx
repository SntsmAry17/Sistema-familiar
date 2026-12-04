import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Loading } from '../../components/ui';
import {
  canManageInventory,
  canViewInventoryCosts,
  formatMoney,
  formatQuantity,
  getPrimaryPresentation,
  getStockState,
  getStockStateLabel,
  grossMargin,
  grossProfit,
  ITEM_TYPE_LABELS,
  presentationCost,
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
const ACTIONS: QuickAction[] = ['stock_in', 'family_consumption', 'personal_consumption', 'internal_consumption', 'damaged', 'expired', 'lost', 'physical_count'];

export function CatalogPage() {
  const { workspace, role } = useWorkspaceOutletContext();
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
  const [action, setAction] = useState<{ product: CatalogProduct; mode: QuickAction } | null>(null);
  const includeCosts = canViewInventoryCosts(role);
  const canManage = canManageInventory(role);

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
        {canManage ? <Link className="button button-primary" to="/app/tienda/catalogo/nuevo">Nuevo producto</Link> : null}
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
        <div className="search-row scanner-row">
          <input
            aria-label="Escanear código de barras"
            placeholder="Escanea o escribe un código y presiona Enter"
            value={barcode}
            onChange={(event) => setBarcode(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') void scan(); }}
          />
          <Button type="button" variant="secondary" onClick={() => void scan()}>Buscar código</Button>
        </div>
        <div className="filter-grid">
          <select aria-label="Categoría" value={categoryId} onChange={(event) => { setCategoryId(event.target.value); setPage(0); }}>
            <option value="">Todas las categorías</option>
            {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
          <select aria-label="Tipo" value={itemType} onChange={(event) => { setItemType(event.target.value); setPage(0); }}>
            <option value="">Todos los tipos</option>
            <option value="physical_discrete">Indivisibles</option>
            <option value="physical_divisible">Divisibles</option>
            <option value="digital_service">Servicios digitales</option>
          </select>
          <select aria-label="Estado" value={status} onChange={(event) => { setStatus(event.target.value); setPage(0); }}>
            <option value="active">Activos</option>
            <option value="inactive">Archivados</option>
            <option value="all">Todos</option>
          </select>
          <select aria-label="Existencias" value={stockState} onChange={(event) => { setStockState(event.target.value as typeof stockState); setPage(0); }}>
            <option value="all">Todo el stock</option>
            <option value="available">Disponibles</option>
            <option value="low">Stock bajo</option>
            <option value="out">Agotados</option>
          </select>
        </div>
        <p className="muted">El reconocimiento de voz puede procesar audio mediante servicios del navegador; no se guardan grabaciones.</p>
      </section>

      {loading ? <Loading label="Cargando catálogo…" /> : null}
      {!loading && products.length === 0 ? <Alert tone="info">No se encontraron productos.</Alert> : null}

      <div className="product-list">
        {products.map((product) => {
          const presentation = getPrimaryPresentation(product);
          const stock = getStockState(product);
          const cost = presentation ? presentationCost(presentation, product.valuation?.average_cost) : null;
          const profit = presentation ? grossProfit(presentation, product.valuation?.average_cost) : null;
          const margin = presentation ? grossMargin(presentation, product.valuation?.average_cost) : null;
          return (
            <article key={product.id} className="product-card card">
              <div className="product-main">
                <div>
                  <p className="product-sku">{product.sku}</p>
                  <h3><Link to={`/app/tienda/catalogo/${product.id}`}>{product.name}</Link></h3>
                  <p className="muted">{product.category?.name ?? 'Sin categoría'} · {ITEM_TYPE_LABELS[product.item_type]}</p>
                </div>
                <span className={`badge stock-${stock}`}>{getStockStateLabel(stock)}</span>
              </div>
              <div className="product-facts">
                <span>Presentación: <strong>{presentation?.name ?? 'No definida'}</strong></span>
                <span>Precio: <strong>{formatMoney(presentation?.sale_price)}</strong></span>
                <span>Stock: <strong>{product.item_type === 'digital_service' ? 'No aplica' : `${formatQuantity(product.stock)} ${product.unit?.code ?? ''}`}</strong></span>
                {includeCosts ? <span>Coste pres.: <strong>{formatMoney(cost)}</strong></span> : null}
                {includeCosts ? <span>Ganancia est.: <strong>{formatMoney(profit)}</strong></span> : null}
                {includeCosts ? <span>Margen: <strong>{margin === null ? 'No disponible' : `${margin.toFixed(1)}%`}</strong></span> : null}
              </div>
              <div className="quick-actions" aria-label={`Acciones de ${product.name}`}>
                {ACTIONS.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className="button button-secondary button-small"
                    disabled={!canManage || product.item_type === 'digital_service' || product.status !== 'active'}
                    onClick={() => setAction({ product, mode })}
                  >
                    {mode === 'stock_in' ? 'Agregar' : mode === 'physical_count' ? 'Conteo' : mode.replace('_', ' ')}
                  </button>
                ))}
                <Link className="button button-ghost button-small" to={`/app/tienda/catalogo/${product.id}/editar`}>Editar</Link>
              </div>
            </article>
          );
        })}
      </div>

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
          role={role}
          onClose={() => setAction(null)}
          onSaved={() => { setAction(null); setNotice('Movimiento registrado.'); void load(); }}
        />
      ) : null}
      </div>
    </StoreShell>
  );
}
