import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Alert, Button, Field } from '../../components/ui';
import { appName } from '../../lib/config';
import { isSupabaseConfigured } from '../../lib/supabase';
import { getAuthErrorMessage } from './authErrors';
import { signInWithPassword } from './authService';

export function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [keepSession, setKeepSession] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);

    try {
      await signInWithPassword(email, password, keepSession);
      navigate('/app', { replace: true });
    } catch (submitError) {
      setError(getAuthErrorMessage(submitError));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="login-title">
        <div className="auth-brand">
          <h1 id="login-title">{appName}</h1>
          <p>Acceso privado para integrantes autorizados.</p>
        </div>

        {!isSupabaseConfigured ? (
          <Alert tone="error">
            La aplicación no está configurada. Completa las variables de entorno de Supabase.
          </Alert>
        ) : null}
        {error ? <Alert tone="error">{error}</Alert> : null}

        <form onSubmit={handleSubmit} noValidate>
          <Field label="Correo electrónico" htmlFor="email">
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>

          <Field label="Contraseña" htmlFor="password">
            <div className="password-field">
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                aria-pressed={showPassword}
              >
                {showPassword ? 'Ocultar' : 'Mostrar'}
              </button>
            </div>
          </Field>

          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={keepSession}
              onChange={(event) => setKeepSession(event.target.checked)}
            />
            Mantener sesión iniciada en este dispositivo
          </label>

          <Button type="submit" loading={loading} disabled={!isSupabaseConfigured}>
            Iniciar sesión
          </Button>
        </form>

        <p className="auth-links">
          <Link to="/recuperar">Recuperar contraseña</Link>
        </p>
      </section>
    </main>
  );
}
