import type { EntityStatus } from './index';

export type InventoryItemType = 'physical_discrete' | 'physical_divisible' | 'digital_service';
export type InventoryCostStatus = 'known' | 'pending' | 'free';
export type InventoryCostChangeType = 'purchase_cost' | 'reference_cost' | 'average_cost' | 'valuation_correction';

export type InventoryMovementType =
  | 'initial_inventory'
  | 'stock_in'
  | 'adjustment_increase'
  | 'adjustment_decrease'
  | 'family_consumption'
  | 'personal_consumption'
  | 'internal_consumption'
  | 'damaged'
  | 'expired'
  | 'lost'
  | 'physical_count'
  | 'internal_transfer';

export interface InventoryUnit {
  id: string;
  workspace_id: string;
  code: string;
  name: string;
  allows_fractional: boolean;
  is_system: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProductCategory {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  status: EntityStatus;
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: string;
  workspace_id: string;
  category_id: string;
  sku: string;
  name: string;
  description: string | null;
  brand: string | null;
  aliases: string[];
  item_type: InventoryItemType;
  base_unit_id: string | null;
  allows_fractional: boolean;
  min_stock: number;
  status: EntityStatus;
  search_text: string;
  pos_icon_key: string;
  pos_color_key: string;
  pos_shape: 'rounded' | 'square' | 'circle' | 'pill';
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ProductPresentation {
  id: string;
  workspace_id: string;
  product_id: string;
  name: string;
  conversion_factor: number;
  sale_price: number | null;
  is_for_sale: boolean;
  is_for_purchase: boolean;
  is_primary: boolean;
  is_closed_package: boolean;
  status: EntityStatus;
  created_at: string;
  updated_at: string;
}

export interface ProductBarcode {
  id: string;
  workspace_id: string;
  product_id: string;
  presentation_id: string | null;
  code: string;
  is_internal: boolean;
  created_at: string;
}

export interface ProductInventory {
  workspace_id: string;
  product_id: string;
  quantity: number;
  open_quantity: number;
  updated_at: string;
}

export interface ProductValuation {
  workspace_id: string;
  product_id: string;
  average_cost: number | null;
  last_purchase_cost: number | null;
  reference_cost: number | null;
  cost_status: InventoryCostStatus;
  updated_at: string;
}

export interface InventoryMovement {
  id: string;
  workspace_id: string;
  product_id: string;
  presentation_id: string | null;
  movement_type: InventoryMovementType;
  quantity_entered: number;
  conversion_factor: number;
  base_quantity: number;
  stock_before: number;
  stock_after: number;
  open_stock_before?: number | null;
  open_stock_after?: number | null;
  reason: string;
  notes: string | null;
  created_by: string;
  created_at: string;
  operation_id: string | null;
  sale_id: string | null;
}

export interface InventoryMovementCost {
  movement_id: string;
  unit_cost: number | null;
  total_cost: number | null;
  average_cost_before: number | null;
  average_cost_after: number | null;
  cost_status: InventoryCostStatus;
}

export interface ProductPriceChange {
  id: string;
  workspace_id: string;
  product_id: string;
  presentation_id: string;
  old_value: number | null;
  new_value: number;
  reason: string | null;
  created_by: string;
  created_at: string;
  operation_id: string | null;
}

export interface ProductCostChange {
  id: string;
  workspace_id: string;
  product_id: string;
  movement_id: string | null;
  change_type: InventoryCostChangeType;
  old_value: number | null;
  new_value: number | null;
  reason: string | null;
  created_by: string;
  created_at: string;
  operation_id: string | null;
}

export interface CatalogProduct extends Product {
  category?: ProductCategory;
  unit?: InventoryUnit;
  presentations: ProductPresentation[];
  barcodes: ProductBarcode[];
  stock: number;
  open_stock: number;
  valuation?: ProductValuation;
}

export interface InventorySummary {
  active_products: number;
  archived_products: number;
  out_of_stock: number;
  low_stock: number;
  pending_cost: number;
  inventory_value: number | null;
}

export type StockState = 'available' | 'low' | 'out' | 'archived' | 'service';

export interface PresentationInput {
  id?: string;
  name: string;
  conversion_factor: number;
  sale_price: number | null;
  is_for_sale: boolean;
  is_for_purchase: boolean;
  is_primary: boolean;
  is_closed_package?: boolean;
  status?: EntityStatus;
  barcodes?: string[];
}

export interface SaveProductPayload {
  id?: string;
  workspace_id: string;
  category_id: string;
  sku?: string;
  name: string;
  description?: string;
  brand?: string;
  aliases?: string[];
  item_type: InventoryItemType;
  base_unit_id?: string | null;
  allows_fractional?: boolean;
  min_stock?: number;
  status?: EntityStatus;
  presentations: PresentationInput[];
  initial_stock?: number;
  initial_open_stock?: number;
  initial_cost?: number | null;
  cost_justification?: string;
  initial_reason?: string;
  notes?: string;
  change_reason?: string;
  idempotency_key: string;
}

export interface PriceUpdateInput {
  presentation_id: string;
  sale_price: number;
  reason?: string;
}

export interface RecordMovementPayload {
  workspace_id: string;
  product_id: string;
  presentation_id?: string | null;
  movement_type: Exclude<InventoryMovementType, 'initial_inventory'>;
  quantity: number;
  expected_stock?: number;
  unit_cost?: number | null;
  total_cost?: number | null;
  counted_unit_cost?: number | null;
  use_last_cost?: boolean;
  cost_justification?: string;
  reason: string;
  notes?: string;
  stock_target?: 'open' | 'closed';
  price_updates?: PriceUpdateInput[];
  idempotency_key: string;
}
