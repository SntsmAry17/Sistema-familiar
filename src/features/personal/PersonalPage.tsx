import { WorkspaceHome } from '../workspaces/WorkspaceHome';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';

const modules = [
  'Ingresos personales',
  'Remuneraciones desde la tienda',
  'Gastos personales',
  'Presupuestos',
  'Deudas y cuotas',
  'Fondos de ahorro y metas',
  'Historial y estadísticas',
  'Simulador de remuneraciones',
];

export function PersonalPage() {
  const { workspace } = useWorkspaceOutletContext();
  return <WorkspaceHome workspace={workspace} modules={modules} />;
}
