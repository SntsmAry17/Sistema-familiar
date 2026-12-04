import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Field } from '../../components/ui';
import { appName } from '../../lib/config';
import { isSupabaseConfigured } from '../../lib/supabase';
import { getAuthErrorMessage } from './authErrors';
import { sendPasswordReset } from './authService';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);

    try {
      await sendPasswordReset(email);
      setSent(true);
    } catch (submitError) {
      setError(getAuthErrorMessage(submitError));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="forgot-title">
        <div className="auth-brand">
          <h1 id="forgot-title">Recuperar contraseña</h1>
          <p>{appName}</p>
        </div>

        {!isSupabaseConfigured ? (
          <Alert tone="error">La aplicación no está configurada.</Alert>
        ) : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {sent ? (
          <Alert tone="success">
            Si el correo está registrado, recibirás un enlace para establecer una nueva contraseña.
          </Alert>
        ) : null}

        <form onSubmit={handleSubmit} noValidate>
          <Field label="Correo electrónico" htmlFor="reset-email">
            <input
              id="reset-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
          <Button type="submit" loading={loading} disabled={!isSupabaseConfigured || sent}>
            Enviar enlace
          </Button>
        </form>

        <p className="auth-links">
          <Link to="/login">Volver al inicio de sesión</Link>
        </p>
      </section>
    </main>
  );
}
