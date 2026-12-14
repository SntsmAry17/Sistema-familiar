import { Link, Outlet, useSearchParams } from 'react-router-dom';
import { Alert } from '../../components/ui';
import { useAuth } from '../auth/AuthContext';
import { getWorkspaceMembership, getWorkspaceForType, setTestWorkspace } from '../../lib/access';
import { WorkspaceLayout } from './WorkspaceLayout';
import type { WorkspaceOutletContext } from './workspaceContext';
import type { WorkspaceType } from '../../types';
import { StoreScannerProvider } from '../store/ScannerContext';
import { StoreCashProvider } from '../store/CashContext';
import { StoreNav } from '../store/StoreNav';
import { FinanceNav } from '../finance/FinanceNav';

export function WorkspaceRoute({ type }: { type: WorkspaceType }) {
  const { user, workspaces, workspaceMemberships } = useAuth();
  const [searchParams] = useSearchParams();
  const requested = searchParams.get('ws');
  if (requested && workspaces.some((workspace) => workspace.id === requested && workspace.is_test)) {
    setTestWorkspace(type, requested);
  }
  const accessContext = { workspaces, workspaceMemberships };
  const workspace = getWorkspaceForType(accessContext, type, user?.id);
  const membership = workspace ? getWorkspaceMembership(accessContext, workspace.id) : undefined;

  if (!workspace || !membership) {
    return (
      <main className="auth-page">
        <section className="auth-card" style={{ width: 'min(560px, 100%)' }}>
          <Alert tone="error">No tienes acceso a este espacio de trabajo.</Alert>
          <Link className="button button-primary" to="/app">Volver al panel</Link>
        </section>
      </main>
    );
  }

  const outletContext: WorkspaceOutletContext = { workspace, role: membership.role };

  const content = (
    <WorkspaceLayout workspace={workspace} role={membership.role}>
      <div className="store-layout">
        {type === 'store' ? (
          <StoreNav role={membership.role} workspace={workspace} />
        ) : (
          <FinanceNav role={membership.role} workspace={workspace} />
        )}
        <div className="store-content">
          <Outlet context={outletContext} />
        </div>
      </div>
    </WorkspaceLayout>
  );

  return type === 'store' ? (
    <StoreScannerProvider workspace={workspace} role={membership.role}>
      <StoreCashProvider workspace={workspace} role={membership.role}>
        {content}
      </StoreCashProvider>
    </StoreScannerProvider>
  ) : content;
}
