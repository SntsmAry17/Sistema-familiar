import { FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Store, Users, UserRound, ArrowRight, FlaskConical, type LucideIcon } from 'lucide-react';
import { AppLayout } from '../../layouts/AppLayout';
import { Alert, Button, Card, Field } from '../../components/ui';
import { useAuth } from '../auth/AuthContext';
import { canAccessWorkspaceType, clearTestWorkspaces, getWorkspaceForType } from '../../lib/access';
import { getWorkspaceRoleLabel, getHouseholdRoleLabel } from '../../lib/labels';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { createTestWorkspace, previewTestReset, resetTestWorkspace, seedTestWorkspace } from '../../services/accessService';
import { readableError } from '../../services/inventoryService';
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

const TEST_TYPE_LABELS: Record<string, string> = {
  store: 'Tienda de pruebas',
  family: 'Familia de pruebas',
  personal: 'Personal de pruebas',
};

const TEST_TYPE_PATHS: Record<string, string> = {
  store: '/app/tienda',
  family: '/app/familia',
  personal: '/app/personal',
};

export function DashboardPage() {
  const { user, profile, householdMemberships, workspaces, workspaceMemberships, refreshContext } = useAuth();
  const accessContext = { workspaces, workspaceMemberships };
  const displayName = profile?.display_name ?? user?.email ?? 'Usuario';
  const isAdmin = householdMemberships.some((membership) => membership.role === 'admin' && membership.status === 'active');
  const testWorkspaces = workspaces.filter((workspace) => workspace.is_test && workspace.status === 'active');
  const [testType, setTestType] = useState<'store' | 'family' | 'personal'>('store');
  const [testName, setTestName] = useState('');
  const [testError, setTestError] = useState<string | null>(null);
  const [testNotice, setTestNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    clearTestWorkspaces();
  }, []);

  const createTest = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    setTestError(null);
    setBusy(true);
    try {
      await createTestWorkspace(supabase, testType, testName || undefined);
      setTestNotice('Espacio de pruebas creado.');
      setTestName('');
      await refreshContext();
    } catch (err) {
      setTestError(readableError(err));
    } finally {
      setBusy(false);
    }
  };

  const resetTest = async (workspaceId: string, workspaceName: string) => {
    if (!supabase) return;
    try {
      const preview = await previewTestReset(supabase, workspaceId);
      const rows = Object.entries(preview.will_delete ?? {}).map(([name, count]) => `${name}: ${count}`).join(', ');
      const answer = window.prompt(
        `MODO DE PRUEBAS — Reinicio de «${workspaceName}».\n` +
        `Se eliminarán: ${rows || 'sin registros operativos'}.\n` +
        `Se conservarán: ${preview.will_keep.join(', ')}.\n` +
        `Escribe REINICIAR PRUEBAS para confirmar.`,
      );
      if (answer !== 'REINICIAR PRUEBAS') return;
    } catch (err) {
      setTestError(readableError(err));
      return;
    }
    setTestError(null);
    setBusy(true);
    try {
      await resetTestWorkspace(supabase, workspaceId);
      setTestNotice('Espacio de pruebas reiniciado.');
      await refreshContext();
    } catch (err) {
      setTestError(readableError(err));
    } finally {
      setBusy(false);
    }
  };

  const seedTest = async (workspaceId: string) => {
    if (!supabase) return;
    setTestError(null);
    setBusy(true);
    try {
      await seedTestWorkspace(supabase, workspaceId);
      setTestNotice('Datos ficticios generados en el espacio de pruebas.');
      await refreshContext();
    } catch (err) {
      setTestError(readableError(err));
    } finally {
      setBusy(false);
    }
  };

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

        {isAdmin && isSupabaseConfigured ? (
          <section className="membership-summary" aria-label="Entorno de pruebas">
            <h2><FlaskConical size={18} aria-hidden /> Entorno de pruebas</h2>
            <p className="muted">Espacios aislados para probar sin afectar los datos reales. El reinicio borra los datos operativos conservando la configuración.</p>
            {testError ? <Alert tone="error">{testError}</Alert> : null}
            {testNotice ? <Alert tone="success">{testNotice}</Alert> : null}
            <ul className="entity-list">
              {testWorkspaces.map((workspace) => (
                <li key={workspace.id}>
                  <div>
                    <strong>{workspace.name}</strong>
                    <span className="badge badge-admin">MODO DE PRUEBAS</span>
                    <span>{TEST_TYPE_LABELS[workspace.type] ?? workspace.type}</span>
                  </div>
                  <div className="button-row">
                    <Link className="button button-secondary" to={`${TEST_TYPE_PATHS[workspace.type]}?ws=${workspace.id}`}>Entrar</Link>
                    <Button type="button" variant="secondary" disabled={busy} onClick={() => void seedTest(workspace.id)}>Datos ficticios</Button>
                    <Button type="button" variant="secondary" disabled={busy} onClick={() => void resetTest(workspace.id, workspace.name)}>Reiniciar</Button>
                  </div>
                </li>
              ))}
              {testWorkspaces.length === 0 ? <li><div><strong>Sin espacios de pruebas</strong><span>Crea uno para ensayar operaciones sin riesgo.</span></div></li> : null}
            </ul>
            <form className="button-row" onSubmit={createTest}>
              <Field label="Tipo" htmlFor="test-type">
                <select id="test-type" value={testType} onChange={(event) => setTestType(event.target.value as 'store' | 'family' | 'personal')}>
                  <option value="store">Tienda</option>
                  <option value="family">Familia</option>
                  <option value="personal">Personal</option>
                </select>
              </Field>
              <Field label="Nombre" htmlFor="test-name"><input id="test-name" value={testName} onChange={(event) => setTestName(event.target.value)} placeholder="Espacio de pruebas" /></Field>
              <Button type="submit" variant="secondary" disabled={busy}>Crear espacio de pruebas</Button>
            </form>
          </section>
        ) : null}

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
