import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { formatMoney, formatQuantity } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  deleteStoreSimulation,
  fetchInventoryStats,
  fetchRechargeStats,
  fetchSalesStatistics,
  fetchStoreSimulations,
  fetchSupplierStats,
  runStoreSimulation,
  StoreSimulation,
} from '../../services/commercialService';
import { readableError } from '../../services/inventoryService';
import type { InventoryStats, RechargeStats, SalesStatistics, SupplierStats } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

const METHOD_LABELS: Record<string, string> = {
  cash: 'Efectivo', card: 'Tarjeta', transfer: 'Transferencia', other: 'Otro',
};
const MOVEMENT_LABELS: Record<string, string> = {
  sale: 'Ventas', sale_return: 'Devoluciones', stock_in: 'Reposiciones', adjustment_increase: 'Ajustes +',
  adjustment_decrease: 'Ajustes −', family_consumption: 'Consumo familiar', personal_consumption: 'Consumo personal',
  internal_consumption: 'Consumo interno', damaged: 'Dañados', expired: 'Vencidos', lost: 'Perdidos',
  physical_count: 'Conteos', initial_inventory: 'Inicial', internal_transfer: 'Transferencia interna',
};

type PeriodKey = 'today' | 'yesterday' | 'last7' | 'week' | 'month' | 'lastMonth' | 'year' | 'custom';
const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: 'today', label: 'Hoy' },
  { key: 'yesterday', label: 'Ayer' },
  { key: 'last7', label: 'Últimos 7 días' },
  { key: 'week', label: 'Semana actual' },
  { key: 'month', label: 'Mes actual' },
  { key: 'lastMonth', label: 'Mes anterior' },
  { key: 'year', label: 'Año' },
  { key: 'custom', label: 'Rango' },
];

function periodRange(key: PeriodKey): [string, string] {
  const now = new Date();
  const d = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const todayStr = d(now);
  switch (key) {
    case 'yesterday': { const y = new Date(now); y.setDate(y.getDate() - 1); return [d(y), todayStr]; }
    case 'last7': { const s = new Date(now); s.setDate(s.getDate() - 6); return [d(s), todayStr]; }
    case 'week': { const s = new Date(now); s.setDate(s.getDate() - ((s.getDay() + 6) % 7)); return [d(s), todayStr]; }
    case 'month': return [todayStr.slice(0, 8) + '01', todayStr];
    case 'lastMonth': { const s = new Date(now.getFullYear(), now.getMonth() - 1, 1); const e = new Date(now.getFullYear(), now.getMonth(), 0); return [d(s), d(e)]; }
    case 'year': return [`${now.getFullYear()}-01-01`, todayStr];
    default: return [todayStr, todayStr];
  }
}

function downloadCsv(filename: string, rows: (string | number)[][]) {
  const body = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(';')).join('\n');
  const blob = new Blob([`﻿${body}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

type Tab = 'sales' | 'inventory' | 'suppliers' | 'recharges' | 'simulations';
const TABS: { key: Tab; label: string }[] = [
  { key: 'sales', label: 'Ventas' },
  { key: 'inventory', label: 'Inventario' },
  { key: 'suppliers', label: 'Proveedores' },
  { key: 'recharges', label: 'Recargas' },
  { key: 'simulations', label: 'Simulaciones' },
];

export function StatisticsPage() {
  const { workspace } = useWorkspaceOutletContext();
  const [tab, setTab] = useState<Tab>('sales');
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [sales, setSales] = useState<SalesStatistics | null>(null);
  const [inventory, setInventory] = useState<InventoryStats | null>(null);
  const [suppliers, setSuppliers] = useState<SupplierStats | null>(null);
  const [recharges, setRecharges] = useState<RechargeStats | null>(null);
  const [simulations, setSimulations] = useState<StoreSimulation[]>([]);
  const [simKind, setSimKind] = useState<'price_margin' | 'purchase_plan' | 'sales_variation'>('price_margin');
  const [simParams, setSimParams] = useState<Record<string, string>>({});
  const [simResult, setSimResult] = useState<StoreSimulation['result'] | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const range = useMemo(() => (period === 'custom' ? [from, to] : periodRange(period)), [period, from, to]);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const toExclusive = new Date(`${range[1]}T00:00:00`);
      toExclusive.setDate(toExclusive.getDate() + 1);
      const args: [string, string, string] = [workspace.id, `${range[0]}T00:00:00`, toExclusive.toISOString()];
      if (tab === 'sales') setSales(await fetchSalesStatistics(...args));
      else if (tab === 'inventory') setInventory(await fetchInventoryStats(...args));
      else if (tab === 'suppliers') setSuppliers(await fetchSupplierStats(...args));
      else if (tab === 'recharges') setRecharges(await fetchRechargeStats(...args));
      else setSimulations(await fetchStoreSimulations(workspace.id));
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id, tab, range]);

  useEffect(() => { void load(); }, [load]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void load();
  };

  const exportCsv = () => {
    const rows: (string | number)[][] = [['Sección', 'Detalle', 'Cantidad', 'Importe']];
    if (tab === 'sales' && sales) {
      rows.push(['Resumen', 'Ventas brutas', sales.sales_count, sales.sales_total]);
      rows.push(['Resumen', 'Devoluciones', '', -sales.returns_total]);
      rows.push(['Resumen', 'Ventas netas', '', sales.net_sales]);
      rows.push(['Resumen', 'Fiado', '', sales.credit_sales_total]);
      rows.push(['Resumen', 'Coste de ventas', '', sales.cogs]);
      rows.push(['Resumen', 'Ganancia bruta', '', sales.gross_profit]);
      sales.top_products.forEach((p) => rows.push(['Producto', p.name, p.quantity, p.revenue]));
      sales.sales_by_day.forEach((d) => rows.push(['Día', d.day, d.sales, d.total]));
      sales.sales_by_operator.forEach((o) => rows.push(['Operador', o.operator, o.sales, o.total]));
      sales.sales_by_drawer.forEach((d) => rows.push(['Caja', d.drawer, d.sales, d.total]));
      sales.sales_by_category.forEach((c) => rows.push(['Categoría', c.category, '', c.total]));
    } else if (tab === 'inventory' && inventory) {
      rows.push(['Resumen', 'Agotados', inventory.out_of_stock, '']);
      rows.push(['Resumen', 'Existencias bajas', inventory.low_stock, '']);
      rows.push(['Resumen', 'Valoración', '', inventory.inventory_value]);
      rows.push(['Resumen', 'Coste de pérdidas', '', inventory.loss_cost]);
      rows.push(['Resumen', 'Coste de consumos', '', inventory.consumption_cost]);
      Object.entries(inventory.movements_by_type).forEach(([k, v]) => rows.push(['Movimiento', MOVEMENT_LABELS[k] ?? k, v, '']));
      inventory.top_rotated.forEach((p) => rows.push(['Rotación alta', p.name, p.quantity, '']));
      inventory.low_rotation.forEach((p) => rows.push(['Baja rotación', p.name, p.stock, '']));
    } else if (tab === 'suppliers' && suppliers) {
      rows.push(['Resumen', 'Compras', suppliers.purchases_count, suppliers.purchases_total]);
      rows.push(['Resumen', 'Pagos', '', suppliers.payments_total]);
      rows.push(['Resumen', 'Deuda abierta', '', suppliers.open_debt]);
      rows.push(['Resumen', 'Entregas', suppliers.delivered_orders, '']);
      suppliers.top_suppliers.forEach((s) => rows.push(['Proveedor', s.name, s.purchases, s.total]));
    } else if (tab === 'recharges' && recharges) {
      rows.push(['Resumen', 'Operaciones', recharges.operations_count, recharges.sold_total]);
      rows.push(['Resumen', 'Saldo consumido', '', recharges.consumed_total]);
      rows.push(['Resumen', 'Ganancia', '', recharges.gross_profit]);
      rows.push(['Resumen', 'Fallos', recharges.failed_count, '']);
      rows.push(['Resumen', 'Reversiones', recharges.reverted_count, '']);
      rows.push(['Resumen', 'Saldo electrónico', '', recharges.ebalance_total]);
      rows.push(['Resumen', 'Reposiciones', '', recharges.replenishments_total]);
      rows.push(['Resumen', 'Bonificaciones', '', recharges.bonus_total]);
      recharges.by_company.forEach((c) => rows.push(['Compañía', c.name, c.operations, c.sold]));
    }
    downloadCsv(`estadisticas-${tab}-${range[0]}-${range[1]}.csv`, rows);
  };

  const SIM_FIELDS: Record<string, { key: string; label: string }[]> = {
    price_margin: [
      { key: 'cost', label: 'Coste por unidad' },
      { key: 'current_price', label: 'Precio actual (opcional)' },
      { key: 'new_price', label: 'Precio nuevo' },
      { key: 'monthly_quantity', label: 'Cantidad mensual estimada' },
    ],
    purchase_plan: [
      { key: 'quantity', label: 'Cantidad a comprar' },
      { key: 'unit_cost', label: 'Coste unitario' },
      { key: 'sale_price', label: 'Precio de venta' },
      { key: 'expected_sales_quantity', label: 'Ventas esperadas (opcional)' },
    ],
    sales_variation: [
      { key: 'base_sales', label: 'Ventas base del período' },
      { key: 'variation_percent', label: 'Variación % (ej. -20 o 15)' },
      { key: 'margin_percent', label: 'Margen % estimado' },
    ],
  };

  const runSim = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      const params = Object.fromEntries(SIM_FIELDS[simKind]
        .filter((f) => simParams[f.key] !== undefined && simParams[f.key] !== '')
        .map((f) => [f.key, Number(simParams[f.key])]));
      const response = await runStoreSimulation({ workspace_id: workspace.id, kind: simKind, params });
      setSimResult(response.result);
      setSimulations(await fetchStoreSimulations(workspace.id));
    } catch (err) {
      setError(readableError(err));
    }
  };

  const removeSim = async (id: string) => {
    try {
      await deleteStoreSimulation(id);
      setSimulations(await fetchStoreSimulations(workspace.id));
    } catch (err) {
      setError(readableError(err));
    }
  };

  const maxRevenue = Math.max(0, ...(sales?.top_products ?? []).map((p) => p.revenue));
  const maxDayTotal = Math.max(0, ...(sales?.sales_by_day ?? []).map((d) => d.total));

  return (
    <StoreShell>
      <div className="store-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Control financiero</p>
            <h2>Estadísticas</h2>
            <p className="muted">Indicadores del período calculados en el servidor. Los importes son estimados, no un estado financiero certificado.</p>
          </div>
        </header>
        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para consultar estadísticas.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}

        <Card>
          <div className="button-row">
            {TABS.map((entry) => (
              <Button key={entry.key} type="button" variant={tab === entry.key ? 'primary' : 'secondary'} onClick={() => setTab(entry.key)}>{entry.label}</Button>
            ))}
          </div>
          <form className="button-row" onSubmit={submit}>
            {tab !== 'simulations' ? PERIODS.map((entry) => (
              <Button key={entry.key} type="button" variant={period === entry.key ? 'primary' : 'secondary'} onClick={() => setPeriod(entry.key)}>{entry.label}</Button>
            )) : null}
            {period === 'custom' ? (
              <>
                <Field label="Desde" htmlFor="stats-from"><input id="stats-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} required /></Field>
                <Field label="Hasta" htmlFor="stats-to"><input id="stats-to" type="date" value={to} onChange={(event) => setTo(event.target.value)} required /></Field>
                <Button type="submit" variant="secondary">Actualizar</Button>
              </>
            ) : null}
            <Button type="button" variant="secondary" onClick={exportCsv}>Exportar CSV</Button>
            <Button type="button" variant="secondary" onClick={() => window.print()}>Imprimir / PDF</Button>
          </form>
        </Card>

        {loading ? <Loading label="Calculando estadísticas…" /> : null}

        {!loading && tab === 'sales' && sales ? (
          <div className="settings-grid">
            <Card>
              <h3>Resumen del período</h3>
              <ul className="entity-list">
                <li><div><strong>Ventas brutas</strong><span>{sales.sales_count} tickets</span></div><span className="badge">{formatMoney(sales.sales_total)}</span></li>
                <li><div><strong>Devoluciones</strong></div><span className="badge badge-pending">-{formatMoney(sales.returns_total)}</span></li>
                <li><div><strong>Ventas netas</strong></div><span className="badge">{formatMoney(sales.net_sales)}</span></li>
                <li><div><strong>Ticket promedio</strong></div><span className="badge">{formatMoney(sales.average_ticket)}</span></li>
                <li><div><strong>Fiado del período</strong><span>Saldos pendientes de cobrar</span></div><span className="badge badge-pending">{formatMoney(sales.credit_sales_total)}</span></li>
                <li><div><strong>Coste de ventas</strong>{sales.uncosted_sales > 0 ? <span>{sales.uncosted_sales} sin coste conocido</span> : null}</div><span className="badge">{formatMoney(sales.cogs)}</span></li>
                <li><div><strong>Ganancia bruta estimada</strong></div><span className="badge">{formatMoney(sales.gross_profit)}</span></li>
              </ul>
            </Card>
            <Card>
              <h3>Productos más vendidos</h3>
              <ul className="entity-list">
                {sales.top_products.map((product) => (
                  <li key={product.name}>
                    <div>
                      <strong>{product.name}</strong>
                      <span>{formatQuantity(product.quantity)} uds base · {product.tickets} tickets</span>
                      <div className="stats-bar"><span style={{ width: `${maxRevenue ? Math.round((product.revenue / maxRevenue) * 100) : 0}%` }} /></div>
                    </div>
                    <span className="badge">{formatMoney(product.revenue)}</span>
                  </li>
                ))}
                {sales.top_products.length === 0 ? <li><div><strong>Sin ventas en el período</strong></div></li> : null}
              </ul>
            </Card>
            <Card>
              <h3>Ventas por día</h3>
              <ul className="entity-list">
                {sales.sales_by_day.map((day) => (
                  <li key={day.day}>
                    <div>
                      <strong>{day.day}</strong>
                      <span>{day.sales} ventas</span>
                      <div className="stats-bar"><span style={{ width: `${maxDayTotal ? Math.round((day.total / maxDayTotal) * 100) : 0}%` }} /></div>
                    </div>
                    <span className="badge">{formatMoney(day.total)}</span>
                  </li>
                ))}
                {sales.sales_by_day.length === 0 ? <li><div><strong>Sin ventas en el período</strong></div></li> : null}
              </ul>
            </Card>
            <Card>
              <h3>Ventas por hora</h3>
              <ul className="entity-list">
                {sales.sales_by_hour.map((row) => (
                  <li key={row.hour}>
                    <div><strong>{String(row.hour).padStart(2, '0')}:00</strong><span>{row.sales} ventas</span></div>
                    <span className="badge">{formatMoney(row.total)}</span>
                  </li>
                ))}
                {sales.sales_by_hour.length === 0 ? <li><div><strong>Sin datos por hora</strong></div></li> : null}
              </ul>
            </Card>
            <Card>
              <h3>Por operador y caja</h3>
              <ul className="entity-list">
                {sales.sales_by_operator.map((row) => (
                  <li key={row.operator}><div><strong>{row.operator}</strong><span>{row.sales} ventas</span></div><span className="badge">{formatMoney(row.total)}</span></li>
                ))}
                {sales.sales_by_drawer.map((row) => (
                  <li key={row.drawer}><div><strong>{row.drawer}</strong><span>Caja · {row.sales} cobros</span></div><span className="badge">{formatMoney(row.total)}</span></li>
                ))}
                {sales.sales_by_operator.length === 0 && sales.sales_by_drawer.length === 0 ? <li><div><strong>Sin datos</strong></div></li> : null}
              </ul>
            </Card>
            <Card>
              <h3>Categorías y métodos de pago</h3>
              <ul className="entity-list">
                {sales.sales_by_category.map((row) => (
                  <li key={row.category}><div><strong>{row.category}</strong></div><span className="badge">{formatMoney(row.total)}</span></li>
                ))}
                {Object.entries(sales.payments_by_method).map(([method, total]) => (
                  <li key={method}><div><strong>{METHOD_LABELS[method] ?? method}</strong></div><span className="badge">{formatMoney(total)}</span></li>
                ))}
                {sales.sales_by_category.length === 0 && Object.keys(sales.payments_by_method).length === 0 ? <li><div><strong>Sin datos</strong></div></li> : null}
              </ul>
            </Card>
          </div>
        ) : null}

        {!loading && tab === 'inventory' && inventory ? (
          <div className="settings-grid">
            <Card>
              <h3>Estado del inventario</h3>
              <ul className="entity-list">
                <li><div><strong>Valoración al coste</strong></div><span className="badge">{formatMoney(inventory.inventory_value)}</span></li>
                <li><div><strong>Productos agotados</strong></div><span className="badge badge-pending">{inventory.out_of_stock}</span></li>
                <li><div><strong>Existencias bajas</strong></div><span className="badge badge-pending">{inventory.low_stock}</span></li>
                <li><div><strong>Coste de pérdidas del período</strong><span>Dañados, vencidos, perdidos</span></div><span className="badge badge-pending">{formatMoney(inventory.loss_cost)}</span></li>
                <li><div><strong>Coste de consumos</strong><span>Familiar, personal e interno</span></div><span className="badge">{formatMoney(inventory.consumption_cost)}</span></li>
              </ul>
            </Card>
            <Card>
              <h3>Movimientos del período</h3>
              <ul className="entity-list">
                {Object.entries(inventory.movements_by_type).map(([kind, total]) => (
                  <li key={kind}><div><strong>{MOVEMENT_LABELS[kind] ?? kind}</strong></div><span className="badge">{total}</span></li>
                ))}
                {Object.keys(inventory.movements_by_type).length === 0 ? <li><div><strong>Sin movimientos</strong></div></li> : null}
              </ul>
            </Card>
            <Card>
              <h3>Mayor rotación</h3>
              <ul className="entity-list">
                {inventory.top_rotated.map((row) => (
                  <li key={row.name}><div><strong>{row.name}</strong></div><span className="badge">{formatQuantity(row.quantity)}</span></li>
                ))}
                {inventory.top_rotated.length === 0 ? <li><div><strong>Sin ventas en el período</strong></div></li> : null}
              </ul>
            </Card>
            <Card>
              <h3>Baja rotación (con stock)</h3>
              <ul className="entity-list">
                {inventory.low_rotation.map((row) => (
                  <li key={row.name}><div><strong>{row.name}</strong><span>Sin ventas en el período</span></div><span className="badge">{formatQuantity(row.stock)}</span></li>
                ))}
                {inventory.low_rotation.length === 0 ? <li><div><strong>Todo el stock rotó</strong></div></li> : null}
              </ul>
            </Card>
          </div>
        ) : null}

        {!loading && tab === 'suppliers' && suppliers ? (
          <div className="settings-grid">
            <Card>
              <h3>Compras y pagos</h3>
              <ul className="entity-list">
                <li><div><strong>Compras del período</strong><span>{suppliers.purchases_count} operaciones</span></div><span className="badge">{formatMoney(suppliers.purchases_total)}</span></li>
                <li><div><strong>Pagos a proveedores</strong></div><span className="badge">{formatMoney(suppliers.payments_total)}</span></li>
                <li><div><strong>Deuda abierta</strong></div><span className="badge badge-pending">{formatMoney(suppliers.open_debt)}</span></li>
                <li><div><strong>Pedidos con entrega</strong></div><span className="badge">{suppliers.delivered_orders}</span></li>
              </ul>
            </Card>
            <Card>
              <h3>Proveedores más utilizados</h3>
              <ul className="entity-list">
                {suppliers.top_suppliers.map((row) => (
                  <li key={row.name}><div><strong>{row.name}</strong><span>{row.purchases} compras en el período</span></div><span className="badge">{formatMoney(row.total)}</span></li>
                ))}
                {suppliers.top_suppliers.length === 0 ? <li><div><strong>Sin proveedores</strong></div></li> : null}
              </ul>
            </Card>
          </div>
        ) : null}

        {!loading && tab === 'recharges' && recharges ? (
          <div className="settings-grid">
            <Card>
              <h3>Resumen de recargas</h3>
              <ul className="entity-list">
                <li><div><strong>Operaciones</strong><span>{recharges.operations_count} ventas de saldo/paquetes</span></div><span className="badge">{formatMoney(recharges.sold_total)}</span></li>
                <li><div><strong>Saldo consumido</strong></div><span className="badge">{formatMoney(recharges.consumed_total)}</span></li>
                <li><div><strong>Ganancia estimada</strong></div><span className="badge">{formatMoney(recharges.gross_profit)}</span></li>
                <li><div><strong>Fallos / Reversiones</strong></div><span className="badge badge-pending">{recharges.failed_count} / {recharges.reverted_count}</span></li>
                <li><div><strong>Saldo electrónico disponible</strong></div><span className="badge">{formatMoney(recharges.ebalance_total)}</span></li>
                <li><div><strong>Reposiciones / Bonificaciones</strong></div><span className="badge">{formatMoney(recharges.replenishments_total)} / {formatMoney(recharges.bonus_total)}</span></li>
              </ul>
            </Card>
            <Card>
              <h3>Por compañía</h3>
              <ul className="entity-list">
                {recharges.by_company.map((row) => (
                  <li key={row.name}>
                    <div><strong>{row.name}</strong><span>{row.operations} operaciones · consumido {formatMoney(row.consumed)}</span></div>
                    <span className="badge">{formatMoney(row.sold)}</span>
                  </li>
                ))}
                {recharges.by_company.length === 0 ? <li><div><strong>Sin compañías</strong></div></li> : null}
              </ul>
            </Card>
          </div>
        ) : null}

        {!loading && tab === 'simulations' ? (
          <div className="settings-grid">
            <Card>
              <h3>Nueva simulación</h3>
              <p className="muted">Escenarios estimados: no modifican precios, inventario ni saldos reales.</p>
              <form onSubmit={runSim}>
                <Field label="Tipo" htmlFor="sim-kind">
                  <select id="sim-kind" value={simKind} onChange={(event) => { setSimKind(event.target.value as typeof simKind); setSimParams({}); setSimResult(null); }}>
                    <option value="price_margin">Precio y margen</option>
                    <option value="purchase_plan">Compra / reposición</option>
                    <option value="sales_variation">Variación de ventas</option>
                  </select>
                </Field>
                {SIM_FIELDS[simKind].map((field) => (
                  <Field key={field.key} label={field.label} htmlFor={`sim-${field.key}`}>
                    <input id={`sim-${field.key}`} type="number" step="0.01" value={simParams[field.key] ?? ''} onChange={(event) => setSimParams((current) => ({ ...current, [field.key]: event.target.value }))} />
                  </Field>
                ))}
                <Button type="submit">Simular y guardar</Button>
              </form>
              {simResult ? (
                <ul className="entity-list">
                  {Object.entries(simResult).map(([key, value]) => (
                    <li key={key}><div><strong>{key}</strong></div><span className="badge">{typeof value === 'number' ? formatMoney(value) : String(value)}</span></li>
                  ))}
                </ul>
              ) : null}
            </Card>
            <Card>
              <h3>Escenarios guardados</h3>
              <ul className="entity-list">
                {simulations.map((sim) => (
                  <li key={sim.id}>
                    <div>
                      <strong>{sim.name}</strong>
                      <span>{{ price_margin: 'Precio y margen', purchase_plan: 'Compra', sales_variation: 'Variación de ventas' }[sim.kind] ?? sim.kind} · {new Date(sim.created_at).toLocaleString()}</span>
                    </div>
                    <Button type="button" variant="secondary" onClick={() => void removeSim(sim.id)}>Eliminar</Button>
                  </li>
                ))}
                {simulations.length === 0 ? <li><div><strong>Sin simulaciones guardadas</strong></div></li> : null}
              </ul>
            </Card>
          </div>
        ) : null}
      </div>
    </StoreShell>
  );
}
