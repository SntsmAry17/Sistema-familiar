import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Bell, UserRound } from 'lucide-react';
import { appName } from '../../lib/config';
import { useAuth } from '../auth/AuthContext';
import { WorkspaceIcon } from '../../components/WorkspaceIcon';
import type { Workspace, WorkspaceRole } from '../../types';
import { getWorkspaceRoleLabel } from '../../lib/labels';

export function WorkspaceLayout({
  workspace,
  role,
  children,
}: {
  workspace: Workspace;
  role: WorkspaceRole;
  children: ReactNode;
}) {
  const { signOut } = useAuth();
  const typeLabel = workspace.type === 'store' ? 'Tienda' : workspace.type === 'family' ? 'Familia' : 'Personal';
  const pendingPath = workspace.type === 'store' ? '/app/tienda/agenda' : '/app';

  return (
    <div className={`workspace-shell workspace-shell-${workspace.type}`}>
      {workspace.type !== 'store' ? <header className="workspace-header">
        <div className="workspace-title">
          <WorkspaceIcon type={workspace.type} size={24} />
          <div>
            <Link to="/app" className="workspace-back">{appName}</Link>
            <h1>{workspace.name}</h1>
          </div>
        </div>
        <div className="workspace-meta">
          <span className="badge">{typeLabel}</span>
          <span className="badge badge-role">{getWorkspaceRoleLabel(role)}</span>
          <Link className="button button-ghost" to={pendingPath} title="Pendientes"><Bell size={16} aria-hidden /> Pendientes</Link>
          <Link className="button button-ghost" to="/app/perfil" title="Perfil"><UserRound size={16} aria-hidden /> Perfil</Link>
          <Link className="button button-ghost" to="/app">Cambiar de espacio</Link>
          <button type="button" className="button button-ghost" onClick={() => void signOut()}>
            Salir
          </button>
        </div>
      </header> : null}
      <main className="workspace-main">{children}</main>
    </div>
  );
}
