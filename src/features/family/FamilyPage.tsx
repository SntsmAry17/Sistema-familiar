import { WorkspaceHome } from '../workspaces/WorkspaceHome';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';

const modules = [
  'Ingresos familiares',
  'Egresos y clasificación',
  'Cuentas de efectivo y bancarias',
  'Presupuestos',
  'Deudas y cuotas pendientes',
  'Calendario de pagos',
  'Fondos de ahorro y metas',
  'Transferencias autorizadas',
  'Estadísticas y proyecciones',
];

export function FamilyPage() {
  const { workspace } = useWorkspaceOutletContext();
  return <WorkspaceHome workspace={workspace} modules={modules} />;
}
