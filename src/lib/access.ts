import type {
  AccessData,
  Workspace,
  WorkspaceMembership,
  WorkspaceType,
} from '../types';

export function getWorkspaceMembership(
  context: Pick<AccessData, 'workspaceMemberships'>,
  workspaceId: string,
): WorkspaceMembership | undefined {
  return context.workspaceMemberships.find(
    (membership) => membership.workspace_id === workspaceId && membership.status === 'active',
  );
}

export const TEST_WORKSPACE_PREFIX = 'test-workspace-';

export function setTestWorkspace(type: WorkspaceType, workspaceId: string | null): void {
  const key = `${TEST_WORKSPACE_PREFIX}${type}`;
  if (workspaceId) {
    window.localStorage.setItem(key, workspaceId);
  } else {
    window.localStorage.removeItem(key);
  }
}

export function clearTestWorkspaces(): void {
  for (const type of ['store', 'family', 'personal'] as WorkspaceType[]) {
    window.localStorage.removeItem(`${TEST_WORKSPACE_PREFIX}${type}`);
  }
}

export function getWorkspaceForType(
  context: Pick<AccessData, 'workspaces' | 'workspaceMemberships'>,
  type: WorkspaceType,
  userId?: string,
): Workspace | undefined {
  const overrideId = window.localStorage.getItem(`${TEST_WORKSPACE_PREFIX}${type}`);
  if (overrideId) {
    const override = context.workspaces.find(
      (workspace) => workspace.id === overrideId && workspace.is_test && workspace.status === 'active',
    );
    if (override && getWorkspaceMembership(context, override.id)) return override;
    window.localStorage.removeItem(`${TEST_WORKSPACE_PREFIX}${type}`);
  }
  return context.workspaces.find((workspace) => {
    if (workspace.is_test) return false;
    if (workspace.type !== type || workspace.status !== 'active') return false;
    if (type === 'personal' && userId && workspace.owner_user_id !== userId) return false;
    return Boolean(getWorkspaceMembership(context, workspace.id));
  });
}

export function canAccessWorkspaceType(
  context: Pick<AccessData, 'workspaces' | 'workspaceMemberships'>,
  type: WorkspaceType,
  userId?: string,
): boolean {
  return Boolean(getWorkspaceForType(context, type, userId));
}
