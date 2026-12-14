import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { isSupabaseConfigured } from '../../lib/supabase';
import { canManageInventory } from '../../lib/inventory';
import {
  bulkUpdatePrices,
  fetchCatalog,
  fetchCategories,
  fetchUnits,
  findDuplicateProducts,
  readableError,
  recordInventoryMovement,
  saveCategory,
  saveProduct,
  type DuplicateGroup,
} from '../../services/inventoryService';
import type { CatalogProduct, ProductCategory, InventoryUnit } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';

type ImportRow = { name: string; sku: string; price: string; stock: string; barcode: string; category: string };

function parseCsv(text: string): ImportRow[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const cols = line.split(/[;,]/).map((c) => c.trim());
    return { name: cols[0] ?? '', sku: cols[1] ?? '', price: cols[2] ?? '', stock: cols[3] ?? '', barcode: cols[4] ?? '', category: cols[5] ?? '' };
  });
}

export function InventoryToolsPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const canManage = canManageInventory(role);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [units, setUnits] = useState<InventoryUnit[]>([]);
  const [duplicates, setDuplicates] = useState<DuplicateGroup[]>([]);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [csvText, setCsvText] = useState('');
  const [importRows, setImportRows] = useState<ImportRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) { setLoading(false); return; }
    setLoading(true);
    try {
      const [catalog, cats, uns, dups] = await Promise.all([
        fetchCatalog(workspace.id, { status: 'active', page: 0, pageSize: 500 }),
        fetchCategories(workspace.id),
        fetchUnits(workspace.id),
        findDuplicateProducts(workspace.id),
      ]);
      setProducts(catalog.products.filter((p) => p.item_type !== 'digital_service'));
      setCategories(cats);
      setUnits(uns);
      setDuplicates(dups);
    } catch (err) { setError(readableError(err)); } finally { setLoading(false); }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const withBusy = async (fn: () => Promise<void>) => {
    setError(null); setNotice(null); setBusy(true);
    try { await fn(); } catch (err) { setError(readableError(err)); } finally { setBusy(false); }
  };

  const applyCount = () => withBusy(async () => {
    const changes = products.filter((p) => counts[p.id] !== undefined && counts[p.id] !== '' && Number(counts[p.id]) !== p.stock);
    for (const product of changes) {
      const counted = Number(counts[product.id]);
      if (counted < 0) throw new Error(`El conteo de ${product.name} no puede ser negativo.`);
      await recordInventoryMovement({
        workspace_id: workspace.id, product_id: product.id,
        movement_type: 'physical_count', quantity: counted,
        expected_stock: product.stock, reason: 'Conteo físico',
        idempotency_key: `count-${workspace.id}-${product.id}-${Date.now()}`,
      });
    }
    setNotice(`Conteo aplicado: ${changes.length} ajuste(s).`);
    setCounts({});
    await load();
  });

  const applyPrices = () => withBusy(async () => {
    const updates = products.flatMap((p) => p.presentations.filter((pr) => prices[pr.id] !== undefined && prices[pr.id] !== '' && Number(prices[pr.id]) !== pr.sale_price)
      .map((pr) => ({ presentation_id: pr.id, sale_price: Number(prices[pr.id]) })));
    if (updates.length === 0) { setNotice('Sin cambios de precio.'); return; }
    const result = await bulkUpdatePrices({ workspace_id: workspace.id, updates, reason: 'Actualización masiva', idempotency_key: `bulk-${workspace.id}-${Date.now()}` });
    setNotice(`Precios actualizados: ${result.updated}.`);
    setPrices({});
    await load();
  });

  const exportCsv = () => {
    const lines = ['nombre;sku;precio;existencias;codigo_barras;categoria'];
    for (const p of products) {
      const pres = p.presentations.find((x) => x.is_primary) ?? p.presentations[0];
      lines.push([p.name, p.sku ?? '', pres?.sale_price ?? '', p.stock, p.barcodes.map((b) => b.code).join('|'), p.category?.name ?? ''].join(';'));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'catalogo.csv'; a.click();
    URL.revokeObjectURL(url);
  };

  const runImport = () => withBusy(async () => {
    if (!importRows) return;
    const unit = units.find((u) => /unidad|pieza|each|ud/i.test(u.name)) ?? units[0];
    if (!unit) throw new Error('No hay unidad de inventario disponible.');
    const catByName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]));
    let created = 0;
    const errors: string[] = [];
    for (const [index, row] of importRows.entries()) {
      try {
        if (!row.name) throw new Error('nombre vacío');
        let categoryId = row.category ? catByName.get(row.category.toLowerCase()) : categories[0]?.id;
        if (!categoryId && row.category) {
          categoryId = (await saveCategory({ workspace_id: workspace.id, name: row.category })).id;
          catByName.set(row.category.toLowerCase(), categoryId);
        }
        if (!categoryId) throw new Error('sin categoría');
        await saveProduct({
          workspace_id: workspace.id, category_id: categoryId, name: row.name,
          sku: row.sku || undefined, item_type: 'physical_discrete', base_unit_id: unit.id,
          presentations: [{ name: 'Unidad', conversion_factor: 1, sale_price: row.price ? Number(row.price) : null, is_for_sale: true, is_for_purchase: true, is_primary: true, barcodes: row.barcode ? [row.barcode] : [] }],
          initial_stock: row.stock ? Number(row.stock) : 0,
          initial_reason: 'Importación CSV',
          idempotency_key: `import-${workspace.id}-${Date.now()}-${index}`,
        });
        created += 1;
      } catch (err) { errors.push(`Fila ${index + 1}: ${readableError(err)}`); }
    }
    setNotice(`Importados ${created}/${importRows.length}.${errors.length ? ' Errores: ' + errors.slice(0, 3).join(' | ') : ''}`);
    setImportRows(null); setCsvText('');
    await load();
  });

  const submitImport = (event: FormEvent) => {
    event.preventDefault();
    setImportRows(parseCsv(csvText));
  };

  return (
    <div className="store-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Inventario</p>
          <h2>Herramientas</h2>
          <p className="muted">Conteo físico, precios masivos, duplicados e importación/exportación CSV.</p>
        </div>
      </header>
      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para usar estas herramientas.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {loading ? <Loading label="Cargando herramientas…" /> : null}

      {!loading ? (
        <div className="settings-grid">
          <Card>
            <h3>Conteo físico</h3>
            <ul className="entity-list">
              {products.map((p) => (
                <li key={p.id}>
                  <div>
                    <strong>{p.name}</strong>
                    <span>Registrado: {p.stock} · Contado: {counts[p.id] ?? '—'} · Diferencia: {counts[p.id] !== undefined && counts[p.id] !== '' ? (Number(counts[p.id]) - p.stock).toFixed(2) : '—'}</span>
                  </div>
                  {canManage ? <input type="number" step="any" style={{ width: '7rem' }} value={counts[p.id] ?? ''} onChange={(e) => setCounts((prev) => ({ ...prev, [p.id]: e.target.value }))} placeholder={String(p.stock)} /> : null}
                </li>
              ))}
            </ul>
            {canManage ? <Button type="button" disabled={busy} onClick={() => void applyCount()}>Confirmar conteo</Button> : null}
          </Card>

          <Card>
            <h3>Precios masivos</h3>
            <ul className="entity-list">
              {products.flatMap((p) => p.presentations.filter((pr) => pr.is_for_sale).map((pr) => (
                <li key={pr.id}>
                  <div>
                    <strong>{p.name} · {pr.name}</strong>
                    <span>Actual: {pr.sale_price ?? '—'} · Nuevo: {prices[pr.id] ?? '—'}</span>
                  </div>
                  {canManage ? <input type="number" step="any" min="0" style={{ width: '7rem' }} value={prices[pr.id] ?? ''} onChange={(e) => setPrices((prev) => ({ ...prev, [pr.id]: e.target.value }))} placeholder="Nuevo" /> : null}
                </li>
              )))}
            </ul>
            {canManage ? <Button type="button" disabled={busy} onClick={() => void applyPrices()}>Aplicar precios</Button> : null}
          </Card>

          <Card>
            <h3>Posibles duplicados</h3>
            <ul className="entity-list">
              {duplicates.map((group) => (
                <li key={`${group.match}-${group.key}`}>
                  <div>
                    <strong>{group.match === 'name' ? 'Nombre' : 'Código'}: {group.key}</strong>
                    <span>{group.products.map((p) => p.name).join(' · ')}</span>
                  </div>
                </li>
              ))}
              {duplicates.length === 0 ? <li><div><strong>Sin duplicados detectados</strong></div></li> : null}
            </ul>
          </Card>

          <Card>
            <h3>Importar / exportar CSV</h3>
            <p className="muted">Columnas: nombre;sku;precio;existencias;codigo_barras;categoria</p>
            <Button type="button" variant="secondary" onClick={exportCsv}>Exportar catálogo</Button>
            {canManage ? (
              <form onSubmit={submitImport} style={{ marginTop: '1rem' }}>
                <Field label="Contenido CSV" htmlFor="csv-input">
                  <textarea id="csv-input" rows={6} value={csvText} onChange={(e) => setCsvText(e.target.value)} placeholder="Jabón;SKU-1;1.50;10;7501000001;Abarrotes" />
                </Field>
                <Button type="submit" variant="secondary">Previsualizar</Button>
              </form>
            ) : null}
            {importRows ? (
              <div>
                <ul className="entity-list">
                  {importRows.slice(0, 10).map((row, i) => (
                    <li key={i}><div><strong>{row.name || '(vacío)'}</strong><span>{row.price} · {row.stock} · {row.barcode} · {row.category}</span></div></li>
                  ))}
                </ul>
                <Button type="button" disabled={busy} onClick={() => void runImport()}>Importar {importRows.length} fila(s)</Button>
              </div>
            ) : null}
          </Card>
        </div>
      ) : null}
    </div>
  );
}
