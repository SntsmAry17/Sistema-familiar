import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAuthStorageMode,
  clearSupabaseAuthTokens,
  setAuthStorageMode,
  supabaseAuthStorage,
} from './supabase';

describe('almacenamiento de sesión de Supabase', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('usa localStorage cuando la sesión debe mantenerse', () => {
    setAuthStorageMode('local');
    supabaseAuthStorage.setItem('sb-demo-auth-token', 'token-local');

    expect(window.localStorage.getItem('sb-demo-auth-token')).toBe('token-local');
    expect(window.sessionStorage.getItem('sb-demo-auth-token')).toBeNull();
  });

  it('usa sessionStorage cuando no se solicita mantener la sesión', () => {
    setAuthStorageMode('session');
    supabaseAuthStorage.setItem('sb-demo-auth-token', 'token-sesion');

    expect(window.sessionStorage.getItem('sb-demo-auth-token')).toBe('token-sesion');
    expect(window.localStorage.getItem('sb-demo-auth-token')).toBeNull();
  });

  it('elimina tokens de Supabase de ambos almacenamientos', () => {
    window.localStorage.setItem('sb-demo-auth-token', 'token-local');
    window.sessionStorage.setItem('sb-demo-auth-token-code-verifier', 'verifier');
    window.localStorage.setItem('otra-clave', 'conservar');

    clearSupabaseAuthTokens();
    clearAuthStorageMode();

    expect(window.localStorage.getItem('sb-demo-auth-token')).toBeNull();
    expect(window.sessionStorage.getItem('sb-demo-auth-token-code-verifier')).toBeNull();
    expect(window.localStorage.getItem('otra-clave')).toBe('conservar');
  });
});
