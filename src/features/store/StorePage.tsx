import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Card, Loading } from '../../components/ui';
import { formatMoney } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchInventorySummary } from '../../services/inventoryService';
import type { InventorySummary } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

export function StorePage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const [summary, setSummary] = useState<InventorySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const canViewCosts = role === 'store_admin' || role === 'store_manager';

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void fetchInventorySummary(workspace.id)
      .then((data) => { if (active) setSummary(data); })
      .catch((err: unknown) => { if (active) setError(err instanceof Error ? err.message : 'No se pudo cargar el inventario.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [workspace.id]);

  return (
    <StoreShell>
      <div className="store-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Tienda</p>
          <h2>Inventario y catálogo</h2>
          <p className="muted">Administra productos, presentaciones, existencias y movimientos.</p>
        </div>
        <Link className="button button-primary" to="/app/tienda/catalogo/nuevo">Nuevo producto</Link>
      </header>

      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para activar el catálogo y el inventario.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {loading ? <Loading label="Cargando inventario…" /> : null}

      {summary ? (
        <section className="summary-grid" aria-label="Indicadores de inventario">
          <Card><span className="summary-value">{summary.active_products}</span><span className="summary-label">Productos activos</span></Card>
          <Card><span className="summary-value">{summary.archived_products}</span><span className="summary-label">Archivados</span></Card>
          <Card><span className="summary-value">{summary.out_of_stock}</span><span className="summary-label">Agotados</span></Card>
          <Card><span className="summary-value">{summary.low_stock}</span><span className="summary-label">Stock bajo</span></Card>
          <Card><span className="summary-value">{summary.pending_cost}</span><span className="summary-label">Coste pendiente</span></Card>
          <Card><span className="summary-value">{canViewCosts ? formatMoney(summary.inventory_value) : 'Restringido'}</span><span className="summary-label">Valor al coste</span></Card>
        </section>
      ) : null}

      <section className="module-grid">
        <Link className="card module-card module-card-primary" to="/app/tienda/venta">
          <h3>Nueva venta</h3>
          <p className="muted">Cobra productos con tarjetas rápidas, escáner, pagos y fiado.</p>
          <span className="button button-primary">Abrir POS</span>
        </Link>
        <Link className="card module-card" to="/app/tienda/caja">
          <h3>Caja y fondos</h3>
          <p className="muted">Abre caja, revisa saldos, mueve fondos y realiza el cierre.</p>
          <span className="button button-secondary">Abrir</span>
        </Link>
        <Link className="card module-card" to="/app/tienda/existencias">
          <h3>Agregar existencias</h3>
          <p className="muted">Busca un producto y registra mercancía adicional sin crear una compra comercial.</p>
          <span className="button button-secondary">Abrir</span>
        </Link>
        <Link className="card module-card" to="/app/tienda/catalogo">
          <h3>Catálogo</h3>
          <p className="muted">Consulta productos, precios, stock y acciones rápidas.</p>
          <span className="button button-secondary">Abrir</span>
        </Link>
        <Link className="card module-card" to="/app/tienda/categorias">
          <h3>Categorías y unidades</h3>
          <p className="muted">Organiza el catálogo y las unidades base de conversión.</p>
          <span className="button button-secondary">Abrir</span>
        </Link>
        <Link className="card module-card" to="/app/tienda/historial">
          <h3>Historial</h3>
          <p className="muted">Revisa entradas, salidas, consumos, pérdidas y conteos.</p>
          <span className="button button-secondary">Abrir</span>
        </Link>
      </section>

      <Alert tone="info">
        La entrada rápida actual solo modifica inventario y costes. El reabastecimiento con proveedores y descuento de fondos se habilitará en una fase posterior.
      </Alert>
      </div>
    </StoreShell>
  );
}
