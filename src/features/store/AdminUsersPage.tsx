import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Loading } from '../../components/ui';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { readableError } from '../../services/inventoryService';
import type { WorkspaceRole } from '../../types';
import { getWorkspaceRoleLabel } from '../../lib/labels';
import { StoreShell } from './StoreShell';

interface UserAccess {
  membership_id: string;
  workspace_id: string;
  workspace_name: string;
  workspace_type: 'store' | 'family' | 'personal';
  role: WorkspaceRole;
  status: 'active' | 'inactive';
}
interface HouseholdUser {
  id: string;
  name: string;
  email: string | null;
  status: string;
  household_role: string;
  joined_at: string;
  accesses: UserAccess[];
}

const ROLE_OPTIONS: Record<string, WorkspaceRole[]> = {
  store: ['store_admin', 'store_manager', 'store_cashier'],
  family: ['family_admin', 'family_collaborator', 'family_viewer'],
};

export function AdminUsersPage() {
  const [users, setUsers] = useState<HouseholdUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data, error: rpcError } = await supabase!.rpc('list_household_users');
      if (rpcError) throw rpcError;
      setUsers((data ?? []) as HouseholdUser[]);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async (access: UserAccess, userId: string, patch: { role?: WorkspaceRole; status?: 'active' | 'inactive' }) => {
    setError(null);
    try {
      const { error: rpcError } = await supabase!.rpc('save_workspace_membership', {
        workspace_id: access.workspace_id,
        user_id: userId,
        role: patch.role ?? access.role,
        status: patch.status ?? access.status,
      });
      if (rpcError) throw rpcError;
      setNotice('Acceso actualizado.');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  return (
    <StoreShell>
      <div className="store-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Configuración · Administración</p>
            <h2>Usuarios y accesos</h2>
            <p className="muted">Accesos por espacio y rol. Desactivar no borra historial; el último administrador está protegido. Las invitaciones por correo se activarán con la Edge Function programada.</p>
          </div>
        </header>
        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para administrar usuarios.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {loading ? <Loading label="Cargando usuarios…" /> : null}

        <div className="settings-grid">
          {users.map((user) => (
            <Card key={user.id}>
              <h3>{user.name}</h3>
              <ul className="entity-list">
                <li>
                  <div>
                    <strong>{user.email ?? 'Sin correo registrado'}</strong>
                    <span>{user.status === 'active' ? 'Activo' : 'Inactivo'} · rol de hogar: {user.household_role} · desde {user.joined_at.slice(0, 10)}</span>
                  </div>
                </li>
                {user.accesses.map((access) => (
                  <li key={access.membership_id}>
                    <div>
                      <strong>{access.workspace_name}</strong>
                      <span>{access.status === 'active' ? 'Activo' : 'Inactivo'}</span>
                    </div>
                    <div className="button-row">
                      {access.workspace_type === 'personal' ? (
                        <span className="badge">Propietario personal</span>
                      ) : (
                        <>
                          <select value={access.role} onChange={(event) => void save(access, user.id, { role: event.target.value as WorkspaceRole })}>
                            {(ROLE_OPTIONS[access.workspace_type] ?? []).map((role) => <option key={role} value={role}>{getWorkspaceRoleLabel(role)}</option>)}
                          </select>
                          <Button type="button" variant="secondary" onClick={() => void save(access, user.id, { status: access.status === 'active' ? 'inactive' : 'active' })}>
                            {access.status === 'active' ? 'Desactivar' : 'Reactivar'}
                          </Button>
                        </>
                      )}
                    </div>
                  </li>
                ))}
                {user.accesses.length === 0 ? <li><div><strong>Sin espacios autorizados</strong></div></li> : null}
              </ul>
            </Card>
          ))}
        </div>
      </div>
    </StoreShell>
  );
}
