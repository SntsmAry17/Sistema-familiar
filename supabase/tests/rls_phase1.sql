-- Verificación administrativa de la Fase 1.
-- Ejecutar desde SQL Editor con permisos administrativos del proyecto.
-- No usa claves del frontend.

-- 1. Confirmar RLS habilitada.
select schemaname, tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in (
    'profiles',
    'households',
    'household_memberships',
    'workspaces',
    'workspace_memberships'
  )
order by tablename;

-- 2. Listar políticas.
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
order by tablename, policyname;

-- 3. Revisar privilegios de authenticated.
select grantee, table_schema, table_name, privilege_type, column_name
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in (
    'profiles',
    'households',
    'household_memberships',
    'workspaces',
    'workspace_memberships'
  )
  and grantee = 'authenticated'
order by table_name, privilege_type, column_name;

-- 4. Revisar funciones auxiliares y seguridad.
select p.proname, p.prosecdef, pg_get_function_identity_arguments(p.oid) as arguments
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'is_active_profile',
    'is_active_household_member',
    'is_household_admin',
    'has_workspace_access',
    'has_workspace_role'
  )
order by p.proname;

-- 5. Revisar restricciones de espacios personales.
select
  w.id,
  w.household_id,
  w.owner_user_id,
  w.type,
  w.name,
  wm.user_id as membership_user_id,
  wm.role,
  wm.status
from public.workspaces w
left join public.workspace_memberships wm on wm.workspace_id = w.id
where w.type = 'personal'
order by w.created_at;

-- Checklist manual con usuarios ficticios:
-- [ ] Usuario sin membresía no ve workspaces.
-- [ ] Usuario A no ve el workspace personal de usuario B.
-- [ ] Usuario B no puede insertar membresías directamente.
-- [ ] Usuario no puede cambiar su profile.status.
-- [ ] Membresía inactiva bloquea acceso al workspace.
-- [ ] Perfil disabled bloquea acceso protegido.
-- [ ] authenticated no tiene INSERT/UPDATE/DELETE en tablas administrativas.
