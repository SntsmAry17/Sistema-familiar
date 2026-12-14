import { useEffect, useMemo, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Activity,
  BarChart3,
  Bell,
  Boxes,
  ChevronDown,
  ClipboardList,
  HandCoins,
  History,
  LogOut,
  LayoutDashboard,
  ListTodo,
  PackagePlus,
  PanelLeftClose,
  PanelLeftOpen,
  ReceiptText,
  ScanBarcode,
  Settings,
  ShoppingCart,
  Store,
  Tags,
  Truck,
  UserRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { canManageInventory } from '../../lib/inventory';
import { canManageCash } from '../../lib/pos';
import type { Workspace, WorkspaceRole } from '../../types';
import { appName } from '../../lib/config';
import { getWorkspaceRoleLabel } from '../../lib/labels';
import { useAuth } from '../auth/AuthContext';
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

const DIRECT_ITEMS: NavItem[] = [
  { to: '/app/tienda/catalogo', label: 'Inventario', icon: Boxes },
  { to: '/app/tienda/caja', label: 'Caja y fondos', icon: Wallet },
  { to: '/app/tienda/agenda', label: 'Agenda', icon: ClipboardList },
];

const GROUPS: NavGroup[] = [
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
    id: 'purchases',
    label: 'Compras',
    icon: Truck,
    items: [
      { to: '/app/tienda/proveedores', label: 'Proveedores', icon: Truck, manageOnly: true },
      { to: '/app/tienda/pedidos', label: 'Pedidos', icon: ClipboardList, manageOnly: true },
      { to: '/app/tienda/compras', label: 'Compras', icon: PackagePlus, manageOnly: true },
      { to: '/app/tienda/cuentas-por-pagar', label: 'Cuentas por pagar', icon: HandCoins, manageOnly: true },
      { to: '/app/tienda/contabilidad', label: 'Contabilidad', icon: ReceiptText },
      { to: '/app/tienda/estadisticas', label: 'Estadísticas', icon: BarChart3 },
    ],
  },
  {
    id: 'settings',
    label: 'Configuración',
    icon: Settings,
    items: [
      { to: '/app/tienda/categorias', label: 'Categorías y unidades', icon: Tags, manageOnly: true },
      { to: '/app/tienda/pos/tarjetas', label: 'Tarjetas de venta', icon: ListTodo, manageOnly: true },
      { to: '/app/tienda/respaldos', label: 'Respaldos', icon: Boxes, manageOnly: true },
      { to: '/app/tienda/diagnostico', label: 'Diagnóstico', icon: Activity, manageOnly: true },
      { to: '/app/tienda/administracion', label: 'Usuarios y accesos', icon: UserRound, manageOnly: true },
    ],
  },
];

function storedGroups(): Record<string, boolean> {
  try {
    const stored = window.localStorage.getItem('store-nav-groups-v3');
    return stored ? JSON.parse(stored) as Record<string, boolean> : { sales: true, purchases: true, settings: true };
  } catch {
    return { sales: true, purchases: true, settings: true };
  }
}

export function StoreNav({ role, workspace }: { role: WorkspaceRole; workspace: Workspace }) {
  const scanner = useStoreScanner();
  const { profile, user, signOut } = useAuth();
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
    window.localStorage.setItem('store-nav-groups-v3', JSON.stringify(openGroups));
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
          <div className="store-brand-mark">
            <Store size={20} aria-hidden />
            {!effectiveCollapsed ? (
              <div>
                <strong>{appName}</strong>
                <span>{workspace.name}</span>
              </div>
            ) : null}
          </div>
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
            {DIRECT_ITEMS.map(renderLink)}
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
        <div className="store-sidebar-footer">
          <NavLink className="store-footer-link" to="/app/tienda/agenda" title="Pendientes" onClick={() => setMobileOpen(false)}>
            <Bell size={17} aria-hidden />
            <span>Pendientes</span>
          </NavLink>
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
          <details className="store-profile">
            <summary title={profile?.display_name ?? user?.email ?? 'Perfil'} onClick={() => { if (effectiveCollapsed) setCollapsed(false); }}>
              <UserRound size={17} aria-hidden />
              <span>{profile?.display_name ?? user?.email ?? 'Perfil'}</span>
            </summary>
            {!effectiveCollapsed ? (
              <div className="store-profile-menu">
                <p className="store-profile-name">{profile?.display_name ?? user?.email ?? 'Perfil'}</p>
                <p className="store-profile-role">{getWorkspaceRoleLabel(role)}</p>
                <Link to="/app" onClick={() => setMobileOpen(false)}>Cambiar de espacio</Link>
                <button type="button" onClick={() => void signOut()}>
                  <LogOut size={15} aria-hidden /> Salir
                </button>
              </div>
            ) : null}
          </details>
        </div>
      </aside>
      {mobileOpen ? <button type="button" className="store-nav-backdrop" aria-label="Cerrar menú" onClick={() => setMobileOpen(false)} /> : null}
    </>
  );
}
