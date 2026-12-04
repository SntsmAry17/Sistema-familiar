import type { HouseholdRole, WorkspaceRole } from '../types';

const householdRoleLabels: Record<HouseholdRole, string> = {
  admin: 'Administrador general',
  member: 'Integrante',
};

const workspaceRoleLabels: Record<WorkspaceRole, string> = {
  store_admin: 'Administrador comercial',
  store_manager: 'Encargado',
  store_cashier: 'Cajero',
  family_admin: 'Administrador familiar',
  family_collaborator: 'Colaborador familiar',
  family_viewer: 'Consulta familiar',
  personal_owner: 'Propietario',
};

export function getHouseholdRoleLabel(role: HouseholdRole): string {
  return householdRoleLabels[role];
}

export function getWorkspaceRoleLabel(role: WorkspaceRole): string {
  return workspaceRoleLabels[role];
}
