import { AppLayout } from '../../layouts/AppLayout';
import { Alert, Button, Card } from '../../components/ui';
import { useAuth } from '../auth/AuthContext';
import { getWorkspaceRoleLabel, getHouseholdRoleLabel } from '../../lib/labels';

export function ProfilePage() {
  const { user, profile, householdMemberships, workspaceMemberships, workspaces, signOut } = useAuth();

  return (
    <AppLayout>
      <div className="profile-page">
        <header className="dashboard-heading">
          <div>
            <p className="eyebrow">Cuenta</p>
            <h1>Mi perfil</h1>
          </div>
        </header>

        <div className="profile-grid">
          <Card>
            <h2>Datos personales</h2>
            <dl className="definition-list">
              <div><dt>Nombre</dt><dd>{profile?.display_name ?? '—'}</dd></div>
              <div><dt>Correo electrónico</dt><dd>{user?.email ?? '—'}</dd></div>
              <div><dt>Estado</dt><dd>{profile?.status === 'disabled' ? 'Deshabilitada' : 'Activa'}</dd></div>
            </dl>
          </Card>

          <Card>
            <h2>Espacios autorizados</h2>
            {workspaces.length === 0 ? (
              <Alert tone="info">No tienes espacios de trabajo activos.</Alert>
            ) : (
              <ul className="entity-list">
                {workspaces.map((workspace) => {
                  const membership = workspaceMemberships.find((item) => item.workspace_id === workspace.id);
                  return (
                    <li key={workspace.id}>
                      <strong>{workspace.name}</strong>
                      <span>{workspace.type === 'store' ? 'Tienda' : workspace.type === 'family' ? 'Familia' : 'Personal'}</span>
                      <em>{membership ? getWorkspaceRoleLabel(membership.role) : 'Sin rol'}</em>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card>
            <h2>Membresías familiares</h2>
            {householdMemberships.length === 0 ? (
              <Alert tone="info">No perteneces a un grupo familiar activo.</Alert>
            ) : (
              <ul className="entity-list">
                {householdMemberships.map((membership) => (
                  <li key={membership.id}>
                    <strong>Grupo familiar</strong>
                    <span>{getHouseholdRoleLabel(membership.role)}</span>
                    <em>{membership.status === 'active' ? 'Activa' : 'Inactiva'}</em>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="button-row">
          <Button type="button" variant="danger" onClick={() => void signOut()}>
            Cerrar sesión
          </Button>
        </div>
      </div>
    </AppLayout>
  );
}
