import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Alert, Button, Field, Loading } from '../../components/ui';
import { canManageInventory, formatMoney, newIdempotencyKey, presentationCost } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchAllPosTiles, fetchRechargeCompanies, savePosTile, saveRechargeCompany, updateProductVisual } from '../../services/commercialService';
import {
  fetchCategories,
  fetchProductDetail,
  fetchUnits,
  readableError,
  saveCategory,
  saveProduct,
  type ProductDetail,
} from '../../services/inventoryService';
import type { EntityStatus, InventoryItemType, InventoryUnit, PosTileShape, PresentationInput, ProductCategory, ProductPosTile } from '../../types';
import type { RechargeCompany } from '../../types/commercial';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { PosProductIcon } from './PosProductIcon';
import { StoreShell } from './StoreShell';

type ProductKind = 'normal' | 'grain' | 'service';
type ServiceMode = 'general' | 'recharge';

interface RechargeDenominationForm {
  id?: string;
  amount: string;
  enabled: boolean;
}

interface RechargePackageForm {
  id?: string;
  name: string;
  price: string;
  ebalance: string;
  description: string;
  validity: string;
  enabled: boolean;
}

interface PresentationForm {
  id?: string;
  name: string;
  contains: string;
  price: string;
  barcode: string;
  enabled: boolean;
  primary: boolean;
  closedPackage?: boolean;
}

interface TileForm {
  id?: string;
  presentationId: string | null;
  shortName: string;
  group: string;
  order: string;
  icon: string;
  color: string;
  shape: PosTileShape;
}

const ICONS = ['box', 'bottle', 'food', 'service', 'tag', 'scale'];
const COLORS = ['teal', 'blue', 'green', 'orange', 'purple', 'red', 'gray'];
const SHAPES: PosTileShape[] = ['rounded', 'square', 'circle', 'pill'];

const emptyTile = (): TileForm => ({
  presentationId: null,
  shortName: '',
  group: '1',
  order: '0',
  icon: 'box',
  color: 'teal',
  shape: 'rounded',
});

const grainPresentations = (sackWeight = '100'): PresentationForm[] => [
  { name: 'Media libra', contains: '0.5', price: '', barcode: '', enabled: true, primary: false },
  { name: 'Libra', contains: '1', price: '', barcode: '', enabled: true, primary: true },
  { name: 'Media arroba', contains: '12.5', price: '', barcode: '', enabled: true, primary: false },
  { name: 'Arroba', contains: '25', price: '', barcode: '', enabled: true, primary: false },
  { name: 'Medio quintal', contains: '50', price: '', barcode: '', enabled: true, primary: false },
  { name: 'Quintal', contains: '100', price: '', barcode: '', enabled: true, primary: false },
  { name: 'Saco completo', contains: sackWeight, price: '', barcode: '', enabled: true, primary: false, closedPackage: true },
];

const extraPresentation = (contains = ''): PresentationForm => ({
  name: '',
  contains,
  price: '',
  barcode: '',
  enabled: true,
  primary: false,
});

function tileFromRow(tile: ProductPosTile | undefined): TileForm {
  return tile ? {
    id: tile.id,
    presentationId: tile.presentation_id,
    shortName: tile.display_name ?? '',
    group: String(tile.page_number),
    order: String(tile.sort_order),
    icon: tile.icon_key ?? tile.product?.pos_icon_key ?? 'box',
    color: tile.color_key ?? tile.product?.pos_color_key ?? 'teal',
    shape: tile.shape ?? tile.product?.pos_shape ?? 'rounded',
  } : emptyTile();
}

function preferredUnit(units: InventoryUnit[], code: string, fractional: boolean) {
  return units.find((unit) => unit.code === code)
    ?? units.find((unit) => unit.allows_fractional === fractional)
    ?? units[0];
}

export function ProductFormPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const { id } = useParams();
  const navigate = useNavigate();
  const editing = Boolean(id);
  const canManage = canManageInventory(role);

  const [kind, setKind] = useState<ProductKind>('normal');
  const [serviceMode, setServiceMode] = useState<ServiceMode>('general');
  const [rechargeCompanyId, setRechargeCompanyId] = useState<string | undefined>();
  const [rechargeCompanies, setRechargeCompanies] = useState<RechargeCompany[]>([]);
  const [fundProviderId, setFundProviderId] = useState('');
  const [rechargeDenominations, setRechargeDenominations] = useState<RechargeDenominationForm[]>([]);
  const [rechargePackages, setRechargePackages] = useState<RechargePackageForm[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveOperation, setSaveOperation] = useState({ key: newIdempotencyKey(), fingerprint: '' });
  const [error, setError] = useState<string | null>(null);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [units, setUnits] = useState<InventoryUnit[]>([]);
  const [categoryFormOpen, setCategoryFormOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [brand, setBrand] = useState('');
  const [description, setDescription] = useState('');
  const [aliases, setAliases] = useState('');
  const [status, setStatus] = useState<EntityStatus>('active');
  const [unitId, setUnitId] = useState('');
  const [unitPresentationName, setUnitPresentationName] = useState('Unidad');
  const [unitPresentationId, setUnitPresentationId] = useState<string | undefined>();
  const [purchasePrice, setPurchasePrice] = useState('');
  const [salePrice, setSalePrice] = useState('');
  const [stock, setStock] = useState('');
  const [barcode, setBarcode] = useState('');
  const [presentations, setPresentations] = useState<PresentationForm[]>([]);
  const [sackWeight, setSackWeight] = useState('100');
  const [sackCost, setSackCost] = useState('');
  const [sackCount, setSackCount] = useState('');
  const [loosePounds, setLoosePounds] = useState('');
  const [minStock, setMinStock] = useState('0');
  const [costJustification, setCostJustification] = useState('');
  const [tile, setTile] = useState<TileForm>(emptyTile);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    let active = true;
    void Promise.all([
      fetchCategories(workspace.id),
      fetchUnits(workspace.id),
      id ? fetchProductDetail(workspace.id, id, canManage) : Promise.resolve(null),
      id ? fetchAllPosTiles(workspace.id) : Promise.resolve([]),
      fetchRechargeCompanies(workspace.id).catch(() => []),
    ]).then(([categoryRows, unitRows, detail, tileRows, rechargeRows]) => {
      if (!active) return;
      setRechargeCompanies(rechargeRows);
      setCategories(categoryRows);
      setUnits(unitRows);
      setCategoryId((current) => current || categoryRows[0]?.id || '');
      const normalUnit = preferredUnit(unitRows, 'unidad', false);
      const grainUnit = preferredUnit(unitRows, 'lb', true);
      setUnitId(normalUnit?.id ?? unitRows[0]?.id ?? '');

      if (detail) {
        const nextKind: ProductKind = detail.item_type === 'digital_service'
          ? 'service'
          : detail.item_type === 'physical_divisible' ? 'grain' : 'normal';
        const primary = detail.presentations.find((item) => item.is_primary) ?? detail.presentations[0];
        const productTile = tileRows.find((item) => item.product_id === detail.id);
        setProduct(detail);
        setKind(nextKind);
        setName(detail.name);
        setSku(detail.sku);
        setCategoryId(detail.category_id);
        setBrand(detail.brand ?? '');
        setDescription(detail.description ?? '');
        setAliases(detail.aliases.join(', '));
        setStatus(detail.status);
        setMinStock(String(detail.min_stock));
        setTile(tileFromRow(productTile));

        if (nextKind === 'service') {
          const rechargeCompany = rechargeRows.find((company) => company.product_id === detail.id);
          setRechargeCompanyId(rechargeCompany?.id);
          setFundProviderId(rechargeCompany?.fund_provider_id ?? '');
          setServiceMode(rechargeCompany ? 'recharge' : 'general');
          setRechargeDenominations((rechargeCompany?.denominations ?? []).map((option) => ({
            id: option.id,
            amount: String(option.amount_delivered),
            enabled: option.status === 'active',
          })));
          setRechargePackages((rechargeCompany?.packages ?? []).map((option) => ({
            id: option.id,
            name: option.name,
            price: String(option.sale_price),
            ebalance: String(option.ebalance_amount ?? 0),
            description: option.description ?? '',
            validity: option.validity ?? '',
            enabled: option.status === 'active',
          })));
          setUnitPresentationId(primary?.id);
          setUnitPresentationName(primary?.name ?? 'Servicio');
          setSalePrice(primary?.sale_price == null ? '' : String(primary.sale_price));
          setBarcode(detail.barcodes.filter((item) => item.presentation_id === primary?.id).map((item) => item.code).join(', '));
        } else if (nextKind === 'grain') {
          setUnitId(detail.base_unit_id ?? grainUnit?.id ?? '');
          const sack = detail.presentations.find((item) => item.name.toLowerCase().includes('saco'))
            ?? [...detail.presentations].sort((a, b) => b.conversion_factor - a.conversion_factor)[0];
          setSackWeight(String(sack?.conversion_factor ?? 100));
          const grainCost = detail.valuation?.reference_cost ?? detail.valuation?.last_purchase_cost ?? detail.valuation?.average_cost;
          setSackCost(grainCost != null && sack ? String(grainCost * sack.conversion_factor) : '');
          setPresentations(detail.presentations.map((presentation) => ({
            id: presentation.id,
            name: presentation.name,
            contains: String(presentation.conversion_factor),
            price: presentation.sale_price == null ? '' : String(presentation.sale_price),
            barcode: detail.barcodes.filter((item) => item.presentation_id === presentation.id).map((item) => item.code).join(', '),
            enabled: presentation.status === 'active' && presentation.is_for_sale,
            primary: presentation.is_primary,
            closedPackage: presentation.is_closed_package,
          })));
        } else {
          setUnitId(detail.base_unit_id ?? normalUnit?.id ?? '');
          const unitPresentation = detail.presentations.find((item) => item.conversion_factor === 1 && item.is_primary)
            ?? detail.presentations.find((item) => item.conversion_factor === 1)
            ?? primary;
          setUnitPresentationId(unitPresentation?.id);
          setUnitPresentationName(unitPresentation?.name ?? 'Unidad');
          const productCost = detail.valuation?.reference_cost ?? detail.valuation?.last_purchase_cost ?? detail.valuation?.average_cost;
          setPurchasePrice(productCost == null ? '' : String(productCost));
          setSalePrice(unitPresentation?.sale_price == null ? '' : String(unitPresentation.sale_price));
          setBarcode(detail.barcodes.filter((item) => item.presentation_id === unitPresentation?.id).map((item) => item.code).join(', '));
          setPresentations(detail.presentations.filter((item) => item.id !== unitPresentation?.id).map((presentation) => ({
            id: presentation.id,
            name: presentation.name,
            contains: String(presentation.conversion_factor),
            price: presentation.sale_price == null ? '' : String(presentation.sale_price),
            barcode: detail.barcodes.filter((item) => item.presentation_id === presentation.id).map((item) => item.code).join(', '),
            enabled: presentation.status === 'active' && presentation.is_for_sale,
            primary: presentation.is_primary,
          })));
        }
      } else {
        setPresentations([]);
      }
    }).catch((err: unknown) => {
      if (active) setError(readableError(err));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace.id, id, canManage]);

  const hasHistory = Boolean(product && (product.movements.length > 0 || product.stock > 0));
  const grainTotal = Number(sackCount || 0) * Number(sackWeight || 0) + Number(loosePounds || 0);
  const grainUnitCost = Number(sackWeight || 0) > 0 && sackCost.trim() !== '' ? Number(sackCost) / Number(sackWeight) : null;
  const itemType: InventoryItemType = kind === 'service' ? 'digital_service' : kind === 'grain' ? 'physical_divisible' : 'physical_discrete';
  const firstEnabledPresentation = presentations.find((presentation) => presentation.enabled);
  const selectedCategory = categories.find((category) => category.id === categoryId);
  const defaultTilePage = Math.max(1, categories.findIndex((category) => category.id === categoryId) + 1);

  const priceWarnings = useMemo(() => {
    const cost = kind === 'grain' ? grainUnitCost : purchasePrice.trim() === '' ? Number(purchasePrice) : null;
    if (cost === null) return [];
    return presentations.filter((presentation) => presentation.enabled && presentation.price.trim() !== '')
      .map((presentation) => {
        const salePriceNumber = Number(presentation.price);
        const equivalent = presentationCost({
          id: presentation.id ?? '',
          workspace_id: workspace.id,
          product_id: product?.id ?? '',
          name: presentation.name,
          conversion_factor: Number(presentation.contains || 1),
          sale_price: salePriceNumber,
          is_for_sale: true,
          is_for_purchase: true,
          is_primary: presentation.primary,
          is_closed_package: false,
          status: 'active',
          created_at: '',
          updated_at: '',
        }, cost);
        return equivalent !== null && salePriceNumber < equivalent ? presentation.name : null;
      }).filter(Boolean) as string[];
  }, [grainUnitCost, kind, presentations, product?.id, purchasePrice, workspace.id]);

  if (!canManage) {
    return <StoreShell><Alert tone="error">Tu rol permite consultar el catálogo, pero no crear ni modificar productos.</Alert></StoreShell>;
  }

  const chooseKind = (nextKind: ProductKind) => {
    if (hasHistory && nextKind !== kind) return;
    setKind(nextKind);
    if (nextKind === 'normal') {
      setUnitId(preferredUnit(units, 'unidad', false)?.id ?? unitId);
      setUnitPresentationName('Unidad');
      setPresentations([]);
    } else if (nextKind === 'grain') {
      setUnitId(preferredUnit(units, 'lb', true)?.id ?? unitId);
      setPresentations(grainPresentations(sackWeight));
    } else {
      setUnitPresentationName('Servicio');
      setServiceMode('recharge');
    }
  };

  const updatePresentation = (index: number, patch: Partial<PresentationForm>) => {
    setPresentations((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  };

  const updateSackWeight = (value: string) => {
    setSackWeight(value);
    setPresentations((current) => current.map((item) => item.name === 'Saco completo' ? { ...item, contains: value } : item));
  };

  const createCategory = async () => {
    const categoryName = newCategoryName.trim();
    if (!categoryName) return;
    if (categories.some((category) => category.name.trim().toLowerCase() === categoryName.toLowerCase())) {
      setError('Ya existe una categoría con ese nombre.');
      return;
    }
    setCreatingCategory(true);
    setError(null);
    try {
      const category = await saveCategory({ workspace_id: workspace.id, name: categoryName, status: 'active' });
      setCategories((current) => [...current, category].sort((a, b) => a.name.localeCompare(b.name, 'es')));
      setCategoryId(category.id);
      setNewCategoryName('');
      setCategoryFormOpen(false);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setCreatingCategory(false);
    }
  };

  const buildPresentations = (): PresentationInput[] => {
    if (kind === 'service') {
      return [{
        id: unitPresentationId,
        name: unitPresentationName || 'Servicio',
        conversion_factor: 1,
        sale_price: Number(salePrice),
        is_for_sale: true,
        is_for_purchase: false,
        is_primary: true,
        status: 'active',
        barcodes: barcode.split(',').map((code) => code.trim()).filter(Boolean),
      }];
    }

    if (kind === 'grain') {
      const savedPresentations = presentations.filter((presentation) => presentation.enabled || presentation.id);
      const fallbackPrimaryIndex = savedPresentations.findIndex((presentation) => presentation.enabled);
      const hasPrimary = savedPresentations.some((presentation) => presentation.primary && presentation.enabled);
      return savedPresentations.map((presentation, index) => ({
        id: presentation.id,
        name: presentation.name.trim(),
        conversion_factor: Number(presentation.contains),
        sale_price: presentation.price.trim() === '' ? null : Number(presentation.price),
        is_for_sale: presentation.enabled,
        is_for_purchase: presentation.enabled,
        is_primary: hasPrimary ? presentation.primary && presentation.enabled : index === fallbackPrimaryIndex,
        is_closed_package: presentation.closedPackage === true,
        status: (presentation.enabled ? 'active' : 'inactive') as EntityStatus,
        barcodes: presentation.barcode.split(',').map((code) => code.trim()).filter(Boolean),
      }));
    }

    const base: PresentationInput = {
      id: unitPresentationId,
      name: unitPresentationName.trim() || 'Unidad',
      conversion_factor: 1,
      sale_price: Number(salePrice),
      is_for_sale: true,
      is_for_purchase: true,
      is_primary: true,
      status: 'active',
      barcodes: barcode.split(',').map((code) => code.trim()).filter(Boolean),
    };
    return [base, ...presentations.filter((presentation) => presentation.enabled || presentation.id).map((presentation) => ({
      id: presentation.id,
      name: presentation.name.trim(),
      conversion_factor: Number(presentation.contains),
      sale_price: presentation.price.trim() === '' ? null : Number(presentation.price),
      is_for_sale: presentation.enabled,
      is_for_purchase: presentation.enabled,
      is_primary: false,
      status: (presentation.enabled ? 'active' : 'inactive') as EntityStatus,
      barcodes: presentation.barcode.split(',').map((code) => code.trim()).filter(Boolean),
    }))];
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!categoryId) {
      setError('Selecciona una categoría.');
      return;
    }
    if (kind === 'service' && serviceMode === 'recharge') {
      if (rechargeDenominations.length + rechargePackages.length === 0) {
        setError('Agrega al menos una opción de saldo o un paquete.');
        return;
      }
      if (rechargeDenominations.some((option) => !option.amount.trim() || !Number.isFinite(Number(option.amount)) || Number(option.amount) <= 0)) {
        setError('Completa el monto entregado en todas las opciones de saldo.');
        return;
      }
      if (rechargePackages.some((option) => !option.name.trim() || !option.price.trim() || !Number.isFinite(Number(option.price)) || Number(option.price) < 0 || (option.ebalance.trim() !== '' && (!Number.isFinite(Number(option.ebalance)) || Number(option.ebalance) < 0)))) {
        setError('Completa el nombre y el precio de venta en todos los paquetes.');
        return;
      }

      const rechargePayload = {
        id: rechargeCompanyId,
        product_id: product?.id ?? id,
        workspace_id: workspace.id,
        category_id: categoryId,
        sku: sku.trim() || undefined,
        name: name.trim(),
        description: description.trim() || undefined,
        brand: brand.trim() || undefined,
        aliases: aliases.split(',').map((alias) => alias.trim()).filter(Boolean),
        status,
        fund_provider_id: fundProviderId || null,
        pos_icon_key: tile.icon,
        pos_color_key: tile.color,
        pos_shape: tile.shape,
        denominations: rechargeDenominations.map((option, index) => ({
          id: option.id,
          amount_delivered: Number(option.amount),
          sale_price: Number(option.amount),
          status: (option.enabled ? 'active' : 'inactive') as EntityStatus,
          sort_order: index,
        })),
        packages: rechargePackages.map((option, index) => ({
          id: option.id,
          name: option.name.trim(),
          sale_price: Number(option.price),
          ebalance_amount: option.ebalance.trim() === '' ? 0 : Number(option.ebalance),
          description: option.description.trim() || null,
          validity: option.validity.trim() || null,
          status: (option.enabled ? 'active' : 'inactive') as EntityStatus,
          sort_order: index,
        })),
        change_reason: editing ? 'Actualización de recargas' : 'Configuración inicial de recargas',
        idempotency_key: '',
      };
      const fingerprint = JSON.stringify({ ...rechargePayload, idempotency_key: undefined });
      let operationKey = saveOperation.key;
      if (saveOperation.fingerprint !== fingerprint) {
        operationKey = newIdempotencyKey();
        setSaveOperation({ key: operationKey, fingerprint });
      }
      rechargePayload.idempotency_key = operationKey;

      setSaving(true);
      try {
        await saveRechargeCompany(rechargePayload);
        navigate('/app/tienda/catalogo', {
          state: { notice: editing ? 'Compañía de recargas actualizada correctamente.' : 'Compañía de recargas registrada correctamente.' },
        });
      } catch (err) {
        setError(readableError(err));
        setSaving(false);
      }
      return;
    }
    if (kind !== 'service' && !unitId) {
      setError('No se encontró una unidad de inventario. Revisa Categorías → configuración avanzada.');
      return;
    }
    if (kind === 'normal' && salePrice.trim() === '') {
      setError('Introduce el precio de venta por unidad.');
      return;
    }
    if (kind === 'service' && salePrice.trim() === '') {
      setError('Introduce el precio del servicio.');
      return;
    }
    if ((kind === 'normal' || kind === 'service') && !Number.isFinite(Number(salePrice))) {
      setError('El precio de venta debe ser un número válido.');
      return;
    }
    if (kind === 'normal' && purchasePrice.trim() !== '' && !Number.isFinite(Number(purchasePrice))) {
      setError('El precio de compra debe ser un número válido.');
      return;
    }
    if (kind === 'normal' && stock.trim() !== '' && (!Number.isFinite(Number(stock)) || Number(stock) < 0)) {
      setError('Las existencias iniciales deben ser un número válido mayor o igual que cero.');
      return;
    }
    if (kind === 'grain') {
      if (!Number.isFinite(Number(sackWeight)) || Number(sackWeight || 0) <= 0) {
        setError('Introduce el peso del saco en libras.');
        return;
      }
      if ([sackCost, sackCount, loosePounds].some((value) => value.trim() !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0))) {
        setError('Revisa que precio y cantidades del grano sean números válidos.');
        return;
      }
      if (!firstEnabledPresentation) {
        setError('Activa al menos una presentación para vender el grano.');
        return;
      }
      if (presentations.some((presentation) => presentation.enabled && (!presentation.name.trim() || !Number.isFinite(Number(presentation.contains)) || Number(presentation.contains) <= 0 || presentation.price.trim() === '' || !Number.isFinite(Number(presentation.price))))) {
        setError('Completa nombre, cantidad y precio en las presentaciones activas. Puedes desactivar las que no uses.');
        return;
      }
    }
    if (kind === 'normal' && presentations.some((presentation) => presentation.enabled && (!presentation.name.trim() || !Number.isFinite(Number(presentation.contains)) || Number(presentation.contains) <= 0 || presentation.price.trim() === '' || !Number.isFinite(Number(presentation.price))))) {
      setError('Completa las presentaciones adicionales o desactívalas.');
      return;
    }

    const initialStock = kind === 'grain' ? grainTotal : kind === 'normal' ? Number(stock || 0) : 0;
    const initialCost = kind === 'grain'
      ? grainUnitCost
      : kind === 'normal' && purchasePrice.trim() !== '' ? Number(purchasePrice) : null;
    if (!editing && initialStock > 0 && initialCost === null) {
      setError('Para registrar existencias iniciales necesitas el precio de compra.');
      return;
    }
    if (initialCost === 0 && !costJustification.trim()) {
      setError('Si el precio de compra fue cero, escribe una justificación.');
      return;
    }

    const cleanPresentations = buildPresentations();
    if (cleanPresentations.some((presentation) => presentation.is_for_sale && presentation.sale_price === null)) {
      setError('Las presentaciones activas necesitan un precio de venta.');
      return;
    }

    const productPayload = {
      id,
      workspace_id: workspace.id,
      category_id: categoryId,
      sku: sku.trim() || undefined,
      name: name.trim(),
      description: description.trim() || undefined,
      brand: brand.trim() || undefined,
      aliases: aliases.split(',').map((alias) => alias.trim()).filter(Boolean),
      item_type: itemType,
      base_unit_id: kind === 'service' ? null : unitId,
      allows_fractional: kind === 'grain',
      min_stock: kind === 'service' ? 0 : Number(minStock || 0),
      status,
      presentations: cleanPresentations,
      initial_stock: editing ? 0 : initialStock,
      initial_open_stock: editing || kind !== 'grain' ? undefined : Number(loosePounds || 0),
      initial_cost: editing ? null : initialCost,
      cost_justification: costJustification.trim() || undefined,
      initial_reason: 'Registro inicial',
      change_reason: editing ? 'Actualización de catálogo' : 'Registro inicial',
      idempotency_key: '',
    };
    const fingerprint = JSON.stringify({ ...productPayload, idempotency_key: undefined });
    let operationKey = saveOperation.key;
    if (saveOperation.fingerprint !== fingerprint) {
      operationKey = newIdempotencyKey();
      setSaveOperation({ key: operationKey, fingerprint });
    }
    productPayload.idempotency_key = operationKey;

    setSaving(true);
    let productId: string;
    try {
      productId = await saveProduct(productPayload);
    } catch (err) {
      console.error('Error al guardar el producto en Supabase', err);
      setError(readableError(err));
      setSaving(false);
      return;
    }

    let tileWarning: string | null = null;
    {
      try {
        await savePosTile({
          id: tile.id,
          workspace_id: workspace.id,
          product_id: productId,
          presentation_id: tile.presentationId,
          display_name: tile.shortName.trim() ? tile.shortName.trim() : undefined,
          icon_key: tile.icon,
          color_key: tile.color,
          shape: tile.shape,
          page_number: tile.id ? Math.max(1, Number(tile.group || 1)) : defaultTilePage,
          sort_order: Number(tile.order || 0),
          status: 'active',
        });
      } catch (err) {
        console.error('El producto se guardó, pero la tarjeta POS falló', err);
        tileWarning = `Producto guardado correctamente, pero la tarjeta rápida no pudo configurarse: ${readableError(err)}`;
      }
      try {
        await updateProductVisual({
          workspace_id: workspace.id,
          product_id: productId,
          pos_icon_key: tile.icon,
          pos_color_key: tile.color,
          pos_shape: tile.shape,
        });
      } catch (err) {
        console.error('El producto se guardó, pero su apariencia POS falló', err);
        tileWarning = tileWarning ?? `Producto guardado correctamente, pero su apariencia general no pudo actualizarse: ${readableError(err)}`;
      }
    }

    navigate('/app/tienda/catalogo', {
      state: {
        notice: tileWarning ?? (editing ? 'Producto actualizado correctamente.' : 'Producto guardado correctamente.'),
      },
    });
  };

  return (
    <StoreShell>
      <div className="store-page" data-scanner-dirty="true">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Catálogo</p>
            <h2>{editing ? 'Editar producto' : 'Registrar producto'}</h2>
            <p className="muted">Completa una sola ficha. La configuración técnica se genera automáticamente.</p>
          </div>
        </header>
        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para guardar productos.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {loading ? <Loading label="Cargando producto…" /> : null}
        {priceWarnings.length ? <Alert tone="info">Revisa los precios de {priceWarnings.join(', ')}: son menores que el precio de compra equivalente.</Alert> : null}

        {!loading ? (
          <form className="product-form" onSubmit={submit}>
            <section className="card form-section-flat">
              <h3>¿Qué vas a registrar?</h3>
              <div className="product-kind-grid" role="radiogroup" aria-label="Tipo de registro">
                {([
                  ['normal', 'Producto normal', 'Se vende por unidad, paquete o caja.'],
                  ['grain', 'Grano o producto a granel', 'Se controla en libras y se vende por cantidades.'],
                  ['service', 'Servicio digital', 'No usa existencias físicas.'],
                ] as Array<[ProductKind, string, string]>).map(([value, label, help]) => (
                  <button key={value} type="button" className={`product-kind-card ${kind === value ? 'is-active' : ''}`} disabled={hasHistory && kind !== value} onClick={() => chooseKind(value)}>
                    <strong>{label}</strong>
                    <span>{help}</span>
                  </button>
                ))}
              </div>
              {hasHistory ? <p className="muted">El tipo no puede cambiarse porque el producto ya tiene existencias o historial.</p> : null}
            </section>

            <section className="card form-section-flat">
              <h3>Datos principales</h3>
              <div className="form-grid">
                <Field label={kind === 'service' ? (serviceMode === 'recharge' ? 'Nombre de la compañía' : 'Nombre del servicio') : 'Nombre del producto'} htmlFor="product-name"><input id="product-name" value={name} onChange={(event) => setName(event.target.value)} required /></Field>
                <div className="category-picker">
                  <Field label="Categoría" htmlFor="product-category"><select id="product-category" value={categoryId} onChange={(event) => setCategoryId(event.target.value)} required>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></Field>
                  <Button type="button" variant="secondary" onClick={() => setCategoryFormOpen((value) => !value)}>Nueva categoría</Button>
                  {categoryFormOpen ? (
                    <div className="inline-category-form">
                      <input aria-label="Nombre de la nueva categoría" value={newCategoryName} onChange={(event) => setNewCategoryName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void createCategory(); } }} placeholder="Nombre de la categoría" />
                      <Button type="button" loading={creatingCategory} onClick={() => void createCategory()}>Guardar categoría</Button>
                    </div>
                  ) : null}
                </div>
                {kind === 'normal' ? (
                  <>
                    <Field label="Precio de compra por unidad" htmlFor="purchase-price"><input id="purchase-price" type="number" min="0" step="0.000001" value={purchasePrice} onChange={(event) => setPurchasePrice(event.target.value)} /></Field>
                    <Field label="Precio de venta por unidad" htmlFor="sale-price"><input id="sale-price" type="number" min="0" step="0.01" value={salePrice} onChange={(event) => setSalePrice(event.target.value)} required /></Field>
                    {!editing ? <Field label="Existencias iniciales" htmlFor="initial-stock"><input id="initial-stock" type="number" min="0" step="1" value={stock} onChange={(event) => setStock(event.target.value)} /></Field> : null}
                    <Field label="Código de barras" htmlFor="product-barcode"><input id="product-barcode" value={barcode} onChange={(event) => setBarcode(event.target.value)} /></Field>
                  </>
                ) : null}
                {kind === 'service' ? (
                  <>
                    <Field label="Tipo de servicio digital" htmlFor="service-mode">
                      <select id="service-mode" value={serviceMode} disabled={Boolean(rechargeCompanyId)} onChange={(event) => setServiceMode(event.target.value as ServiceMode)}>
                        <option value="recharge">Compañía de recargas telefónicas</option>
                        <option value="general">Servicio digital simple</option>
                      </select>
                    </Field>
                    {serviceMode === 'general' ? (
                      <>
                        <Field label="Precio del servicio" htmlFor="service-price"><input id="service-price" type="number" min="0" step="0.01" value={salePrice} onChange={(event) => setSalePrice(event.target.value)} required /></Field>
                        <Field label="Código opcional" htmlFor="service-barcode"><input id="service-barcode" value={barcode} onChange={(event) => setBarcode(event.target.value)} /></Field>
                      </>
                    ) : null}
                  </>
                ) : null}
              </div>
            </section>

            {kind === 'service' && serviceMode === 'recharge' ? (
              <>
                <section className="card form-section-flat">
                  <h3>Fondo electrónico</h3>
                  <Field label="Fondo del que consume esta compañía" htmlFor="fund-provider">
                    <select id="fund-provider" value={fundProviderId} onChange={(event) => setFundProviderId(event.target.value)}>
                      <option value="">Fondo propio</option>
                      {rechargeCompanies.filter((company) => company.id !== rechargeCompanyId && !company.fund_provider_id).map((company) => (
                        <option key={company.id} value={company.id}>Fondo de {company.name}</option>
                      ))}
                    </select>
                  </Field>
                  <p className="muted">Al compartir fondo, las recargas de esta compañía descuentan del saldo de la otra sin duplicarlo.</p>
                </section>

                <section className="card form-section-flat">
                  <div className="pos-section-heading">
                    <div><h3>Recargas de saldo</h3><p className="muted">Montos de saldo que la compañía permite enviar; el cliente paga el mismo monto que recibe.</p></div>
                    <Button type="button" variant="secondary" onClick={() => setRechargeDenominations((current) => [...current, { amount: '', enabled: true }])}>Añadir opción</Button>
                  </div>
                  {rechargeDenominations.length ? (
                    <div className="presentation-table"><table><thead><tr><th>Activa</th><th>Saldo entregado</th><th /></tr></thead><tbody>
                      {rechargeDenominations.map((option, index) => (
                        <tr key={option.id ?? index}>
                          <td><input aria-label="Opción de saldo activa" type="checkbox" checked={option.enabled} onChange={(event) => setRechargeDenominations((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, enabled: event.target.checked } : item))} /></td>
                          <td><input type="number" min="0.01" step="0.01" value={option.amount} onChange={(event) => setRechargeDenominations((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, amount: event.target.value } : item))} /></td>
                          <td>{!option.id ? <button type="button" className="button button-ghost button-small" onClick={() => setRechargeDenominations((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Quitar</button> : <span className="muted">{option.enabled ? 'Editable' : 'Inactiva'}</span>}</td>
                        </tr>
                      ))}
                    </tbody></table></div>
                  ) : <p className="muted">Agrega los montos de saldo que el establecimiento puede enviar.</p>}
                </section>

                <section className="card form-section-flat">
                  <div className="pos-section-heading">
                    <div><h3>Paquetes disponibles</h3><p className="muted">Configura nombre, precio, descripción y vigencia de cada paquete.</p></div>
                    <Button type="button" variant="secondary" onClick={() => setRechargePackages((current) => [...current, { name: '', price: '', ebalance: '', description: '', validity: '', enabled: true }])}>Añadir paquete</Button>
                  </div>
                  {rechargePackages.length ? (
                    <div className="presentation-table"><table><thead><tr><th>Activo</th><th>Nombre</th><th>Precio</th><th>Saldo que consume</th><th>Descripción</th><th>Vigencia</th><th /></tr></thead><tbody>
                      {rechargePackages.map((option, index) => (
                        <tr key={option.id ?? index}>
                          <td><input aria-label="Paquete activo" type="checkbox" checked={option.enabled} onChange={(event) => setRechargePackages((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, enabled: event.target.checked } : item))} /></td>
                          <td><input value={option.name} onChange={(event) => setRechargePackages((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.target.value } : item))} placeholder="Datos + minutos" /></td>
                          <td><input type="number" min="0" step="0.01" value={option.price} onChange={(event) => setRechargePackages((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, price: event.target.value } : item))} /></td>
                          <td><input type="number" min="0" step="0.01" value={option.ebalance} onChange={(event) => setRechargePackages((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ebalance: event.target.value } : item))} placeholder="0.00" title="Saldo electrónico que consume este paquete" /></td>
                          <td><input value={option.description} onChange={(event) => setRechargePackages((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, description: event.target.value } : item))} placeholder="Opcional" /></td>
                          <td><input value={option.validity} onChange={(event) => setRechargePackages((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, validity: event.target.value } : item))} placeholder="Ej. 7 días" /></td>
                          <td>{!option.id ? <button type="button" className="button button-ghost button-small" onClick={() => setRechargePackages((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Quitar</button> : <span className="muted">{option.enabled ? 'Editable' : 'Inactivo'}</span>}</td>
                        </tr>
                      ))}
                    </tbody></table></div>
                  ) : <p className="muted">Agrega paquetes si la compañía los ofrece.</p>}
                </section>
              </>
            ) : null}

            {kind === 'normal' ? (
              <section className="card form-section-flat">
                <div className="pos-section-heading"><div><h3>Presentaciones adicionales</h3><p className="muted">Agrega paquetes o cajas solo si el producto se vende así.</p></div><Button type="button" variant="secondary" onClick={() => setPresentations((current) => [...current, extraPresentation()])}>Añadir presentación</Button></div>
                {presentations.length ? (
                  <div className="presentation-table"><table><thead><tr><th>Usar</th><th>Nombre</th><th>Cantidad que contiene</th><th>Precio</th><th>Código</th><th /></tr></thead><tbody>
                    {presentations.map((presentation, index) => (
                      <tr key={presentation.id ?? index}>
                        <td><input aria-label={`Usar ${presentation.name || 'presentación'}`} type="checkbox" checked={presentation.enabled} onChange={(event) => updatePresentation(index, { enabled: event.target.checked })} /></td>
                        <td><input value={presentation.name} onChange={(event) => updatePresentation(index, { name: event.target.value })} placeholder="Paquete" /></td>
                        <td><input type="number" min="0.000001" step="0.000001" value={presentation.contains} onChange={(event) => updatePresentation(index, { contains: event.target.value })} /></td>
                        <td><input type="number" min="0" step="0.01" value={presentation.price} onChange={(event) => updatePresentation(index, { price: event.target.value })} /></td>
                        <td><input value={presentation.barcode} onChange={(event) => updatePresentation(index, { barcode: event.target.value })} /></td>
                        <td>{!presentation.id ? <button type="button" className="button button-ghost button-small" onClick={() => setPresentations((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Quitar</button> : null}</td>
                      </tr>
                    ))}
                  </tbody></table></div>
                ) : <p className="muted">La unidad individual se crea automáticamente.</p>}
              </section>
            ) : null}

            {kind === 'grain' ? (
              <section className="card form-section-flat">
                <h3>Grano y existencias</h3>
                <div className="form-grid">
                  <Field label="Peso del saco en libras" htmlFor="sack-weight"><input id="sack-weight" type="number" min="0.001" step="0.001" value={sackWeight} onChange={(event) => updateSackWeight(event.target.value)} required /></Field>
                  <Field label="Precio de compra por saco" htmlFor="sack-cost"><input id="sack-cost" type="number" min="0" step="0.01" value={sackCost} onChange={(event) => setSackCost(event.target.value)} /></Field>
                  {!editing ? <Field label="Sacos disponibles" htmlFor="sack-count"><input id="sack-count" type="number" min="0" step="0.001" value={sackCount} onChange={(event) => setSackCount(event.target.value)} /></Field> : null}
                  {!editing ? <Field label="Grano suelto adicional (lb)" htmlFor="loose-pounds"><input id="loose-pounds" type="number" min="0" step="0.001" value={loosePounds} onChange={(event) => setLoosePounds(event.target.value)} /></Field> : null}
                  <Field label="Existencias mínimas (lb)" htmlFor="grain-min"><input id="grain-min" type="number" min="0" step="0.001" value={minStock} onChange={(event) => setMinStock(event.target.value)} /></Field>
                </div>
                {!editing ? <p className="muted">Existencias totales a registrar: <strong>{formatQuantityForDisplay(grainTotal)} lb</strong>{grainUnitCost !== null ? ` · precio de compra equivalente por libra: ${formatMoney(grainUnitCost)}` : ''}</p> : null}

                <div className="future-inventory-note">
                  <h4>Sacos completos y grano abierto</h4>
                  <p>Los sacos registrados quedan cerrados y el grano suelto queda disponible a granel. El “Saco completo” se vende cerrado; para vender suelto lo que falte, abre un saco desde Nueva venta o Inventario.</p>
                </div>

                <div className="presentation-table"><table><thead><tr><th>Usar</th><th>Presentación</th><th>Cantidad en libras</th><th>Precio</th><th>Código</th><th>Principal</th></tr></thead><tbody>
                  {presentations.map((presentation, index) => (
                    <tr key={presentation.id ?? index}>
                      <td><input aria-label={`Usar ${presentation.name}`} type="checkbox" checked={presentation.enabled} onChange={(event) => updatePresentation(index, { enabled: event.target.checked })} /></td>
                      <td><input value={presentation.name} onChange={(event) => updatePresentation(index, { name: event.target.value })} /></td>
                      <td><input type="number" min="0.000001" step="0.000001" value={presentation.contains} onChange={(event) => updatePresentation(index, { contains: event.target.value })} disabled={hasHistory && presentation.name === 'Saco completo'} /></td>
                      <td><input type="number" min="0" step="0.01" value={presentation.price} onChange={(event) => updatePresentation(index, { price: event.target.value })} /></td>
                      <td><input value={presentation.barcode} onChange={(event) => updatePresentation(index, { barcode: event.target.value })} /></td>
                      <td><input aria-label={`${presentation.name} principal`} type="radio" name="grain-primary" checked={presentation.primary} onChange={() => setPresentations((current) => current.map((item, itemIndex) => ({ ...item, primary: itemIndex === index })))} /></td>
                    </tr>
                  ))}
                </tbody></table></div>
                <Button type="button" variant="secondary" onClick={() => setPresentations((current) => [...current, extraPresentation()])}>Añadir otra presentación</Button>
              </section>
            ) : null}

            <section className="card form-section-flat">
              <h3>Apariencia en Nueva venta</h3>
              <div className="tile-config-grid">
                <div>
                  {kind === 'service' && serviceMode === 'recharge' ? (
                    <p className="muted">Esta apariencia se usará dentro de la tarjeta fija “Recargas”; no crea tarjetas individuales.</p>
                  ) : <p className="muted">Todos los productos aparecen como tarjeta en Nueva venta.</p>}
                  <div className="form-grid">
                    <Field label="Nombre corto opcional" htmlFor="tile-name"><input id="tile-name" value={tile.shortName} onChange={(event) => setTile((current) => ({ ...current, shortName: event.target.value }))} placeholder={name || 'Producto'} /></Field>
                    <Field label="Color" htmlFor="tile-color"><select id="tile-color" value={tile.color} onChange={(event) => setTile((current) => ({ ...current, color: event.target.value }))}>{COLORS.map((value) => <option key={value} value={value}>{value}</option>)}</select></Field>
                    <Field label="Icono" htmlFor="tile-icon"><select id="tile-icon" value={tile.icon} onChange={(event) => setTile((current) => ({ ...current, icon: event.target.value }))}>{ICONS.map((value) => <option key={value} value={value}>{value}</option>)}</select></Field>
                    <Field label="Forma" htmlFor="tile-shape"><select id="tile-shape" value={tile.shape} onChange={(event) => setTile((current) => ({ ...current, shape: event.target.value as PosTileShape }))}>{SHAPES.map((value) => <option key={value} value={value}>{value}</option>)}</select></Field>
                  </div>
                  <p className="muted">La tarjeta se ubicará automáticamente en el grupo de la categoría “{selectedCategory?.name ?? 'Sin categoría'}”.{tile.id && Number(tile.group || 1) !== defaultTilePage ? ` Esta tarjeta conservará su grupo actual (${tile.group}).` : ''}</p>
                </div>
                <div className="tile-preview"><span className="muted">Vista previa</span><PosProductIcon icon={tile.icon} color={tile.color} shape={tile.shape} /><strong>{tile.shortName || name || 'Producto'}</strong><small>{kind === 'grain' ? 'Abre selector de presentaciones' : 'Agrega la presentación principal'}</small></div>
              </div>
            </section>

            <details className="card form-section">
              <summary>Configuración avanzada</summary>
              <div className="form-grid">
                <Field label="Código interno" htmlFor="product-sku"><input id="product-sku" value={sku} onChange={(event) => setSku(event.target.value)} placeholder="Se genera automáticamente" /></Field>
                <Field label="Marca" htmlFor="product-brand"><input id="product-brand" value={brand} onChange={(event) => setBrand(event.target.value)} /></Field>
                {kind === 'normal' ? <Field label="Nombre de la presentación básica" htmlFor="unit-presentation"><input id="unit-presentation" value={unitPresentationName} onChange={(event) => setUnitPresentationName(event.target.value)} /></Field> : null}
                {kind !== 'service' && kind !== 'grain' ? <Field label="Existencias mínimas" htmlFor="product-min"><input id="product-min" type="number" min="0" step="0.001" value={minStock} onChange={(event) => setMinStock(event.target.value)} /></Field> : null}
                {editing ? <Field label="Estado" htmlFor="product-status"><select id="product-status" value={status} onChange={(event) => setStatus(event.target.value as EntityStatus)}><option value="active">Activo</option><option value="inactive">Archivado</option></select></Field> : null}
                <Field label="Justificación si el precio de compra es cero" htmlFor="cost-justification"><input id="cost-justification" value={costJustification} onChange={(event) => setCostJustification(event.target.value)} /></Field>
              </div>
              <Field label="Alias para búsqueda" htmlFor="product-aliases"><input id="product-aliases" value={aliases} onChange={(event) => setAliases(event.target.value)} placeholder="Separados por comas" /></Field>
              <Field label="Descripción" htmlFor="product-description"><textarea id="product-description" rows={3} value={description} onChange={(event) => setDescription(event.target.value)} /></Field>
            </details>

            <div className="button-row">
              <Button type="submit" loading={saving}>{editing ? 'Guardar cambios' : 'Guardar producto'}</Button>
              <Link className="button button-secondary" to="/app/tienda/catalogo">Cancelar</Link>
            </div>
          </form>
        ) : null}
      </div>
    </StoreShell>
  );
}

function formatQuantityForDisplay(value: number): string {
  return new Intl.NumberFormat('es-SV', { maximumFractionDigits: 3 }).format(value);
}
