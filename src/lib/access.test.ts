import { describe, expect, it } from 'vitest';
import { canAccessWorkspaceType, getWorkspaceForType } from './access';
import type { Workspace, WorkspaceMembership } from '../types';

const userId = 'user-1';
const otherUserId = 'user-2';

function workspace(overrides: Partial<Workspace>): Workspace {
  return {
    id: 'workspace-1',
    household_id: 'household-1',
    owner_user_id: null,
    type: 'store',
    name: 'Tienda',
    status: 'active',
    is_test: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function membership(overrides: Partial<WorkspaceMembership>): WorkspaceMembership {
  return {
    id: 'membership-1',
    workspace_id: 'workspace-1',
    user_id: userId,
    role: 'store_cashier',
    status: 'active',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('autorización de espacios de trabajo', () => {
  it('permite acceder a un espacio comercial con membresía activa', () => {
    const context = {
      workspaces: [workspace({})],
      workspaceMemberships: [membership({})],
    };

    expect(canAccessWorkspaceType(context, 'store', userId)).toBe(true);
    expect(getWorkspaceForType(context, 'store', userId)?.id).toBe('workspace-1');
  });

  it('bloquea el acceso cuando la membresía está inactiva', () => {
    const context = {
      workspaces: [workspace({})],
      workspaceMemberships: [membership({ status: 'inactive' })],
    };

    expect(canAccessWorkspaceType(context, 'store', userId)).toBe(false);
  });

  it('bloquea el espacio personal de otro usuario aunque exista una membresía', () => {
    const context = {
      workspaces: [workspace({
        id: 'personal-other',
        type: 'personal',
        name: 'Personal de otro',
        owner_user_id: otherUserId,
      })],
      workspaceMemberships: [membership({
        workspace_id: 'personal-other',
        role: 'personal_owner',
      })],
    };

    expect(canAccessWorkspaceType(context, 'personal', userId)).toBe(false);
    expect(getWorkspaceForType(context, 'personal', userId)).toBeUndefined();
  });

  it('permite el espacio personal únicamente a su propietario', () => {
    const context = {
      workspaces: [workspace({
        id: 'personal-own',
        type: 'personal',
        name: 'Personal propio',
        owner_user_id: userId,
      })],
      workspaceMemberships: [membership({
        workspace_id: 'personal-own',
        role: 'personal_owner',
      })],
    };

    expect(canAccessWorkspaceType(context, 'personal', userId)).toBe(true);
    expect(canAccessWorkspaceType(context, 'personal', otherUserId)).toBe(false);
  });
});
