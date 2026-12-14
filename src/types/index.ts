import type { Session, User } from '@supabase/supabase-js';

export type AccountStatus = 'active' | 'disabled';
export type MembershipStatus = 'active' | 'inactive';
export type EntityStatus = 'active' | 'inactive';
export type HouseholdRole = 'admin' | 'member';
export type WorkspaceType = 'store' | 'family' | 'personal';
export type WorkspaceRole =
  | 'store_admin'
  | 'store_manager'
  | 'store_cashier'
  | 'family_admin'
  | 'family_collaborator'
  | 'family_viewer'
  | 'personal_owner';

export interface Profile {
  id: string;
  display_name: string;
  status: AccountStatus;
  created_at: string;
  updated_at: string;
}

export interface Household {
  id: string;
  name: string;
  currency: string;
  timezone: string;
  status: EntityStatus;
  created_at: string;
  updated_at: string;
}

export interface HouseholdMembership {
  id: string;
  household_id: string;
  user_id: string;
  role: HouseholdRole;
  status: MembershipStatus;
  created_at: string;
  updated_at: string;
}

export interface Workspace {
  id: string;
  household_id: string;
  owner_user_id: string | null;
  type: WorkspaceType;
  name: string;
  status: EntityStatus;
  is_test: boolean;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceMembership {
  id: string;
  workspace_id: string;
  user_id: string;
  role: WorkspaceRole;
  status: MembershipStatus;
  created_at: string;
  updated_at: string;
}

export interface AccessData {
  profile: Profile;
  householdMemberships: HouseholdMembership[];
  workspaceMemberships: WorkspaceMembership[];
  workspaces: Workspace[];
}

export interface AuthContextValue {
  configured: boolean;
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  householdMemberships: HouseholdMembership[];
  workspaceMemberships: WorkspaceMembership[];
  workspaces: Workspace[];
  loading: boolean;
  contextLoading: boolean;
  contextError: string | null;
  signOut: () => Promise<void>;
  refreshContext: () => Promise<void>;
}

export * from './inventory';
export * from './commercial';
export * from './finance';

export interface WorkspaceBackup {
  id: string;
  workspace_id: string;
  label: string;
  created_by: string;
  created_at: string;
}
