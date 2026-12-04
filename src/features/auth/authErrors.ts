export function getAuthErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const normalized = message.toLowerCase();

  if (normalized.includes('invalid login credentials')) {
    return 'Correo electrónico o contraseña incorrectos.';
  }
  if (normalized.includes('email not confirmed')) {
    return 'La cuenta aún no ha sido confirmada. Contacta al administrador.';
  }
  if (normalized.includes('user already registered')) {
    return 'Ya existe una cuenta con ese correo electrónico.';
  }
  if (normalized.includes('password should be') || normalized.includes('password is too short')) {
    return 'La contraseña no cumple los requisitos mínimos.';
  }
  if (normalized.includes('same as the old password')) {
    return 'La nueva contraseña debe ser diferente de la anterior.';
  }
  if (normalized.includes('session') && (normalized.includes('expired') || normalized.includes('invalid'))) {
    return 'La sesión expiró o fue revocada. Inicia sesión nuevamente.';
  }
  if (normalized.includes('jwt') || normalized.includes('refresh token')) {
    return 'La sesión ya no es válida. Inicia sesión nuevamente.';
  }
  if (normalized.includes('rate limit') || normalized.includes('too many requests')) {
    return 'Demasiados intentos. Espera un momento e inténtalo de nuevo.';
  }
  if (normalized.includes('network') || normalized.includes('fetch') || normalized.includes('failed to fetch')) {
    return 'No se pudo conectar con el servicio. Revisa tu conexión e inténtalo de nuevo.';
  }
  if (normalized.includes('redirect')) {
    return 'El enlace de recuperación no es válido o ya expiró.';
  }
  return 'No se pudo completar la operación. Inténtalo de nuevo.';
}
