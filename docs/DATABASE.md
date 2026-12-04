# Base de datos

## Enfoque

El modelo inicial se organiza alrededor de un grupo familiar (`households`), espacios de trabajo (`workspaces`) y membresías (`workspace_memberships`). Esto permite que el acceso sea independiente por espacio y no heredado automáticamente desde el hogar.

La migración se encuentra en:

- `supabase/migrations/20261203000000_foundation.sql`

El procedimiento controlado de inicialización se encuentra en:

- `supabase/bootstrap.sql`

## Enumeraciones

| Enum | Valores | Uso |
|---|---|---|
| `account_status` | `active`, `disabled` | Estado del perfil |
| `membership_status` | `active`, `inactive` | Estado de membresías |
| `entity_status` | `active`, `inactive` | Hogares y workspaces |
| `household_role` | `admin`, `member` | Administración general |
| `workspace_type` | `store`, `family`, `personal` | Tipo de espacio |
| `workspace_role` | `store_admin`, `store_manager`, `store_cashier`, `family_admin`, `family_collaborator`, `family_viewer`, `personal_owner` | Rol por espacio |

## Tablas

### `public.profiles`

- `id uuid PK` → `auth.users(id)` `on delete cascade`
- `display_name text NOT NULL`
- `status account_status NOT NULL DEFAULT active`
- `created_at timestamptz`
- `updated_at timestamptz`

Un trigger crea el perfil automáticamente cuando Supabase Auth crea un usuario.

### `public.households`

- `id uuid PK`
- `name text NOT NULL`
- `currency char(3) NOT NULL DEFAULT 'USD'`
- `timezone text NOT NULL DEFAULT 'America/El_Salvador'`
- `status entity_status`
- `created_at`, `updated_at`

### `public.household_memberships`

- `id uuid PK`
- `household_id uuid FK` → `households`
- `user_id uuid FK` → `auth.users`
- `role household_role`
- `status membership_status`
- `unique(household_id, user_id)`

Este rol administra integrantes y configuración general, pero **no concede acceso a workspaces** ni a finanzas personales ajenas.

### `public.workspaces`

- `id uuid PK`
- `household_id uuid FK` → `households`
- `owner_user_id uuid FK` → `auth.users`, nullable
- `type workspace_type`
- `name text`
- `status entity_status`
- `created_at`, `updated_at`

Restricciones:

- `owner_user_id` es obligatorio si `type = personal`.
- Un índice único permite una tienda por hogar.
- Un índice único permite un espacio familiar por hogar.
- Un índice único permite un espacio personal por propietario dentro de un hogar.

### `public.workspace_memberships`

- `id uuid PK`
- `workspace_id uuid FK` → `workspaces`
- `user_id uuid FK` → `auth.users`
- `role workspace_role`
- `status membership_status`
- `unique(workspace_id, user_id)`

Un trigger valida que el rol corresponda al tipo de workspace y que el único miembro de un espacio personal sea su propietario.

## Índices justificados

- `household_memberships(user_id, status)` y `(household_id, status)` para autorización.
- `workspace_memberships(user_id, status)` y `(workspace_id, status)` para acceso por workspace.
- `workspaces(household_id, type)` para localizar espacios de un hogar.
- `workspaces(owner_user_id)` para resolver espacios personales.

## Funciones auxiliares

- `is_active_profile()` — verifica que el usuario autenticado tenga perfil activo.
- `is_active_household_member(uuid)` — verifica membresía familiar activa.
- `is_household_admin(uuid)` — verifica administrador general activo.
- `has_workspace_access(uuid)` — verifica workspace activo, membresía activa, perfil activo y propietario correcto para personal.
- `has_workspace_role(uuid, workspace_role[])` — verificación futura de permisos por rol.

Todas son `security definer`, `stable`, con `search_path` explícito y `grant execute` solo a `authenticated`. Se usan en políticas RLS para evitar recursión.

## RLS y permisos de tabla

RLS está habilitado en todas las tablas de dominio.

Permisos `authenticated`:

- `profiles`: `SELECT` y `UPDATE(display_name)` únicamente.
- `households`, `household_memberships`, `workspaces`, `workspace_memberships`: `SELECT` únicamente.

No hay `INSERT`, `UPDATE` ni `DELETE` directos para `anon` o `authenticated`, salvo `profiles.display_name`. La administración de integrantes se realiza por procedimientos controlados o funciones futuras con validación explícita.

### Políticas

- `profiles_select_own`: el usuario solo ve su propio perfil.
- `profiles_update_own_display_name`: solo actualiza su propio nombre; la columna está limitada por privilegios y el estado no puede modificarse desde la API.
- `households_select_active_member`: solo hogares donde el usuario es miembro activo y su perfil está activo.
- `household_memberships_select_own_or_household_admin`: el usuario ve sus membresías y un administrador activo puede ver las de su hogar.
- `workspaces_select_accessible`: solo workspaces con acceso válido.
- `workspace_memberships_select_own_active_profile`: solo membresías propias si el perfil está activo.

## Propiedades de seguridad

- Un usuario no autenticado no puede leer tablas privadas.
- Un usuario sin membresía no puede ver un workspace.
- Un administrador general no accede a finanzas personales de otros usuarios.
- Una membresía inactiva bloquea el acceso al workspace correspondiente.
- Un perfil deshabilitado bloquea acceso a hogares y workspaces protegidos.
- La interfaz y PostgreSQL aplican controles complementarios.

## Inicialización controlada

`supabase/bootstrap.sql`:

1. Localiza en `auth.users` el correo del administrador inicial.
2. Crea su perfil si el trigger no lo había creado.
3. Crea el hogar, la membresía administrativa y los workspaces de tienda, familia y personal.
4. Crea las membresías de workspace correspondientes.

Debe ejecutarse una sola vez en el SQL Editor de Supabase por el propietario del proyecto. No utiliza ni expone `service_role` en el frontend.

## Verificación

`supabase/tests/rls_phase1.sql` contiene consultas administrativas para revisar políticas, privilegios y RLS. Las pruebas de acceso reales con usuarios ficticios quedan pendientes hasta disponer de un proyecto Supabase de prueba.
