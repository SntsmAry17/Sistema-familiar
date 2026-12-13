import { describe, expect, it } from 'vitest';
import type { CatalogProduct, ProductPresentation } from '../types';
import {
  addCartLine,
  buildSalePayload,
  canManageCash,
  canOperateSales,
  cartTotal,
  cashSuggestions,
  paymentSummary,
  processScannerKey,
  setCartQuantity,
  validateCart,
  DEFAULT_SCANNER_SETTINGS,
} from './pos';

const presentation: ProductPresentation = {
  id: 'pres-unit',
  workspace_id: 'w1',
  product_id: 'prod1',
  name: 'Unidad',
  conversion_factor: 1,
  sale_price: 2.5,
  is_for_sale: true,
  is_for_purchase: true,
  is_primary: true,
  is_closed_package: false,
  status: 'active',
  created_at: '',
  updated_at: '',
};

const pack: ProductPresentation = {
  ...presentation,
  id: 'pres-pack',
  name: 'Paquete x12',
  conversion_factor: 12,
  sale_price: 27,
  is_primary: false,
  is_closed_package: false,
};

const product: CatalogProduct = {
  id: 'prod1',
  workspace_id: 'w1',
  category_id: 'cat1',
  sku: 'P-1',
  name: 'Producto',
  description: null,
  brand: null,
  aliases: [],
  item_type: 'physical_discrete',
  base_unit_id: 'unidad',
  allows_fractional: false,
  min_stock: 0,
  status: 'active',
  search_text: '',
  pos_icon_key: 'box',
  pos_color_key: 'teal',
  pos_shape: 'rounded',
  created_by: 'user',
  created_at: '',
  updated_at: '',
  presentations: [presentation, pack],
  barcodes: [],
  open_stock: 100,
  stock: 10,
};

describe('carrito del punto de venta', () => {
  it('incrementa la misma presentación y mantiene códigos de presentación separados', () => {
    let cart = addCartLine([], product, presentation);
    cart = addCartLine(cart, product, presentation);
    cart = addCartLine(cart, product, pack);

    expect(cart).toHaveLength(2);
    expect(cart[0].quantity).toBe(2);
    expect(cart[1].conversion_factor).toBe(12);
    expect(cartTotal(cart)).toBe(32);
  });

  it('normaliza cantidades enteras y elimina líneas en cero', () => {
    const cart = addCartLine([], product, presentation);
    expect(setCartQuantity(cart, cart[0].key, 2.8)[0].quantity).toBe(2);
    expect(setCartQuantity(cart, cart[0].key, 0)).toHaveLength(0);
  });

  it('valida stock usando el factor de conversión', () => {
    const cart = addCartLine([], product, pack);
    expect(validateCart(cart)).toContain('No hay existencias suficientes');
  });

  it('redondea cada línea igual que la confirmación en base de datos', () => {
    const cart = addCartLine([], {
      ...product,
      item_type: 'physical_divisible',
      allows_fractional: true,
    }, { ...presentation, sale_price: 0.005 }, 1);
    const withTwoLines = [...cart, { ...cart[0], key: 'otra-linea', quantity: 1 }];

    expect(cartTotal(withTwoLines)).toBe(0.02);
  });

  it('calcula pago, cambio y saldo pendiente', () => {
    expect(paymentSummary(10, [{ method: 'cash', amount: 15 }])).toEqual({
      received: 15,
      paid: 10,
      change: 5,
      balance: 0,
    });
    expect(paymentSummary(10, [{ method: 'cash', amount: 6 }])).toEqual({
      received: 6,
      paid: 6,
      change: 0,
      balance: 4,
    });
  });

  it('sugiere el entero superior y denominaciones sencillas', () => {
    expect(cashSuggestions(3.5)).toEqual([4, 5, 10, 20]);
    expect(cashSuggestions(8.75)).toEqual([9, 10, 20, 50]);
    expect(cashSuggestions(5)).toEqual([5, 6, 10, 20]);
  });

  it('construye una carga de venta idempotente', () => {
    const payload = buildSalePayload('w1', 's1', addCartLine([], product, presentation), [{ method: 'cash', amount: 2.5 }], 'customer', ' nota ', 'key-123456');
    expect(payload.cash_session_id).toBe('s1');
    expect(payload.items).toEqual([{ product_id: 'prod1', presentation_id: 'pres-unit', quantity: 1, unit_price: 2.5 }]);
    expect(payload.notes).toBe('nota');
    expect(payload.idempotency_key).toBe('key-123456');
  });
});

describe('captura del escáner', () => {
  it('detecta una secuencia rápida terminada en Enter', () => {
    let state = { value: '', lastAt: 0 };
    state = processScannerKey(state, '7', 100).state;
    state = processScannerKey(state, '4', 120).state;
    state = processScannerKey(state, '9', 150).state;
    const result = processScannerKey(state, 'Enter', 170);
    expect(result.code).toBe('749');
  });

  it('reinicia una secuencia lenta para no confundir escritura normal', () => {
    let state = { value: '', lastAt: 0 };
    state = processScannerKey(state, 'a', 0).state;
    state = processScannerKey(state, 'b', 1000).state;
    state = processScannerKey(state, 'c', 2000).state;
    const result = processScannerKey(state, 'Enter', 3000);
    expect(result.code).toBeUndefined();
  });

  it('aplica prefijo configurable y longitud mínima', () => {
    const settings = { ...DEFAULT_SCANNER_SETTINGS, prefix: 'POS-', minLength: 5 };
    let state = { value: '', lastAt: 0 };
    for (const [index, key] of ['P', 'O', 'S', '-', '1', '2', '3', '4'].entries()) {
      state = processScannerKey(state, key, (index + 1) * 10).state;
    }
    expect(processScannerKey(state, 'Enter', 90, settings).code).toBeUndefined();
    expect(processScannerKey(state, 'Enter', 90, { ...settings, minLength: 4 }).code).toBe('1234');
  });
});

describe('permisos comerciales', () => {
  it('permite ventas a administración, gerencia y caja', () => {
    expect(canOperateSales('store_admin')).toBe(true);
    expect(canOperateSales('store_manager')).toBe(true);
    expect(canOperateSales('store_cashier')).toBe(true);
    expect(canOperateSales('family_viewer')).toBe(false);
  });

  it('restringe la administración de fondos a administración y gerencia', () => {
    expect(canManageCash('store_admin')).toBe(true);
    expect(canManageCash('store_manager')).toBe(true);
    expect(canManageCash('store_cashier')).toBe(false);
  });
});
