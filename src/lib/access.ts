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

export function getWorkspaceForType(
  context: Pick<AccessData, 'workspaces' | 'workspaceMemberships'>,
  type: WorkspaceType,
  userId?: string,
): Workspace | undefined {
  return context.workspaces.find((workspace) => {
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
