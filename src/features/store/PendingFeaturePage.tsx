import { useParams } from 'react-router-dom';
import { Card } from '../../components/ui';
import { StoreShell } from './StoreShell';

const LABELS: Record<string, string> = {
  arqueo: 'Arqueo avanzado',
  compras: 'Lista de compras',
  recordatorios: 'Recordatorios',
  proveedores: 'Proveedores',
  pedidos: 'Pedidos',
  recepcion: 'Recepción de mercancía',
  'compras-futuras': 'Compras',
  ingresos: 'Ingresos y gastos',
  ganancias: 'Ganancias',
  flujo: 'Flujo de efectivo',
  recargas: 'Recargas telefónicas',
  resumen: 'Resumen comercial',
  'mas-vendidos': 'Productos más vendidos',
  rentabilidad: 'Rentabilidad',
};

export function PendingFeaturePage() {
  const { feature = 'modulo' } = useParams();
  const label = LABELS[feature] ?? 'Módulo comercial';
  return (
    <StoreShell>
      <Card className="pending-feature">
        <p className="eyebrow">Pendiente</p>
        <h2>{label}</h2>
        <p className="muted">Esta funcionalidad está prevista para una fase posterior. La navegación ya está preparada, pero no registra operaciones todavía.</p>
      </Card>
    </StoreShell>
  );
}
