import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AccessData,
  HouseholdMembership,
  Profile,
  Workspace,
  WorkspaceMembership,
} from '../types';

export async function fetchAccessContext(
  client: SupabaseClient,
  userId: string,
): Promise<AccessData> {
  const [profileResult, householdResult, workspaceMembershipResult] = await Promise.all([
    client
      .from('profiles')
      .select('id, display_name, status, created_at, updated_at')
      .eq('id', userId)
      .single(),
    client
      .from('household_memberships')
      .select('id, household_id, user_id, role, status, created_at, updated_at')
      .eq('user_id', userId),
    client
      .from('workspace_memberships')
      .select('id, workspace_id, user_id, role, status, created_at, updated_at')
      .eq('user_id', userId),
  ]);

  if (profileResult.error) throw profileResult.error;
  if (householdResult.error) throw householdResult.error;
  if (workspaceMembershipResult.error) throw workspaceMembershipResult.error;
  if (!profileResult.data) throw new Error('No se encontró el perfil del usuario.');

  const profile = profileResult.data as Profile;
  const householdMemberships = (householdResult.data ?? []) as HouseholdMembership[];
  const workspaceMemberships = (workspaceMembershipResult.data ?? []) as WorkspaceMembership[];
  const workspaceIds = workspaceMemberships.map((membership) => membership.workspace_id);

  let workspaces: Workspace[] = [];
  if (workspaceIds.length > 0) {
    const workspaceResult = await client
      .from('workspaces')
      .select('id, household_id, owner_user_id, type, name, status, is_test, created_at, updated_at')
      .in('id', workspaceIds);

    if (workspaceResult.error) throw workspaceResult.error;
    workspaces = (workspaceResult.data ?? []) as Workspace[];
  }

  return {
    profile,
    householdMemberships,
    workspaceMemberships,
    workspaces,
  };
}

export async function createTestWorkspace(
  client: SupabaseClient,
  type: 'store' | 'family' | 'personal',
  name?: string,
): Promise<string> {
  const { data, error } = await client.rpc('create_test_workspace', {
    p_type: type,
    p_name: name ?? null,
  });
  if (error) throw error;
  return (data as { workspace_id: string }).workspace_id;
}

export async function resetTestWorkspace(client: SupabaseClient, workspaceId: string): Promise<void> {
  const { error } = await client.rpc('reset_test_workspace', {
    p_workspace_id: workspaceId,
  });
  if (error) throw error;
}

export interface TestResetPreview {
  workspace_name: string;
  will_delete: Record<string, number> | null;
  will_keep: string[];
}

export async function previewTestReset(client: SupabaseClient, workspaceId: string): Promise<TestResetPreview> {
  const { data, error } = await client.rpc('preview_test_reset', {
    p_workspace_id: workspaceId,
  });
  if (error) throw error;
  return data as TestResetPreview;
}

export async function seedTestWorkspace(client: SupabaseClient, workspaceId: string): Promise<void> {
  const { error } = await client.rpc('seed_test_workspace', {
    p_workspace_id: workspaceId,
  });
  if (error) throw error;
}
