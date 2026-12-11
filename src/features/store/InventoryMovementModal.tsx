import { useMemo, useState, type FormEvent } from 'react';
import { Alert, Button, Field } from '../../components/ui';
import {
  canManageInventory,
  formatMoney,
  formatQuantity,
  MOVEMENT_LABELS,
  newIdempotencyKey,
  presentationCost,
  toBaseQuantity,
} from '../../lib/inventory';
import { readableError, recordInventoryMovement } from '../../services/inventoryService';
import type { CatalogProduct, InventoryMovementType, WorkspaceRole } from '../../types';

type MovementMode = Exclude<InventoryMovementType, 'initial_inventory'>;

interface Props {
  workspaceId: string;
  product: CatalogProduct;
  mode: MovementMode;
  role: WorkspaceRole;
  onClose: () => void;
  onSaved: () => void;
}

const NEGATIVE_MODES: MovementMode[] = [
  'adjustment_decrease',
  'family_consumption',
  'personal_consumption',
  'internal_consumption',
  'damaged',
  'expired',
  'lost',
];

export function InventoryMovementModal({ workspaceId, product, mode, role, onClose, onSaved }: Props) {
  const presentations = product.presentations.filter((item) => item.status === 'active');
  const primary = presentations.find((item) => item.is_primary) ?? presentations[0];
  const [presentationId, setPresentationId] = useState(primary?.id ?? '');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState(MOVEMENT_LABELS[mode]);
  const [notes, setNotes] = useState('');
  const [unitCost, setUnitCost] = useState('');
  const [totalCost, setTotalCost] = useState('');
  const [useLastCost, setUseLastCost] = useState(false);
  const [costJustification, setCostJustification] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idempotencyKey] = useState(newIdempotencyKey);
  const [priceInputs, setPriceInputs] = useState<Record<string, string>>(() =>
    Object.fromEntries(presentations.map((item) => [item.id, item.sale_price?.toString() ?? ''])),
  );

  const presentation = presentations.find((item) => item.id === presentationId) ?? primary;
  const quantityNumber = Number(quantity || 0);
  const baseQuantity = presentation ? toBaseQuantity(quantityNumber, presentation.conversion_factor) : quantityNumber;
  const stockAfter = useMemo(() => {
    if (mode === 'physical_count') return baseQuantity;
    return NEGATIVE_MODES.includes(mode) ? product.stock - baseQuantity : product.stock + baseQuantity;
  }, [baseQuantity, mode, product.stock]);
  const canManage = canManageInventory(role);

  if (!canManage) {
    return (
      <div className="modal-backdrop" role="presentation">
        <section className="modal-card" role="dialog" aria-modal="true">
          <Alert tone="error">Tu rol no permite modificar el inventario.</Alert>
          <Button variant="secondary" onClick={onClose}>Cerrar</Button>
        </section>
      </div>
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (quantityNumber < 0 || (mode !== 'physical_count' && quantityNumber <= 0)) {
      setError('Introduce una cantidad válida.');
      return;
    }
    if (stockAfter < 0) {
      setError('La operación dejaría existencias negativas.');
      return;
    }

    const priceUpdates = mode === 'stock_in'
      ? presentations.flatMap((item) => {
          const next = priceInputs[item.id]?.trim();
          if (!next || item.sale_price === Number(next)) return [];
          return [{ presentation_id: item.id, sale_price: Number(next), reason: 'Actualización durante entrada de existencias' }];
        })
      : [];

    setSubmitting(true);
    try {
      await recordInventoryMovement({
        workspace_id: workspaceId,
        product_id: product.id,
        presentation_id: presentation?.id ?? null,
        movement_type: mode,
        quantity: quantityNumber,
        expected_stock: mode === 'physical_count' ? product.stock : undefined,
        unit_cost: unitCost.trim() ? Number(unitCost) : undefined,
        total_cost: totalCost.trim() ? Number(totalCost) : undefined,
        counted_unit_cost: mode === 'physical_count' && unitCost.trim() ? Number(unitCost) : undefined,
        use_last_cost: useLastCost,
        cost_justification: costJustification.trim() || undefined,
        reason: reason.trim(),
        notes: notes.trim() || undefined,
        price_updates: priceUpdates,
        idempotency_key: idempotencyKey,
      });
      onSaved();
    } catch (err) {
      setError(readableError(err));
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="movement-title">
        <header className="modal-header">
          <div>
            <p className="eyebrow">{MOVEMENT_LABELS[mode]}</p>
            <h2 id="movement-title">{product.name}</h2>
          </div>
          <button type="button" className="button button-ghost" onClick={onClose}>Cerrar</button>
        </header>

        {error ? <Alert tone="error">{error}</Alert> : null}

        <form onSubmit={submit} className="modal-form">
          <div className="inventory-preview">
            <span>Existencias actuales: <strong>{formatQuantity(product.stock)}</strong></span>
            <span>Equivalente: <strong>{formatQuantity(baseQuantity)}</strong> {product.unit?.code ?? ''}</span>
            <span>Existencias resultantes: <strong>{formatQuantity(stockAfter)}</strong></span>
          </div>

          <Field label="Presentación" htmlFor="movement-presentation">
            <select id="movement-presentation" value={presentationId} onChange={(event) => setPresentationId(event.target.value)}>
              <option value="">Unidad base ({product.unit?.name ?? 'base'})</option>
              {presentations.map((item) => (
                <option key={item.id} value={item.id}>{item.name} × {formatQuantity(item.conversion_factor)}</option>
              ))}
            </select>
          </Field>

          <Field label={mode === 'physical_count' ? 'Cantidad contada' : 'Cantidad'} htmlFor="movement-quantity">
            <input
              id="movement-quantity"
              type="number"
              min="0"
              step={product.allows_fractional ? '0.001' : '1'}
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
              required
            />
          </Field>

          {mode === 'stock_in' ? (
            <div className="form-grid">
              <Field label="Precio de compra por unidad base" htmlFor="movement-unit-cost">
                <input id="movement-unit-cost" type="number" min="0" step="0.000001" value={unitCost} onChange={(event) => setUnitCost(event.target.value)} />
              </Field>
              <Field label="Total pagado por la mercadería" htmlFor="movement-total-cost">
                <input id="movement-total-cost" type="number" min="0" step="0.01" value={totalCost} onChange={(event) => setTotalCost(event.target.value)} />
              </Field>
              <label className="checkbox-field">
                <input type="checkbox" checked={useLastCost} onChange={(event) => setUseLastCost(event.target.checked)} />
                Usar último precio de compra ({formatMoney(product.valuation?.last_purchase_cost)})
              </label>
            </div>
          ) : null}

          {mode === 'physical_count' && product.valuation?.average_cost == null ? (
            <Field label="Precio de compra por unidad de lo encontrado" htmlFor="count-cost">
              <input id="count-cost" type="number" min="0" step="0.000001" value={unitCost} onChange={(event) => setUnitCost(event.target.value)} />
            </Field>
          ) : null}

          {Number(unitCost || totalCost || 0) === 0 && (mode === 'stock_in' || (mode === 'physical_count' && stockAfter > product.stock)) ? (
            <Field label="Justificación si el precio de compra es cero" htmlFor="cost-justification">
              <input id="cost-justification" value={costJustification} onChange={(event) => setCostJustification(event.target.value)} />
            </Field>
          ) : null}

          <Field label="Motivo" htmlFor="movement-reason">
            <input id="movement-reason" value={reason} onChange={(event) => setReason(event.target.value)} required />
          </Field>
          <Field label="Observaciones" htmlFor="movement-notes">
            <textarea id="movement-notes" value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} />
          </Field>

          {mode === 'stock_in' ? (
            <section className="price-update-panel">
              <h3>Precios de venta</h3>
              <p className="muted">Solo se guardan cambios confirmados.</p>
              {presentations.filter((item) => item.is_for_sale).map((item) => {
                const equivalentCost = product.valuation?.average_cost != null ? presentationCost(item, product.valuation.average_cost) : null;
                const nextPrice = Number(priceInputs[item.id] || 0);
                return (
                  <div key={item.id} className="price-update-row">
                    <span>{item.name}</span>
                    <input
                      aria-label={`Precio de ${item.name}`}
                      type="number"
                      min="0"
                      step="0.01"
                      value={priceInputs[item.id]}
                      onChange={(event) => setPriceInputs((current) => ({ ...current, [item.id]: event.target.value }))}
                    />
                    {equivalentCost !== null && nextPrice < equivalentCost ? (
                      <small className="warning-text">Precio inferior al precio de compra equivalente ({formatMoney(equivalentCost)}).</small>
                    ) : null}
                  </div>
                );
              })}
            </section>
          ) : null}

          <div className="button-row">
            <Button type="submit" loading={submitting}>Confirmar movimiento</Button>
            <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
          </div>
        </form>
      </section>
    </div>
  );
}
