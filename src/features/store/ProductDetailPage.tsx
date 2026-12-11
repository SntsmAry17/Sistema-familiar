import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, Card, Loading } from '../../components/ui';
import {
  canManageInventory,
  canViewInventoryCosts,
  formatMoney,
  formatQuantity,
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
const ACTIONS: QuickAction[] = ['stock_in', 'family_consumption', 'personal_consumption', 'internal_consumption', 'damaged', 'expired', 'lost', 'physical_count'];

export function ProductDetailPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const { id } = useParams();
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mode, setMode] = useState<QuickAction | null>(null);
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

  if (loading) return <StoreShell><Loading label="Cargando producto…" /></StoreShell>;
  if (error) return <StoreShell><Alert tone="error">{error}</Alert></StoreShell>;
  if (!product) return <StoreShell><Alert tone="info">Producto no encontrado.</Alert></StoreShell>;

  const state = getStockState(product);
  const presentationById = new Map(product.presentations.map((item) => [item.id, item]));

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
          {canManage ? <Link className="button button-primary" to={`/app/tienda/catalogo/${product.id}/editar`}>Editar</Link> : null}
        </div>
      </header>

      <section className="summary-grid">
        <Card><span className="summary-value">{product.item_type === 'digital_service' ? 'No aplica' : formatQuantity(product.stock)}</span><span className="summary-label">Existencias {product.unit?.code}</span></Card>
        <Card><span className="summary-value">{formatQuantity(product.min_stock)}</span><span className="summary-label">Existencias mínimas</span></Card>
        <Card><span className="summary-value">{includeCosts ? formatMoney(product.valuation?.average_cost) : 'Restringido'}</span><span className="summary-label">Precio de compra promedio</span></Card>
        <Card><span className="summary-value">{includeCosts ? formatMoney(product.valuation?.last_purchase_cost) : 'Restringido'}</span><span className="summary-label">Último precio de compra</span></Card>
      </section>

      <section className="quick-actions detail-actions">
        {ACTIONS.map((action) => (
          <button key={action} type="button" className="button button-secondary" disabled={!canManage || product.item_type === 'digital_service' || product.status !== 'active'} onClick={() => setMode(action)}>
            {MOVEMENT_LABELS[action]}
          </button>
        ))}
      </section>

      <div className="detail-grid">
        <Card>
          <h3>Presentaciones</h3>
          <div className="table-wrap"><table>
            <thead><tr><th>Nombre</th><th>Cantidad que contiene</th><th>Precio</th>{includeCosts ? <th>Precio de compra</th> : null}{includeCosts ? <th>Margen</th> : null}<th>Códigos</th><th>Estado</th></tr></thead>
            <tbody>
              {product.presentations.map((presentation) => {
                const cost = presentationCost(presentation, product.valuation?.average_cost);
                const profit = grossProfit(presentation, product.valuation?.average_cost);
                const margin = grossMargin(presentation, product.valuation?.average_cost);
                const codes = product.barcodes.filter((barcode) => barcode.presentation_id === presentation.id).map((barcode) => barcode.code);
                return <tr key={presentation.id}><td>{presentation.is_primary ? '★ ' : ''}{presentation.name}</td><td>{formatQuantity(presentation.conversion_factor)} {product.unit?.code}</td><td>{formatMoney(presentation.sale_price)}</td>{includeCosts ? <td>{formatMoney(cost)}</td> : null}{includeCosts ? <td>{profit === null ? 'No disponible' : `${formatMoney(profit)} / ${margin?.toFixed(1)}%`}</td> : null}<td>{codes.join(', ') || '—'}</td><td>{presentation.status === 'active' ? 'Activa' : 'Inactiva'}</td></tr>;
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

      <Card>
        <h3>Movimientos</h3>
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
      </Card>

      <div className="detail-grid">
        <Card>
          <h3>Cambios de precio</h3>
          <ul className="entity-list">
            {product.priceChanges.map((change) => <li key={change.id}><div><strong>{presentationById.get(change.presentation_id)?.name ?? 'Presentación'}</strong><span>{formatMoney(change.old_value)} → {formatMoney(change.new_value)}</span></div><span>{new Date(change.created_at).toLocaleDateString('es-SV')}</span></li>)}
            {product.priceChanges.length === 0 ? <li><div><strong>Sin cambios</strong></div></li> : null}
          </ul>
        </Card>
        {includeCosts ? (
          <Card>
            <h3>Cambios de precio de compra</h3>
            <ul className="entity-list">
              {product.costChanges.map((change) => <li key={change.id}><div><strong>{change.change_type}</strong><span>{formatMoney(change.old_value)} → {formatMoney(change.new_value)}</span></div><span>{new Date(change.created_at).toLocaleDateString('es-SV')}</span></li>)}
              {product.costChanges.length === 0 ? <li><div><strong>Sin cambios</strong></div></li> : null}
            </ul>
          </Card>
        ) : null}
      </div>

      {mode ? <InventoryMovementModal workspaceId={workspace.id} product={product} mode={mode} role={role} onClose={() => setMode(null)} onSaved={() => { setMode(null); setNotice('Movimiento registrado.'); void load(); }} /> : null}
      </div>
    </StoreShell>
  );
}
