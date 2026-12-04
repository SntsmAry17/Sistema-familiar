import { WorkspaceHome } from '../workspaces/WorkspaceHome';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';

const modules = [
  'Catálogo de productos',
  'Categorías y códigos de barras',
  'Inventario y movimientos',
  'Punto de venta y carrito',
  'Apertura y cierre de caja',
  'Compras y proveedores',
  'Gastos operativos y pérdidas',
  'Ganancias y flujo de efectivo',
  'Estadísticas y reportes comerciales',
];

export function StorePage() {
  const { workspace } = useWorkspaceOutletContext();
  return <WorkspaceHome workspace={workspace} modules={modules} />;
}
