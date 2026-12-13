import { describe, expect, it } from 'vitest';
import {
  getStockState,
  grossMargin,
  grossProfit,
  inventoryValue,
  normalizeSearchText,
  presentationCost,
  toBaseQuantity,
  weightedAverageCost,
} from './inventory';
import type { CatalogProduct, ProductPresentation } from '../types';

const presentation: ProductPresentation = {
  id: 'p1',
  workspace_id: 'w1',
  product_id: 'prod1',
  name: 'Arroba',
  conversion_factor: 25,
  sale_price: 29,
  is_for_sale: true,
  is_for_purchase: true,
  is_primary: true,
  is_closed_package: false,
  status: 'active',
  created_at: '',
  updated_at: '',
};

const productBase: CatalogProduct = {
  id: 'prod1',
  workspace_id: 'w1',
  category_id: 'cat1',
  sku: 'P-1',
  name: 'Frijol rojo',
  description: null,
  brand: null,
  aliases: [],
  item_type: 'physical_divisible',
  base_unit_id: 'lb',
  allows_fractional: true,
  min_stock: 10,
  status: 'active',
  search_text: '',
  created_by: 'user',
  created_at: '',
  updated_at: '',
  presentations: [presentation],
  barcodes: [],
  open_stock: 100,
  stock: 20,
  pos_icon_key: 'box',
  pos_color_key: 'teal',
  pos_shape: 'rounded',
};

describe('conversiones de inventario', () => {
  it('convierte presentaciones a unidad base', () => {
    expect(toBaseQuantity(2, 100)).toBe(200);
    expect(toBaseQuantity(0.5, 1)).toBe(0.5);
  });

  it('calcula coste promedio ponderado', () => {
    expect(weightedAverageCost(10, 0.5, 10, 0.7)).toBeCloseTo(0.6);
    expect(weightedAverageCost(0, null, 10, 0.7)).toBeCloseTo(0.7);
    expect(weightedAverageCost(10, null, 10, 0.7)).toBeNull();
  });

  it('calcula coste, ganancia bruta estimada y margen por presentación', () => {
    expect(presentationCost(presentation, 1)).toBe(25);
    expect(grossProfit(presentation, 1)).toBe(4);
    expect(grossMargin(presentation, 1)).toBeCloseTo(13.793, 3);
  });

  it('calcula la valoración del inventario', () => {
    expect(inventoryValue(20, 0.6)).toBeCloseTo(12);
    expect(inventoryValue(20, null)).toBeNull();
  });
});

describe('estados de existencias', () => {
  it('deriva disponible, bajo, agotado, archivado y servicio', () => {
    expect(getStockState(productBase)).toBe('available');
    expect(getStockState({ ...productBase, stock: 10 })).toBe('low');
    expect(getStockState({ ...productBase, stock: 0 })).toBe('out');
    expect(getStockState({ ...productBase, status: 'inactive' })).toBe('archived');
    expect(getStockState({ ...productBase, item_type: 'digital_service' })).toBe('service');
  });
});

describe('búsqueda', () => {
  it('normaliza mayúsculas y tildes', () => {
    expect(normalizeSearchText('  FRIJÓL ÁGIL ')).toBe('frijol agil');
  });
});
