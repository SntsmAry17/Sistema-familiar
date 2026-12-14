-- Fase 11: administracion de usuarios y accesos. Reutiliza
-- workspace_memberships + roles existentes; la invitacion por correo queda
-- preparada como requisito de Edge Function para fase 16.

-- Miembros del hogar con sus accesos por espacio. Solo admin del hogar o
-- admin de algun espacio del hogar.
create or replace function public.list_household_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_household_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  select hm.household_id into v_household_id
  from public.household_memberships hm
  where hm.user_id = auth.uid() and hm.status = 'active'
  limit 1;
  if v_household_id is null then
    raise exception 'No perteneces a un hogar activo.';
  end if;
  if not public.is_household_admin(v_household_id) and not exists (
    select 1 from public.workspace_memberships wm
    join public.workspaces w on w.id = wm.workspace_id
    where w.household_id = v_household_id
      and wm.user_id = auth.uid()
      and wm.status = 'active'
      and wm.role in ('store_admin', 'family_admin')
  ) then
    raise exception 'Solo un administrador puede consultar los usuarios.';
  end if;

  return (
    select coalesce(jsonb_agg(row_to_json(u) order by u.name), '[]'::jsonb)
    from (
      select
        p.id,
        coalesce(p.display_name, 'Sin nombre') as name,
        au.email,
        p.status,
        hm.role as household_role,
        hm.created_at as joined_at,
        (
          select coalesce(jsonb_agg(jsonb_build_object(
            'membership_id', wm.id,
            'workspace_id', w.id,
            'workspace_name', w.name,
            'workspace_type', w.type,
            'role', wm.role,
            'status', wm.status
          ) order by w.name), '[]'::jsonb)
          from public.workspace_memberships wm
          join public.workspaces w on w.id = wm.workspace_id
          where wm.user_id = p.id and w.household_id = v_household_id
        ) as accesses
      from public.household_memberships hm
      join public.profiles p on p.id = hm.user_id
      left join auth.users au on au.id = p.id
      where hm.household_id = v_household_id
    ) u
  );
end;
$$;

-- Alta/edicion de acceso a un espacio. El llamante debe ser admin del hogar
-- o admin del espacio; nadie puede gestionar espacios donde no tiene rol,
-- ni retirar al ultimo administrador activo.
create or replace function public.save_workspace_membership(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_user_id uuid := (p_payload ->> 'user_id')::uuid;
  v_role public.workspace_role := (p_payload ->> 'role')::public.workspace_role;
  v_status public.membership_status := coalesce((p_payload ->> 'status')::public.membership_status, 'active');
  v_workspace public.workspaces%rowtype;
  v_target public.workspace_memberships%rowtype;
  v_admin_roles public.workspace_role[];
  v_admins integer;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  select * into v_workspace from public.workspaces where id = v_workspace_id;
  if v_workspace.id is null then
    raise exception 'El espacio no existe.';
  end if;
  if v_workspace.type = 'personal' then
    raise exception 'El espacio personal solo admite a su propietario.';
  end if;

  v_admin_roles := case v_workspace.type
    when 'store' then array['store_admin'::public.workspace_role]
    else array['family_admin'::public.workspace_role]
  end;

  -- Escalamiento: solo admin del hogar o admin del propio espacio.
  if not public.is_household_admin(v_workspace.household_id)
     and not public.has_workspace_role(v_workspace_id, v_admin_roles) then
    raise exception 'No tienes permisos para administrar usuarios de este espacio.';
  end if;

  if not exists (
    select 1 from public.household_memberships
    where household_id = v_workspace.household_id and user_id = v_user_id
  ) then
    raise exception 'El usuario no pertenece al hogar.';
  end if;

  select * into v_target
  from public.workspace_memberships
  where workspace_id = v_workspace_id and user_id = v_user_id;

  -- Proteccion del ultimo administrador activo del espacio.
  if v_target.id is not null
     and v_target.role = any(v_admin_roles)
     and (v_role <> all(v_admin_roles) or v_status <> 'active') then
    select count(*) into v_admins
    from public.workspace_memberships
    where workspace_id = v_workspace_id
      and role = any(v_admin_roles)
      and status = 'active';
    if v_admins <= 1 then
      raise exception 'No puedes retirar al último administrador del espacio.';
    end if;
  end if;

  if v_target.id is not null then
    update public.workspace_memberships
    set role = v_role, status = v_status, updated_at = now()
    where id = v_target.id;
  else
    insert into public.workspace_memberships (workspace_id, user_id, role, status)
    values (v_workspace_id, v_user_id, v_role, v_status);
  end if;

  return jsonb_build_object('workspace_id', v_workspace_id, 'user_id', v_user_id, 'role', v_role, 'status', v_status);
end;
$$;

revoke all on function public.list_household_users() from public;
revoke all on function public.save_workspace_membership(jsonb) from public;
grant execute on function public.list_household_users() to authenticated;
grant execute on function public.save_workspace_membership(jsonb) to authenticated;

comment on function public.save_workspace_membership(jsonb) is 'Alta/edición/desactivación de acceso a un espacio por un administrador. Protege al último administrador y exige rol administrativo en el propio espacio.';
