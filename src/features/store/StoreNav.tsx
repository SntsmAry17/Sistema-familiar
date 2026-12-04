import { useEffect, useMemo, useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  ArrowLeftRight,
  BarChart3,
  Boxes,
  Calculator,
  ChevronDown,
  ClipboardList,
  History,
  Landmark,
  LayoutDashboard,
  Lock,
  ListTodo,
  PackagePlus,
  PanelLeftClose,
  PanelLeftOpen,
  ReceiptText,
  ScanBarcode,
  ShoppingCart,
  Store,
  Tags,
  Truck,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { canManageInventory } from '../../lib/inventory';
import { canManageCash } from '../../lib/pos';
import type { WorkspaceRole } from '../../types';
import { useStoreScanner } from './ScannerContext';

type IconComponent = LucideIcon;

interface NavItem {
  to: string;
  label: string;
  icon: IconComponent;
  pending?: boolean;
  manageOnly?: boolean;
  cashOnly?: boolean;
}

interface NavGroup {
  id: string;
  label: string;
  icon: IconComponent;
  items: NavItem[];
}

const GROUPS: NavGroup[] = [
  {
    id: 'inventory',
    label: 'Inventario',
    icon: Boxes,
    items: [
      { to: '/app/tienda/catalogo', label: 'Catálogo', icon: Tags },
      { to: '/app/tienda/existencias', label: 'Agregar existencias', icon: PackagePlus, manageOnly: true },
      { to: '/app/tienda/categorias', label: 'Categorías y unidades', icon: ListTodo, manageOnly: true },
      { to: '/app/tienda/historial', label: 'Historial', icon: History },
    ],
  },
  {
    id: 'cash',
    label: 'Caja y fondos',
    icon: Wallet,
    items: [
      { to: '/app/tienda/caja', label: 'Resumen de cuentas', icon: Landmark },
      { to: '/app/tienda/caja/movimientos', label: 'Entradas y retiros', icon: Calculator, manageOnly: true, cashOnly: true },
      { to: '/app/tienda/caja/transferencias', label: 'Transferencias', icon: ArrowLeftRight, manageOnly: true, cashOnly: true },
      { to: '/app/tienda/caja/arqueo', label: 'Arqueo y cierre', icon: Lock },
      { to: '/app/tienda/caja/historial', label: 'Historial monetario', icon: History },
    ],
  },
  {
    id: 'sales',
    label: 'Ventas',
    icon: ReceiptText,
    items: [
      { to: '/app/tienda/ventas', label: 'Historial de ventas', icon: History },
      { to: '/app/tienda/fiado', label: 'Cuentas por cobrar', icon: ClipboardList },
    ],
  },
  {
    id: 'agenda',
    label: 'Agenda comercial',
    icon: ClipboardList,
    items: [
      { to: '/app/tienda/agenda', label: 'Pendientes', icon: ListTodo },
      { to: '/app/tienda/pendiente/compras', label: 'Lista de compras', icon: ShoppingCart, pending: true },
    ],
  },
  {
    id: 'future',
    label: 'Módulos futuros',
    icon: Truck,
    items: [
      { to: '/app/tienda/pendiente/distribuidores', label: 'Distribuidores', icon: Truck, pending: true },
      { to: '/app/tienda/pendiente/contabilidad', label: 'Contabilidad', icon: Calculator, pending: true },
      { to: '/app/tienda/pendiente/estadisticas', label: 'Estadísticas', icon: BarChart3, pending: true },
    ],
  },
];

function storedGroups(): Record<string, boolean> {
  try {
    const stored = window.localStorage.getItem('store-nav-groups-v2');
    return stored ? JSON.parse(stored) as Record<string, boolean> : { inventory: true, cash: true, sales: true };
  } catch {
    return { inventory: true, cash: true, sales: true };
  }
}

export function StoreNav({ role }: { role: WorkspaceRole }) {
  const scanner = useStoreScanner();
  const [collapsed, setCollapsed] = useState(() => window.localStorage.getItem('store-nav-collapsed') === 'true');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(storedGroups);
  const canManage = canManageInventory(role);
  const canMoveCash = canManageCash(role);
  const effectiveCollapsed = collapsed && !mobileOpen;

  useEffect(() => {
    window.localStorage.setItem('store-nav-collapsed', String(collapsed));
  }, [collapsed]);

  useEffect(() => {
    window.localStorage.setItem('store-nav-groups-v2', JSON.stringify(openGroups));
  }, [openGroups]);

  const groups = useMemo(() => GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) =>
      (!item.manageOnly || canManage)
      && (!item.cashOnly || canMoveCash)),
  })).filter((group) => group.items.length > 0), [canManage, canMoveCash]);

  const renderIcon = (Icon: IconComponent) => <Icon size={18} strokeWidth={1.9} aria-hidden />;

  const renderLink = (item: NavItem) => (
    <NavLink
      key={item.to}
      to={item.to}
      title={item.label}
      className={item.pending ? 'is-pending' : undefined}
      onClick={() => setMobileOpen(false)}
    >
      {renderIcon(item.icon)}
      <span>{item.label}</span>
      {item.pending ? <small>Pronto</small> : null}
    </NavLink>
  );

  return (
    <>
      <button
        className="store-nav-toggle button button-secondary"
        type="button"
        onClick={() => setMobileOpen((value) => !value)}
        aria-expanded={mobileOpen}
      >
        <Store size={18} aria-hidden /> Menú
      </button>
      <aside className={`store-sidebar ${effectiveCollapsed ? 'is-collapsed' : ''} ${mobileOpen ? 'is-open' : ''}`}>
        <div className="store-sidebar-header">
          <div className="store-brand-mark"><Store size={20} aria-hidden />{!effectiveCollapsed ? <strong>Tienda</strong> : null}</div>
          <button type="button" className="store-collapse" onClick={() => setCollapsed((value) => !value)} title={effectiveCollapsed ? 'Expandir menú' : 'Contraer menú'}>
            {effectiveCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
        </div>
        <nav aria-label="Navegación comercial">
          <div className="store-nav-primary">
            <NavLink to="/app/tienda" end title="Panel de la tienda" onClick={() => setMobileOpen(false)}>
              <LayoutDashboard size={18} aria-hidden />
              <span>Inicio</span>
            </NavLink>
            <NavLink className="store-sale-link" to="/app/tienda/venta" title="Nueva venta" onClick={() => setMobileOpen(false)}>
              <ShoppingCart size={18} aria-hidden />
              <span>Nueva venta</span>
            </NavLink>
          </div>
          {groups.map((group) => {
            const open = effectiveCollapsed ? false : (openGroups[group.id] ?? false);
            const GroupIcon = group.icon;
            return (
              <section key={group.id} className="store-nav-group">
                <button
                  type="button"
                  className="store-group-title"
                  aria-expanded={open}
                  title={group.label}
                  onClick={() => {
                    if (effectiveCollapsed) {
                      setCollapsed(false);
                      setOpenGroups((current) => ({ ...current, [group.id]: true }));
                      return;
                    }
                    setOpenGroups((current) => ({ ...current, [group.id]: !open }));
                  }}
                >
                  <GroupIcon size={18} aria-hidden />
                  <span>{group.label}</span>
                  {!effectiveCollapsed ? <ChevronDown className={open ? 'is-open' : ''} size={15} aria-hidden /> : null}
                </button>
                {open ? <div className="store-group-links">{group.items.map(renderLink)}</div> : null}
              </section>
            );
          })}
        </nav>
        <div className="scanner-panel">
          <label className="scanner-toggle" title="Captura global del escáner">
            <input
              type="checkbox"
              checked={scanner.enabled}
              onChange={(event) => scanner.setEnabled(event.target.checked)}
            />
            <ScanBarcode size={16} aria-hidden />
            {!effectiveCollapsed ? <span>Escáner global</span> : <span>Esc.</span>}
          </label>
          {!effectiveCollapsed ? (
            <details className="scanner-settings">
              <summary>Configurar escáner</summary>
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
            </details>
          ) : null}
        </div>
      </aside>
      {mobileOpen ? <button type="button" className="store-nav-backdrop" aria-label="Cerrar menú" onClick={() => setMobileOpen(false)} /> : null}
    </>
  );
}
