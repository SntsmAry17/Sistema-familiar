import type {
  CatalogProduct,
  InventoryMovementType,
  ProductPresentation,
  StockState,
} from '../types';

export const MOVEMENT_LABELS: Record<InventoryMovementType, string> = {
  initial_inventory: 'Inventario inicial',
  stock_in: 'Entrada de existencias',
  adjustment_increase: 'Ajuste positivo',
  adjustment_decrease: 'Salida de mercancía',
  family_consumption: 'Consumo familiar',
  personal_consumption: 'Consumo personal',
  internal_consumption: 'Consumo interno',
  damaged: 'Producto dañado',
  expired: 'Producto vencido',
  lost: 'Pérdida o extravío',
  physical_count: 'Conteo físico',
  internal_transfer: 'Traslado interno',
};

export const ITEM_TYPE_LABELS = {
  physical_discrete: 'Producto normal',
  physical_divisible: 'Producto a granel',
  digital_service: 'Servicio digital',
} as const;

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

export function toBaseQuantity(quantity: number, conversionFactor: number): number {
  return roundQuantity(quantity * conversionFactor);
}

export function roundQuantity(value: number): number {
  return Math.round((value + Number.EPSILON) * 1_000_000_000) / 1_000_000_000;
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

export function weightedAverageCost(
  currentStock: number,
  currentAverageCost: number | null,
  incomingQuantity: number,
  incomingUnitCost: number,
): number | null {
  if (incomingQuantity <= 0 || incomingUnitCost < 0) return currentAverageCost;
  if (currentAverageCost === null) return currentStock > 0 ? null : incomingUnitCost;
  const totalQuantity = currentStock + incomingQuantity;
  if (totalQuantity <= 0) return incomingUnitCost;
  return ((currentAverageCost * currentStock) + (incomingUnitCost * incomingQuantity)) / totalQuantity;
}

export function getStockState(product: Pick<CatalogProduct, 'status' | 'item_type' | 'stock' | 'min_stock'>): StockState {
  if (product.status !== 'active') return 'archived';
  if (product.item_type === 'digital_service') return 'service';
  if (product.stock === 0) return 'out';
  if (product.min_stock > 0 && product.stock <= product.min_stock) return 'low';
  return 'available';
}

export function getStockStateLabel(state: StockState): string {
  switch (state) {
    case 'archived': return 'Archivado';
    case 'out': return 'Agotado';
    case 'low': return 'Existencias bajas';
    case 'service': return 'Servicio';
    default: return 'Disponible';
  }
}

export function getPrimaryPresentation(product: CatalogProduct): ProductPresentation | undefined {
  return product.presentations.find((presentation) => presentation.is_primary && presentation.status === 'active')
    ?? product.presentations.find((presentation) => presentation.status === 'active');
}

export function presentationCost(presentation: ProductPresentation, averageCost: number | null | undefined): number | null {
  if (averageCost === null || averageCost === undefined) return null;
  return averageCost * presentation.conversion_factor;
}

export function grossProfit(presentation: ProductPresentation, averageCost: number | null | undefined): number | null {
  const cost = presentationCost(presentation, averageCost);
  if (cost === null || presentation.sale_price === null) return null;
  return presentation.sale_price - cost;
}

export function grossMargin(presentation: ProductPresentation, averageCost: number | null | undefined): number | null {
  const profit = grossProfit(presentation, averageCost);
  if (profit === null || !presentation.sale_price) return null;
  return (profit / presentation.sale_price) * 100;
}

export function inventoryValue(stock: number, averageCost: number | null | undefined): number | null {
  if (averageCost === null || averageCost === undefined) return null;
  return stock * averageCost;
}

export function formatQuantity(value: number, allowFractional = true): string {
  const digits = allowFractional ? 3 : 0;
  return new Intl.NumberFormat('es-SV', {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  }).format(value);
}

export function formatMoney(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'No disponible';
  return new Intl.NumberFormat('es-SV', { style: 'currency', currency: 'USD' }).format(value);
}

export function isWholeQuantity(quantity: number, conversionFactor = 1): boolean {
  const base = quantity * conversionFactor;
  return Number.isInteger(quantity) && Number.isInteger(base);
}

export function canManageInventory(role?: string): boolean {
  return role === 'store_admin' || role === 'store_manager';
}

export function canViewInventoryCosts(role?: string): boolean {
  return role === 'store_admin' || role === 'store_manager';
}

export function newIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `op-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
