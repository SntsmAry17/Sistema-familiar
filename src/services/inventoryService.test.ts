import { describe, expect, it } from 'vitest';
import { readableError, serviceErrorDetails } from './inventoryService';

describe('readableError', () => {
  it('extrae message, code, details y hint de errores de Supabase', () => {
    const result = readableError({
      message: 'insert or update on table violates foreign key constraint',
      code: '23503',
      details: 'Key is not present in table categories.',
      hint: 'Revisa el identificador relacionado.',
    });

    expect(result).toContain('Algún dato relacionado ya no existe');
    expect(result).toContain('Detalle: Key is not present in table categories.');
    expect(result).toContain('Sugerencia: Revisa el identificador relacionado.');
    expect(result).toContain('Código: 23503');
  });

  it('nunca devuelve un objeto serializado como [object Object]', () => {
    const result = readableError({ code: 'PGRST000' });

    expect(result).not.toContain('[object Object]');
    expect(result).toContain('No se pudo completar la operación en Supabase.');
    expect(result).toContain('Código: PGRST000');
  });

  it('conserva errores normales de JavaScript', () => {
    expect(readableError(new Error('Debes iniciar sesión.'))).toBe('Debes iniciar sesión.');
  });

  it('expone los campos técnicos para depuración', () => {
    expect(serviceErrorDetails({ message: 'Fallo', code: 'X', details: 'D', hint: 'H' })).toEqual({
      message: 'Fallo',
      code: 'X',
      details: 'D',
      hint: 'H',
    });
  });
});
