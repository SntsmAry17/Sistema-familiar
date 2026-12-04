import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Alert, Button, Field, Loading } from '../../components/ui';
import {
  canManageInventory,
  newIdempotencyKey,
  presentationCost,
} from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchAllPosTiles, savePosTile, updateProductVisual } from '../../services/commercialService';
import {
  fetchCategories,
  fetchProductDetail,
  fetchUnits,
  readableError,
  saveProduct,
  type ProductDetail,
} from '../../services/inventoryService';
import type {
  EntityStatus,
  InventoryItemType,
  InventoryUnit,
  PosTileShape,
  PresentationInput,
  ProductCategory,
} from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { PosProductIcon } from './PosProductIcon';
import { StoreShell } from './StoreShell';

interface PresentationForm {
  id?: string;
  name: string;
  conversion_factor: string;
  sale_price: string;
  is_for_sale: boolean;
  is_for_purchase: boolean;
  is_primary: boolean;
  status: EntityStatus;
  barcodes: string;
}

const emptyPresentation: PresentationForm = {
  name: '',
  conversion_factor: '1',
  sale_price: '',
  is_for_sale: true,
  is_for_purchase: true,
  is_primary: true,
  status: 'active',
  barcodes: '',
};

interface TileForm {
  id?: string;
  enabled: boolean;
  presentation_id: string;
  short_name: string;
  page_number: string;
  sort_order: string;
  icon_key: string;
  color_key: string;
  shape: PosTileShape;
}

const ICONS = ['box', 'bottle', 'food', 'service', 'tag', 'scale'];
const COLORS = ['teal', 'blue', 'green', 'orange', 'purple', 'red', 'gray'];
const SHAPES: PosTileShape[] = ['rounded', 'square', 'circle', 'pill'];

const newTile = (): TileForm => ({
  enabled: true,
  presentation_id: '',
  short_name: '',
  page_number: '1',
  sort_order: '0',
  icon_key: 'box',
  color_key: 'teal',
  shape: 'rounded',
});

export function ProductFormPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const { id } = useParams();
  const navigate = useNavigate();
  const editing = Boolean(id);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [units, setUnits] = useState<InventoryUnit[]>([]);
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [itemType, setItemType] = useState<InventoryItemType>('physical_discrete');
  const [baseUnitId, setBaseUnitId] = useState('');
  const [minStock, setMinStock] = useState('0');
  const [status, setStatus] = useState<EntityStatus>('active');
  const [brand, setBrand] = useState('');
  const [description, setDescription] = useState('');
  const [aliases, setAliases] = useState('');
  const [initialStock, setInitialStock] = useState('');
  const [initialCost, setInitialCost] = useState('');
  const [costJustification, setCostJustification] = useState('');
  const [presentations, setPresentations] = useState<PresentationForm[]>([{ ...emptyPresentation }]);
  const [tiles, setTiles] = useState<TileForm[]>([]);
  const canManage = canManageInventory(role);
  const isDigital = itemType === 'digital_service';

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    let active = true;
    void Promise.all([
      fetchCategories(workspace.id),
      fetchUnits(workspace.id),
      id ? fetchProductDetail(workspace.id, id, canManage) : Promise.resolve(null),
      id ? fetchAllPosTiles(workspace.id) : Promise.resolve([]),
    ]).then(([categoryRows, unitRows, detail, tileRows]) => {
      if (!active) return;
      setCategories(categoryRows);
      setUnits(unitRows);
      if (id) {
        setTiles(tileRows.filter((tile) => tile.product_id === id).map((tile) => ({
          id: tile.id,
          enabled: tile.status === 'active',
          presentation_id: tile.presentation_id ?? '',
          short_name: tile.display_name ?? '',
          page_number: String(tile.page_number),
          sort_order: String(tile.sort_order),
          icon_key: tile.icon_key ?? detail?.pos_icon_key ?? 'box',
          color_key: tile.color_key ?? detail?.pos_color_key ?? 'teal',
          shape: tile.shape ?? detail?.pos_shape ?? 'rounded',
        })));
      }
      if (!categoryId && categoryRows[0]) setCategoryId(categoryRows[0].id);
      if (!baseUnitId && unitRows[0]) setBaseUnitId(unitRows[0].id);
      if (detail) {
        setProduct(detail);
        setName(detail.name);
        setSku(detail.sku);
        setCategoryId(detail.category_id);
        setItemType(detail.item_type);
        setBaseUnitId(detail.base_unit_id ?? '');
        setMinStock(String(detail.min_stock));
        setStatus(detail.status);
        setBrand(detail.brand ?? '');
        setDescription(detail.description ?? '');
        setAliases(detail.aliases.join(', '));
        setPresentations(detail.presentations.map((presentation) => ({
          id: presentation.id,
          name: presentation.name,
          conversion_factor: String(presentation.conversion_factor),
          sale_price: presentation.sale_price === null ? '' : String(presentation.sale_price),
          is_for_sale: presentation.is_for_sale,
          is_for_purchase: presentation.is_for_purchase,
          is_primary: presentation.is_primary,
          status: presentation.status,
          barcodes: detail.barcodes.filter((barcode) => barcode.presentation_id === presentation.id).map((barcode) => barcode.code).join(', '),
        })));
      }
    }).catch((err: unknown) => {
      if (active) setError(readableError(err));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace.id, id, canManage]);

  const hasInventoryHistory = Boolean(product && (product.movements?.length || product.stock > 0));
  const averageCost = product?.valuation?.average_cost ?? (initialCost ? Number(initialCost) : null);
  const previewTile = tiles.find((tile) => tile.enabled);
  const invalidPrices = useMemo(() => presentations.filter((presentation) =>
    presentation.is_for_sale
    && presentation.sale_price !== ''
    && averageCost !== null
    && Number(presentation.sale_price) < (presentationCost({
      id: presentation.id ?? '',
      workspace_id: workspace.id,
      product_id: product?.id ?? '',
      name: presentation.name,
      conversion_factor: Number(presentation.conversion_factor || 1),
      sale_price: Number(presentation.sale_price),
      is_for_sale: true,
      is_for_purchase: presentation.is_for_purchase,
      is_primary: presentation.is_primary,
      status: presentation.status,
      created_at: '',
      updated_at: '',
    }, averageCost) ?? 0)
  ), [averageCost, presentations, product?.id, workspace.id]);

  if (!canManage) {
    return (
      <StoreShell>
        <Alert tone="error">Tu rol permite consultar el catálogo, pero no crear ni modificar productos.</Alert>
      </StoreShell>
    );
  }

  const updatePresentation = (index: number, patch: Partial<PresentationForm>) => {
    setPresentations((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  };

  const updateTile = (index: number, patch: Partial<TileForm>) => {
    setTiles((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const cleanPresentations: PresentationInput[] = presentations.map((presentation) => ({
      id: presentation.id,
      name: presentation.name.trim(),
      conversion_factor: Number(presentation.conversion_factor),
      sale_price: presentation.sale_price.trim() === '' ? null : Number(presentation.sale_price),
      is_for_sale: presentation.is_for_sale,
      is_for_purchase: presentation.is_for_purchase,
      is_primary: presentation.is_primary,
      status: presentation.status,
      barcodes: presentation.barcodes.split(',').map((code) => code.trim()).filter(Boolean),
    }));

    if (cleanPresentations.some((presentation) => !presentation.name || presentation.conversion_factor <= 0 || (presentation.is_for_sale && presentation.sale_price === null))) {
      setError('Revisa nombres, factores y precios de las presentaciones.');
      return;
    }
    if (!categoryId) {
      setError('Crea y selecciona una categoría antes de registrar el producto.');
      return;
    }
    if (!isDigital && !baseUnitId) {
      setError('Selecciona una unidad base.');
      return;
    }
    if (!editing && !isDigital && Number(initialStock || 0) > 0 && initialCost.trim() === '') {
      setError('Las existencias iniciales requieren un coste.');
      return;
    }

    setSaving(true);
    try {
      const productId = await saveProduct({
        id,
        workspace_id: workspace.id,
        category_id: categoryId,
        sku: sku.trim() || undefined,
        name: name.trim(),
        description: description.trim() || undefined,
        brand: brand.trim() || undefined,
        aliases: aliases.split(',').map((alias) => alias.trim()).filter(Boolean),
        item_type: itemType,
        base_unit_id: isDigital ? null : baseUnitId,
        allows_fractional: itemType === 'physical_divisible',
        min_stock: Number(minStock || 0),
        status,
        presentations: cleanPresentations,
        initial_stock: editing || isDigital ? 0 : Number(initialStock || 0),
        initial_cost: editing || initialCost.trim() === '' ? null : Number(initialCost),
        cost_justification: costJustification.trim() || undefined,
        change_reason: editing ? 'Actualización de catálogo' : 'Registro inicial',
        idempotency_key: newIdempotencyKey(),
      });

      const savedProduct = tiles.length ? await fetchProductDetail(workspace.id, productId, canManage) : null;
      const defaultPresentation = savedProduct?.presentations.find((presentation) => presentation.is_primary) ?? savedProduct?.presentations[0];
      const resolvePresentationId = (value: string) => {
        if (value.startsWith('new:')) {
          return savedProduct?.presentations[Number(value.slice(4))]?.id ?? defaultPresentation?.id ?? null;
        }
        return value || defaultPresentation?.id || null;
      };
      for (const tile of tiles) {
        if (!tile.id && !tile.enabled) continue;
        await savePosTile({
          id: tile.id,
          workspace_id: workspace.id,
          product_id: productId,
          presentation_id: resolvePresentationId(tile.presentation_id),
          display_name: tile.short_name.trim() ? tile.short_name.trim() : undefined,
          icon_key: tile.icon_key,
          color_key: tile.color_key,
          shape: tile.shape,
          page_number: Math.max(1, Number(tile.page_number || 1)),
          sort_order: Number(tile.sort_order || 0),
          status: tile.enabled ? 'active' : 'inactive',
        });
      }
      const primaryTile = tiles.find((tile) => tile.enabled);
      if (primaryTile) {
        await updateProductVisual({
          workspace_id: workspace.id,
          product_id: productId,
          pos_icon_key: primaryTile.icon_key,
          pos_color_key: primaryTile.color_key,
          pos_shape: primaryTile.shape,
        });
      }
      navigate(`/app/tienda/catalogo/${productId}`);
    } catch (err) {
      setError(readableError(err));
      setSaving(false);
    }
  };

  return (
    <StoreShell>
      <div className="store-page" data-scanner-dirty="true">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Catálogo</p>
          <h2>{editing ? 'Editar producto' : 'Nuevo producto'}</h2>
          <p className="muted">Las existencias solo se modifican mediante movimientos auditables.</p>
        </div>
      </header>
      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para guardar productos.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {loading ? <Loading label="Cargando producto…" /> : null}
      {invalidPrices.length ? <Alert tone="info">Hay presentaciones con precio inferior al coste equivalente. Puedes confirmarlas si la decisión comercial está autorizada.</Alert> : null}

      {!loading ? (
        <form className="product-form" onSubmit={submit}>
          <details className="card form-section" open>
            <summary>Información general</summary>
            <div className="form-grid">
              <Field label="Nombre" htmlFor="product-name"><input id="product-name" value={name} onChange={(event) => setName(event.target.value)} required /></Field>
              <Field label="Código interno" htmlFor="product-sku"><input id="product-sku" value={sku} onChange={(event) => setSku(event.target.value)} placeholder="Se genera automáticamente" /></Field>
              <Field label="Categoría" htmlFor="product-category">
                <select id="product-category" value={categoryId} onChange={(event) => setCategoryId(event.target.value)} required>
                  {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select>
              </Field>
              <Field label="Tipo de elemento" htmlFor="product-type">
                <select id="product-type" value={itemType} onChange={(event) => setItemType(event.target.value as InventoryItemType)} disabled={hasInventoryHistory}>
                  <option value="physical_discrete">Producto indivisible</option>
                  <option value="physical_divisible">Producto divisible</option>
                  <option value="digital_service">Servicio digital</option>
                </select>
              </Field>
              {!isDigital ? (
                <Field label="Unidad base" htmlFor="product-unit">
                  <select id="product-unit" value={baseUnitId} onChange={(event) => setBaseUnitId(event.target.value)} disabled={hasInventoryHistory} required>
                    {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name} ({unit.code})</option>)}
                  </select>
                </Field>
              ) : null}
              <Field label="Stock mínimo" htmlFor="product-min"><input id="product-min" type="number" min="0" step="0.001" value={minStock} onChange={(event) => setMinStock(event.target.value)} disabled={isDigital} /></Field>
              <Field label="Estado" htmlFor="product-status">
                <select id="product-status" value={status} onChange={(event) => setStatus(event.target.value as EntityStatus)}>
                  <option value="active">Activo</option>
                  <option value="inactive">Archivado</option>
                </select>
              </Field>
              <Field label="Marca" htmlFor="product-brand"><input id="product-brand" value={brand} onChange={(event) => setBrand(event.target.value)} /></Field>
            </div>
            <Field label="Alias" htmlFor="product-aliases"><input id="product-aliases" value={aliases} onChange={(event) => setAliases(event.target.value)} placeholder="Separados por comas" /></Field>
            <Field label="Descripción" htmlFor="product-description"><textarea id="product-description" rows={3} value={description} onChange={(event) => setDescription(event.target.value)} /></Field>
          </details>

          <details className="card form-section" open>
            <summary>Presentaciones y precios</summary>
            {presentations.map((presentation, index) => (
              <div className="presentation-editor" key={presentation.id ?? index}>
                <div className="form-grid">
                  <Field label="Nombre" htmlFor={`presentation-${index}`}><input id={`presentation-${index}`} value={presentation.name} onChange={(event) => updatePresentation(index, { name: event.target.value })} required /></Field>
                  <Field label="Factor a unidad base" htmlFor={`factor-${index}`}><input id={`factor-${index}`} type="number" min="0.000001" step="0.000001" value={presentation.conversion_factor} onChange={(event) => updatePresentation(index, { conversion_factor: event.target.value })} disabled={hasInventoryHistory} required /></Field>
                  <Field label="Precio de venta" htmlFor={`price-${index}`}><input id={`price-${index}`} type="number" min="0" step="0.01" value={presentation.sale_price} onChange={(event) => updatePresentation(index, { sale_price: event.target.value })} /></Field>
                  <Field label="Códigos de barras" htmlFor={`barcode-${index}`}><input id={`barcode-${index}`} value={presentation.barcodes} onChange={(event) => updatePresentation(index, { barcodes: event.target.value })} placeholder="Separados por comas" /></Field>
                </div>
                <div className="presentation-options">
                  <label><input type="checkbox" checked={presentation.is_for_sale} onChange={(event) => updatePresentation(index, { is_for_sale: event.target.checked })} /> Venta</label>
                  <label><input type="checkbox" checked={presentation.is_for_purchase} onChange={(event) => updatePresentation(index, { is_for_purchase: event.target.checked })} /> Compra/entrada</label>
                  <label><input type="checkbox" checked={presentation.is_primary} onChange={(event) => setPresentations((current) => current.map((item, itemIndex) => ({ ...item, is_primary: itemIndex === index ? event.target.checked : false })))} /> Principal</label>
                  <label><input type="checkbox" checked={presentation.status === 'inactive'} onChange={(event) => updatePresentation(index, { status: event.target.checked ? 'inactive' : 'active' })} /> Desactivada</label>
                  {presentations.length > 1 ? <button type="button" className="button button-ghost" onClick={() => setPresentations((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Quitar</button> : null}
                </div>
              </div>
            ))}
            <Button type="button" variant="secondary" onClick={() => setPresentations((current) => [...current, { ...emptyPresentation, is_primary: false }])}>Añadir presentación</Button>
          </details>

          <details className="card form-section" open={tiles.length > 0}>
            <summary>Personalización en el punto de venta</summary>
            <p className="muted">Activa solo los productos frecuentes. Puedes crear tarjetas distintas para presentaciones existentes, por ejemplo libra y arroba.</p>
            <div className="tile-config-grid">
              <div className="tile-config-list">
                {tiles.map((tile, index) => (
                  <div key={tile.id ?? index} className="tile-config-item">
                    <label className="checkbox-field"><input type="checkbox" checked={tile.enabled} onChange={(event) => updateTile(index, { enabled: event.target.checked })} /> Mostrar como tarjeta rápida</label>
                    <div className="form-grid">
                      <Field label="Presentación" htmlFor={`tile-presentation-${index}`}>
                        <select id={`tile-presentation-${index}`} value={tile.presentation_id} onChange={(event) => updateTile(index, { presentation_id: event.target.value })}>
                          <option value="">Presentación principal</option>
                          {presentations.map((presentation, presentationIndex) => <option key={presentation.id ?? `new-${presentationIndex}`} value={presentation.id ?? `new:${presentationIndex}`}>{presentation.name || `Presentación ${presentationIndex + 1}`}</option>)}
                        </select>
                      </Field>
                      <Field label="Nombre corto" htmlFor={`tile-name-${index}`}><input id={`tile-name-${index}`} value={tile.short_name} onChange={(event) => updateTile(index, { short_name: event.target.value })} placeholder={name || 'Nombre del producto'} /></Field>
                      <Field label="Icono" htmlFor={`tile-icon-${index}`}><select id={`tile-icon-${index}`} value={tile.icon_key} onChange={(event) => updateTile(index, { icon_key: event.target.value })}>{ICONS.map((value) => <option key={value} value={value}>{value}</option>)}</select></Field>
                      <Field label="Color" htmlFor={`tile-color-${index}`}><select id={`tile-color-${index}`} value={tile.color_key} onChange={(event) => updateTile(index, { color_key: event.target.value })}>{COLORS.map((value) => <option key={value} value={value}>{value}</option>)}</select></Field>
                      <Field label="Forma" htmlFor={`tile-shape-${index}`}><select id={`tile-shape-${index}`} value={tile.shape} onChange={(event) => updateTile(index, { shape: event.target.value as PosTileShape })}>{SHAPES.map((value) => <option key={value} value={value}>{value}</option>)}</select></Field>
                      <Field label="Grupo o pestaña" htmlFor={`tile-page-${index}`}><input id={`tile-page-${index}`} type="number" min="1" value={tile.page_number} onChange={(event) => updateTile(index, { page_number: event.target.value })} /></Field>
                      <Field label="Orden" htmlFor={`tile-order-${index}`}><input id={`tile-order-${index}`} type="number" value={tile.sort_order} onChange={(event) => updateTile(index, { sort_order: event.target.value })} /></Field>
                    </div>
                    {!tile.id ? <Button type="button" variant="ghost" onClick={() => setTiles((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Quitar tarjeta</Button> : null}
                  </div>
                ))}
                <Button type="button" variant="secondary" onClick={() => setTiles((current) => [...current, newTile()])}>Añadir tarjeta rápida</Button>
              </div>
              <div className="tile-preview" aria-label="Vista previa de la tarjeta">
                <span className="muted">Vista previa</span>
                {previewTile ? (
                  <>
                    <PosProductIcon icon={previewTile.icon_key} color={previewTile.color_key} shape={previewTile.shape} />
                    <strong>{previewTile.short_name || name || 'Producto'}</strong>
                    <small>Grupo {previewTile.page_number}</small>
                  </>
                ) : <span className="muted">Sin tarjeta activa</span>}
              </div>
            </div>
          </details>

          {!editing && !isDigital ? (
            <details className="card form-section">
              <summary>Inventario y costes iniciales</summary>
              <div className="form-grid">
                <Field label="Cantidad en unidad base" htmlFor="initial-stock"><input id="initial-stock" type="number" min="0" step={itemType === 'physical_divisible' ? '0.001' : '1'} value={initialStock} onChange={(event) => setInitialStock(event.target.value)} /></Field>
                <Field label="Coste por unidad base" htmlFor="initial-cost"><input id="initial-cost" type="number" min="0" step="0.000001" value={initialCost} onChange={(event) => setInitialCost(event.target.value)} /></Field>
                <Field label="Justificación si el coste es cero" htmlFor="cost-justification"><input id="cost-justification" value={costJustification} onChange={(event) => setCostJustification(event.target.value)} /></Field>
              </div>
              <p className="muted">Si aún no conoces el coste, deja las existencias en cero y completa el coste al registrar la primera entrada.</p>
            </details>
          ) : null}

          <div className="button-row">
            <Button type="submit" loading={saving}>{editing ? 'Guardar cambios' : 'Crear producto'}</Button>
            <Link className="button button-secondary" to="/app/tienda/catalogo">Cancelar</Link>
          </div>
        </form>
      ) : null}
      </div>
    </StoreShell>
  );
}
