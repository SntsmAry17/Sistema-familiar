import { useState } from 'react';
import { Alert, Button } from '../../components/ui';
import { canManageInventory, canViewInventoryCosts, formatQuantity, getPrimaryPresentation } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchCatalog, findProductByBarcode, readableError } from '../../services/inventoryService';
import type { CatalogProduct } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { InventoryMovementModal } from './InventoryMovementModal';
import { StoreShell } from './StoreShell';
import { VoiceSearchButton } from './VoiceSearchButton';

export function StockEntryPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const [search, setSearch] = useState('');
  const [barcode, setBarcode] = useState('');
  const [results, setResults] = useState<CatalogProduct[]>([]);
  const [selected, setSelected] = useState<CatalogProduct | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const includeCosts = canViewInventoryCosts(role);
  const canManage = canManageInventory(role);

  const searchProducts = async (term = search) => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchCatalog(workspace.id, {
        search: term,
        status: 'active',
        pageSize: 12,
        includeCosts,
      });
      setResults(result.products);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  };

  const scan = async () => {
    const code = barcode.trim();
    if (!code) return;
    setError(null);
    setNotice(null);
    try {
      const result = await findProductByBarcode(workspace.id, code, includeCosts);
      if (!result) {
        setNotice('El código no está registrado.');
        return;
      }
      setSelected(result.product);
    } catch (err) {
      setError(readableError(err));
    }
  };

  return (
    <StoreShell>
      <div className="store-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Entrada rápida</p>
          <h2>Agregar existencias</h2>
          <p className="muted">La cantidad introducida se suma al inventario actual. No representa una compra pagada ni descuenta efectivo.</p>
        </div>
      </header>

      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para registrar existencias.</Alert> : null}
      {!canManage ? <Alert tone="error">Tu rol permite consultar productos, pero no modificar existencias.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="info">{notice}</Alert> : null}

      <section className="catalog-toolbar">
        <div className="search-row">
          <input aria-label="Buscar producto" placeholder="Nombre, alias, marca o código" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void searchProducts(); }} />
          <VoiceSearchButton onResult={(text) => { setSearch(text); void searchProducts(text); }} />
          <Button variant="secondary" loading={loading} onClick={() => void searchProducts()}>Buscar</Button>
        </div>
        <div className="search-row scanner-row">
          <input aria-label="Código de barras" placeholder="Escanea el código y presiona Enter" value={barcode} onChange={(event) => setBarcode(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void scan(); }} />
          <Button variant="secondary" onClick={() => void scan()}>Abrir producto</Button>
        </div>
      </section>

      <section className="product-list">
        {results.map((product) => (
          <article key={product.id} className="product-card card">
            <div className="product-main">
              <div>
                <p className="product-sku">{product.sku}</p>
                <h3>{product.name}</h3>
                <p className="muted">{product.category?.name} · {getPrimaryPresentation(product)?.name}</p>
              </div>
              <Button variant="primary" disabled={!canManage || product.item_type === 'digital_service'} onClick={() => setSelected(product)}>Agregar</Button>
            </div>
            <p>Existencias actuales: <strong>{formatQuantity(product.stock)} {product.unit?.code}</strong></p>
            {product.valuation ? <p className="muted">Último precio de compra: {product.valuation.last_purchase_cost ?? 'No disponible'} · Promedio: {product.valuation.average_cost ?? 'No disponible'}</p> : null}
          </article>
        ))}
      </section>

      {selected ? (
        <InventoryMovementModal
          workspaceId={workspace.id}
          product={selected}
          mode="stock_in"
          role={role}
          onClose={() => setSelected(null)}
          onSaved={() => { setSelected(null); setNotice('Existencias agregadas correctamente.'); setResults([]); }}
        />
      ) : null}
      </div>
    </StoreShell>
  );
}
