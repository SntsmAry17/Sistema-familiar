import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Activity,
  ClipboardList,
  HandCoins,
  LayoutDashboard,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  PiggyBank,
  ScanBarcode,
  Tags,
  Target,
  UserRound,
  Wallet,
  ArrowLeftRight,
  type LucideIcon,
} from 'lucide-react';
import type { Workspace, WorkspaceRole } from '../../types';
import { appName } from '../../lib/config';
import { getWorkspaceRoleLabel } from '../../lib/labels';
import { useAuth } from '../auth/AuthContext';

export function canWriteFinance(role?: WorkspaceRole): boolean {
  return role === 'family_admin' || role === 'family_collaborator' || role === 'personal_owner';
}

interface FinanceNavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

export function FinanceNav({ role, workspace }: { role: WorkspaceRole; workspace: Workspace }) {
  const { profile, user, signOut } = useAuth();
  const base = workspace.type === 'family' ? '/app/familia' : '/app/personal';
  const [collapsed, setCollapsed] = useState(() => window.localStorage.getItem(`finance-nav-collapsed-${workspace.type}`) === 'true');
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    window.localStorage.setItem(`finance-nav-collapsed-${workspace.type}`, String(collapsed));
  }, [collapsed, workspace.type]);

  const items: FinanceNavItem[] = [
    { to: `${base}/cuentas`, label: 'Cuentas', icon: Wallet },
    { to: `${base}/movimientos`, label: 'Movimientos', icon: ArrowLeftRight },
    { to: `${base}/presupuestos`, label: 'Presupuestos', icon: ClipboardList },
    { to: `${base}/metas`, label: 'Metas y ahorros', icon: Target },
    { to: `${base}/obligaciones`, label: workspace.type === 'personal' ? 'Compromisos' : 'Obligaciones', icon: HandCoins },
    { to: `${base}/transferencias`, label: 'Con la tienda', icon: ArrowLeftRight },
    { to: `${base}/simulaciones`, label: 'Simulaciones', icon: PiggyBank },
    { to: `${base}/respaldos`, label: 'Respaldos', icon: Tags },
    { to: `${base}/diagnostico`, label: 'Diagnóstico', icon: Activity },
    { to: `${base}/categorias`, label: 'Categorías', icon: Tags },
  ];

  const renderIcon = (Icon: LucideIcon) => <Icon size={18} strokeWidth={1.9} aria-hidden />;

  return (
    <>
      <button
        className="store-nav-toggle button button-secondary"
        type="button"
        onClick={() => setMobileOpen((value) => !value)}
        aria-expanded={mobileOpen}
      >
        <PiggyBank size={18} aria-hidden /> Menú
      </button>
      <aside className={`store-sidebar ${collapsed && !mobileOpen ? 'is-collapsed' : ''} ${mobileOpen ? 'is-open' : ''}`}>
        <div className="store-sidebar-header">
          <div className="store-brand-mark">
            <PiggyBank size={20} aria-hidden />
            {!(collapsed && !mobileOpen) ? (
              <div>
                <strong>{appName}</strong>
                <span>{workspace.name}</span>
              </div>
            ) : null}
          </div>
          <button type="button" className="store-collapse" onClick={() => setCollapsed((value) => !value)} title={collapsed && !mobileOpen ? 'Expandir menú' : 'Contraer menú'}>
            {collapsed && !mobileOpen ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
        </div>
        <nav aria-label="Navegación financiera">
          <div className="store-nav-primary">
            <NavLink to={base} end title="Resumen" onClick={() => setMobileOpen(false)}>
              <LayoutDashboard size={18} aria-hidden />
              <span>Resumen</span>
            </NavLink>
            {items.map((item) => (
              <NavLink key={item.to} to={item.to} title={item.label} onClick={() => setMobileOpen(false)}>
                {renderIcon(item.icon)}
                <span>{item.label}</span>
              </NavLink>
            ))}
          </div>
        </nav>
        <div className="store-sidebar-footer">
          <div className="scanner-panel">
            <label className="scanner-toggle" title="Espacio financiero">
              <ScanBarcode size={16} aria-hidden />
              {!(collapsed && !mobileOpen) ? <span>{workspace.type === 'family' ? 'Familia' : 'Personal'}</span> : null}
            </label>
          </div>
          <details className="store-profile">
            <summary title={profile?.display_name ?? user?.email ?? 'Perfil'} onClick={() => { if (collapsed && !mobileOpen) setCollapsed(false); }}>
              <UserRound size={17} aria-hidden />
              <span>{profile?.display_name ?? user?.email ?? 'Perfil'}</span>
            </summary>
            {!(collapsed && !mobileOpen) ? (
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
