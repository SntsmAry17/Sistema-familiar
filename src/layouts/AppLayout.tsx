import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { appName } from '../lib/config';
import { useAuth } from '../features/auth/AuthContext';

export function AppLayout({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();

  return (
    <div className="app-shell">
      <header className="app-header">
        <Link to="/app" className="brand">{appName}</Link>
        <nav className="app-nav" aria-label="Navegación principal">
          <Link to="/app">Panel</Link>
          <Link to="/app/perfil">Perfil</Link>
        </nav>
        <div className="app-user">
          <span>{user?.email}</span>
          <button type="button" className="button button-ghost" onClick={() => void signOut()}>
            Cerrar sesión
          </button>
        </div>
      </header>
      <main className="app-main">{children}</main>
    </div>
  );
}
