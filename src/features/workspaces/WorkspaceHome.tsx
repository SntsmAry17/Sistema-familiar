import { Card } from '../../components/ui';
import type { Workspace } from '../../types';

export function WorkspaceHome({
  workspace,
  modules,
}: {
  workspace: Workspace;
  modules: string[];
}) {
  return (
    <div className="workspace-home">
      <header className="dashboard-heading">
        <div>
          <p className="eyebrow">Panel del espacio</p>
          <h1>{workspace.name}</h1>
          <p className="muted">Los módulos operativos se incorporarán por fases.</p>
        </div>
      </header>

      <section aria-labelledby="pending-modules-title">
        <h2 id="pending-modules-title">Módulos planificados</h2>
        <div className="module-grid">
          {modules.map((moduleName) => (
            <Card key={moduleName} className="module-card">
              <h3>{moduleName}</h3>
              <span className="badge badge-pending">Pendiente de desarrollo</span>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
