import { Link } from 'react-router-dom';
import { Store, Users, UserRound, ArrowRight, type LucideIcon } from 'lucide-react';
import { AppLayout } from '../../layouts/AppLayout';
import { Card } from '../../components/ui';
import { useAuth } from '../auth/AuthContext';
import { canAccessWorkspaceType, getWorkspaceForType } from '../../lib/access';
import { getWorkspaceRoleLabel, getHouseholdRoleLabel } from '../../lib/labels';
import type { WorkspaceType } from '../../types';

const workspaceCards: Array<{
  type: WorkspaceType;
  title: string;
  description: string;
  path: string;
  icon: LucideIcon;
}> = [
  {
    type: 'store',
    title: 'Tienda',
    description: 'Venta diaria, inventario, caja, clientes y pendientes comerciales.',
    path: '/app/tienda',
    icon: Store,
  },
  {
    type: 'family',
    title: 'Familia',
    description: 'Finanzas compartidas del hogar, presupuestos y obligaciones.',
    path: '/app/familia',
    icon: Users,
  },
  {
    type: 'personal',
    title: 'Personal',
    description: 'Ingresos, gastos, metas y proyecciones privadas.',
    path: '/app/personal',
    icon: UserRound,
  },
];

function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] ?? displayName;
}

export function DashboardPage() {
  const { user, profile, householdMemberships, workspaces, workspaceMemberships } = useAuth();
  const accessContext = { workspaces, workspaceMemberships };
  const displayName = profile?.display_name ?? user?.email ?? 'Usuario';

  return (
    <AppLayout>
      <div className="dashboard-page">
        <header className="dashboard-heading">
          <div>
            <p className="eyebrow">Panel principal</p>
            <h1>Hola, {firstName(displayName)}</h1>
            <p className="muted">Selecciona el espacio donde quieres trabajar.</p>
          </div>
          <Link className="button button-secondary" to="/app/perfil">Ver perfil</Link>
        </header>

        {householdMemberships.some((membership) => membership.role === 'admin' && membership.status === 'active') ? (
          <p className="badge badge-admin">Administrador general</p>
        ) : null}

        <div className="workspace-grid" aria-label="Espacios de trabajo">
          {workspaceCards.map((card) => {
            const Icon = card.icon;
            const allowed = canAccessWorkspaceType(accessContext, card.type, user?.id);
            const workspace = getWorkspaceForType(accessContext, card.type, user?.id);
            const membership = workspace
              ? workspaceMemberships.find((item) => item.workspace_id === workspace.id && item.status === 'active')
              : undefined;

            return (
              <Card key={card.type} className={`workspace-card workspace-${card.type}${allowed ? '' : ' is-disabled'}`}>
                <div className="workspace-card-icon"><Icon size={30} strokeWidth={1.8} aria-hidden /></div>
                <div>
                  <h2>{card.title}</h2>
                  <p>{card.description}</p>
                </div>
                {allowed && membership ? <p className="workspace-role">{getWorkspaceRoleLabel(membership.role)}</p> : null}
                {allowed ? (
                  <Link className="button button-primary" to={card.path}>Entrar <ArrowRight size={16} aria-hidden /></Link>
                ) : (
                  <span className="button button-secondary is-static" aria-disabled="true">Sin acceso</span>
                )}
              </Card>
            );
          })}
        </div>

        {householdMemberships.length > 0 ? (
          <section className="membership-summary" aria-label="Membresías familiares">
            <h2>Grupos familiares</h2>
            <ul>
              {householdMemberships.map((membership) => (
                <li key={membership.id}>
                  {getHouseholdRoleLabel(membership.role)} · {membership.status === 'active' ? 'Activa' : 'Inactiva'}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </AppLayout>
  );
}
