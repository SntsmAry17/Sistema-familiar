import type { EntityStatus, WorkspaceRole } from './index';
import type { CatalogProduct, ProductPresentation } from './inventory';

export type CashAccountType = 'sales_drawer' | 'distributor_fund' | 'reserve' | 'bank' | 'other';
export type CashSessionStatus = 'open' | 'closed';
export type CashOutflowKind = 'business_expense' | 'family_expense' | 'personal_expense' | 'other_withdrawal' | 'balance_purchase' | 'supplier_payment';
export type CashMovementType =
  | 'manual_in'
  | 'manual_out'
  | 'transfer_in'
  | 'transfer_out'
  | 'sale_payment'
  | 'sale_refund'
  | 'debt_collection'
  | 'adjustment';
export type SaleStatus = 'completed' | 'partially_returned' | 'returned';
export type SalePaymentMethod = 'cash' | 'card' | 'transfer' | 'other';
export type CustomerDebtStatus = 'pending' | 'paid' | 'cancelled';
export type PosTileShape = 'rounded' | 'square' | 'circle' | 'pill';

export interface CashAccount {
  id: string;
  workspace_id: string;
  name: string;
  description?: string | null;
  account_type: CashAccountType;
  current_balance: number;
  allow_negative: boolean;
  is_shared_cash: boolean;
  status: EntityStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface CashSession {
  id: string;
  workspace_id: string;
  cash_account_id: string;
  cash_day_id: string | null;
  opening_amount: number;
  expected_amount: number | null;
  counted_amount: number | null;
  difference_amount: number | null;
  status: CashSessionStatus;
  opened_by: string;
  controlled_by?: string | null;
  control_claimed_at?: string | null;
  opened_at: string;
  closed_by: string | null;
  closed_at: string | null;
  notes: string | null;
  operation_id: string | null;
}

export interface CashSessionWithAccount extends CashSession {
  cash_account?: CashAccount;
}

export interface CashRegisterOverview {
  cash_account_id: string;
  name: string;
  description: string | null;
  account_status: EntityStatus;
  current_balance: number;
  cash_session_id: string | null;
  controlled_by: string | null;
  operator_name: string | null;
  control_available?: boolean;
  opened_at: string | null;
  opening_amount: number | null;
  expected_amount: number | null;
  last_closed_at: string | null;
  last_counted_amount: number | null;
  last_difference_amount: number | null;
}

export interface CashOperator {
  user_id: string;
  display_name: string;
  role: WorkspaceRole;
}

export interface CashOpeningEntry {
  amount: number;
  source_account_id?: string | null;
  reason: string;
  included_in_count: boolean;
}

export interface CashFundAllocation {
  destination_account_id: string;
  amount: number;
  source: 'cash' | 'external';
  reason: string;
}

export interface OpenCashRegisterResult {
  cash_session_id: string;
  opening_amount: number;
  counted_amount: number;
  available_before_allocations: number;
  allocated_amount: number;
  reconciliation_amount: number;
}

export interface CashDayInfo {
  id: string;
  opened_at: string;
  opening_expected: number;
  opening_counted: number;
  opening_difference: number;
  is_quick: boolean;
}

export interface CashDayClosedInfo {
  id: string;
  closed_at: string;
  closing_expected: number;
  closing_counted: number;
  closing_difference: number;
}

export interface CashDayState {
  shared_account_id: string | null;
  available: number;
  reserved: number;
  physical: number;
  day: CashDayInfo | null;
  last_closed_day: CashDayClosedInfo | null;
  post_close_movements: number | null;
  expected_physical: number;
}

export interface OpenCashDayResult {
  cash_day_id: string;
  expected_amount: number;
  counted_amount: number;
  difference_amount: number;
}

export interface OpenVirtualShiftResult {
  cash_session_id: string;
  cash_day_id: string;
}

export interface OpenQuickDayResult extends OpenCashDayResult, OpenVirtualShiftResult {}

export interface VirtualShiftSummary {
  cash_session_id: string;
  sale_payments: number;
  debt_collections: number;
  sale_refunds: number;
  manual_in: number;
  manual_out: number;
  transfers_in: number;
  transfers_out: number;
  net: number;
  transaction_count: number;
}

export interface CloseCashDayResult {
  cash_day_id: string;
  expected_amount: number;
  counted_amount: number;
  difference_amount: number;
}

export interface CashMovement {
  id: string;
  workspace_id: string;
  cash_account_id: string;
  cash_session_id: string | null;
  cash_day_id: string | null;
  register_account_id: string | null;
  outflow_kind: CashOutflowKind | null;
  expense_category: string | null;
  reversal_of_movement_id: string | null;
  reversed_by_movement_id: string | null;
  movement_type: CashMovementType;
  amount: number;
  related_account_id: string | null;
  sale_id: string | null;
  sale_return_id: string | null;
  debt_payment_id: string | null;
  transfer_group_id: string | null;
  reason: string;
  created_by: string;
  created_at: string;
}

export interface Customer {
  id: string;
  workspace_id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  status: EntityStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface Sale {
  id: string;
  workspace_id: string;
  sale_number: number;
  cash_session_id: string;
  customer_id: string | null;
  total_amount: number;
  received_amount: number;
  paid_amount: number;
  change_amount: number;
  balance_due: number;
  status: SaleStatus;
  notes: string | null;
  created_by: string;
  completed_at: string;
  operation_id: string | null;
}

export interface SaleItem {
  id: string;
  workspace_id: string;
  sale_id: string;
  product_id: string;
  presentation_id: string;
  product_name: string;
  presentation_name: string;
  quantity: number;
  conversion_factor: number;
  base_quantity: number;
  unit_price: number;
  line_total: number;
  returned_quantity: number;
  movement_id: string | null;
  created_at: string;
}

export interface SalePayment {
  id: string;
  workspace_id: string;
  sale_id: string;
  method: SalePaymentMethod;
  amount: number;
  cash_account_id: string | null;
  cash_session_id: string | null;
  created_by: string;
  created_at: string;
}

export interface CustomerDebt {
  id: string;
  workspace_id: string;
  sale_id: string;
  customer_id: string;
  original_amount: number;
  remaining_amount: number;
  status: CustomerDebtStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface DebtPayment {
  id: string;
  workspace_id: string;
  debt_id: string;
  cash_account_id: string;
  cash_session_id: string | null;
  amount: number;
  created_by: string;
  created_at: string;
}

export interface SaleReturn {
  id: string;
  workspace_id: string;
  sale_id: string;
  total_return_amount: number;
  cash_refund_amount: number;
  credit_reduction_amount: number;
  reason: string;
  created_by: string;
  created_at: string;
  operation_id: string | null;
}

export interface SaleReturnItem {
  id: string;
  workspace_id: string;
  return_id: string;
  sale_item_id: string;
  quantity: number;
  base_quantity: number;
  refund_amount: number;
  movement_id: string | null;
}

export interface SaleRefund {
  id: string;
  workspace_id: string;
  return_id: string;
  method: SalePaymentMethod;
  amount: number;
  cash_account_id: string | null;
  cash_session_id: string | null;
  created_by: string;
  created_at: string;
}

export interface RechargeDenomination {
  id: string;
  presentation_id: string | null;
  amount_delivered: number;
  sale_price: number;
  status: EntityStatus;
  sort_order: number;
}

export interface RechargePackage {
  id: string;
  presentation_id: string | null;
  name: string;
  sale_price: number;
  ebalance_amount: number;
  description: string | null;
  validity: string | null;
  status: EntityStatus;
  sort_order: number;
}

export interface RechargeCompany {
  id: string;
  product_id: string;
  name: string;
  status: EntityStatus;
  pos_icon_key: string;
  pos_color_key: string;
  pos_shape: PosTileShape;
  ebalance: number;
  fund_provider_id: string | null;
  fund_provider_name: string | null;
  denominations: RechargeDenomination[];
  packages: RechargePackage[];
}

export type RechargeOperationStatus = 'pending' | 'confirmed' | 'failed' | 'reverted';

export interface RechargeOperation {
  id: string;
  workspace_id: string;
  recharge_company_id: string;
  sale_id: string;
  kind: 'balance' | 'package';
  option_label: string;
  amount_delivered: number | null;
  sale_price: number;
  ebalance_consumed: number;
  status: RechargeOperationStatus;
  notes: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface RegisterEbalanceMovementPayload {
  workspace_id: string;
  recharge_company_id: string;
  kind: 'purchase' | 'bonus' | 'adjustment';
  amount: number;
  cost_amount?: number;
  cash_account_id?: string;
  reason?: string;
}

export interface SaveRechargeCompanyPayload {
  id?: string;
  product_id?: string;
  workspace_id: string;
  category_id: string;
  sku?: string;
  name: string;
  description?: string;
  brand?: string;
  aliases?: string[];
  status?: EntityStatus;
  pos_icon_key?: string;
  pos_color_key?: string;
  pos_shape?: PosTileShape;
  fund_provider_id?: string | null;
  denominations: Array<Omit<RechargeDenomination, 'id' | 'status' | 'sort_order' | 'presentation_id'> & Partial<RechargeDenomination>>;
  packages: Array<Omit<RechargePackage, 'id' | 'status' | 'sort_order' | 'description' | 'validity' | 'presentation_id'> & Partial<RechargePackage>>;
  change_reason?: string;
  idempotency_key: string;
}

export interface ProductPosTile {
  id: string;
  workspace_id: string;
  product_id: string;
  presentation_id: string | null;
  display_name: string | null;
  icon_key: string | null;
  color_key: string | null;
  shape: PosTileShape | null;
  page_number: number;
  sort_order: number;
  status: EntityStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
  product?: CatalogProduct;
  presentation?: ProductPresentation;
}

export interface ProductRequest {
  id: string;
  workspace_id: string;
  barcode: string | null;
  requested_name: string | null;
  notes: string | null;
  status: EntityStatus;
  requested_by: string;
  created_at: string;
  updated_at: string;
}

export interface SaleDetail extends Sale {
  items: SaleItem[];
  payments: SalePayment[];
  customer?: Customer;
  cash_session?: CashSession;
  returns: SaleReturn[];
  return_items: SaleReturnItem[];
}

export interface SaleSummary extends Sale {
  customer?: Customer;
}

export interface SaleLineInput {
  product_id: string;
  presentation_id: string;
  quantity: number;
  unit_price?: number | null;
}

export interface SalePaymentInput {
  method: SalePaymentMethod;
  amount: number;
  cash_account_id?: string | null;
}

export interface CompleteSalePayload {
  workspace_id: string;
  cash_session_id: string;
  customer_id?: string | null;
  items: SaleLineInput[];
  payments: SalePaymentInput[];
  notes?: string;
  idempotency_key: string;
}

export interface CompleteSaleResult {
  sale_id: string;
  sale_number: number;
  total_amount: number;
  received_amount: number;
  paid_amount: number;
  change_amount: number;
  balance_due: number;
}

export interface ReturnLineInput {
  sale_item_id: string;
  quantity: number;
}

export interface ReturnSalePayload {
  workspace_id: string;
  sale_id: string;
  cash_session_id?: string | null;
  reason: string;
  items: ReturnLineInput[];
  idempotency_key: string;
}

export interface ReturnSaleResult {
  return_id: string;
  sale_id: string;
  total_return_amount: number;
  cash_refund_amount: number;
  credit_reduction_amount: number;
}

export interface OperationStatusResult {
  status: 'missing' | 'processing' | 'completed';
  response?: CompleteSaleResult;
}

export type SupplierKind = 'products' | 'grains' | 'recharges' | 'services' | 'other';

export interface Supplier {
  id: string;
  workspace_id: string;
  name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  supplier_type: SupplierKind;
  visit_days: string | null;
  order_days: string | null;
  delivery_days: string | null;
  payment_terms: string | null;
  notes: string | null;
  status: EntityStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface SaveSupplierPayload {
  workspace_id: string;
  id?: string;
  name: string;
  contact_name?: string;
  phone?: string;
  email?: string;
  address?: string;
  supplier_type?: SupplierKind;
  visit_days?: string;
  order_days?: string;
  delivery_days?: string;
  payment_terms?: string;
  notes?: string;
  status?: EntityStatus;
}

export interface PurchaseItem {
  id: string;
  workspace_id: string;
  purchase_id: string;
  product_id: string;
  presentation_id: string | null;
  quantity: number;
  unit_cost: number;
  base_quantity: number;
  line_total: number;
  inventory_movement_id: string | null;
}

export interface Purchase {
  id: string;
  workspace_id: string;
  supplier_id: string | null;
  purchased_at: string;
  total_amount: number;
  paid_amount: number;
  invoice_ref: string | null;
  notes: string | null;
  created_by: string;
  created_at: string;
  items?: PurchaseItem[];
}

export interface PurchaseLineInput {
  product_id: string;
  presentation_id?: string;
  quantity: number;
  unit_cost: number;
  location?: string;
}

export interface RegisterPurchasePayload {
  workspace_id: string;
  supplier_id?: string;
  items: PurchaseLineInput[];
  paid_amount: number;
  cash_account_id?: string;
  invoice_ref?: string;
  notes?: string;
  reason?: string;
  idempotency_key: string;
}

export interface RegisterPurchaseResult {
  purchase_id: string;
  total_amount: number;
  paid_amount: number;
  supplier_debt_id?: string | null;
}

export interface SupplierDebt {
  id: string;
  workspace_id: string;
  supplier_id: string;
  purchase_id: string | null;
  original_amount: number;
  paid_amount: number;
  due_date: string | null;
  notes: string | null;
  status: EntityStatus;
  created_by: string;
  created_at: string;
}

export interface SupplierPayment {
  id: string;
  workspace_id: string;
  supplier_id: string;
  supplier_debt_id: string;
  amount: number;
  cash_movement_id: string | null;
  notes: string | null;
  created_by: string;
  created_at: string;
}

export interface RegisterSupplierPaymentPayload {
  workspace_id: string;
  supplier_debt_id: string;
  amount: number;
  cash_account_id: string;
  reason?: string;
  notes?: string;
  idempotency_key: string;
}

export type SupplierOrderStatus = 'pending' | 'ordered' | 'partially_received' | 'received' | 'cancelled';

export interface SupplierOrderItem {
  id: string;
  workspace_id: string;
  order_id: string;
  product_id: string;
  presentation_id: string | null;
  quantity: number;
  received_quantity: number;
  unit_cost: number | null;
}

export interface SupplierOrder {
  id: string;
  workspace_id: string;
  supplier_id: string | null;
  purchase_id: string | null;
  status: SupplierOrderStatus;
  expected_date: string | null;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  items?: SupplierOrderItem[];
}

export interface SupplierOrderLineInput {
  product_id: string;
  presentation_id?: string;
  quantity: number;
  unit_cost?: number;
}

export interface SaveSupplierOrderPayload {
  workspace_id: string;
  id?: string;
  supplier_id?: string;
  status?: SupplierOrderStatus;
  expected_date?: string;
  notes?: string;
  items?: SupplierOrderLineInput[];
}

export interface ReceiveSupplierOrderItemInput {
  order_item_id: string;
  quantity: number;
}

export interface ReceiveSupplierOrderPayload {
  workspace_id: string;
  order_id: string;
  items?: ReceiveSupplierOrderItemInput[];
  paid_amount?: number;
  cash_account_id?: string;
  invoice_ref?: string;
  notes?: string;
  idempotency_key?: string;
}

export interface ProductSupplier {
  id: string;
  workspace_id: string;
  product_id: string;
  supplier_id: string;
  last_unit_cost: number | null;
  offered_price: number | null;
  purchase_presentation_id: string | null;
  last_purchased_at: string | null;
  is_preferred: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
  product_name?: string;
}

export interface PurchaseReturn {
  id: string;
  workspace_id: string;
  purchase_id: string;
  supplier_id: string | null;
  items: { purchase_item_id: string; product_id: string; quantity: number; unit_cost: number }[];
  refund_amount: number;
  debt_reduction: number;
  cash_account_id: string | null;
  reason: string | null;
  created_by: string | null;
  created_at: string;
}

export interface ReturnPurchasePayload {
  workspace_id: string;
  purchase_id: string;
  items: { purchase_item_id: string; quantity: number }[];
  refund_amount?: number;
  debt_reduction?: number;
  cash_account_id?: string;
  reason?: string;
  idempotency_key: string;
}

export interface PurchaseListItem {
  product_id: string;
  name: string;
  stock: number;
  min_stock: number;
  suggested: number;
  supplier: { id: string; name: string } | null;
}

export interface PurchaseList {
  low_stock: PurchaseListItem[];
  requests: { id: string; product_name: string | null; barcode: string | null; status: string; notes: string | null; created_at: string }[];
  pending_orders: { id: string; supplier: string | null; status: string; expected_date: string | null }[];
}

export interface AccountingSummary {
  from: string;
  to: string;
  sales_count: number;
  gross_sales: number;
  returns_total: number;
  net_sales: number;
  credit_sales: number;
  cogs: number;
  uncosted_items: number;
  gross_profit: number;
  operating_expenses: number;
  expense_by_category: Record<string, number>;
  operating_result: number;
  cash_inflows: Record<string, number>;
  cash_outflows: Record<string, number>;
  purchases_count: number;
  purchases_total: number;
  purchases_paid: number;
  ebalance_invested: number;
  ebalance_invested_cost: number;
  ebalance_consumed: number;
  ebalance_consumed_cost: number;
  receivables_pending: number;
  payables_pending: number;
  shared_cash: number;
  drawers_cash: number;
  funds_total: number;
  inventory_value: number;
  ebalance_value: number;
  recurring_obligations_count: number;
  recurring_obligations_amount: number;
}

export interface StoreExpenseCategory {
  id: string;
  workspace_id: string;
  name: string;
  status: EntityStatus;
}

export interface StoreExpenseObligation {
  id: string;
  workspace_id: string;
  name: string;
  category: string | null;
  expected_amount: number;
  frequency: 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';
  next_due_date: string | null;
  status: EntityStatus;
  notes: string | null;
}

export interface SalesStatistics {
  from: string;
  to: string;
  sales_count: number;
  sales_total: number;
  returns_total: number;
  net_sales: number;
  credit_sales_total: number;
  cogs: number;
  gross_profit: number;
  uncosted_sales: number;
  average_ticket: number;
  top_products: { name: string; quantity: number; tickets: number; revenue: number }[];
  sales_by_day: { day: string; sales: number; total: number }[];
  sales_by_hour: { hour: number; sales: number; total: number }[];
  sales_by_operator: { operator: string; sales: number; total: number }[];
  sales_by_drawer: { drawer: string; sales: number; total: number }[];
  sales_by_category: { category: string; total: number }[];
  payments_by_method: Record<string, number>;
}

export interface InventoryStats {
  out_of_stock: number;
  low_stock: number;
  inventory_value: number;
  movements_by_type: Record<string, number>;
  loss_cost: number;
  consumption_cost: number;
  top_rotated: { name: string; quantity: number }[];
  low_rotation: { name: string; stock: number }[];
}

export interface SupplierStats {
  purchases_count: number;
  purchases_total: number;
  payments_total: number;
  open_debt: number;
  delivered_orders: number;
  top_suppliers: { name: string; purchases: number; total: number }[];
}

export interface RechargeStats {
  operations_count: number;
  sold_total: number;
  consumed_total: number;
  gross_profit: number;
  failed_count: number;
  reverted_count: number;
  ebalance_total: number;
  replenishments_total: number;
  bonus_total: number;
  by_company: { name: string; operations: number; sold: number; consumed: number; profit: number }[];
}
