import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

const AUTH_STORAGE_MODE_KEY = 'gestion-integral-auth-storage-mode';
export type AuthStorageMode = 'local' | 'session';

export function setAuthStorageMode(mode: AuthStorageMode): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(AUTH_STORAGE_MODE_KEY, mode);
}

export function clearAuthStorageMode(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(AUTH_STORAGE_MODE_KEY);
}

function getAuthStorageMode(): AuthStorageMode {
  if (typeof window === 'undefined') return 'local';
  return window.localStorage.getItem(AUTH_STORAGE_MODE_KEY) === 'session' ? 'session' : 'local';
}

function getActiveStorage(): Storage {
  if (typeof window === 'undefined') return {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
    clear: () => undefined,
    key: () => null,
    length: 0,
  };
  return getAuthStorageMode() === 'session' ? window.sessionStorage : window.localStorage;
}

export const supabaseAuthStorage = {
  getItem: (key: string) => getActiveStorage().getItem(key),
  setItem: (key: string, value: string) => getActiveStorage().setItem(key, value),
  removeItem: (key: string) => getActiveStorage().removeItem(key),
};

export function clearSupabaseAuthTokens(): void {
  if (typeof window === 'undefined') return;
  for (const storage of [window.localStorage, window.sessionStorage]) {
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key && key.startsWith('sb-')) keys.push(key);
    }
    keys.forEach((key) => storage.removeItem(key));
  }
}

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl as string, supabaseAnonKey as string, {
      auth: {
        storage: supabaseAuthStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    })
  : null;
