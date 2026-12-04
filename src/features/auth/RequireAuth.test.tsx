import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContextValue, Profile } from '../../types';
import { RequireAuth } from './RequireAuth';

const mockUseAuth = vi.fn<() => AuthContextValue>();

vi.mock('./AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

const activeProfile: Profile = {
  id: 'user-1',
  display_name: 'Usuario Prueba',
  status: 'active',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

function authValue(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    configured: true,
    user: null,
    session: null,
    profile: null,
    householdMemberships: [],
    workspaceMemberships: [],
    workspaces: [],
    loading: false,
    contextLoading: false,
    contextError: null,
    signOut: vi.fn(async () => undefined),
    refreshContext: vi.fn(async () => undefined),
    ...overrides,
  };
}

function renderProtected() {
  return render(
    <MemoryRouter initialEntries={['/privado']}>
      <Routes>
        <Route path="/login" element={<div>Pantalla de inicio de sesión</div>} />
        <Route element={<RequireAuth />}>
          <Route path="/privado" element={<div>Contenido privado</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('RequireAuth', () => {
  beforeEach(() => {
    mockUseAuth.mockReset();
  });

  it('muestra carga mientras se valida la sesión', () => {
    mockUseAuth.mockReturnValue(authValue({ loading: true }));
    renderProtected();
    expect(screen.getByRole('status')).toHaveTextContent('Cargando');
  });

  it('redirige al inicio de sesión cuando no hay sesión', async () => {
    mockUseAuth.mockReturnValue(authValue());
    renderProtected();
    expect(await screen.findByText('Pantalla de inicio de sesión')).toBeInTheDocument();
  });

  it('permite el acceso con sesión y perfil activo', () => {
    mockUseAuth.mockReturnValue(authValue({
      session: { user: { id: 'user-1' } } as Session,
      profile: activeProfile,
    }));
    renderProtected();
    expect(screen.getByText('Contenido privado')).toBeInTheDocument();
  });
});
