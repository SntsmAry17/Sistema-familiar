import {
  clearSupabaseAuthTokens,
  setAuthStorageMode,
  supabase,
} from '../../lib/supabase';

export async function signInWithPassword(
  email: string,
  password: string,
  keepSession: boolean,
): Promise<void> {
  if (!supabase) throw new Error('Supabase no está configurado.');

  clearSupabaseAuthTokens();
  setAuthStorageMode(keepSession ? 'local' : 'session');

  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });

  if (error) throw error;
}

export async function sendPasswordReset(email: string): Promise<void> {
  if (!supabase) throw new Error('Supabase no está configurado.');

  const redirectTo = `${window.location.origin}/restablecer`;
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
  if (error) throw error;
}

export async function updatePassword(password: string): Promise<void> {
  if (!supabase) throw new Error('Supabase no está configurado.');

  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
}
