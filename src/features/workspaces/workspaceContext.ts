import { useOutletContext } from 'react-router-dom';
import type { Workspace, WorkspaceRole } from '../../types';

export interface WorkspaceOutletContext {
  workspace: Workspace;
  role: WorkspaceRole;
}

export function useWorkspaceOutletContext(): WorkspaceOutletContext {
  return useOutletContext<WorkspaceOutletContext>();
}
