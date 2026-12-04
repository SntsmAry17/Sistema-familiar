import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney, getPrimaryPresentation } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  deletePosTile,
  fetchAllPosTiles,
  savePosTile,
  updateProductVisual,
} from '../../services/commercialService';
import { fetchCatalog, readableError } from '../../services/inventoryService';
import type { CatalogProduct, PosTileShape, ProductPosTile } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { PosProductIcon } from './PosProductIcon';
import { StoreShell } from './StoreShell';

const ICONS = ['box', 'bottle', 'food', 'service', 'tag', 'scale'];
const COLORS = ['teal', 'blue', 'green', 'orange', 'purple', 'red', 'gray'];
const SHAPES: PosTileShape[] = ['rounded', 'square', 'circle', 'pill'];

export function PosTilesPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const canManage = role === 'store_admin' || role === 'store_manager';
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [tiles, setTiles] = useState<ProductPosTile[]>([]);
  const [productId, setProductId] = useState('');
  const [presentationId, setPresentationId] = useState('');
  const [pageNumber, setPageNumber] = useState('1');
  const [sortOrder, setSortOrder] = useState('0');
  const [icon, setIcon] = useState('');
  const [color, setColor] = useState('');
  const [shape, setShape] = useState('');
  const [visualProductId, setVisualProductId] = useState('');
  const [visualIcon, setVisualIcon] = useState('box');
  const [visualColor, setVisualColor] = useState('teal');
  const [visualShape, setVisualShape] = useState<PosTileShape>('rounded');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [catalog, tileRows] = await Promise.all([
        fetchCatalog(workspace.id, { status: 'active', pageSize: 300, includeCosts: false }),
        fetchAllPosTiles(workspace.id),
      ]);
      setProducts(catalog.products);
      setTiles(tileRows);
      setProductId((current) => current || catalog.products[0]?.id || '');
      setVisualProductId((current) => current || catalog.products[0]?.id || '');
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const selectedProduct = products.find((product) => product.id === productId);
  const visualProduct = products.find((product) => product.id === visualProductId);

  useEffect(() => {
    if (!selectedProduct) return;
    setPresentationId((current) => current || getPrimaryPresentation(selectedProduct)?.id || '');
  }, [selectedProduct]);

  useEffect(() => {
    if (!visualProduct) return;
    setVisualIcon(visualProduct.pos_icon_key);
    setVisualColor(visualProduct.pos_color_key);
    setVisualShape(visualProduct.pos_shape);
  }, [visualProduct?.id]);

  const submitTile = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await savePosTile({
        workspace_id: workspace.id,
        product_id: productId,
        presentation_id: presentationId || null,
        icon_key: icon || null,
        color_key: color || null,
        shape: (shape || null) as PosTileShape | null,
        page_number: Number(pageNumber || 1),
        sort_order: Number(sortOrder || 0),
      });
      setNotice('Tarjeta agregada al punto de venta.');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const submitVisual = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await updateProductVisual({
        workspace_id: workspace.id,
        product_id: visualProductId,
        pos_icon_key: visualIcon,
        pos_color_key: visualColor,
        pos_shape: visualShape,
      });
      setNotice('Apariencia del producto actualizada.');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  return (
    <StoreShell>
      <div className="store-page" data-scanner-dirty={Boolean(productId || visualProductId)}>
        <header className="page-heading">
          <div>
            <p className="eyebrow">Punto de venta</p>
            <h2>Tarjetas rápidas</h2>
            <p className="muted">Configura los productos visibles en cada página del punto de venta.</p>
          </div>
        </header>
        {!canManage ? <Alert tone="error">Solo administración puede configurar tarjetas.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {loading ? <Loading label="Cargando configuración…" /> : null}

        {!loading ? (
          <div className="settings-grid">
            <Card>
              <h3>Nueva tarjeta</h3>
              {canManage ? (
                <form onSubmit={submitTile}>
                  <Field label="Producto" htmlFor="tile-product"><select id="tile-product" value={productId} onChange={(event) => { setProductId(event.target.value); setPresentationId(''); }} required>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select></Field>
                  <Field label="Presentación" htmlFor="tile-presentation"><select id="tile-presentation" value={presentationId} onChange={(event) => setPresentationId(event.target.value)}>{selectedProduct?.presentations.map((presentation) => <option key={presentation.id} value={presentation.id}>{presentation.name} · {formatMoney(presentation.sale_price)}</option>)}</select></Field>
                  <div className="form-grid">
                    <Field label="Página" htmlFor="tile-page"><input id="tile-page" type="number" min="1" value={pageNumber} onChange={(event) => setPageNumber(event.target.value)} required /></Field>
                    <Field label="Orden" htmlFor="tile-order"><input id="tile-order" type="number" value={sortOrder} onChange={(event) => setSortOrder(event.target.value)} /></Field>
                  </div>
                  <div className="form-grid">
                    <Field label="Icono" htmlFor="tile-icon"><select id="tile-icon" value={icon} onChange={(event) => setIcon(event.target.value)}><option value="">Usar producto</option>{ICONS.map((value) => <option key={value} value={value}>{value}</option>)}</select></Field>
                    <Field label="Color" htmlFor="tile-color"><select id="tile-color" value={color} onChange={(event) => setColor(event.target.value)}><option value="">Usar producto</option>{COLORS.map((value) => <option key={value} value={value}>{value}</option>)}</select></Field>
                  </div>
                  <Field label="Forma" htmlFor="tile-shape"><select id="tile-shape" value={shape} onChange={(event) => setShape(event.target.value)}><option value="">Usar producto</option>{SHAPES.map((value) => <option key={value} value={value}>{value}</option>)}</select></Field>
                  <Button type="submit">Agregar tarjeta</Button>
                </form>
              ) : null}
            </Card>

            <Card>
              <h3>Personalizar producto</h3>
              {canManage ? (
                <form onSubmit={submitVisual}>
                  <Field label="Producto" htmlFor="visual-product"><select id="visual-product" value={visualProductId} onChange={(event) => setVisualProductId(event.target.value)} required>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select></Field>
                  <div className="form-grid">
                    <Field label="Icono" htmlFor="visual-icon"><select id="visual-icon" value={visualIcon} onChange={(event) => setVisualIcon(event.target.value)}>{ICONS.map((value) => <option key={value} value={value}>{value}</option>)}</select></Field>
                    <Field label="Color" htmlFor="visual-color"><select id="visual-color" value={visualColor} onChange={(event) => setVisualColor(event.target.value)}>{COLORS.map((value) => <option key={value} value={value}>{value}</option>)}</select></Field>
                  </div>
                  <Field label="Forma" htmlFor="visual-shape"><select id="visual-shape" value={visualShape} onChange={(event) => setVisualShape(event.target.value as PosTileShape)}>{SHAPES.map((value) => <option key={value} value={value}>{value}</option>)}</select></Field>
                  <div className="button-row"><PosProductIcon icon={visualIcon} color={visualColor} shape={visualShape} /><Button type="submit">Guardar apariencia</Button></div>
                </form>
              ) : null}
            </Card>
          </div>
        ) : null}

        {!loading ? (
          <Card>
            <h3>Tarjetas configuradas</h3>
            <div className="pos-card-grid">
              {tiles.map((tile) => (
                <article key={tile.id} className="pos-product-card is-static">
                  <PosProductIcon icon={tile.icon_key ?? tile.product?.pos_icon_key} color={tile.color_key ?? tile.product?.pos_color_key} shape={tile.shape ?? tile.product?.pos_shape} />
                  <strong>{tile.display_name ?? tile.product?.name}</strong>
                  <span>{tile.presentation?.name ?? getPrimaryPresentation(tile.product!)?.name}</span>
                  <small>Página {tile.page_number} · Orden {tile.sort_order}</small>
                  {canManage ? <Button variant="ghost" onClick={() => void deletePosTile(workspace.id, tile.id).then(load).catch((err) => setError(readableError(err)))}>Quitar</Button> : null}
                </article>
              ))}
            </div>
            {tiles.length === 0 ? <p className="muted">No hay tarjetas configuradas.</p> : null}
          </Card>
        ) : null}
      </div>
    </StoreShell>
  );
}
