import { Navigate, Outlet } from 'react-router-dom';
import { Alert, Button, Loading } from '../../components/ui';
import { useAuth } from './AuthContext';

export function RequireAuth() {
  const {
    configured,
    loading,
    contextLoading,
    contextError,
    session,
    profile,
    signOut,
    refreshContext,
  } = useAuth();

  if (!configured) {
    return (
      <main className="auth-page">
        <section className="auth-card">
          <Alert tone="error">
            La plataforma no está configurada. Revisa las variables de entorno de Supabase.
          </Alert>
        </section>
      </main>
    );
  }

  if (loading || contextLoading) return <Loading />;

  if (!session) return <Navigate to="/login" replace />;

  if (contextError) {
    return (
      <main className="auth-page">
        <section className="auth-card" style={{ width: 'min(520px, 100%)' }}>
          <Alert tone="error">{contextError}</Alert>
          <div className="button-row">
            <Button type="button" onClick={() => void refreshContext()}>Reintentar</Button>
            <Button type="button" variant="secondary" onClick={() => void signOut()}>
              Cerrar sesión
            </Button>
          </div>
        </section>
      </main>
    );
  }

  if (profile?.status === 'disabled') {
    return (
      <main className="auth-page">
        <section className="auth-card" style={{ width: 'min(520px, 100%)' }}>
          <Alert tone="error">La cuenta está deshabilitada. Contacta al administrador.</Alert>
          <Button type="button" variant="secondary" onClick={() => void signOut()}>
            Cerrar sesión
          </Button>
        </section>
      </main>
    );
  }

  if (!profile) {
    return (
      <main className="auth-page">
        <section className="auth-card" style={{ width: 'min(520px, 100%)' }}>
          <Alert tone="error">No se pudo cargar el perfil del usuario.</Alert>
          <Button type="button" variant="secondary" onClick={() => void signOut()}>
            Cerrar sesión
          </Button>
        </section>
      </main>
    );
  }

  return <Outlet />;
}
