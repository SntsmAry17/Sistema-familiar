import { useEffect, useMemo, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { canManageInventory } from '../../lib/inventory';
import { canManageCash } from '../../lib/pos';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { useStoreScanner } from './ScannerContext';

interface NavItem {
  to: string;
  label: string;
  pending?: boolean;
  manageOnly?: boolean;
}

interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

const GROUPS: NavGroup[] = [
  {
    id: 'inventory',
    label: 'Inventario',
    items: [
      { to: '/app/tienda/catalogo', label: 'Catálogo' },
      { to: '/app/tienda/existencias', label: 'Agregar existencias', manageOnly: true },
      { to: '/app/tienda/catalogo/nuevo', label: 'Nuevo producto', manageOnly: true },
      { to: '/app/tienda/categorias', label: 'Categorías y unidades', manageOnly: true },
      { to: '/app/tienda/historial', label: 'Historial de movimientos' },
      { to: '/app/tienda/pos/tarjetas', label: 'Tarjetas del POS', manageOnly: true },
    ],
  },
  {
    id: 'cash',
    label: 'Caja y fondos',
    items: [
      { to: '/app/tienda/caja', label: 'Estado de caja' },
      { to: '/app/tienda/caja/movimientos', label: 'Entradas y retiros', manageOnly: true },
      { to: '/app/tienda/caja/historial', label: 'Historial monetario' },
      { to: '/app/tienda/pendiente/arqueo', label: 'Arqueo y cierre', pending: true },
    ],
  },
  {
    id: 'sales',
    label: 'Ventas y clientes',
    items: [
      { to: '/app/tienda/ventas', label: 'Historial de ventas' },
      { to: '/app/tienda/clientes', label: 'Clientes' },
      { to: '/app/tienda/fiado', label: 'Cobrar fiado' },
      { to: '/app/tienda/devoluciones', label: 'Devoluciones' },
    ],
  },
  {
    id: 'agenda',
    label: 'Agenda comercial',
    items: [
      { to: '/app/tienda/agenda', label: 'Solicitudes de productos' },
      { to: '/app/tienda/pendiente/compras', label: 'Lista de compras', pending: true },
      { to: '/app/tienda/pendiente/recordatorios', label: 'Recordatorios', pending: true },
    ],
  },
  {
    id: 'distributors',
    label: 'Distribuidores',
    items: [
      { to: '/app/tienda/pendiente/proveedores', label: 'Proveedores', pending: true },
      { to: '/app/tienda/pendiente/pedidos', label: 'Pedidos', pending: true },
      { to: '/app/tienda/pendiente/recepcion', label: 'Recepción de mercancía', pending: true },
      { to: '/app/tienda/pendiente/compras-futuras', label: 'Compras', pending: true },
    ],
  },
  {
    id: 'accounting',
    label: 'Contabilidad',
    items: [
      { to: '/app/tienda/pendiente/ingresos', label: 'Ingresos y gastos', pending: true },
      { to: '/app/tienda/pendiente/ganancias', label: 'Ganancias', pending: true },
      { to: '/app/tienda/pendiente/flujo', label: 'Flujo de efectivo', pending: true },
      { to: '/app/tienda/pendiente/recargas', label: 'Recargas telefónicas', pending: true },
    ],
  },
  {
    id: 'stats',
    label: 'Estadísticas',
    items: [
      { to: '/app/tienda/pendiente/resumen', label: 'Resumen comercial', pending: true },
      { to: '/app/tienda/pendiente/mas-vendidos', label: 'Productos más vendidos', pending: true },
      { to: '/app/tienda/pendiente/rentabilidad', label: 'Rentabilidad', pending: true },
    ],
  },
];

export function StoreNav() {
  const { role } = useWorkspaceOutletContext();
  const scanner = useStoreScanner();
  const [collapsed, setCollapsed] = useState(() => window.localStorage.getItem('store-nav-collapsed') === 'true');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    try {
      const stored = window.localStorage.getItem('store-nav-groups');
      return stored ? JSON.parse(stored) as Record<string, boolean> : { inventory: true, cash: true, sales: true };
    } catch {
      return { inventory: true, cash: true, sales: true };
    }
  });
  const canManage = canManageInventory(role);
  const canMoveCash = canManageCash(role);

  useEffect(() => {
    window.localStorage.setItem('store-nav-collapsed', String(collapsed));
  }, [collapsed]);

  useEffect(() => {
    window.localStorage.setItem('store-nav-groups', JSON.stringify(openGroups));
  }, [openGroups]);

  const groups = useMemo(() => GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.manageOnly || canManage),
  })).filter((group) => group.items.length > 0), [canManage]);

  const renderLink = (item: NavItem) => {
    if (item.manageOnly && item.to.includes('/caja') && !canMoveCash) return null;
    return (
      <NavLink
        key={item.to}
        to={item.to}
        title={item.label}
        className={item.pending ? 'is-pending' : undefined}
        onClick={() => setMobileOpen(false)}
      >
        <span>{item.label}</span>
        {item.pending ? <small>Pendiente</small> : null}
      </NavLink>
    );
  };

  return (
    <>
      <button
        className="store-nav-toggle button button-secondary"
        type="button"
        onClick={() => setMobileOpen((value) => !value)}
        aria-expanded={mobileOpen}
      >
        Menú comercial
      </button>
      <aside className={`store-sidebar ${collapsed ? 'is-collapsed' : ''} ${mobileOpen ? 'is-open' : ''}`}>
        <div className="store-sidebar-header">
          <button type="button" className="store-collapse" onClick={() => setCollapsed((value) => !value)} title={collapsed ? 'Expandir menú' : 'Contraer menú'}>
            {collapsed ? '›' : '‹'}
          </button>
          {!collapsed ? <strong>Tienda</strong> : null}
        </div>
        <nav aria-label="Navegación comercial">
          <NavLink to="/app/tienda" end title="Panel comercial" onClick={() => setMobileOpen(false)}>
            <span>Panel</span>
          </NavLink>
          <NavLink className="store-sale-link" to="/app/tienda/venta" title="Nueva venta" onClick={() => setMobileOpen(false)}>
            <span>Nueva venta</span>
          </NavLink>
          {groups.map((group) => {
            const open = openGroups[group.id] ?? false;
            return (
              <section key={group.id} className="store-nav-group">
                <button
                  type="button"
                  className="store-group-title"
                  aria-expanded={open}
                  title={group.label}
                  onClick={() => setOpenGroups((current) => ({ ...current, [group.id]: !open }))}
                >
                  <span>{group.label}</span>
                  {!collapsed ? <small>{open ? '−' : '+'}</small> : null}
                </button>
                {open ? <div className="store-group-links">{group.items.map(renderLink)}</div> : null}
              </section>
            );
          })}
        </nav>
        <label className="scanner-toggle" title="Captura global del escáner">
          <input
            type="checkbox"
            checked={scanner.enabled}
            onChange={(event) => scanner.setEnabled(event.target.checked)}
          />
          {!collapsed ? <span>Escáner global</span> : <span>Esc.</span>}
        </label>
        {!collapsed ? (
          <div className="scanner-settings">
            <label>
              Prefijo
              <input value={scanner.settings.prefix} onChange={(event) => scanner.saveSettings({ ...scanner.settings, prefix: event.target.value })} placeholder="Opcional" />
            </label>
            <label>
              Sufijo
              <select value={scanner.settings.suffix} onChange={(event) => scanner.saveSettings({ ...scanner.settings, suffix: event.target.value })}>
                <option value="Enter">Enter</option>
                <option value="Tab">Tab</option>
              </select>
            </label>
            <label>
              Intervalo ms
              <input type="number" min="20" max="500" value={scanner.settings.maxIntervalMs} onChange={(event) => scanner.saveSettings({ ...scanner.settings, maxIntervalMs: Number(event.target.value || 80) })} />
            </label>
          </div>
        ) : null}
      </aside>
    </>
  );
}
