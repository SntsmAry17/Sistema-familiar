import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Alert, Button, Field, Loading } from '../../components/ui';
import { appName } from '../../lib/config';
import { isSupabaseConfigured } from '../../lib/supabase';
import { getAuthErrorMessage } from './authErrors';
import { updatePassword } from './authService';
import { useAuth } from './AuthContext';

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const { session, loading: authLoading } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (password !== confirmation) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    setLoading(true);
    try {
      await updatePassword(password);
      setDone(true);
      window.setTimeout(() => navigate('/login', { replace: true }), 1200);
    } catch (submitError) {
      setError(getAuthErrorMessage(submitError));
    } finally {
      setLoading(false);
    }
  }

  const hasSession = Boolean(session);

  if (authLoading) return <Loading label="Validando enlace de recuperación…" />;

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="reset-title">
        <div className="auth-brand">
          <h1 id="reset-title">Nueva contraseña</h1>
          <p>{appName}</p>
        </div>

        {!isSupabaseConfigured || !hasSession ? (
          <Alert tone="error">El enlace no es válido o la aplicación no está configurada.</Alert>
        ) : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {done ? <Alert tone="success">Contraseña actualizada. Redirigiendo…</Alert> : null}

        <form onSubmit={handleSubmit} noValidate>
          <Field label="Nueva contraseña" htmlFor="new-password">
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
          <Field label="Confirmar contraseña" htmlFor="confirm-password">
            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          </Field>
          <Button type="submit" loading={loading} disabled={!isSupabaseConfigured || !hasSession || done}>
            Guardar contraseña
          </Button>
        </form>

        <p className="auth-links">
          <Link to="/login">Volver al inicio de sesión</Link>
        </p>
      </section>
    </main>
  );
}
