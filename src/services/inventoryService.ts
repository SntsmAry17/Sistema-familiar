import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { getPrimaryPresentation, normalizeSearchText } from '../lib/inventory';
import type {
  CatalogProduct,
  InventoryMovement,
  InventoryMovementCost,
  InventorySummary,
  InventoryUnit,
  Product,
  ProductBarcode,
  ProductCategory,
  ProductCostChange,
  ProductInventory,
  ProductPresentation,
  ProductPriceChange,
  ProductValuation,
  RecordMovementPayload,
  SaveProductPayload,
} from '../types/inventory';
import type { EntityStatus } from '../types';

export interface CatalogFilters {
  search?: string;
  categoryId?: string;
  itemType?: string;
  status?: EntityStatus | 'all';
  stockState?: 'all' | 'available' | 'low' | 'out';
  page?: number;
  pageSize?: number;
  sort?: 'name' | 'sku' | 'updated_at';
  ascending?: boolean;
  includeCosts?: boolean;
}

export interface CatalogResult {
  products: CatalogProduct[];
  total: number;
}

export interface ProductDetail extends CatalogProduct {
  movements: InventoryMovement[];
  movementCosts: Record<string, InventoryMovementCost>;
  priceChanges: ProductPriceChange[];
  costChanges: ProductCostChange[];
}

function requireSupabase() {
  if (!supabase) throw new Error('Configura Supabase antes de usar el inventario.');
  return supabase;
}

function throwIfError(error: PostgrestError | null): void {
  if (error) throw error;
}

interface ServiceErrorDetails {
  message: string;
  code?: string;
  details?: string;
  hint?: string;
}

const textValue = (value: unknown): string | undefined => {
  if (typeof value !== 'string' || !value.trim() || value === '[object Object]') return undefined;
  return value.trim();
};

export function serviceErrorDetails(error: unknown): ServiceErrorDetails {
  if (error instanceof Error) return { message: error.message || 'Error desconocido.' };
  if (typeof error === 'string') return { message: error };
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    const message = textValue(record.message)
      ?? textValue(record.details)
      ?? textValue(record.hint)
      ?? 'No se pudo completar la operación en Supabase.';
    return {
      message,
      code: textValue(record.code),
      details: textValue(record.details),
      hint: textValue(record.hint),
    };
  }
  return { message: 'No se pudo completar la operación.' };
}

export function readableError(error: unknown): string {
  const extracted = serviceErrorDetails(error);
  let message = extracted.message;
  if (message.includes('duplicate key')) message = 'Ya existe un registro con esos datos.';
  else if (message.includes('row-level security') || message.includes('permission denied')) message = 'No tienes permisos para realizar esta operación.';
  else if (message.includes('does not exist') && message.includes('save_product')) message = 'La función de guardado del catálogo no está disponible en Supabase. Verifica que la migración de inventario esté aplicada.';
  else if (message.includes('foreign key')) message = 'Algún dato relacionado ya no existe. Actualiza la página y revisa categoría, unidad o producto.';
  else if (message.includes('invalid input syntax')) message = 'Algún campo contiene un formato inválido para Supabase.';
  else if (message.includes('not-null') || message.includes('null value')) message = 'Falta un campo obligatorio en la operación.';

  const technical = [
    extracted.details && extracted.details !== extracted.message ? `Detalle: ${extracted.details}` : null,
    extracted.hint ? `Sugerencia: ${extracted.hint}` : null,
    extracted.code ? `Código: ${extracted.code}` : null,
  ].filter(Boolean);
  return [message, ...technical].join(' ');
}

export async function fetchCategories(workspaceId: string): Promise<ProductCategory[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('product_categories')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('name');
  throwIfError(error);
  return (data ?? []) as ProductCategory[];
}

export async function fetchUnits(workspaceId: string): Promise<InventoryUnit[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('inventory_units')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('name');
  throwIfError(error);
  return (data ?? []) as InventoryUnit[];
}

export async function saveCategory(input: {
  id?: string;
  workspace_id: string;
  name: string;
  description?: string;
  status?: EntityStatus;
}): Promise<ProductCategory> {
  const client = requireSupabase();
  const values = {
    workspace_id: input.workspace_id,
    name: input.name.trim(),
    description: input.description?.trim() || null,
    status: input.status ?? 'active',
  };
  const query = input.id
    ? client.from('product_categories').update(values).eq('id', input.id).eq('workspace_id', input.workspace_id).select().single()
    : client.from('product_categories').insert(values).select().single();
  const { data, error } = await query;
  throwIfError(error);
  return data as ProductCategory;
}

export async function saveUnit(input: {
  id?: string;
  workspace_id: string;
  code: string;
  name: string;
  allows_fractional: boolean;
}): Promise<void> {
  const client = requireSupabase();
  const values = {
    workspace_id: input.workspace_id,
    code: input.code.trim().toLowerCase(),
    name: input.name.trim(),
    allows_fractional: input.allows_fractional,
  };
  const query = input.id
    ? client.from('inventory_units').update(values).eq('id', input.id).eq('workspace_id', input.workspace_id)
    : client.from('inventory_units').insert(values);
  const { error } = await query;
  throwIfError(error);
}

async function fetchSearchReferences(workspaceId: string, term: string) {
  const client = requireSupabase();
  const escaped = `%${term}%`;
  const [categories, presentations, barcodes] = await Promise.all([
    client.from('product_categories').select('id').eq('workspace_id', workspaceId).ilike('name', escaped).limit(40),
    client.from('product_presentations').select('product_id').eq('workspace_id', workspaceId).ilike('name', escaped).limit(120),
    client.from('product_barcodes').select('product_id').eq('workspace_id', workspaceId).ilike('code', escaped).limit(120),
  ]);
  throwIfError(categories.error);
  throwIfError(presentations.error);
  throwIfError(barcodes.error);
  return {
    categoryIds: (categories.data ?? []).map((row) => row.id as string),
    productIds: [
      ...(presentations.data ?? []).map((row) => row.product_id as string),
      ...(barcodes.data ?? []).map((row) => row.product_id as string),
    ],
  };
}

async function hydrateProducts(
  workspaceId: string,
  products: Product[],
  includeCosts: boolean,
): Promise<CatalogProduct[]> {
  if (products.length === 0) return [];
  const client = requireSupabase();
  const ids = products.map((product) => product.id);
  const requests = [
    client.from('product_categories').select('*').eq('workspace_id', workspaceId),
    client.from('inventory_units').select('*').eq('workspace_id', workspaceId),
    client.from('product_presentations').select('*').eq('workspace_id', workspaceId).in('product_id', ids).order('name'),
    client.from('product_barcodes').select('*').eq('workspace_id', workspaceId).in('product_id', ids),
    client.from('product_inventory').select('*').eq('workspace_id', workspaceId).in('product_id', ids),
    includeCosts
      ? client.from('product_valuations').select('*').eq('workspace_id', workspaceId).in('product_id', ids)
      : Promise.resolve({ data: [] as ProductValuation[], error: null }),
  ] as const;
  const [categories, units, presentations, barcodes, inventory, valuations] = await Promise.all(requests);
  [categories, units, presentations, barcodes, inventory, valuations].forEach((result) => throwIfError(result.error));

  const categoryById = new Map((categories.data as ProductCategory[]).map((item) => [item.id, item]));
  const unitById = new Map((units.data as InventoryUnit[]).map((item) => [item.id, item]));
  const stockByProduct = new Map((inventory.data as ProductInventory[]).map((item) => [item.product_id, Number(item.quantity)]));
  const openStockByProduct = new Map((inventory.data as ProductInventory[]).map((item) => [item.product_id, Number(item.open_quantity ?? item.quantity)]));
  const valuationByProduct = new Map((valuations.data as ProductValuation[]).map((item) => [item.product_id, item]));

  return products.map((product) => ({
    ...product,
    category: categoryById.get(product.category_id),
    unit: product.base_unit_id ? unitById.get(product.base_unit_id) : undefined,
    presentations: (presentations.data as ProductPresentation[]).filter((item) => item.product_id === product.id),
    barcodes: (barcodes.data as ProductBarcode[]).filter((item) => item.product_id === product.id),
    stock: stockByProduct.get(product.id) ?? 0,
    open_stock: openStockByProduct.get(product.id) ?? stockByProduct.get(product.id) ?? 0,
    valuation: valuationByProduct.get(product.id),
  }));
}

export async function fetchCatalog(workspaceId: string, filters: CatalogFilters): Promise<CatalogResult> {
  const client = requireSupabase();
  const page = filters.page ?? 0;
  const pageSize = filters.pageSize ?? 20;
  const term = normalizeSearchText(filters.search ?? '').replace(/[,"().]/g, ' ').trim();

  let query = client
    .from('products')
    .select('*', { count: 'exact' })
    .eq('workspace_id', workspaceId);

  if (filters.categoryId) query = query.eq('category_id', filters.categoryId);
  if (filters.itemType) query = query.eq('item_type', filters.itemType);
  if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status);

  if (term) {
    const refs = await fetchSearchReferences(workspaceId, term);
    const clauses = [`search_text.ilike.%${term}%`];
    const productIds = [...new Set(refs.productIds)];
    if (productIds.length) clauses.push(`id.in.(${productIds.join(',')})`);
    if (refs.categoryIds.length) clauses.push(`category_id.in.(${refs.categoryIds.join(',')})`);
    query = query.or(clauses.join(','));
  }

  const sort = filters.sort ?? 'name';
  const { data, error, count } = await query
    .order(sort, { ascending: filters.ascending ?? true })
    .order('name', { ascending: true })
    .range(page * pageSize, page * pageSize + pageSize - 1);

  throwIfError(error);
  let products = await hydrateProducts(workspaceId, (data ?? []) as Product[], Boolean(filters.includeCosts));

  if (filters.stockState && filters.stockState !== 'all') {
    products = products.filter((product) => {
      if (product.item_type === 'digital_service') return false;
      if (filters.stockState === 'out') return product.stock === 0;
      if (filters.stockState === 'low') return product.stock > 0 && product.min_stock > 0 && product.stock <= product.min_stock;
      return product.stock > product.min_stock;
    });
  }

  return { products, total: count ?? products.length };
}

export async function fetchProductDetail(
  workspaceId: string,
  productId: string,
  includeCosts: boolean,
): Promise<ProductDetail> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('products')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('id', productId)
    .single();
  throwIfError(error);
  const [product] = await hydrateProducts(workspaceId, [data as Product], includeCosts);
  if (!product) throw new Error('Producto no encontrado.');

  const movementQuery = client
    .from('inventory_movements')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('product_id', productId)
    .order('created_at', { ascending: false })
    .limit(100);
  const priceQuery = client
    .from('product_price_changes')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('product_id', productId)
    .order('created_at', { ascending: false })
    .limit(100);
  const costQuery = includeCosts
    ? client.from('product_cost_changes').select('*')
        .eq('workspace_id', workspaceId).eq('product_id', productId)
        .order('created_at', { ascending: false }).limit(100)
    : Promise.resolve({ data: [] as ProductCostChange[], error: null });

  const [movements, priceChanges, costChanges] = await Promise.all([movementQuery, priceQuery, costQuery]);
  [movements, priceChanges, costChanges].forEach((result) => throwIfError(result.error));

  const movementRows = (movements.data ?? []) as InventoryMovement[];
  let movementCosts: Record<string, InventoryMovementCost> = {};
  if (includeCosts && movementRows.length) {
    const { data: costs, error: costsError } = await client
      .from('inventory_movement_costs')
      .select('*')
      .in('movement_id', movementRows.map((movement) => movement.id));
    throwIfError(costsError);
    movementCosts = Object.fromEntries(
      ((costs ?? []) as InventoryMovementCost[]).map((cost) => [cost.movement_id, cost]),
    );
  }

  return {
    ...product,
    movements: movementRows,
    movementCosts,
    priceChanges: (priceChanges.data ?? []) as ProductPriceChange[],
    costChanges: (costChanges.data ?? []) as ProductCostChange[],
  };
}

export async function findProductByBarcode(
  workspaceId: string,
  code: string,
  includeCosts: boolean,
): Promise<{ product: CatalogProduct; presentation?: ProductPresentation } | null> {
  const client = requireSupabase();
  const { data: barcode, error } = await client
    .from('product_barcodes')
    .select('*')
    .eq('workspace_id', workspaceId)
    .ilike('code', code.trim())
    .maybeSingle();
  throwIfError(error);
  if (!barcode) return null;

  const { data: productData, error: productError } = await client
    .from('products')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('id', barcode.product_id)
    .single();
  throwIfError(productError);
  const [product] = await hydrateProducts(workspaceId, [productData as Product], includeCosts);
  return {
    product,
    presentation: product.presentations.find((item) => item.id === barcode.presentation_id),
  };
}

export async function saveProduct(payload: SaveProductPayload): Promise<string> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('save_product', { p_payload: payload });
  throwIfError(error);
  return (data as { product_id: string }).product_id;
}

export async function openProductPackage(payload: {
  workspace_id: string;
  product_id: string;
  presentation_id: string;
  package_count?: number;
  notes?: string;
  idempotency_key: string;
}): Promise<{ movement_id: string; open_stock_after: number; closed_stock_after: number }> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('open_product_package', { p_payload: payload });
  throwIfError(error);
  return data;
}

export async function recordInventoryMovement(payload: RecordMovementPayload): Promise<{ movement_id: string; stock_after: number }> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('record_inventory_movement', { p_payload: payload });
  throwIfError(error);
  return data as { movement_id: string; stock_after: number };
}

export async function fetchInventorySummary(workspaceId: string): Promise<InventorySummary> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('get_inventory_summary', { p_workspace_id: workspaceId });
  throwIfError(error);
  return data as InventorySummary;
}

export interface MovementFilters {
  productId?: string;
  movementType?: string;
  dateFrom?: string;
  dateTo?: string;
  userId?: string;
  page?: number;
  pageSize?: number;
}

export interface MovementListResult {
  movements: InventoryMovement[];
  products: Record<string, Product>;
  presentations: Record<string, ProductPresentation>;
  costs: Record<string, InventoryMovementCost>;
  total: number;
}

export async function fetchMovements(
  workspaceId: string,
  filters: MovementFilters,
  includeCosts: boolean,
): Promise<MovementListResult> {
  const client = requireSupabase();
  const page = filters.page ?? 0;
  const pageSize = filters.pageSize ?? 30;
  let query = client
    .from('inventory_movements')
    .select('*', { count: 'exact' })
    .eq('workspace_id', workspaceId);

  if (filters.productId) query = query.eq('product_id', filters.productId);
  if (filters.movementType) query = query.eq('movement_type', filters.movementType);
  if (filters.userId) query = query.eq('created_by', filters.userId);
  if (filters.dateFrom) query = query.gte('created_at', filters.dateFrom);
  if (filters.dateTo) query = query.lte('created_at', `${filters.dateTo}T23:59:59.999Z`);

  const { data, error, count } = await query
    .order('created_at', { ascending: false })
    .range(page * pageSize, page * pageSize + pageSize - 1);
  throwIfError(error);

  const movements = (data ?? []) as InventoryMovement[];
  const productIds = [...new Set(movements.map((movement) => movement.product_id))];
  const presentationIds = [...new Set(movements.flatMap((movement) => movement.presentation_id ? [movement.presentation_id] : []))];
  const movementIds = movements.map((movement) => movement.id);

  const [products, presentations, costs] = await Promise.all([
    productIds.length ? client.from('products').select('*').eq('workspace_id', workspaceId).in('id', productIds) : Promise.resolve({ data: [] as Product[], error: null }),
    presentationIds.length ? client.from('product_presentations').select('*').eq('workspace_id', workspaceId).in('id', presentationIds) : Promise.resolve({ data: [] as ProductPresentation[], error: null }),
    includeCosts && movementIds.length ? client.from('inventory_movement_costs').select('*').in('movement_id', movementIds) : Promise.resolve({ data: [] as InventoryMovementCost[], error: null }),
  ]);
  [products, presentations, costs].forEach((result) => throwIfError(result.error));

  return {
    movements,
    products: Object.fromEntries(((products.data ?? []) as Product[]).map((item) => [item.id, item])),
    presentations: Object.fromEntries(((presentations.data ?? []) as ProductPresentation[]).map((item) => [item.id, item])),
    costs: Object.fromEntries(((costs.data ?? []) as InventoryMovementCost[]).map((item) => [item.movement_id, item])),
    total: count ?? movements.length,
  };
}

export function productDisplay(product: CatalogProduct): string {
  const presentation = getPrimaryPresentation(product);
  return presentation ? `${product.name} · ${presentation.name}` : product.name;
}

export interface DuplicateGroup {
  key: string;
  match: 'name' | 'barcode';
  products: { id: string; name: string; status: string }[];
}

export async function findDuplicateProducts(workspaceId: string): Promise<DuplicateGroup[]> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('find_duplicate_products', { p_workspace_id: workspaceId });
  throwIfError(error);
  return (data ?? []) as DuplicateGroup[];
}

export async function bulkUpdatePrices(payload: {
  workspace_id: string;
  updates: { presentation_id: string; sale_price: number }[];
  reason?: string;
  idempotency_key: string;
}): Promise<{ updated: number }> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('bulk_update_prices', { p_payload: payload });
  throwIfError(error);
  return data as { updated: number };
}
