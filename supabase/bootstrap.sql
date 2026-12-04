-- Procedimiento de inicialización controlada.
-- Ejecutar una sola vez en el SQL Editor de Supabase con una cuenta con permisos
-- administrativos del proyecto, después de aplicar las migraciones y de crear el
-- usuario en Supabase Auth. No ejecutar desde el navegador ni exponer service_role.

-- 1. Edita el correo del primer administrador creado en Supabase Auth.
do $$
declare
  admin_email constant text := 'correo-del-admin@ejemplo.com';
  admin_user_id uuid;
  admin_display_name text;
  household_id uuid;
  store_workspace_id uuid;
  family_workspace_id uuid;
  personal_workspace_id uuid;
begin
  select u.id,
         coalesce(
           nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
           nullif(btrim(split_part(u.email, '@', 1)), ''),
           'Administrador'
         )
    into admin_user_id, admin_display_name
  from auth.users u
  where lower(u.email) = lower(admin_email)
  limit 1;

  if admin_user_id is null then
    raise exception 'No existe un usuario de Supabase Auth con ese correo.';
  end if;

  if exists (
    select 1
    from public.household_memberships hm
    where hm.user_id = admin_user_id
  ) then
    raise notice 'El usuario ya tiene una membresía familiar. Revisa antes de repetir el bootstrap.';
    return;
  end if;

  insert into public.profiles (id, display_name)
  values (admin_user_id, admin_display_name)
  on conflict (id) do update
    set display_name = excluded.display_name;

  insert into public.households (name, currency, timezone)
  values ('Hogar familiar', 'USD', 'America/El_Salvador')
  returning id into household_id;

  insert into public.household_memberships (household_id, user_id, role, status)
  values (household_id, admin_user_id, 'admin', 'active');

  insert into public.workspaces (household_id, owner_user_id, type, name)
  values (household_id, null, 'store', 'Tienda')
  returning id into store_workspace_id;

  insert into public.workspaces (household_id, owner_user_id, type, name)
  values (household_id, null, 'family', 'Finanzas familiares')
  returning id into family_workspace_id;

  insert into public.workspaces (household_id, owner_user_id, type, name)
  values (household_id, admin_user_id, 'personal', 'Finanzas personales')
  returning id into personal_workspace_id;

  insert into public.workspace_memberships (workspace_id, user_id, role, status)
  values
    (store_workspace_id, admin_user_id, 'store_admin', 'active'),
    (family_workspace_id, admin_user_id, 'family_admin', 'active'),
    (personal_workspace_id, admin_user_id, 'personal_owner', 'active');
end;
$$;
