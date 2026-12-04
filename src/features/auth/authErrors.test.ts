import { describe, expect, it } from 'vitest';
import { getAuthErrorMessage } from './authErrors';

describe('mensajes de autenticación', () => {
  it('traduce credenciales incorrectas', () => {
    expect(getAuthErrorMessage(new Error('Invalid login credentials')))
      .toBe('Correo electrónico o contraseña incorrectos.');
  });

  it('traduce sesiones expiradas', () => {
    expect(getAuthErrorMessage(new Error('JWT expired')))
      .toBe('La sesión ya no es válida. Inicia sesión nuevamente.');
  });

  it('devuelve un mensaje genérico para errores desconocidos', () => {
    expect(getAuthErrorMessage(new Error('error inesperado')))
      .toBe('No se pudo completar la operación. Inténtalo de nuevo.');
  });
});
