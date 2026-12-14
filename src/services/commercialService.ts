import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { readableError } from './inventoryService';
import type {
  CashAccount,
  CashAccountType,
  CashDayState,
  CashFundAllocation,
  CashMovement,
  CashOpeningEntry,
  CashOperator,
  CashOutflowKind,
  CashRegisterOverview,
  CashSession,
  CashSessionWithAccount,
  CloseCashDayResult,
  OpenCashDayResult,
  OpenQuickDayResult,
  OpenVirtualShiftResult,
  VirtualShiftSummary,
  CompleteSalePayload,
  CompleteSaleResult,
  Customer,
  CustomerDebt,
  DebtPayment,
  EntityStatus,
  OpenCashRegisterResult,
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
  RechargeCompany,
  RechargeOperation,
  RegisterEbalanceMovementPayload,
  RegisterPurchasePayload,
  RegisterPurchaseResult,
  RegisterSupplierPaymentPayload,
  SaveSupplierPayload,
  SaveRechargeCompanyPayload,
  Supplier,
  SupplierDebt,
  SupplierOrder,
  SupplierOrderItem,
  SupplierPayment,
  SaveSupplierOrderPayload,
  ReceiveSupplierOrderPayload,
  AccountingSummary,
  SalesStatistics,
  InventoryStats,
  SupplierStats,
  RechargeStats,
  Purchase,
  PurchaseItem,
  PurchaseReturn,
  ProductSupplier,
  ReturnPurchasePayload,
  PurchaseList,
  StoreExpenseCategory,
  StoreExpenseObligation,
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
  description?: string | null;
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

export async function fetchCashRegisters(workspaceId: string): Promise<CashRegisterOverview[]> {
  try {
    const rows = await rpc<CashRegisterOverview[]>('list_cash_registers', { p_workspace_id: workspaceId });
    return rows.map((row) => ({ ...row, control_available: true }));
  } catch (err) {
    if ((err as PostgrestError).code !== 'PGRST202') throw err;
    const [accounts, sessions] = await Promise.all([
      fetchCashAccounts(workspaceId),
      fetchCashSessions(workspaceId, false),
    ]);
    const sessionByAccount = new Map(sessions.filter((session) => session.status === 'open').map((session) => [session.cash_account_id, session]));
    const lastClosedByAccount = new Map(sessions.filter((session) => session.status === 'closed').map((session) => [session.cash_account_id, session]));
    return accounts
      .filter((account) => account.account_type === 'sales_drawer')
      .map((account) => {
        const open = sessionByAccount.get(account.id);
        const closed = lastClosedByAccount.get(account.id);
        return {
          cash_account_id: account.id,
          name: account.name,
          description: account.description ?? null,
          account_status: account.status,
          current_balance: account.current_balance,
          cash_session_id: open?.id ?? null,
          controlled_by: open?.controlled_by === undefined ? open?.opened_by ?? null : open.controlled_by,
          operator_name: null,
          control_available: false,
          opened_at: open?.opened_at ?? null,
          opening_amount: open?.opening_amount ?? null,
          expected_amount: open ? account.current_balance : null,
          last_closed_at: closed?.closed_at ?? null,
          last_counted_amount: closed?.counted_amount ?? null,
          last_difference_amount: closed?.difference_amount ?? null,
        };
      });
  }
}

export async function fetchCashOperators(workspaceId: string): Promise<CashOperator[]> {
  return rpc<CashOperator[]>('list_cash_operators', { p_workspace_id: workspaceId });
}

export async function fetchCashDayState(workspaceId: string): Promise<CashDayState> {
  return rpc<CashDayState>('get_cash_day_state', { p_workspace_id: workspaceId });
}

export async function openCashDay(payload: {
  workspace_id: string;
  counted_amount: number;
  cash_entries?: CashOpeningEntry[];
  fund_allocations?: CashFundAllocation[];
  notes?: string;
  idempotency_key: string;
}): Promise<OpenCashDayResult> {
  return rpc('open_cash_day', { p_payload: payload });
}

export async function openVirtualShift(payload: {
  workspace_id: string;
  cash_account_id: string;
  notes?: string;
  idempotency_key: string;
}): Promise<OpenVirtualShiftResult> {
  return rpc('open_virtual_shift', { p_payload: payload });
}

export async function closeVirtualShift(payload: {
  workspace_id: string;
  cash_session_id: string;
  notes?: string;
  idempotency_key: string;
}): Promise<VirtualShiftSummary> {
  return rpc('close_virtual_shift', { p_payload: payload });
}

export async function closeCashDay(payload: {
  workspace_id: string;
  counted_amount: number;
  notes?: string;
  idempotency_key: string;
}): Promise<CloseCashDayResult> {
  return rpc('close_cash_day', { p_payload: payload });
}

export async function openQuickDay(payload: {
  workspace_id: string;
  cash_account_id: string;
  counted_amount: number;
  notes?: string;
  idempotency_key: string;
}): Promise<OpenQuickDayResult> {
  return rpc('open_quick_day', { p_payload: payload });
}

export async function registerCashOutflow(payload: {
  workspace_id: string;
  outflow_kind: CashOutflowKind;
  amount: number;
  beneficiary?: string;
  description?: string;
  expense_category?: string;
  expense_obligation_id?: string;
  cash_session_id?: string | null;
  idempotency_key: string;
}): Promise<{ cash_movement_id: string }> {
  return rpc('register_cash_outflow', { p_payload: payload });
}

export async function openCashRegister(payload: {
  workspace_id: string;
  cash_account_id: string;
  counted_amount: number;
  opening_amount?: number;
  cash_entries?: CashOpeningEntry[];
  fund_allocations?: CashFundAllocation[];
  notes?: string;
  idempotency_key: string;
}): Promise<OpenCashRegisterResult> {
  try {
    return await rpc('open_cash_register', { p_payload: payload });
  } catch (err) {
    const code = (err as PostgrestError).code;
    if (code !== 'PGRST202' || payload.cash_entries?.length || payload.fund_allocations?.length) throw err;
    const openingAmount = payload.opening_amount ?? payload.counted_amount;
    const session = await openCashSession({
      workspace_id: payload.workspace_id,
      cash_account_id: payload.cash_account_id,
      opening_amount: openingAmount,
      notes: payload.notes,
      idempotency_key: payload.idempotency_key,
    });
    return {
      cash_session_id: session.cash_session_id,
      opening_amount: openingAmount,
      counted_amount: payload.counted_amount,
      available_before_allocations: openingAmount,
      allocated_amount: 0,
      reconciliation_amount: 0,
    };
  }
}

export async function claimCashSessionControl(payload: {
  workspace_id: string;
  cash_session_id: string;
  reason?: string;
}): Promise<{ cash_session_id: string; controlled_by: string }> {
  return rpc('claim_cash_session_control', { p_payload: payload });
}

export async function releaseCashSessionControl(payload: {
  workspace_id: string;
  cash_session_id: string;
  reason?: string;
}): Promise<{ cash_session_id: string; controlled_by: string | null }> {
  return rpc('release_cash_session_control', { p_payload: payload });
}

export async function transferCashSessionControl(payload: {
  workspace_id: string;
  cash_session_id: string;
  target_user_id: string;
  reason?: string;
}): Promise<{ cash_session_id: string; controlled_by: string }> {
  return rpc('transfer_cash_session_control', { p_payload: payload });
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

export async function fetchRechargeCompanies(workspaceId: string): Promise<RechargeCompany[]> {
  const rows = await rpc<Array<Omit<RechargeCompany, 'denominations' | 'packages'> & {
    denominations: RechargeCompany['denominations'] | string;
    packages: RechargeCompany['packages'] | string;
  }>>('list_recharge_companies', { p_workspace_id: workspaceId });
  return rows.map((row) => ({
    ...row,
    denominations: typeof row.denominations === 'string' ? JSON.parse(row.denominations) as RechargeCompany['denominations'] : row.denominations,
    packages: typeof row.packages === 'string' ? JSON.parse(row.packages) as RechargeCompany['packages'] : row.packages,
  }));
}

export async function saveRechargeCompany(payload: SaveRechargeCompanyPayload): Promise<{ recharge_company_id: string; product_id: string }> {
  return rpc('save_recharge_company', { p_payload: payload });
}

export async function registerEbalanceMovement(payload: RegisterEbalanceMovementPayload): Promise<{ movement_id: string }> {
  return rpc('register_ebalance_movement', { p_payload: payload });
}

export async function fetchRechargeOperations(workspaceId: string, status?: string): Promise<RechargeOperation[]> {
  const client = requireSupabase();
  let query = client
    .from('recharge_operations')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (status) query = query.eq('status', status);
  const { data, error } = await query;
  throwIfError(error);
  return (data ?? []) as RechargeOperation[];
}

export async function setRechargeOperationStatus(payload: {
  workspace_id: string;
  operation_id: string;
  status: 'confirmed' | 'failed' | 'reverted';
  notes?: string;
}): Promise<void> {
  await rpc('set_recharge_operation_status', { p_payload: payload });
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
  const openStockByProduct = new Map(((inventory.data ?? []) as ProductInventory[]).map((row) => [row.product_id, Number(row.open_quantity ?? row.quantity)]));

  return tiles.map((tile) => {
    const product = productById.get(tile.product_id);
    if (!product) return tile;
    const catalogProduct: CatalogProduct = {
      ...product,
      presentations: ((presentations.data ?? []) as ProductPresentation[]).filter((item) => item.product_id === product.id),
      barcodes: ((barcodes.data ?? []) as ProductBarcode[]).filter((item) => item.product_id === product.id),
      stock: stockByProduct.get(product.id) ?? 0,
      open_stock: openStockByProduct.get(product.id) ?? 0,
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

export async function fetchSuppliers(workspaceId: string, includeInactive = false): Promise<Supplier[]> {
  const client = requireSupabase();
  let query = client
    .from('suppliers')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('name');
  if (!includeInactive) query = query.eq('status', 'active');
  const { data, error } = await query;
  throwIfError(error);
  return (data ?? []) as Supplier[];
}

export async function saveSupplier(payload: SaveSupplierPayload): Promise<{ supplier_id: string }> {
  return rpc('save_supplier', payload as unknown as Record<string, unknown>);
}

export async function fetchPurchases(workspaceId: string, limit = 50): Promise<Purchase[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('purchases')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('purchased_at', { ascending: false })
    .limit(limit);
  throwIfError(error);
  const purchases = (data ?? []) as Purchase[];
  if (!purchases.length) return purchases;

  const { data: items, error: itemsError } = await client
    .from('purchase_items')
    .select('*')
    .eq('workspace_id', workspaceId)
    .in('purchase_id', purchases.map((purchase) => purchase.id));
  throwIfError(itemsError);

  const itemsByPurchase = new Map<string, PurchaseItem[]>();
  for (const item of (items ?? []) as PurchaseItem[]) {
    const list = itemsByPurchase.get(item.purchase_id) ?? [];
    list.push(item);
    itemsByPurchase.set(item.purchase_id, list);
  }
  return purchases.map((purchase) => ({ ...purchase, items: itemsByPurchase.get(purchase.id) ?? [] }));
}

export async function registerPurchase(payload: RegisterPurchasePayload): Promise<RegisterPurchaseResult> {
  return rpc('register_purchase', payload as unknown as Record<string, unknown>);
}

export async function fetchSupplierDebts(workspaceId: string, activeOnly = false): Promise<SupplierDebt[]> {
  const client = requireSupabase();
  let query = client
    .from('supplier_debts')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false });
  if (activeOnly) query = query.eq('status', 'active');
  const { data, error } = await query;
  throwIfError(error);
  return (data ?? []) as SupplierDebt[];
}

export async function fetchSupplierPayments(workspaceId: string, debtIds?: string[]): Promise<SupplierPayment[]> {
  const client = requireSupabase();
  let query = client
    .from('supplier_payments')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (debtIds?.length) query = query.in('supplier_debt_id', debtIds);
  const { data, error } = await query;
  throwIfError(error);
  return (data ?? []) as SupplierPayment[];
}

export async function registerSupplierPayment(payload: RegisterSupplierPaymentPayload): Promise<{ payment_id: string; cash_movement_id: string }> {
  return rpc('register_supplier_payment', payload as unknown as Record<string, unknown>);
}

export async function fetchSupplierOrders(workspaceId: string, limit = 100): Promise<SupplierOrder[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('supplier_orders')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .limit(limit);
  throwIfError(error);
  const orders = (data ?? []) as SupplierOrder[];
  if (!orders.length) return orders;

  const { data: items, error: itemsError } = await client
    .from('supplier_order_items')
    .select('*')
    .eq('workspace_id', workspaceId)
    .in('order_id', orders.map((order) => order.id));
  throwIfError(itemsError);

  const itemsByOrder = new Map<string, SupplierOrderItem[]>();
  for (const item of (items ?? []) as SupplierOrderItem[]) {
    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }
  return orders.map((order) => ({ ...order, items: itemsByOrder.get(order.id) ?? [] }));
}

export async function saveSupplierOrder(payload: SaveSupplierOrderPayload): Promise<{ order_id: string }> {
  return rpc('save_supplier_order', payload as unknown as Record<string, unknown>);
}

export async function markSupplierOrderOrdered(payload: { workspace_id: string; order_id: string }): Promise<{ order_id: string; status: string }> {
  return rpc('mark_supplier_order_ordered', payload as unknown as Record<string, unknown>);
}

export async function receiveSupplierOrder(payload: ReceiveSupplierOrderPayload): Promise<Record<string, unknown>> {
  return rpc('receive_supplier_order', payload as unknown as Record<string, unknown>);
}

export async function fetchProductSuppliers(workspaceId: string, supplierId?: string): Promise<ProductSupplier[]> {
  const client = requireSupabase();
  let query = client
    .from('product_suppliers')
    .select('*, products(name)')
    .eq('workspace_id', workspaceId);
  if (supplierId) query = query.eq('supplier_id', supplierId);
  const { data, error } = await query.order('updated_at', { ascending: false });
  throwIfError(error);
  return ((data ?? []) as (ProductSupplier & { products?: { name: string } | null })[]).map((row) => ({
    ...row,
    product_name: row.products?.name ?? undefined,
  }));
}

export async function fetchPurchaseReturns(workspaceId: string, supplierId?: string): Promise<PurchaseReturn[]> {
  const client = requireSupabase();
  let query = client
    .from('purchase_returns')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (supplierId) query = query.eq('supplier_id', supplierId);
  const { data, error } = await query;
  throwIfError(error);
  return (data ?? []) as PurchaseReturn[];
}

export async function returnPurchase(payload: ReturnPurchasePayload): Promise<Record<string, unknown>> {
  return rpc('return_purchase', payload as unknown as Record<string, unknown>);
}

export async function fetchPurchaseList(workspaceId: string): Promise<PurchaseList> {
  return rpc('get_purchase_list', { p_workspace_id: workspaceId });
}

export async function fetchExpenseCategories(workspaceId: string): Promise<StoreExpenseCategory[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('store_expense_categories')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('status', 'active')
    .order('name');
  throwIfError(error);
  return (data ?? []) as StoreExpenseCategory[];
}

export async function fetchExpenseObligations(workspaceId: string): Promise<StoreExpenseObligation[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('store_expense_obligations')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('next_due_date', { ascending: true, nullsFirst: false });
  throwIfError(error);
  return (data ?? []) as StoreExpenseObligation[];
}

export async function saveExpenseObligation(payload: Record<string, unknown>): Promise<{ obligation_id: string }> {
  return rpc('save_store_expense_obligation', payload);
}

export async function reverseCashMovement(movementId: string, reason?: string): Promise<Record<string, unknown>> {
  return rpc('reverse_cash_movement', { p_movement_id: movementId, p_reason: reason ?? null });
}

export async function fetchAccountingSummary(
  workspaceId: string,
  from?: string,
  to?: string,
): Promise<AccountingSummary> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('get_accounting_summary', {
    p_workspace_id: workspaceId,
    p_from: from || null,
    p_to: to || null,
  });
  throwIfError(error);
  return data as AccountingSummary;
}

async function fetchStats<T>(fn: string, workspaceId: string, from?: string, to?: string): Promise<T> {
  const client = requireSupabase();
  const { data, error } = await client.rpc(fn, {
    p_workspace_id: workspaceId,
    p_from: from || null,
    p_to: to || null,
  });
  throwIfError(error);
  return data as T;
}

export async function fetchInventoryStats(workspaceId: string, from?: string, to?: string): Promise<InventoryStats> {
  return fetchStats<InventoryStats>('get_inventory_stats', workspaceId, from, to);
}
export async function fetchSupplierStats(workspaceId: string, from?: string, to?: string): Promise<SupplierStats> {
  return fetchStats<SupplierStats>('get_supplier_stats', workspaceId, from, to);
}
export async function fetchRechargeStats(workspaceId: string, from?: string, to?: string): Promise<RechargeStats> {
  return fetchStats<RechargeStats>('get_recharge_stats', workspaceId, from, to);
}

export interface StoreSimulation {
  id: string;
  name: string;
  kind: string;
  params: Record<string, number | string>;
  result: Record<string, number | string | boolean | null>;
  created_at: string;
}

export async function runStoreSimulation(input: {
  workspace_id: string;
  kind: 'price_margin' | 'purchase_plan' | 'sales_variation';
  name?: string;
  params: Record<string, number | string>;
}): Promise<{ simulation_id: string; result: StoreSimulation['result'] }> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('run_store_simulation', input);
  throwIfError(error);
  return data;
}

export async function fetchStoreSimulations(workspaceId: string, limit = 50): Promise<StoreSimulation[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('finance_simulations')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .limit(limit);
  throwIfError(error);
  return (data ?? []) as StoreSimulation[];
}

export async function deleteStoreSimulation(id: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('finance_simulations').delete().eq('id', id);
  throwIfError(error);
}

export async function fetchSalesStatistics(
  workspaceId: string,
  from?: string,
  to?: string,
): Promise<SalesStatistics> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('get_sales_statistics', {
    p_workspace_id: workspaceId,
    p_from: from || null,
    p_to: to || null,
  });
  throwIfError(error);
  return data as SalesStatistics;
}
