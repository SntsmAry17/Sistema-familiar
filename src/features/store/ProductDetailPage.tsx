import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { Alert, Card, Loading } from '../../components/ui';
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
  MOVEMENT_LABELS,
  presentationCost,
} from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchProductDetail, readableError, type ProductDetail } from '../../services/inventoryService';
import type { InventoryMovementType } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { InventoryMovementModal } from './InventoryMovementModal';
import { StoreShell } from './StoreShell';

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

export function ProductDetailPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const { id } = useParams();
  const location = useLocation();
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [action, setAction] = useState<{ mode: QuickAction; options?: ActionOptions } | null>(null);
  const includeCosts = canViewInventoryCosts(role);
  const canManage = canManageInventory(role);

  const load = async () => {
    if (!id || !isSupabaseConfigured) { setLoading(false); return; }
    setLoading(true);
    setError(null);
    try {
      setProduct(await fetchProductDetail(workspace.id, id, includeCosts));
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); /* eslint-disable-line react-hooks/exhaustive-deps */ }, [workspace.id, id, includeCosts]);

  useEffect(() => {
    if (location.hash !== '#movimientos' || !product) return;
    const section = document.getElementById('movimientos');
    if (section instanceof HTMLDetailsElement) section.open = true;
    section?.scrollIntoView({ block: 'start' });
  }, [location.hash, product]);

  if (loading) return <StoreShell><Loading label="Cargando producto…" /></StoreShell>;
  if (error) return <StoreShell><Alert tone="error">{error}</Alert></StoreShell>;
  if (!product) return <StoreShell><Alert tone="info">Producto no encontrado.</Alert></StoreShell>;

  const state = getStockState(product);
  const primary = getPrimaryPresentation(product);
  const presentationById = new Map(product.presentations.map((item) => [item.id, item]));
  const canMove = canManage && product.item_type !== 'digital_service' && product.status === 'active';

  return (
    <StoreShell>
      <div className="store-page">
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        <header className="page-heading">
          <div>
            <p className="eyebrow">{product.sku}</p>
            <h2>{product.name}</h2>
            <p className="muted">{product.category?.name} · {ITEM_TYPE_LABELS[product.item_type]}</p>
          </div>
          <div className="button-row">
            <span className={`badge stock-${state}`}>{getStockStateLabel(state)}</span>
            {canManage ? <Link className="button button-primary" to={`/app/tienda/catalogo/${product.id}/editar`}>Editar producto</Link> : null}
          </div>
        </header>

        <section className="summary-grid">
          <Card><span className="summary-value">{product.item_type === 'digital_service' ? 'No aplica' : formatQuantity(product.stock)}</span><span className="summary-label">Existencias {product.unit?.code}</span></Card>
          <Card><span className="summary-value">{formatMoney(primary?.sale_price)}</span><span className="summary-label">Precio de venta · {primary?.name ?? 'sin presentación'}</span></Card>
          <Card><span className="summary-value">{includeCosts ? formatMoney(product.valuation?.reference_cost ?? product.valuation?.last_purchase_cost) : 'Restringido'}</span><span className="summary-label">Precio de compra de referencia</span></Card>
          <Card><span className="summary-value">{product.status === 'active' ? 'Activo' : 'Archivado'}</span><span className="summary-label">Estado</span></Card>
        </section>

        <section className="quick-actions detail-actions">
          <button type="button" className="button button-secondary" disabled={!canMove} onClick={() => setAction({ mode: 'stock_in' })}>Agregar existencias</button>
          <button type="button" className="button button-secondary" disabled={!canMove} onClick={() => setAction({ mode: 'family_consumption', options: CONSUMPTION_OPTIONS })}>Registrar consumo</button>
          <button type="button" className="button button-secondary" disabled={!canMove} onClick={() => setAction({ mode: 'damaged', options: LOSS_OPTIONS })}>Registrar pérdida</button>
          <button type="button" className="button button-secondary" disabled={!canMove} onClick={() => setAction({ mode: 'physical_count' })}>Ajustar existencias</button>
        </section>

        <div className="detail-grid">
          <Card>
            <h3>Presentaciones</h3>
            <div className="table-wrap"><table>
              <thead><tr><th>Nombre</th><th>Cantidad que contiene</th><th>Precio</th><th>Códigos</th><th>Estado</th></tr></thead>
              <tbody>
                {product.presentations.map((presentation) => {
                  const codes = product.barcodes.filter((barcode) => barcode.presentation_id === presentation.id).map((barcode) => barcode.code);
                  return <tr key={presentation.id}><td>{presentation.is_primary ? '★ ' : ''}{presentation.name}</td><td>{formatQuantity(presentation.conversion_factor)} {product.unit?.code}</td><td>{formatMoney(presentation.sale_price)}</td><td>{codes.join(', ') || '—'}</td><td>{presentation.status === 'active' ? 'Activa' : 'Inactiva'}</td></tr>;
                })}
              </tbody>
            </table></div>
          </Card>

          <Card>
            <h3>Información</h3>
            <dl className="definition-list">
              <div><dt>Marca</dt><dd>{product.brand || '—'}</dd></div>
              <div><dt>Alias</dt><dd>{product.aliases.join(', ') || '—'}</dd></div>
              <div><dt>Descripción</dt><dd>{product.description || '—'}</dd></div>
              <div><dt>Unidad base</dt><dd>{product.unit?.name || 'No aplica'}</dd></div>
            </dl>
          </Card>
        </div>

        {includeCosts ? (
          <details className="filter-panel">
            <summary>Costes y rentabilidad</summary>
            <div className="table-wrap"><table>
              <thead><tr><th>Presentación</th><th>Precio de compra equivalente</th><th>Ganancia bruta estimada</th><th>Margen</th></tr></thead>
              <tbody>
                {product.presentations.map((presentation) => {
                  const cost = presentationCost(presentation, product.valuation?.average_cost);
                  const profit = grossProfit(presentation, product.valuation?.average_cost);
                  const margin = grossMargin(presentation, product.valuation?.average_cost);
                  return <tr key={presentation.id}><td>{presentation.name}</td><td>{formatMoney(cost)}</td><td>{formatMoney(profit)}</td><td>{margin === null ? 'No disponible' : `${margin.toFixed(1)}%`}</td></tr>;
                })}
              </tbody>
            </table></div>
            <p className="muted">Último precio de compra: {formatMoney(product.valuation?.last_purchase_cost)} · Coste promedio ponderado: {formatMoney(product.valuation?.average_cost)}.</p>
          </details>
        ) : null}

        <details className="filter-panel" id="movimientos">
          <summary>Historial de movimientos</summary>
          <div className="table-wrap"><table>
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Presentación</th><th>Cantidad</th><th>Antes</th><th>Después</th>{includeCosts ? <th>Precio de compra</th> : null}<th>Motivo</th></tr></thead>
            <tbody>
              {product.movements.map((movement) => {
                const cost = product.movementCosts[movement.id];
                const presentation = movement.presentation_id ? presentationById.get(movement.presentation_id) : undefined;
                return <tr key={movement.id}><td>{new Date(movement.created_at).toLocaleString('es-SV')}</td><td>{MOVEMENT_LABELS[movement.movement_type]}</td><td>{presentation?.name ?? 'Unidad base'}</td><td>{formatQuantity(movement.quantity_entered)} × {formatQuantity(movement.conversion_factor)}</td><td>{formatQuantity(movement.stock_before)}</td><td>{formatQuantity(movement.stock_after)}</td>{includeCosts ? <td>{formatMoney(cost?.unit_cost)}</td> : null}<td>{movement.reason}</td></tr>;
              })}
              {product.movements.length === 0 ? <tr><td colSpan={8}>Sin movimientos registrados.</td></tr> : null}
            </tbody>
          </table></div>
        </details>

        <div className="detail-grid">
          <details className="filter-panel">
            <summary>Historial de cambios de precio de venta</summary>
            <ul className="entity-list">
              {product.priceChanges.map((change) => <li key={change.id}><div><strong>{presentationById.get(change.presentation_id)?.name ?? 'Presentación'}</strong><span>{formatMoney(change.old_value)} → {formatMoney(change.new_value)}</span></div><span>{new Date(change.created_at).toLocaleDateString('es-SV')}</span></li>)}
              {product.priceChanges.length === 0 ? <li><div><strong>Sin cambios</strong></div></li> : null}
            </ul>
          </details>
          {includeCosts ? (
            <details className="filter-panel">
              <summary>Historial de cambios de precio de compra</summary>
              <ul className="entity-list">
                {product.costChanges.map((change) => <li key={change.id}><div><strong>{change.change_type}</strong><span>{formatMoney(change.old_value)} → {formatMoney(change.new_value)}</span></div><span>{new Date(change.created_at).toLocaleDateString('es-SV')}</span></li>)}
                {product.costChanges.length === 0 ? <li><div><strong>Sin cambios</strong></div></li> : null}
              </ul>
            </details>
          ) : null}
        </div>

        {action ? <InventoryMovementModal workspaceId={workspace.id} product={product} mode={action.mode} modeOptions={action.options} role={role} onClose={() => setAction(null)} onSaved={() => { setAction(null); setNotice('Movimiento registrado.'); void load(); }} /> : null}
      </div>
    </StoreShell>
  );
}
