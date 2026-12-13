import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import {
  formatMoney,
  formatQuantity,
  getPrimaryPresentation,
  newIdempotencyKey,
} from '../../lib/inventory';
import {
  addCartLine,
  buildSalePayload,
  cartTotal,
  cashSuggestions,
  paymentSummary,
  roundSaleMoney,
  scannerStorageKey,
  setCartQuantity,
  validateCart,
  type PosCartLine,
} from '../../lib/pos';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  completeSale,
  createProductRequest,
  fetchCommercialOperation,
  fetchCustomers,
  fetchAllPosTiles,
  saveCustomer,
  fetchSaleDetail,
  fetchTileSaleFrequencies,
  fetchRechargeCompanies,
  fetchRechargeOperations,
  openCashDay,
  openQuickDay,
  openVirtualShift,
  registerEbalanceMovement,
  setRechargeOperationStatus,
  savePosTile,
} from '../../services/commercialService';
import {
  fetchCatalog,
  findProductByBarcode,
  openProductPackage,
  readableError,
} from '../../services/inventoryService';
import type {
  CompleteSaleResult,
  Customer,
  ProductPosTile,
  PosTileShape,
  RechargeCompany,
  RechargeDenomination,
  RechargeOperation,
  RechargePackage,
  SaleDetail,
  SalePaymentInput,
} from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { PosProductIcon } from './PosProductIcon';
import { SaleTicket } from './SaleTicket';
import { StoreShell } from './StoreShell';
import { useStoreCash } from './CashContext';
import { useStoreScanner } from './ScannerContext';
import { VoiceSearchButton } from './VoiceSearchButton';

const TILE_ICONS = ['box', 'bottle', 'food', 'service', 'tag', 'scale'];
const TILE_COLORS = ['teal', 'blue', 'green', 'orange', 'purple', 'red', 'gray'];
const TILE_SHAPES: PosTileShape[] = ['rounded', 'square', 'circle', 'pill'];

const isBulkTile = (tile: ProductPosTile) => tile.product?.item_type === 'physical_divisible';

function loadCart(workspaceId: string, userId?: string | null, sessionId?: string | null): PosCartLine[] {
  try {
    const raw = window.localStorage.getItem(scannerStorageKey(workspaceId, userId, sessionId));
    return raw ? JSON.parse(raw) as PosCartLine[] : [];
  } catch {
    return [];
  }
}

function saleablePresentation(product: ProductPosTile['product'], presentationId?: string | null) {
  if (!product) return undefined;
  return product.presentations.find((item) => item.id === presentationId && item.status === 'active' && item.is_for_sale)
    ?? product.presentations.find((item) => item.is_primary && item.status === 'active' && item.is_for_sale)
    ?? product.presentations.find((item) => item.status === 'active' && item.is_for_sale);
}

export function PosPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const scanner = useStoreScanner();
  const cash = useStoreCash();
  const sessions = cash.ownSessions;
  const activeSession = cash.activeSession;
  const availableRegisters = cash.registers.filter((register) => !register.cash_session_id);
  const releasedRegisters = cash.registers.filter((register) => register.cash_session_id && register.controlled_by === null);
  const occupiedRegisters = cash.registers.filter((register) => register.cash_session_id && register.controlled_by !== null && register.controlled_by !== cash.userId);
  const sessionCartKey = activeSession?.id ?? null;
  const [cartSessionId, setCartSessionId] = useState<string | null>(sessionCartKey);
  const [tiles, setTiles] = useState<ProductPosTile[]>([]);
  const [tilePage, setTilePage] = useState(0);
  const [tileSort, setTileSort] = useState<'custom' | 'alpha' | 'top' | 'favorites'>('custom');
  const [organizingTiles, setOrganizingTiles] = useState(false);
  const [tileDrafts, setTileDrafts] = useState<ProductPosTile[]>([]);
  const [selectedBulkTile, setSelectedBulkTile] = useState<ProductPosTile | null>(null);
  const [favoriteTileIds, setFavoriteTileIds] = useState<string[]>(() => {
    try {
      return JSON.parse(window.localStorage.getItem(`gestion-integral-pos-favorites:${workspace.id}`) ?? '[]') as string[];
    } catch {
      return [];
    }
  });
  const [saleFrequencies, setSaleFrequencies] = useState<Record<string, number>>({});
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [rechargeCompanies, setRechargeCompanies] = useState<RechargeCompany[]>([]);
  const [rechargeModalOpen, setRechargeModalOpen] = useState(false);
  const [rechargeCompanyId, setRechargeCompanyId] = useState('');
  const [rechargeKind, setRechargeKind] = useState<'balance' | 'packages'>('balance');
  const [ebalanceForm, setEbalanceForm] = useState({ open: false, kind: 'purchase' as 'purchase' | 'bonus' | 'adjustment', amount: '', cost: '', payCash: true, reason: '' });
  const [ebalanceBusy, setEbalanceBusy] = useState(false);
  const [rechargeOps, setRechargeOps] = useState<RechargeOperation[]>([]);
  const [rechargeOpsBusy, setRechargeOpsBusy] = useState(false);
  const [cart, setCart] = useState<PosCartLine[]>(() => loadCart(workspace.id, cash.userId, sessionCartKey));
  const [search, setSearch] = useState('');
  const [scanWaitingForSession, setScanWaitingForSession] = useState(false);
  const [results, setResults] = useState<ProductPosTile['product'][]>([]);
  const [cashReceived, setCashReceived] = useState('');
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [creditKind, setCreditKind] = useState<'none' | 'fiado' | 'parcial'>('none');
  const [paidInputMode, setPaidInputMode] = useState<'products' | 'amount'>('products');
  const [paidLineKeys, setPaidLineKeys] = useState<string[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [unknownCode, setUnknownCode] = useState<string | null>(null);
  const [lastSale, setLastSale] = useState<SaleDetail | null>(null);
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [pendingSale, setPendingSale] = useState<{ key: string; fingerprint: string } | null>(null);
  const [openAccountId, setOpenAccountId] = useState('');
  const [openingCounted, setOpeningCounted] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchTimerRef = useRef<number | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [tileRows, customerRows, frequencies, rechargeRows] = await Promise.all([
        fetchAllPosTiles(workspace.id),
        fetchCustomers(workspace.id),
        fetchTileSaleFrequencies(workspace.id).catch(() => ({})),
        fetchRechargeCompanies(workspace.id).catch(() => []),
      ]);
      setTiles(tileRows);
      setTileDrafts(tileRows.filter((tile) => !isBulkTile(tile)));
      setCustomers(customerRows);
      setSaleFrequencies(frequencies);
      setRechargeCompanies(rechargeRows);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (cartSessionId === sessionCartKey) return;
    setCart(loadCart(workspace.id, cash.userId, sessionCartKey));
    setCartSessionId(sessionCartKey);
  }, [cartSessionId, cash.userId, sessionCartKey, workspace.id]);

  useEffect(() => {
    if (cartSessionId !== sessionCartKey) return;
    window.localStorage.setItem(scannerStorageKey(workspace.id, cash.userId, sessionCartKey), JSON.stringify(cart));
  }, [cart, cartSessionId, cash.userId, sessionCartKey, workspace.id]);

  useEffect(() => {
    setOpenAccountId((current) => cash.registers.some((register) => register.cash_account_id === current && !register.cash_session_id)
      ? current
      : cash.registers.find((register) => !register.cash_session_id)?.cash_account_id ?? '');
  }, [cash.registers]);

  useEffect(() => {
    window.localStorage.setItem(`gestion-integral-pos-favorites:${workspace.id}`, JSON.stringify(favoriteTileIds));
  }, [favoriteTileIds, workspace.id]);

  const addProduct = useCallback((product: NonNullable<ProductPosTile['product']>, presentationId?: string | null) => {
    const presentation = saleablePresentation(product, presentationId);
    setError(null);
    setNotice(null);
    if (!presentation) {
      setError(`${product.name} no tiene una presentación habilitada para venta.`);
      return;
    }
    setCart((current) => addCartLine(current, product, presentation));
  }, []);

  const refreshRechargeOps = useCallback(async () => {
    try {
      setRechargeOps(await fetchRechargeOperations(workspace.id, 'pending'));
    } catch {
      setRechargeOps([]);
    }
  }, [workspace.id]);

  useEffect(() => {
    if (rechargeModalOpen) void refreshRechargeOps();
  }, [rechargeModalOpen, refreshRechargeOps]);

  const resolveRechargeOp = useCallback(async (operation: RechargeOperation, status: 'confirmed' | 'failed') => {
    setRechargeOpsBusy(true);
    setError(null);
    try {
      await setRechargeOperationStatus({ workspace_id: workspace.id, operation_id: operation.id, status });
      setRechargeOps((current) => current.filter((item) => item.id !== operation.id));
      setNotice(status === 'confirmed' ? 'Recarga confirmada.' : 'Recarga marcada como fallida.');
    } catch (err) {
      setError(readableError(err));
    } finally {
      setRechargeOpsBusy(false);
    }
  }, [workspace.id]);

  const addRechargeOption = useCallback((company: RechargeCompany, option: RechargeDenomination | RechargePackage, kind: 'balance' | 'packages') => {
    setError(null);
    setNotice(null);
    if (!option.presentation_id) {
      setError('Esta opción aún no tiene presentación de venta; guarda la compañía de nuevo para generarla.');
      return;
    }
    const optionName = kind === 'balance'
      ? `Recarga de ${formatMoney((option as RechargeDenomination).amount_delivered)}`
      : (option as RechargePackage).name;
    const line: PosCartLine = {
      key: `${company.product_id}:${option.presentation_id}`,
      product_id: company.product_id,
      presentation_id: option.presentation_id,
      product_name: company.name,
      presentation_name: optionName,
      item_type: 'digital_service',
      allows_fractional: false,
      available_stock: 0,
      conversion_factor: 1,
      quantity: 1,
      unit_price: option.sale_price,
      icon_key: company.pos_icon_key,
      color_key: company.pos_color_key,
      shape: company.pos_shape,
    };
    setCart((current) => {
      const existing = current.find((item) => item.key === line.key);
      if (existing) {
        return setCartQuantity(current, line.key, existing.quantity + 1);
      }
      return [...current, line];
    });
    setNotice(`${optionName} agregada al ticket.`);
  }, []);

  const submitEbalance = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const actives = rechargeCompanies.filter((item) => item.status === 'active');
    const company = actives.find((item) => item.id === rechargeCompanyId) ?? actives[0];
    if (!company) return;
    const amount = Number(ebalanceForm.amount);
    const cost = Number(ebalanceForm.cost);
    if (!Number.isFinite(amount) || amount === 0 || (ebalanceForm.kind !== 'adjustment' && amount <= 0)) {
      setError('Introduce un monto de saldo válido.');
      return;
    }
    if (ebalanceForm.kind === 'purchase' && (!Number.isFinite(cost) || cost <= 0)) {
      setError('Introduce el coste real de la compra de saldo.');
      return;
    }
    if (ebalanceForm.kind === 'adjustment' && !ebalanceForm.reason.trim()) {
      setError('El ajuste necesita un motivo.');
      return;
    }
    setEbalanceBusy(true);
    setError(null);
    try {
      await registerEbalanceMovement({
        workspace_id: workspace.id,
        recharge_company_id: company.id,
        kind: ebalanceForm.kind,
        amount,
        cost_amount: ebalanceForm.kind === 'purchase' ? cost : undefined,
        cash_account_id: ebalanceForm.kind === 'purchase' && ebalanceForm.payCash ? cash.sharedAccount?.id : undefined,
        reason: ebalanceForm.reason.trim() || undefined,
      });
      setRechargeCompanies(await fetchRechargeCompanies(workspace.id));
      await cash.refresh();
      setEbalanceForm({ open: false, kind: 'purchase', amount: '', cost: '', payCash: true, reason: '' });
      setNotice('Saldo electrónico actualizado.');
    } catch (err) {
      setError(readableError(err));
    } finally {
      setEbalanceBusy(false);
    }
  }, [cash, ebalanceForm, rechargeCompanies, rechargeCompanyId, workspace.id]);

  const processCode = useCallback(async (rawCode: string, allowWithoutSession = false): Promise<boolean> => {
    const code = rawCode.trim();
    if (!code) return false;
    if (sessions.length === 0 && !allowWithoutSession) {
      setSearch(code);
      setScanWaitingForSession(true);
      setUnknownCode(null);
      setError(null);
      setNotice('Abre o toma control de una caja antes de agregar productos; el código quedó conservado.');
      return true;
    }
    setError(null);
    setNotice(null);
    try {
      const result = await findProductByBarcode(workspace.id, code, false);
      if (!result) {
        setUnknownCode(code);
        setNotice(`No existe un producto registrado con el código ${code}.`);
        return false;
      }
      addProduct(result.product, result.presentation?.id ?? null);
      setSearch('');
      setUnknownCode(null);
      return true;
    } catch (err) {
      setError(readableError(err));
      return false;
    }
  }, [addProduct, sessions.length, workspace.id]);

  useEffect(() => {
    if (!scanner.pendingCode) return;
    const code = scanner.pendingCode;
    scanner.consumePendingScan();
    void processCode(code);
  }, [scanner, processCode]);

  useEffect(() => {
    if (!scanWaitingForSession || sessions.length === 0 || !search.trim()) return;
    setScanWaitingForSession(false);
    void processCode(search);
  }, [processCode, scanWaitingForSession, search, sessions.length]);

  const searchProducts = useCallback(async (term = search) => {
    setSearching(true);
    setError(null);
    try {
      const result = await fetchCatalog(workspace.id, {
        search: term,
        status: 'active',
        pageSize: 24,
        includeCosts: false,
      });
      setResults(result.products);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSearching(false);
    }
  }, [search, workspace.id]);

  const scheduleSearch = useCallback((term: string) => {
    if (searchTimerRef.current !== null) window.clearTimeout(searchTimerRef.current);
    if (!term.trim()) {
      setResults([]);
      return;
    }
    searchTimerRef.current = window.setTimeout(() => { void searchProducts(term); }, 350);
  }, [searchProducts]);

  const handleSearchInput = (value: string) => {
    setSearch(value);
    scheduleSearch(value);
  };

  const clearSearch = () => {
    if (searchTimerRef.current !== null) window.clearTimeout(searchTimerRef.current);
    setSearch('');
    setResults([]);
    setUnknownCode(null);
    searchInputRef.current?.focus();
  };

  useEffect(() => () => {
    if (searchTimerRef.current !== null) window.clearTimeout(searchTimerRef.current);
  }, []);

  const addUnknownRequest = async () => {
    if (!unknownCode) return;
    try {
      await createProductRequest({ workspace_id: workspace.id, barcode: unknownCode });
      setNotice(`El código ${unknownCode} quedó en la lista de solicitudes.`);
      setUnknownCode(null);
    } catch (err) {
      setError(readableError(err));
    }
  };

  const openSession = async (event: FormEvent) => {
    event.preventDefault();
    if (!openAccountId) {
      setError('Primero crea una caja virtual desde Caja y fondos.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (!cash.dayOpen) {
        await openCashDay({
          workspace_id: workspace.id,
          counted_amount: Number(openingCounted || 0),
          idempotency_key: newIdempotencyKey(),
        });
      }
      const result = await openVirtualShift({
        workspace_id: workspace.id,
        cash_account_id: openAccountId,
        idempotency_key: newIdempotencyKey(),
      });
      cash.selectSession(result.cash_session_id);
      setOpeningCounted('');
      setNotice(cash.dayOpen ? 'Turno abierto correctamente.' : 'Jornada y turno abiertos correctamente.');
      await cash.refresh();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const openSack = async (productId: string, presentationId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      await openProductPackage({
        workspace_id: workspace.id,
        product_id: productId,
        presentation_id: presentationId,
        package_count: 1,
        idempotency_key: newIdempotencyKey(),
      });
      setSelectedBulkTile(null);
      setNotice('Paquete abierto: el grano quedó disponible a granel.');
      await load();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const openQuickSale = async () => {
    if (!openAccountId) {
      setError('Selecciona una caja virtual para la venta rápida.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await openQuickDay({
        workspace_id: workspace.id,
        cash_account_id: openAccountId,
        counted_amount: Number(openingCounted || 0),
        idempotency_key: newIdempotencyKey(),
      });
      cash.selectSession(result.cash_session_id);
      setOpeningCounted('');
      setNotice('Jornada adicional abierta: ya puedes vender.');
      await cash.refresh();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const total = cartTotal(cart);
  const selectedPaidTotal = useMemo(
    () => roundSaleMoney(cart.filter((line) => paidLineKeys.includes(line.key)).reduce((sum, line) => sum + line.quantity * line.unit_price, 0)),
    [cart, paidLineKeys],
  );
  const effectivePaid = creditKind === 'fiado'
    ? 0
    : creditKind === 'parcial' && paidInputMode === 'products'
      ? selectedPaidTotal
      : roundSaleMoney(Number(cashReceived || 0) || 0);
  const payments = useMemo<SalePaymentInput[]>(
    () => (effectivePaid > 0 ? [{ method: 'cash', amount: effectivePaid, cash_account_id: null }] : []),
    [effectivePaid],
  );
  const summary = paymentSummary(total, payments);
  const isSearchActive = search.trim().length > 0;
  const togglePaidLine = (key: string) => {
    setPaidLineKeys((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);
  };

  useEffect(() => {
    if (!checkoutOpen) return;
    setCashReceived(total.toFixed(2));
  }, [checkoutOpen, total]);

  const activeTiles = tiles.filter((tile) => tile.status === 'active');
  const bulkGroups = useMemo(() => {
    const groups = new Map<string, ProductPosTile[]>();
    activeTiles.filter(isBulkTile).forEach((tile) => {
      const current = groups.get(tile.product_id) ?? [];
      groups.set(tile.product_id, [...current, tile]);
    });
    return [...groups.values()].map((group) => [...group].sort((a, b) => (a.page_number - b.page_number) || (a.sort_order - b.sort_order)));
  }, [activeTiles]);
  const sortedTiles = [...activeTiles].filter((tile) => !isBulkTile(tile)).sort((a, b) => {
    if (tileSort === 'alpha') return (a.display_name ?? a.product?.name ?? '').localeCompare(b.display_name ?? b.product?.name ?? '', 'es');
    if (tileSort === 'top') {
      const difference = (saleFrequencies[b.product_id] ?? 0) - (saleFrequencies[a.product_id] ?? 0);
      return difference || (a.sort_order - b.sort_order);
    }
    return (a.page_number - b.page_number) || (a.sort_order - b.sort_order);
  });
  const favoriteTiles = sortedTiles.filter((tile) => favoriteTileIds.includes(tile.id));
  const pages = [...new Set(sortedTiles.map((tile) => tile.page_number))].sort((a, b) => a - b);
  const currentPage = pages[Math.min(tilePage, Math.max(0, pages.length - 1))] ?? 1;
  const visibleTiles = tileSort === 'favorites'
    ? favoriteTiles
    : tileSort === 'custom'
      ? sortedTiles.filter((tile) => tile.page_number === currentPage)
      : sortedTiles;
  const bulkOptions = selectedBulkTile?.product?.presentations
    .filter((presentation) => presentation.status === 'active' && presentation.is_for_sale && presentation.sale_price !== null)
    .sort((a, b) => a.conversion_factor - b.conversion_factor) ?? [];
  const activeRechargeCompanies = rechargeCompanies.filter((company) => company.status === 'active');
  const selectedRechargeCompany = activeRechargeCompanies.find((company) => company.id === rechargeCompanyId) ?? activeRechargeCompanies[0];
  const activeRechargeDenominations = selectedRechargeCompany?.denominations.filter((option) => option.status === 'active') ?? [];
  const activeRechargePackages = selectedRechargeCompany?.packages.filter((option) => option.status === 'active') ?? [];
  const canOrganizeTiles = role === 'store_admin' || role === 'store_manager';
  const pageLoading = loading || cash.loading;

  const finishSale = async (result: CompleteSaleResult) => {
    const detail = await fetchSaleDetail(workspace.id, result.sale_id);
    setLastSale(detail);
    setConfirmationOpen(true);
    setCart([]);
    setSearch('');
    setResults([]);
    setCashReceived('');
    setCheckoutOpen(false);
    setCreditKind('none');
    setPaidInputMode('products');
    setPaidLineKeys([]);
    setCustomerName('');
    setNotes('');
    setPendingSale(null);
    setNotice(`Venta #${result.sale_number} registrada. Cambio: ${formatMoney(result.change_amount)}.`);
    window.requestAnimationFrame(() => searchInputRef.current?.focus());
  };

  const submitSale = async (retry = false) => {
    if (!activeSession) {
      setError('Abre una caja antes de confirmar la venta.');
      return;
    }
    const validation = validateCart(cart);
    if (validation) {
      setError(validation);
      return;
    }
    if (creditKind !== 'fiado') {
      const receivedAmount = Number(cashReceived || 0);
      if ((creditKind === 'none' || paidInputMode === 'amount')
        && (!Number.isFinite(receivedAmount) || receivedAmount < 0 || Math.abs(receivedAmount * 100 - Math.round(receivedAmount * 100)) > 0.000001)) {
        setError('Introduce un efectivo válido con máximo dos decimales.');
        return;
      }
    }
    if (creditKind === 'none' && summary.balance > 0) {
      setError('El efectivo recibido no cubre el total. Usa “Fiado total” o “Pago parcial” para registrar el saldo pendiente.');
      return;
    }
    if (creditKind === 'parcial') {
      if (paidInputMode === 'products' && effectivePaid <= 0) {
        setError('Marca en el resumen del ticket qué productos dejó pagados, o cambia a importe manual.');
        return;
      }
      if (effectivePaid >= total) {
        setError('Con ese importe queda cubierto todo el ticket: usa el cobro normal.');
        return;
      }
    }

    let saleCustomerId: string | null = null;
    if (creditKind !== 'none') {
      const trimmedName = customerName.trim();
      const matched = trimmedName
        ? customers.find((customer) => customer.name.trim().toLowerCase() === trimmedName.toLowerCase())
        : customers.find((customer) => customer.name.trim().toLowerCase() === 'cliente general');
      try {
        if (matched) {
          saleCustomerId = matched.id;
        } else {
          const customer = await saveCustomer({ workspace_id: workspace.id, name: trimmedName || 'Cliente general' });
          setCustomers((current) => [...current, customer].sort((a, b) => a.name.localeCompare(b.name, 'es')));
          saleCustomerId = customer.id;
        }
      } catch (err) {
        setError(readableError(err));
        return;
      }
    }

    const key = retry && pendingSale ? pendingSale.key : newIdempotencyKey();
    const payload = buildSalePayload(
      workspace.id,
      activeSession.id,
      cart,
      payments,
      saleCustomerId,
      creditKind !== 'none' ? notes : '',
      key,
    );
    const fingerprint = JSON.stringify({ ...payload, idempotency_key: undefined });
    if (!retry || pendingSale?.fingerprint !== fingerprint) {
      setPendingSale({ key, fingerprint });
    }

    setSubmitting(true);
    setError(null);
    try {
      const result = await completeSale(payload);
      await finishSale(result);
    } catch (err) {
      try {
        const operation = await fetchCommercialOperation(workspace.id, key);
        if (operation.status === 'completed' && operation.response) {
          await finishSale(operation.response);
          return;
        }
        if (operation.status === 'processing') {
          setError('La venta sigue en proceso. Espera un momento y usa “Comprobar venta” antes de reintentar.');
        } else {
          setError(readableError(err));
        }
      } catch {
        setError(readableError(err));
      }
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    const restoreFocus = () => searchInputRef.current?.focus();
    window.addEventListener('afterprint', restoreFocus);
    return () => window.removeEventListener('afterprint', restoreFocus);
  }, []);

  const printLastSale = () => {
    if (!lastSale) return;
    window.print();
    window.setTimeout(() => searchInputRef.current?.focus(), 0);
  };

  const openCheckout = () => {
    setCheckoutOpen(true);
    setCreditKind('none');
    setPaidInputMode('products');
    setPaidLineKeys([]);
    setCustomerName('');
    setNotes('');
    setCashReceived(total.toFixed(2));
  };

  const selectCreditKind = (kind: 'none' | 'fiado' | 'parcial') => {
    setCreditKind(kind);
    if (kind === 'fiado') setCashReceived('0');
    if (kind === 'parcial') setCashReceived('');
    if (kind === 'none') setCashReceived(total.toFixed(2));
  };

  const moveTile = (tileId: string, direction: -1 | 1) => {
    setTileDrafts((current) => {
      const next = [...current];
      const index = next.findIndex((tile) => tile.id === tileId);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next.map((tile, tileIndex) => ({ ...tile, sort_order: tileIndex }));
    });
  };

  const updateTileDraft = (tileId: string, patch: Partial<ProductPosTile>) => {
    setTileDrafts((current) => current.map((tile) => tile.id === tileId ? { ...tile, ...patch } : tile));
  };

  const saveTileOrganization = async () => {
    setSubmitting(true);
    setError(null);
    try {
      for (const [index, tile] of tileDrafts.entries()) {
        await savePosTile({
          id: tile.id,
          workspace_id: workspace.id,
          product_id: tile.product_id,
          presentation_id: tile.presentation_id,
          display_name: tile.display_name,
          icon_key: tile.icon_key,
          color_key: tile.color_key,
          shape: tile.shape,
          page_number: tile.page_number,
          sort_order: index,
          status: tile.status,
        });
      }
      setNotice('Organización de tarjetas guardada.');
      setOrganizingTiles(false);
      await load();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const toggleFavoriteTile = (tileId: string) => {
    setFavoriteTileIds((current) => current.includes(tileId) ? current.filter((id) => id !== tileId) : [...current, tileId]);
  };

  return (
    <StoreShell>
      <div className="pos-page" data-sale-workspace={workspace.id} data-scanner-dirty="false">
        <div className="pos-status-bar">
          <div>
            <span className="eyebrow">Nueva venta</span>
            <strong>{activeSession?.cash_account?.name ?? 'Sin caja activa'}</strong>
          </div>
          {sessions.length > 1 ? (
            <select aria-label="Caja activa" value={activeSession?.id ?? ''} onChange={(event) => cash.selectSession(event.target.value)} disabled={cart.length > 0}>
              {sessions.map((session) => <option key={session.id} value={session.id}>{session.cash_account?.name ?? 'Caja'} · abierta {new Date(session.opened_at).toLocaleTimeString('es-SV')}</option>)}
            </select>
          ) : null}
          <span className={`badge ${activeSession ? 'stock-available' : 'stock-low'}`}>{activeSession ? 'Turno abierto' : 'Sin turno'}</span>
          <span className="badge">Escáner: {scanner.enabled ? 'activo' : 'inactivo'}</span>
          <Link className="button button-secondary button-small" to="/app/tienda/caja">Administrar caja</Link>
        </div>

        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para registrar ventas.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {unknownCode ? (
          <Alert tone="info">
            Código desconocido: <strong>{unknownCode}</strong>. Puedes buscarlo manualmente o guardarlo como solicitud.
            <Button type="button" variant="secondary" onClick={() => void addUnknownRequest()}>Agregar a solicitudes</Button>
            {role !== 'store_cashier' ? <Link className="button button-secondary" to="/app/tienda/catalogo/nuevo">Registrar producto</Link> : null}
          </Alert>
        ) : null}

        {pageLoading ? <Loading label="Cargando nueva venta…" /> : null}

        {!pageLoading && cash.registers.length === 0 ? (
          <Card>
            <h3>Configura una caja</h3>
            <p className="muted">Primero crea una cuenta de caja de ventas.</p>
            <Link className="button button-primary" to="/app/tienda/caja">Ir a caja y fondos</Link>
          </Card>
        ) : null}

        {!pageLoading && sessions.length === 0 && occupiedRegisters.length > 0 ? (
          <Alert tone="info">
            {occupiedRegisters.length === 1
              ? `${occupiedRegisters[0].name} está en uso por ${occupiedRegisters[0].operator_name ?? 'otro operador'}.`
              : `${occupiedRegisters.length} cajas están en uso por otros operadores.`}
            {' '}Puedes abrir otra caja disponible o recuperar el control desde Caja y fondos.
          </Alert>
        ) : null}

        {!pageLoading && sessions.length === 0 && releasedRegisters.length > 0 ? (
          <Alert tone="info">
            {releasedRegisters.length === 1
              ? `${releasedRegisters[0].name} tiene un turno liberado.`
              : `${releasedRegisters.length} cajas tienen turnos liberados.`}
            {' '}Toma su control desde <Link to="/app/tienda/caja">Caja y fondos</Link> para continuar operándola.
          </Alert>
        ) : null}

        {!pageLoading && cash.registers.length > 0 && sessions.length === 0 ? (
          <Card>
            <h3>{cash.dayOpen ? 'Abrir turno' : 'Abrir la jornada'}</h3>
            {availableRegisters.length === 0 ? <p className="muted">No hay cajas virtuales libres en este momento.</p> : null}
            {!cash.dayOpen ? (
              <p className="muted">
                {cash.dayState?.last_closed_day
                  ? `La jornada anterior cerró con ${formatMoney(cash.dayState.last_closed_day.closing_counted)}. Confirma el efectivo físico total para continuar.`
                  : 'Cuenta el efectivo físico total de la tienda una sola vez al abrir el día.'}
              </p>
            ) : null}
            <form onSubmit={openSession} className="form-grid">
              <Field label="Caja virtual" htmlFor="open-account">
                <select id="open-account" value={openAccountId} onChange={(event) => setOpenAccountId(event.target.value)} required>
                  {availableRegisters.map((register) => <option key={register.cash_account_id} value={register.cash_account_id}>{register.name}</option>)}
                </select>
              </Field>
              {!cash.dayOpen ? (
                <Field label="Efectivo físico contado" htmlFor="opening-counted">
                  <input id="opening-counted" type="number" min="0" step="0.01" value={openingCounted} onChange={(event) => setOpeningCounted(event.target.value)} required />
                </Field>
              ) : null}
              <div className="cash-actions">
                <Button type="submit" loading={submitting} disabled={availableRegisters.length === 0}>{cash.dayOpen ? 'Abrir turno' : 'Abrir jornada y turno'}</Button>
                {!cash.dayOpen && cash.dayState?.last_closed_day ? (
                  <Button type="button" variant="secondary" loading={submitting} disabled={availableRegisters.length === 0} onClick={() => void openQuickSale()}>
                    Venta rápida post-cierre
                  </Button>
                ) : null}
              </div>
            </form>
          </Card>
        ) : null}

        {!pageLoading && sessions.length > 0 ? (
          <div className="pos-grid">
            <section className="pos-products" aria-label="Productos para vender">
              <Card>
                <div className="search-row">
                  <input
                    ref={searchInputRef}
                    autoFocus
                    aria-label="Buscar producto para vender"
                    placeholder="Nombre, alias, marca o código interno/barras"
                    value={search}
                    onChange={(event) => handleSearchInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') { clearSearch(); return; }
                      if (event.key !== 'Enter') return;
                      void processCode(search).then((added) => {
                        if (!added) void searchProducts();
                      });
                    }}
                  />
                  {isSearchActive ? (
                    <button type="button" className="button button-ghost search-clear" aria-label="Limpiar búsqueda" onClick={clearSearch}>✕</button>
                  ) : null}
                  <VoiceSearchButton
                    onActivate={() => searchInputRef.current?.focus()}
                    onResult={(text) => { handleSearchInput(text); searchInputRef.current?.focus(); }}
                  />
                  <Button variant="secondary" loading={searching} onClick={() => void searchProducts()}>Buscar</Button>
                </div>
              </Card>

              {!isSearchActive ? (
              <section className="fixed-access-section">
                <div className="pos-section-heading">
                  <h3>Accesos fijos</h3>
                  <p className="muted">Granos y servicios frecuentes conservan su posición.</p>
                </div>
                <div className="pos-card-grid">
                  {bulkGroups.map((group) => {
                    const tile = group[0];
                    const product = tile.product;
                    const saleOptions = product?.presentations.filter((presentation) => presentation.status === 'active' && presentation.is_for_sale && presentation.sale_price !== null).sort((a, b) => a.conversion_factor - b.conversion_factor) ?? [];
                    return (
                      <button key={tile.product_id} type="button" className="pos-product-card pos-fixed-card" disabled={!product || saleOptions.length === 0} onClick={() => setSelectedBulkTile(tile)}>
                        <PosProductIcon icon={tile.icon_key ?? product?.pos_icon_key ?? 'scale'} color={tile.color_key ?? product?.pos_color_key} shape={tile.shape ?? product?.pos_shape} />
                        <strong>{tile.display_name ?? product?.name ?? 'Grano'}</strong>
                        <span>{saleOptions.length} presentaciones</span>
                        <small>Desde {formatMoney(saleOptions[0]?.sale_price)}</small>
                      </button>
                    );
                  })}
                  <button type="button" className="pos-product-card pos-fixed-card" aria-label="Consultar recargas telefónicas" onClick={() => { setRechargeCompanyId(activeRechargeCompanies[0]?.id ?? ''); setRechargeKind('balance'); setRechargeModalOpen(true); }}>
                    <PosProductIcon icon="service" color="blue" shape="rounded" />
                    <strong>Recargas</strong>
                    <span>{activeRechargeCompanies.length ? `${activeRechargeCompanies.length} compañía${activeRechargeCompanies.length === 1 ? '' : 's'}` : 'Sin compañías'}</span>
                    <small>Saldo y paquetes</small>
                  </button>
                  <Link className="pos-product-card pos-fixed-card" to="/app/tienda/fiado" aria-label="Cobrar fiados anteriores">
                    <PosProductIcon icon="tag" color="purple" shape="rounded" />
                    <strong>Fiados</strong>
                    <span>Cuentas por cobrar</span>
                    <small>Cobrar fiado anterior</small>
                  </Link>
                </div>
                {selectedBulkTile?.product ? (
                  <div className="bulk-presentation-selector" role="dialog" aria-label={`Presentaciones de ${selectedBulkTile.product.name}`}>
                    <div className="pos-section-heading">
                      <div>
                        <h3>{selectedBulkTile.display_name ?? selectedBulkTile.product.name}</h3>
                        <p className="muted">Elige la cantidad que se agregará al ticket.</p>
                      </div>
                      <Button variant="ghost" onClick={() => setSelectedBulkTile(null)}>Cerrar</Button>
                    </div>
                    <div className="bulk-presentation-grid">
                      {bulkOptions.map((presentation) => (
                        <button key={presentation.id} type="button" onClick={() => { addProduct(selectedBulkTile.product!, presentation.id); setSelectedBulkTile(null); }}>
                          <strong>{presentation.name}</strong>
                          <span>{formatQuantity(presentation.conversion_factor)} {selectedBulkTile.product?.unit?.code ?? ''}</span>
                          <b>{formatMoney(presentation.sale_price)}</b>
                        </button>
                      ))}
                    </div>
                    {(() => {
                      const product = selectedBulkTile.product!;
                      const loose = product.open_stock ?? product.stock;
                      const closed = product.stock - loose;
                      const sack = product.presentations.find((item) => item.is_closed_package && item.status === 'active');
                      const sackCount = sack ? Math.floor(closed / sack.conversion_factor) : 0;
                      return (
                        <>
                          <p className="muted">
                            Suelto: {formatQuantity(loose)} {product.unit?.code ?? ''}
                            {sack ? ` · Cerrado: ${sackCount} ${sackCount === 1 ? 'paquete' : 'paquetes'} (${formatQuantity(closed)} ${product.unit?.code ?? ''})` : ''}
                          </p>
                          {sack && sackCount > 0 ? (
                            <Button variant="secondary" disabled={submitting} onClick={() => void openSack(product.id, sack.id)}>
                              Abrir un {sack.name.toLowerCase()}
                            </Button>
                          ) : null}
                        </>
                      );
                    })()}
                  </div>
                ) : null}
              </section>
              ) : null}

              {isSearchActive ? (
                <section>
                  <h3>Resultados</h3>
                  {searching ? <p className="muted">Buscando…</p> : null}
                  {!searching && results.length === 0 ? <p className="muted">Sin resultados para «{search.trim()}».</p> : null}
                  <div className="pos-card-grid">
                    {results.map((product) => {
                      if (!product) return null;
                      const presentation = getPrimaryPresentation(product);
                      return (
                        <button key={product.id} type="button" className="pos-product-card" disabled={!presentation?.is_for_sale} onClick={() => addProduct(product, presentation?.id)}>
                          <PosProductIcon icon={product.pos_icon_key} color={product.pos_color_key} shape={product.pos_shape} />
                          <strong>{product.name}</strong>
                          <span>{presentation?.name ?? 'Sin presentación'}</span>
                          <b>{formatMoney(presentation?.sale_price)}</b>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {!isSearchActive ? (
              <section>
                <div className="pos-section-heading">
                  <h3>Productos frecuentes</h3>
                  <div className="tile-sort-row">
                    <select aria-label="Ordenar tarjetas" value={tileSort} onChange={(event) => setTileSort(event.target.value as typeof tileSort)}>
                      <option value="custom">Orden personalizado</option>
                      <option value="alpha">Alfabético</option>
                      <option value="top">Más vendidos</option>
                      <option value="favorites">Favoritos</option>
                    </select>
                    {canOrganizeTiles ? <Button variant="secondary" onClick={() => { setTileDrafts(tiles.filter((tile) => !isBulkTile(tile))); setOrganizingTiles((value) => !value); }}>{organizingTiles ? 'Cerrar organización' : 'Organizar tarjetas'}</Button> : null}
                  </div>
                </div>
                {tileSort === 'custom' && pages.length > 1 ? (
                  <div className="pos-mode-tabs" aria-label="Páginas de tarjetas">
                    {pages.map((page, index) => {
                      const categoryNames = [...new Set(sortedTiles.filter((tile) => tile.page_number === page).map((tile) => tile.product?.category?.name).filter(Boolean))];
                      return <button key={page} type="button" className={`button button-secondary ${index === tilePage ? 'is-active' : ''}`} onClick={() => setTilePage(index)}>{categoryNames.length === 1 ? categoryNames[0] : `Grupo ${page}`}</button>;
                    })}
                  </div>
                ) : null}
                {visibleTiles.length === 0 ? (
                  <Alert tone="info">{tileSort === 'favorites' ? 'Marca tarjetas como favoritas para verlas aquí.' : 'No hay tarjetas configuradas. Puedes activarlas desde el formulario del producto.'}</Alert>
                ) : (
                  <div className="pos-card-grid">
                    {visibleTiles.map((tile) => {
                      const product = tile.product;
                      const presentation = tile.presentation ?? saleablePresentation(product);
                      const favorite = favoriteTileIds.includes(tile.id);
                      return (
                        <button key={tile.id} type="button" className="pos-product-card" disabled={!product || !presentation?.is_for_sale} onClick={() => product && addProduct(product, presentation?.id)}>
                          <PosProductIcon
                            icon={tile.icon_key ?? product?.pos_icon_key}
                            color={tile.color_key ?? product?.pos_color_key}
                            shape={tile.shape ?? product?.pos_shape}
                          />
                          <strong>{tile.display_name ?? product?.name ?? 'Producto'}</strong>
                          <span>{presentation?.name ?? 'Sin presentación'}</span>
                          <b>{formatMoney(presentation?.sale_price)}</b>
                          {favorite ? <small>Favorita</small> : product && product.item_type !== 'digital_service' ? <small>Existencias: {formatQuantity(product.stock)}</small> : null}
                        </button>
                      );
                    })}
                  </div>
                )}

                {organizingTiles ? (
                  <div className="tile-organizer">
                    <div className="pos-section-heading">
                      <div>
                        <h3>Organizar tarjetas</h3>
                        <p className="muted">Cambia el grupo, el orden o la visibilidad sin abrir cada producto.</p>
                      </div>
                      <Button loading={submitting} onClick={() => void saveTileOrganization()}>Guardar distribución</Button>
                    </div>
                    <div className="tile-admin-grid">
                      {tileDrafts.map((tile, index) => {
                        const product = tile.product;
                        const presentation = tile.presentation ?? saleablePresentation(product);
                        return (
                          <article key={tile.id} className={`tile-admin-item ${tile.status !== 'active' ? 'is-hidden' : ''}`}>
                            <div className="pos-product-card is-static">
                              <PosProductIcon icon={tile.icon_key ?? product?.pos_icon_key} color={tile.color_key ?? product?.pos_color_key} shape={tile.shape ?? product?.pos_shape} />
                              <strong>{tile.display_name ?? product?.name}</strong>
                              <span>{presentation?.name}</span>
                            </div>
                            <div className="tile-controls">
                              <button type="button" className="button button-secondary button-small" disabled={index === 0} onClick={() => moveTile(tile.id, -1)}>Subir</button>
                              <button type="button" className="button button-secondary button-small" disabled={index === tileDrafts.length - 1} onClick={() => moveTile(tile.id, 1)}>Bajar</button>
                              <label>Grupo <input type="number" min="1" value={tile.page_number} onChange={(event) => updateTileDraft(tile.id, { page_number: Number(event.target.value || 1) })} /></label>
                              <label>Nombre <input value={tile.display_name ?? ''} onChange={(event) => updateTileDraft(tile.id, { display_name: event.target.value || null })} /></label>
                              <label>Icono <select value={tile.icon_key ?? 'box'} onChange={(event) => updateTileDraft(tile.id, { icon_key: event.target.value })}>{TILE_ICONS.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
                              <label>Color <select value={tile.color_key ?? 'teal'} onChange={(event) => updateTileDraft(tile.id, { color_key: event.target.value })}>{TILE_COLORS.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
                              <label>Forma <select value={tile.shape ?? 'rounded'} onChange={(event) => updateTileDraft(tile.id, { shape: event.target.value as PosTileShape })}>{TILE_SHAPES.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
                              <button type="button" className="button button-ghost button-small" onClick={() => updateTileDraft(tile.id, { status: tile.status === 'active' ? 'inactive' : 'active' })}>{tile.status === 'active' ? 'Ocultar' : 'Mostrar'}</button>
                              <button type="button" className="button button-ghost button-small" onClick={() => toggleFavoriteTile(tile.id)}>{favoriteTileIds.includes(tile.id) ? 'Quitar favorita' : 'Favorita'}</button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </section>
              ) : null}
            </section>

            <aside className="pos-ticket" aria-label="Ticket actual">
              <Card>
                <div className="pos-section-heading">
                  <h3>Ticket</h3>
                  <Button variant="ghost" disabled={cart.length === 0} onClick={() => setCart([])}>Vaciar</Button>
                </div>
                {cart.length === 0 ? <p className="muted">Escanea o selecciona productos para comenzar.</p> : null}
                <div className="cart-lines">
                  {cart.map((line) => (
                    <article key={line.key} className="cart-line">
                      <div className="cart-line-product">
                        <strong>{line.product_name}</strong>
                        <span>{line.presentation_name}</span>
                      </div>
                      <div className="cart-line-meta">
                        <span>{formatQuantity(line.quantity)} × {formatMoney(line.unit_price)}</span>
                        <strong>{formatMoney(line.quantity * line.unit_price)}</strong>
                      </div>
                      <div className="quantity-controls">
                        <button type="button" className="button button-secondary button-small" aria-label={`Disminuir ${line.product_name}`} onClick={() => setCart((current) => setCartQuantity(current, line.key, line.quantity - (line.allows_fractional ? 0.5 : 1)))}>−</button>
                        <span>{formatQuantity(line.quantity)}</span>
                        <button type="button" className="button button-secondary button-small" aria-label={`Aumentar ${line.product_name}`} onClick={() => setCart((current) => setCartQuantity(current, line.key, line.quantity + (line.allows_fractional ? 0.5 : 1)))}>+</button>
                        <button type="button" className="button button-ghost button-small" onClick={() => setCart((current) => setCartQuantity(current, line.key, 0))}>Retirar</button>
                      </div>
                    </article>
                  ))}
                </div>

                <dl className="ticket-totals">
                  <div><dt>Total</dt><dd>{formatMoney(total)}</dd></div>
                </dl>
                <div className="button-row ticket-actions">
                  <Button disabled={cart.length === 0 || !activeSession} onClick={openCheckout}>Cobrar {formatMoney(total)}</Button>
                </div>
              </Card>

              {lastSale ? (
                <Card>
                  <div className="pos-section-heading">
                    <h3>Última venta</h3>
                    <Button variant="secondary" onClick={printLastSale}>Imprimir</Button>
                  </div>
                  <SaleTicket sale={lastSale} />
                </Card>
              ) : null}
            </aside>
          </div>
        ) : null}
      </div>

      {rechargeModalOpen ? (
        <div className="modal-backdrop checkout-backdrop" role="dialog" aria-modal="true" aria-label="Recargas telefónicas">
          <section className="modal-card recharge-modal">
            <div className="pos-section-heading">
              <div>
                <p className="eyebrow">Recargas telefónicas</p>
                <h2>Opciones configuradas</h2>
              </div>
              <Button variant="ghost" onClick={() => setRechargeModalOpen(false)}>Cerrar</Button>
            </div>
            {activeRechargeCompanies.length === 0 ? (
              <Alert tone="info">No hay compañías registradas. Configúralas desde Catálogo → Nuevo producto → Servicio digital.</Alert>
            ) : (
              <>
                <div className="form-grid">
                  <Field label="Compañía" htmlFor="recharge-company">
                    <select id="recharge-company" value={selectedRechargeCompany?.id ?? ''} onChange={(event) => setRechargeCompanyId(event.target.value)}>
                      {activeRechargeCompanies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
                    </select>
                  </Field>
                  <div className="recharge-tabs" role="tablist" aria-label="Tipo de recarga">
                    <button type="button" className={rechargeKind === 'balance' ? 'is-active' : ''} onClick={() => setRechargeKind('balance')}>Saldo</button>
                    <button type="button" className={rechargeKind === 'packages' ? 'is-active' : ''} onClick={() => setRechargeKind('packages')}>Paquetes</button>
                  </div>
                </div>
                {selectedRechargeCompany ? (
                  <div className="recharge-company-preview">
                    <PosProductIcon icon={selectedRechargeCompany.pos_icon_key} color={selectedRechargeCompany.pos_color_key} shape={selectedRechargeCompany.pos_shape} />
                    <strong>{selectedRechargeCompany.name}</strong>
                    <span className="muted">Saldo electrónico: {formatMoney(selectedRechargeCompany.ebalance)}</span>
                    {canOrganizeTiles ? (
                      <Button variant="secondary" onClick={() => setEbalanceForm((current) => ({ ...current, open: !current.open }))}>
                        {ebalanceForm.open ? 'Ocultar' : 'Reponer saldo'}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
                {selectedRechargeCompany && ebalanceForm.open ? (
                  <form className="form-grid" onSubmit={submitEbalance}>
                    <Field label="Tipo de movimiento" htmlFor="ebalance-kind">
                      <select id="ebalance-kind" value={ebalanceForm.kind} onChange={(event) => setEbalanceForm((current) => ({ ...current, kind: event.target.value as typeof current.kind }))}>
                        <option value="purchase">Compra de saldo</option>
                        <option value="bonus">Bonificación de la operadora</option>
                        <option value="adjustment">Ajuste (+/-)</option>
                      </select>
                    </Field>
                    <Field label={ebalanceForm.kind === 'adjustment' ? 'Ajuste de saldo' : 'Saldo recibido'} htmlFor="ebalance-amount">
                      <input id="ebalance-amount" type="number" step="0.01" value={ebalanceForm.amount} onChange={(event) => setEbalanceForm((current) => ({ ...current, amount: event.target.value }))} required />
                    </Field>
                    {ebalanceForm.kind === 'purchase' ? (
                      <>
                        <Field label="Coste real pagado" htmlFor="ebalance-cost">
                          <input id="ebalance-cost" type="number" step="0.01" min="0.01" value={ebalanceForm.cost} onChange={(event) => setEbalanceForm((current) => ({ ...current, cost: event.target.value }))} required />
                        </Field>
                        <label className="checkbox-field">
                          <input type="checkbox" checked={ebalanceForm.payCash} onChange={(event) => setEbalanceForm((current) => ({ ...current, payCash: event.target.checked }))} disabled={!cash.sharedAccount} />
                          Pagar desde el efectivo general{cash.sharedAccount ? ` (${formatMoney(cash.sharedAccount.current_balance)})` : ''}
                        </label>
                      </>
                    ) : null}
                    <Field label="Motivo" htmlFor="ebalance-reason">
                      <input id="ebalance-reason" value={ebalanceForm.reason} onChange={(event) => setEbalanceForm((current) => ({ ...current, reason: event.target.value }))} placeholder={ebalanceForm.kind === 'adjustment' ? 'Obligatorio' : 'Opcional'} />
                    </Field>
                    <div className="button-row">
                      <Button type="submit" disabled={ebalanceBusy}>{ebalanceBusy ? 'Guardando…' : 'Registrar movimiento'}</Button>
                    </div>
                  </form>
                ) : null}
                {rechargeOps.length ? (
                  <div className="recharge-pending">
                    <h4>Recargas por confirmar</h4>
                    {rechargeOps.map((operation) => (
                      <div key={operation.id} className="recharge-pending-row">
                        <span>{operation.option_label}</span>
                        <span className="muted">{formatMoney(operation.sale_price)}</span>
                        <span className="button-row">
                          <Button variant="secondary" disabled={rechargeOpsBusy} onClick={() => void resolveRechargeOp(operation, 'confirmed')}>Confirmada</Button>
                          <Button variant="ghost" disabled={rechargeOpsBusy} onClick={() => void resolveRechargeOp(operation, 'failed')}>Falló</Button>
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
                {rechargeKind === 'balance' ? (
                  <div className="recharge-option-grid">
                    {activeRechargeDenominations.map((option) => (
                      <button key={option.id} type="button" className="recharge-option-card" onClick={() => selectedRechargeCompany && addRechargeOption(selectedRechargeCompany, option, 'balance')}>
                        <strong>Recarga de {formatMoney(option.amount_delivered)}</strong>
                        <span>El cliente paga {formatMoney(option.sale_price)}</span>
                      </button>
                    ))}
                    {activeRechargeDenominations.length === 0 ? <p className="muted">No hay opciones activas de saldo.</p> : null}
                  </div>
                ) : (
                  <div className="recharge-option-grid">
                    {activeRechargePackages.map((option) => (
                      <button key={option.id} type="button" className="recharge-option-card" onClick={() => selectedRechargeCompany && addRechargeOption(selectedRechargeCompany, option, 'packages')}>
                        <strong>{option.name}</strong>
                        <span>{formatMoney(option.sale_price)}</span>
                        {option.validity ? <small>Vigencia: {option.validity}</small> : null}
                        {option.description ? <small>{option.description}</small> : null}
                      </button>
                    ))}
                    {activeRechargePackages.length === 0 ? <p className="muted">No hay paquetes activos.</p> : null}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      ) : null}

      {checkoutOpen ? (
        <div className="modal-backdrop checkout-backdrop" role="dialog" aria-modal="true" aria-label="Cobro en efectivo">
          <section className="modal-card pos-checkout-modal">
            <div className="pos-section-heading">
              <div>
                <p className="eyebrow">{creditKind === 'fiado' ? 'Fiado total' : creditKind === 'parcial' ? 'Pago parcial' : 'Cobro en efectivo'}</p>
                <h2>{formatMoney(total)}</h2>
              </div>
              <Button variant="ghost" onClick={() => setCheckoutOpen(false)}>Volver al ticket</Button>
            </div>
            <div className="checkout-grid">
              <section className="checkout-summary" aria-label="Resumen del ticket">
                <h3>Ticket actual{creditKind === 'parcial' && paidInputMode === 'products' ? ' · marca lo pagado' : ''}</h3>
                <div className="checkout-lines">
                  {cart.map((line) => {
                    const markPaid = creditKind === 'parcial' && paidInputMode === 'products';
                    const isPaid = paidLineKeys.includes(line.key);
                    return (
                      <div key={line.key} className={`checkout-line ${isPaid ? 'is-paid' : ''}`}>
                        {markPaid ? (
                          <label className="checkout-line-check">
                            <input type="checkbox" checked={isPaid} onChange={() => togglePaidLine(line.key)} aria-label={`${line.product_name} pagado`} />
                          </label>
                        ) : null}
                        <span>{line.product_name} · {line.presentation_name}</span>
                        <strong>{formatQuantity(line.quantity)} × {formatMoney(line.unit_price)}</strong>
                      </div>
                    );
                  })}
                </div>
                <dl className="checkout-inline-total"><div><dt>Total</dt><dd>{formatMoney(total)}</dd></div></dl>
              </section>

              <section className="checkout-payment" aria-label="Datos de cobro">
                {creditKind === 'none' ? (
                  <>
                    <Field label="Efectivo recibido" htmlFor="cash-received">
                      <input id="cash-received" className="money-input" type="number" min="0" step="0.01" inputMode="decimal" value={cashReceived} onChange={(event) => setCashReceived(event.target.value)} onWheel={(event) => event.currentTarget.blur()} />
                    </Field>
                    <div className="suggestion-row" aria-label="Importes sugeridos">
                      {cashSuggestions(total).map((amount) => <button key={amount} type="button" className="button button-secondary" onClick={() => setCashReceived(amount.toFixed(2))}>{formatMoney(amount)}</button>)}
                      <button type="button" className="button button-secondary" onClick={() => setCashReceived(total.toFixed(2))}>Pago exacto</button>
                    </div>
                    <dl className="checkout-inline-total">
                      <div><dt>Cambio</dt><dd>{formatMoney(summary.change)}</dd></div>
                    </dl>
                    <div className="credit-kind-row" aria-label="Otras formas de cobro">
                      <button type="button" className="button button-secondary" onClick={() => selectCreditKind('fiado')}>Fiado total</button>
                      <button type="button" className="button button-secondary" onClick={() => selectCreditKind('parcial')}>Pago parcial</button>
                    </div>
                  </>
                ) : (
                  <section className="credit-panel">
                    <div className="pos-section-heading">
                      <p className="muted">
                        {creditKind === 'fiado'
                          ? 'Todo el ticket quedará como deuda pendiente.'
                          : 'Registra solo lo cobrado ahora; el resto quedará pendiente.'}
                      </p>
                      <Button type="button" variant="ghost" onClick={() => selectCreditKind('none')}>Cobro normal</Button>
                    </div>
                    {creditKind === 'parcial' ? (
                      <div className="pos-mode-tabs" role="tablist" aria-label="Cómo registrar lo pagado">
                        <button type="button" className={paidInputMode === 'products' ? 'is-active' : ''} onClick={() => setPaidInputMode('products')}>Productos pagados</button>
                        <button type="button" className={paidInputMode === 'amount' ? 'is-active' : ''} onClick={() => { setPaidInputMode('amount'); setCashReceived(''); }}>Importe pagado</button>
                      </div>
                    ) : null}
                    {creditKind === 'parcial' && paidInputMode === 'products' ? (
                      <dl className="checkout-inline-total">
                        <div><dt>Importe pagado</dt><dd>{formatMoney(selectedPaidTotal)}</dd></div>
                      </dl>
                    ) : null}
                    {creditKind === 'parcial' && paidInputMode === 'amount' ? (
                      <Field label="Importe pagado" htmlFor="partial-paid">
                        <input id="partial-paid" className="money-input" type="number" min="0" step="0.01" inputMode="decimal" value={cashReceived} onChange={(event) => setCashReceived(event.target.value)} onWheel={(event) => event.currentTarget.blur()} />
                      </Field>
                    ) : null}
                    <dl className="checkout-inline-total">
                      <div><dt>Saldo pendiente</dt><dd>{formatMoney(summary.balance)}</dd></div>
                    </dl>
                    <Field label="Cliente (se registra automáticamente)" htmlFor="sale-customer">
                      <input id="sale-customer" list="pos-customers" value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder="Cliente general" />
                      <datalist id="pos-customers">
                        {customers.map((customer) => <option key={customer.id} value={customer.name} />)}
                      </datalist>
                    </Field>
                    <Field label="Descripción" htmlFor="sale-notes">
                      <textarea id="sale-notes" rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Detalle del fiado o pago parcial" />
                    </Field>
                  </section>
                )}
              </section>
            </div>
            <div className="checkout-footer">
              <Button variant="secondary" onClick={() => setCheckoutOpen(false)}>Volver al ticket</Button>
              {pendingSale ? <Button variant="secondary" disabled={submitting} onClick={() => void submitSale(true)}>Comprobar venta</Button> : null}
              <Button loading={submitting} disabled={cart.length === 0 || !activeSession} onClick={() => void submitSale(false)}>
                {creditKind === 'fiado' ? 'Registrar fiado' : creditKind === 'parcial' ? 'Registrar pago parcial' : 'Confirmar cobro'}
              </Button>
            </div>
          </section>
        </div>
      ) : null}

      {lastSale && confirmationOpen ? (
        <div className="modal-backdrop checkout-backdrop" role="dialog" aria-modal="true" aria-label="Venta registrada">
          <section className="modal-card pos-checkout-modal sale-confirmation">
            <div className="pos-section-heading">
              <div>
                <p className="eyebrow">Venta registrada</p>
                <h2>Ticket #{lastSale.sale_number}</h2>
              </div>
            </div>
            <dl className="checkout-total">
              <div><dt>Total</dt><dd>{formatMoney(lastSale.total_amount)}</dd></div>
              <div><dt>Efectivo recibido</dt><dd>{formatMoney(lastSale.received_amount)}</dd></div>
              <div><dt>Cambio</dt><dd>{formatMoney(lastSale.change_amount)}</dd></div>
              {lastSale.balance_due > 0 ? <div><dt>Saldo pendiente</dt><dd>{formatMoney(lastSale.balance_due)}</dd></div> : null}
            </dl>
            <div className="sale-confirmation-actions">
              <Button onClick={() => { setConfirmationOpen(false); window.requestAnimationFrame(() => searchInputRef.current?.focus()); }}>Siguiente venta</Button>
              <Button variant="secondary" onClick={printLastSale}>Imprimir ticket</Button>
            </div>
          </section>
        </div>
      ) : null}

      {lastSale ? <div className="print-area"><SaleTicket sale={lastSale} /></div> : null}
    </StoreShell>
  );
}
