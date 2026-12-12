import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { readableError } from './inventoryService';
import type {
  CashAccount,
  CashAccountType,
  CashMovement,
  CashSession,
  CashSessionWithAccount,
  CompleteSalePayload,
  CompleteSaleResult,
  Customer,
  CustomerDebt,
  DebtPayment,
  EntityStatus,
  OperationStatusResult,
  PosTileShape,
  ProductPosTile,
  ProductRequest,
  ReturnSalePayload,
  ReturnSaleResult,
  Sale,
  SaleDetail,
  SaleItem,
  SalePayment,
  SaleReturn,
  SaleReturnItem,
  SaleSummary,
  CatalogProduct,
  Product,
  ProductBarcode,
  ProductInventory,
  ProductPresentation,
} from '../types';

function requireSupabase() {
  if (!supabase) throw new Error('Configura Supabase antes de usar el módulo comercial.');
  return supabase;
}

function throwIfError(error: PostgrestError | null): void {
  if (error) throw error;
}

async function currentUserId(): Promise<string> {
  const client = requireSupabase();
  const { data, error } = await client.auth.getUser();
  if (error) throw new Error(readableError(error));
  const userId = data.user?.id;
  if (!userId) throw new Error('Debes iniciar sesión.');
  return userId;
}

async function rpc<T>(name: string, payload: Record<string, unknown>): Promise<T> {
  const client = requireSupabase();
  const { data, error } = await client.rpc(name, payload);
  throwIfError(error);
  return data as T;
}

export async function fetchCashAccounts(workspaceId: string): Promise<CashAccount[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('cash_accounts')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('name');
  throwIfError(error);
  return (data ?? []) as CashAccount[];
}

export async function saveCashAccount(input: {
  id?: string;
  workspace_id: string;
  name: string;
  account_type: CashAccountType;
  current_balance?: number;
  allow_negative?: boolean;
  status?: EntityStatus;
}): Promise<void> {
  await rpc('save_cash_account', { p_payload: { ...input, name: input.name.trim() } });
}

export async function fetchCashSessions(workspaceId: string, openOnly = false): Promise<CashSessionWithAccount[]> {
  const client = requireSupabase();
  let query = client
    .from('cash_sessions')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('opened_at', { ascending: false });
  if (openOnly) query = query.eq('status', 'open');
  const { data, error } = await query;
  throwIfError(error);
  const sessions = (data ?? []) as CashSession[];
  const accounts = await fetchCashAccounts(workspaceId);
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  return sessions.map((session) => ({ ...session, cash_account: accountById.get(session.cash_account_id) }));
}

export async function fetchCashMovements(workspaceId: string, limit = 100): Promise<CashMovement[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('cash_movements')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .limit(limit);
  throwIfError(error);
  return (data ?? []) as CashMovement[];
}

export async function openCashSession(payload: {
  workspace_id: string;
  cash_account_id: string;
  opening_amount: number;
  notes?: string;
  idempotency_key: string;
}): Promise<{ cash_session_id: string }> {
  return rpc('open_cash_session', { p_payload: payload });
}

export async function closeCashSession(payload: {
  workspace_id: string;
  cash_session_id: string;
  counted_amount: number;
  notes?: string;
  idempotency_key: string;
}): Promise<{ cash_session_id: string; expected_amount: number; counted_amount: number; difference_amount: number }> {
  return rpc('close_cash_session', { p_payload: payload });
}

export async function recordCashMovement(payload: {
  workspace_id: string;
  kind: 'manual_in' | 'manual_out' | 'transfer';
  source_account_id: string;
  destination_account_id?: string | null;
  cash_session_id?: string | null;
  amount: number;
  reason: string;
  idempotency_key: string;
}): Promise<unknown> {
  return rpc('record_cash_movement', { p_payload: payload });
}

export async function fetchCustomers(workspaceId: string): Promise<Customer[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('customers')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('name');
  throwIfError(error);
  return (data ?? []) as Customer[];
}

export async function saveCustomer(input: {
  id?: string;
  workspace_id: string;
  name: string;
  phone?: string;
  notes?: string;
  status?: EntityStatus;
}): Promise<Customer> {
  const client = requireSupabase();
  const values = {
    name: input.name.trim(),
    phone: input.phone?.trim() || null,
    notes: input.notes?.trim() || null,
    status: input.status ?? 'active',
  };
  const query = input.id
    ? client.from('customers').update(values).eq('workspace_id', input.workspace_id).eq('id', input.id).select().single()
    : client.from('customers').insert({ ...values, workspace_id: input.workspace_id, created_by: await currentUserId() }).select().single();
  const { data, error } = await query;
  throwIfError(error);
  return data as Customer;
}

export async function fetchDebts(workspaceId: string, pendingOnly = false): Promise<CustomerDebt[]> {
  const client = requireSupabase();
  let query = client
    .from('customer_debts')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false });
  if (pendingOnly) query = query.eq('status', 'pending');
  const { data, error } = await query;
  throwIfError(error);
  return (data ?? []) as CustomerDebt[];
}

export async function fetchDebtPayments(workspaceId: string, debtIds: string[]): Promise<DebtPayment[]> {
  if (debtIds.length === 0) return [];
  const client = requireSupabase();
  const { data, error } = await client
    .from('debt_payments')
    .select('*')
    .eq('workspace_id', workspaceId)
    .in('debt_id', debtIds)
    .order('created_at', { ascending: false });
  throwIfError(error);
  return (data ?? []) as DebtPayment[];
}

export async function collectCustomerDebt(payload: {
  workspace_id: string;
  debt_id: string;
  cash_session_id: string;
  amount: number;
  idempotency_key: string;
}): Promise<{ debt_payment_id: string }> {
  return rpc('collect_customer_debt', { p_payload: payload });
}

export async function completeSale(payload: CompleteSalePayload): Promise<CompleteSaleResult> {
  return rpc('complete_sale', { p_payload: payload });
}

export async function fetchCommercialOperation(
  workspaceId: string,
  idempotencyKey: string,
): Promise<OperationStatusResult> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('get_commercial_operation', {
    p_workspace_id: workspaceId,
    p_idempotency_key: idempotencyKey,
  });
  throwIfError(error);
  return data as OperationStatusResult;
}

export async function fetchSales(
  workspaceId: string,
  filters: { dateFrom?: string; dateTo?: string; status?: string; page?: number; pageSize?: number },
): Promise<{ sales: SaleSummary[]; total: number }> {
  const client = requireSupabase();
  const page = filters.page ?? 0;
  const pageSize = filters.pageSize ?? 30;
  let query = client
    .from('sales')
    .select('*', { count: 'exact' })
    .eq('workspace_id', workspaceId)
    .order('completed_at', { ascending: false })
    .range(page * pageSize, page * pageSize + pageSize - 1);
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.dateFrom) query = query.gte('completed_at', filters.dateFrom);
  if (filters.dateTo) query = query.lte('completed_at', `${filters.dateTo}T23:59:59.999Z`);
  const { data, error, count } = await query;
  throwIfError(error);
  const sales = (data ?? []) as Sale[];
  const customerIds = [...new Set(sales.flatMap((sale) => sale.customer_id ? [sale.customer_id] : []))];
  const customers = customerIds.length ? await client
    .from('customers')
    .select('*')
    .eq('workspace_id', workspaceId)
    .in('id', customerIds) : { data: [] as Customer[], error: null };
  throwIfError(customers.error);
  const customerById = new Map(((customers.data ?? []) as Customer[]).map((customer) => [customer.id, customer]));
  return {
    sales: sales.map((sale) => ({ ...sale, customer: sale.customer_id ? customerById.get(sale.customer_id) : undefined })),
    total: count ?? sales.length,
  };
}

export async function fetchSaleDetail(workspaceId: string, saleId: string): Promise<SaleDetail> {
  const client = requireSupabase();
  const { data: sale, error } = await client
    .from('sales')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('id', saleId)
    .single();
  throwIfError(error);

  const [items, payments, returns, session] = await Promise.all([
    client.from('sale_items').select('*').eq('workspace_id', workspaceId).eq('sale_id', saleId).order('created_at'),
    client.from('sale_payments').select('*').eq('workspace_id', workspaceId).eq('sale_id', saleId).order('created_at'),
    client.from('sale_returns').select('*').eq('workspace_id', workspaceId).eq('sale_id', saleId).order('created_at'),
    client.from('cash_sessions').select('*').eq('workspace_id', workspaceId).eq('id', (sale as Sale).cash_session_id).maybeSingle(),
  ]);
  [items, payments, returns, session].forEach((result) => throwIfError(result.error));

  const returnIds = ((returns.data ?? []) as SaleReturn[]).map((item) => item.id);
  const returnItems = returnIds.length ? await client
    .from('sale_return_items')
    .select('*')
    .eq('workspace_id', workspaceId)
    .in('return_id', returnIds) : { data: [] as SaleReturnItem[], error: null };
  throwIfError(returnItems.error);

  let customer: Customer | undefined;
  if ((sale as Sale).customer_id) {
    const { data: customerData, error: customerError } = await client
      .from('customers')
      .select('*')
      .eq('workspace_id', workspaceId)
      .eq('id', (sale as Sale).customer_id)
      .maybeSingle();
    throwIfError(customerError);
    customer = customerData as Customer;
  }

  return {
    ...(sale as Sale),
    items: (items.data ?? []) as SaleItem[],
    payments: (payments.data ?? []) as SalePayment[],
    returns: (returns.data ?? []) as SaleReturn[],
    return_items: (returnItems.data ?? []) as SaleReturnItem[],
    customer,
    cash_session: session.data as CashSession | undefined,
  };
}

export async function fetchSaleByNumber(workspaceId: string, saleNumber: number): Promise<SaleDetail> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('sales')
    .select('id')
    .eq('workspace_id', workspaceId)
    .eq('sale_number', saleNumber)
    .single();
  throwIfError(error);
  return fetchSaleDetail(workspaceId, (data as { id: string }).id);
}

export async function processSaleReturn(payload: ReturnSalePayload): Promise<ReturnSaleResult> {
  return rpc('process_sale_return', { p_payload: payload });
}

async function hydrateTileProducts(workspaceId: string, tiles: ProductPosTile[]): Promise<ProductPosTile[]> {
  const client = requireSupabase();
  const productIds = [...new Set(tiles.map((tile) => tile.product_id))];
  if (productIds.length === 0) return tiles;
  const [products, presentations, barcodes, inventory] = await Promise.all([
    client.from('products').select('*').eq('workspace_id', workspaceId).in('id', productIds),
    client.from('product_presentations').select('*').eq('workspace_id', workspaceId).in('product_id', productIds),
    client.from('product_barcodes').select('*').eq('workspace_id', workspaceId).in('product_id', productIds),
    client.from('product_inventory').select('*').eq('workspace_id', workspaceId).in('product_id', productIds),
  ]);
  [products, presentations, barcodes, inventory].forEach((result) => throwIfError(result.error));
  const productById = new Map(((products.data ?? []) as Product[]).map((product) => [product.id, product]));
  const presentationById = new Map(((presentations.data ?? []) as ProductPresentation[]).map((presentation) => [presentation.id, presentation]));
  const stockByProduct = new Map(((inventory.data ?? []) as ProductInventory[]).map((row) => [row.product_id, Number(row.quantity)]));

  return tiles.map((tile) => {
    const product = productById.get(tile.product_id);
    if (!product) return tile;
    const catalogProduct: CatalogProduct = {
      ...product,
      presentations: ((presentations.data ?? []) as ProductPresentation[]).filter((item) => item.product_id === product.id),
      barcodes: ((barcodes.data ?? []) as ProductBarcode[]).filter((item) => item.product_id === product.id),
      stock: stockByProduct.get(product.id) ?? 0,
    };
    return {
      ...tile,
      product: catalogProduct,
      presentation: tile.presentation_id ? presentationById.get(tile.presentation_id) : catalogProduct.presentations.find((item) => item.is_primary),
    };
  });
}

export async function fetchPosTiles(workspaceId: string): Promise<ProductPosTile[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('product_pos_tiles')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('status', 'active')
    .order('page_number')
    .order('sort_order');
  throwIfError(error);
  return hydrateTileProducts(workspaceId, (data ?? []) as ProductPosTile[]);
}

export async function fetchAllPosTiles(workspaceId: string): Promise<ProductPosTile[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('product_pos_tiles')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('page_number')
    .order('sort_order');
  throwIfError(error);
  return hydrateTileProducts(workspaceId, (data ?? []) as ProductPosTile[]);
}

export async function fetchTileSaleFrequencies(workspaceId: string): Promise<Record<string, number>> {
  const client = requireSupabase();
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data: sales, error: salesError } = await client
    .from('sales')
    .select('id')
    .eq('workspace_id', workspaceId)
    .neq('status', 'returned')
    .gte('completed_at', since)
    .order('completed_at', { ascending: false })
    .limit(500);
  throwIfError(salesError);
  const saleIds = ((sales ?? []) as Array<{ id: string }>).map((sale) => sale.id);
  if (saleIds.length === 0) return {};

  const { data: items, error: itemsError } = await client
    .from('sale_items')
    .select('product_id,quantity,returned_quantity')
    .eq('workspace_id', workspaceId)
    .in('sale_id', saleIds);
  throwIfError(itemsError);

  return ((items ?? []) as Array<{ product_id: string; quantity: number; returned_quantity: number }>)
    .filter((item) => item.quantity > item.returned_quantity)
    .reduce<Record<string, number>>((frequencies, item) => {
      frequencies[item.product_id] = (frequencies[item.product_id] ?? 0) + 1;
      return frequencies;
    }, {});
}

export async function savePosTile(input: {
  id?: string;
  workspace_id: string;
  product_id: string;
  presentation_id?: string | null;
  display_name?: string | null;
  icon_key?: string | null;
  color_key?: string | null;
  shape?: PosTileShape | null;
  page_number: number;
  sort_order: number;
  status?: EntityStatus;
}): Promise<void> {
  const client = requireSupabase();
  const values = {
    product_id: input.product_id,
    presentation_id: input.presentation_id || null,
    ...(input.display_name !== undefined ? { display_name: input.display_name?.trim() || null } : {}),
    icon_key: input.icon_key || null,
    color_key: input.color_key || null,
    shape: input.shape || null,
    page_number: input.page_number,
    sort_order: input.sort_order,
    status: input.status ?? 'active',
  };
  const query = input.id
    ? client.from('product_pos_tiles').update(values).eq('workspace_id', input.workspace_id).eq('id', input.id)
    : client.from('product_pos_tiles').insert({ ...values, workspace_id: input.workspace_id, created_by: await currentUserId() });
  const { error } = await query;
  throwIfError(error);
}

export async function deletePosTile(workspaceId: string, tileId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client
    .from('product_pos_tiles')
    .delete()
    .eq('workspace_id', workspaceId)
    .eq('id', tileId);
  throwIfError(error);
}

export async function updateProductVisual(payload: {
  workspace_id: string;
  product_id: string;
  pos_icon_key?: string;
  pos_color_key?: string;
  pos_shape?: PosTileShape;
}): Promise<void> {
  await rpc('update_product_visual', { p_payload: payload });
}

export async function fetchProductRequests(workspaceId: string): Promise<ProductRequest[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('product_requests')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false });
  throwIfError(error);
  return (data ?? []) as ProductRequest[];
}

export async function createProductRequest(input: {
  workspace_id: string;
  barcode?: string | null;
  requested_name?: string | null;
  notes?: string | null;
}): Promise<void> {
  const client = requireSupabase();
  const { error } = await client
    .from('product_requests')
    .insert({ ...input, requested_by: await currentUserId() });
  throwIfError(error);
}

export async function updateProductRequestStatus(workspaceId: string, id: string, status: EntityStatus): Promise<void> {
  const client = requireSupabase();
  const { error } = await client
    .from('product_requests')
    .update({ status })
    .eq('workspace_id', workspaceId)
    .eq('id', id);
  throwIfError(error);
}
