import type {
  CatalogProduct,
  CompleteSalePayload,
  ProductPresentation,
  SaleLineInput,
  SalePaymentInput,
  SalePaymentMethod,
  WorkspaceRole,
} from '../types';
import { roundQuantity } from './inventory';

export function roundSaleMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export interface PosCartLine {
  key: string;
  product_id: string;
  presentation_id: string;
  product_name: string;
  presentation_name: string;
  item_type: CatalogProduct['item_type'];
  allows_fractional: boolean;
  available_stock: number;
  conversion_factor: number;
  quantity: number;
  unit_price: number;
  icon_key: string;
  color_key: string;
  shape: string;
}

export interface ScannerSettings {
  enabled: boolean;
  prefix: string;
  suffix: string;
  maxIntervalMs: number;
  minLength: number;
}

export interface ScannerBufferState {
  value: string;
  lastAt: number;
}

export const DEFAULT_SCANNER_SETTINGS: ScannerSettings = {
  enabled: true,
  prefix: '',
  suffix: 'Enter',
  maxIntervalMs: 80,
  minLength: 3,
};

export const PAYMENT_METHOD_LABELS: Record<SalePaymentMethod, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  other: 'Otro',
};

export const SALE_STATUS_LABELS = {
  completed: 'Completada',
  partially_returned: 'Devolución parcial',
  returned: 'Devuelta',
} as const;

export const CASH_ACCOUNT_LABELS = {
  sales_drawer: 'Caja de ventas',
  distributor_fund: 'Fondo de distribuidores',
  reserve: 'Reserva comercial',
  bank: 'Cuenta bancaria',
  other: 'Otra cuenta',
} as const;

export const CASH_OUTFLOW_LABELS = {
  business_expense: 'Gasto del negocio',
  family_expense: 'Gasto familiar',
  personal_expense: 'Gasto personal',
  other_withdrawal: 'Otro retiro',
  balance_purchase: 'Compra de saldo electrónico',
  supplier_payment: 'Pago a proveedor',
} as const;

export const CASH_MOVEMENT_LABELS = {
  manual_in: 'Entrada manual',
  manual_out: 'Salida manual',
  transfer_in: 'Transferencia recibida',
  transfer_out: 'Transferencia enviada',
  sale_payment: 'Venta cobrada',
  sale_refund: 'Devolución de venta',
  debt_collection: 'Cobro de fiado',
  adjustment: 'Ajuste',
} as const;

export function canOperateSales(role?: WorkspaceRole): boolean {
  return role === 'store_admin' || role === 'store_manager' || role === 'store_cashier';
}

export function canManageCash(role?: WorkspaceRole): boolean {
  return role === 'store_admin' || role === 'store_manager';
}

export function cartLineKey(productId: string, presentationId: string): string {
  return `${productId}:${presentationId}`;
}

export function createCartLine(
  product: CatalogProduct,
  presentation: ProductPresentation,
  quantity = 1,
): PosCartLine {
  return {
    key: cartLineKey(product.id, presentation.id),
    product_id: product.id,
    presentation_id: presentation.id,
    product_name: product.name,
    presentation_name: presentation.name,
    item_type: product.item_type,
    allows_fractional: product.allows_fractional,
    available_stock: product.stock,
    conversion_factor: presentation.conversion_factor,
    quantity,
    unit_price: presentation.sale_price ?? 0,
    icon_key: product.pos_icon_key,
    color_key: product.pos_color_key,
    shape: product.pos_shape,
  };
}

export function addCartLine(
  lines: PosCartLine[],
  product: CatalogProduct,
  presentation: ProductPresentation,
  quantity = 1,
): PosCartLine[] {
  const key = cartLineKey(product.id, presentation.id);
  const existing = lines.find((line) => line.key === key);
  if (existing) {
    return setCartQuantity(lines, key, roundQuantity(existing.quantity + quantity));
  }
  return [...lines, createCartLine(product, presentation, quantity)];
}

export function setCartQuantity(lines: PosCartLine[], key: string, quantity: number): PosCartLine[] {
  if (quantity <= 0) return lines.filter((line) => line.key !== key);
  return lines.map((line) => {
    if (line.key !== key) return line;
    const normalized = line.allows_fractional ? quantity : Math.trunc(quantity);
    return { ...line, quantity: Math.max(0, roundQuantity(normalized)) };
  }).filter((line) => line.quantity > 0);
}

export function setCartLinePrice(lines: PosCartLine[], key: string, unitPrice: number): PosCartLine[] {
  return lines.map((line) => line.key === key ? { ...line, unit_price: Math.max(0, roundSaleMoney(unitPrice)) } : line);
}

export function cartTotal(lines: PosCartLine[]): number {
  return roundSaleMoney(lines.reduce((total, line) => total + roundSaleMoney(line.quantity * line.unit_price), 0));
}

export function paymentSummary(total: number, payments: SalePaymentInput[]) {
  const received = roundSaleMoney(payments.reduce((sum, payment) => sum + payment.amount, 0));
  return {
    received,
    paid: roundSaleMoney(Math.min(total, received)),
    change: roundSaleMoney(Math.max(0, received - total)),
    balance: roundSaleMoney(Math.max(0, total - received)),
  };
}

export function cashSuggestions(total: number): number[] {
  const totalCents = Math.round(total * 100);
  if (totalCents <= 0) return [];
  const values = new Set<number>([Math.floor(totalCents / 100) + 1]);
  for (const denomination of [5, 10, 20, 50, 100]) {
    if (denomination * 100 >= totalCents) values.add(denomination);
  }
  return [...values].sort((a, b) => a - b).slice(0, 4);
}

export function validateCart(lines: PosCartLine[]): string | null {
  if (lines.length === 0) return 'Agrega al menos un producto al ticket.';
  for (const line of lines) {
    if (line.quantity <= 0) return `Introduce una cantidad válida para ${line.product_name}.`;
    if (!line.allows_fractional && !Number.isInteger(line.quantity)) {
      return `${line.product_name} no admite cantidades fraccionarias.`;
    }
    if (line.unit_price < 0) return `El precio de ${line.product_name} no puede ser negativo.`;
    if (line.item_type !== 'digital_service' && line.quantity * line.conversion_factor > line.available_stock) {
      return `No hay existencias suficientes de ${line.product_name}.`;
    }
  }
  return null;
}

export function buildSaleItems(lines: PosCartLine[]): SaleLineInput[] {
  return lines.map((line) => ({
    product_id: line.product_id,
    presentation_id: line.presentation_id,
    quantity: roundQuantity(line.quantity),
    unit_price: roundSaleMoney(line.unit_price),
  }));
}

export function buildSalePayload(
  workspaceId: string,
  sessionId: string,
  lines: PosCartLine[],
  payments: SalePaymentInput[],
  customerId: string | null,
  notes: string,
  idempotencyKey: string,
): CompleteSalePayload {
  return {
    workspace_id: workspaceId,
    cash_session_id: sessionId,
    customer_id: customerId,
    items: buildSaleItems(lines),
    payments,
    notes: notes.trim() || undefined,
    idempotency_key: idempotencyKey,
  };
}

export function normalizeBarcode(raw: string, settings: ScannerSettings): string {
  let value = raw.trim();
  if (settings.prefix && value.startsWith(settings.prefix)) {
    value = value.slice(settings.prefix.length);
  }
  return value.trim();
}

export function processScannerKey(
  state: ScannerBufferState,
  key: string,
  at: number,
  settings: ScannerSettings = DEFAULT_SCANNER_SETTINGS,
): { state: ScannerBufferState; code?: string } {
  if (!settings.enabled) return { state: { value: '', lastAt: at } };

  if (key === settings.suffix) {
    const code = normalizeBarcode(state.value, settings);
    const valid = code.length >= settings.minLength;
    return { state: { value: '', lastAt: at }, code: valid ? code : undefined };
  }

  if (key.length !== 1 || key === '\n' || key === '\r' || key === '\t') {
    return { state: { value: '', lastAt: at } };
  }

  const shouldContinue = state.lastAt > 0 && at - state.lastAt <= settings.maxIntervalMs;
  const value = shouldContinue ? state.value + key : key;
  return { state: { value, lastAt: at } };
}

export function scannerStorageKey(workspaceId: string, userId?: string | null, sessionId?: string | null): string {
  return ['gestion-integral-pos-cart', workspaceId, userId ?? 'anonymous', sessionId ?? 'no-session'].join(':');
}

export function scannerSettingsStorageKey(): string {
  return 'gestion-integral-scanner-settings';
}
