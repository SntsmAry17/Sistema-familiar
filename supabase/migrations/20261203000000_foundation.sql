begin;

create extension if not exists pgcrypto;

do $$
begin
  create type public.account_status as enum ('active', 'disabled');
exception when duplicate_object then null;
end $$;
do $$
begin
  create type public.membership_status as enum ('active', 'inactive');
exception when duplicate_object then null;
end $$;
do $$
begin
  create type public.entity_status as enum ('active', 'inactive');
exception when duplicate_object then null;
end $$;
do $$
begin
  create type public.household_role as enum ('admin', 'member');
exception when duplicate_object then null;
end $$;
do $$
begin
  create type public.workspace_type as enum ('store', 'family', 'personal');
exception when duplicate_object then null;
end $$;
do $$
begin
  create type public.workspace_role as enum (
  'store_admin',
  'store_manager',
  'store_cashier',
  'family_admin',
  'family_collaborator',
  'family_viewer',
  'personal_owner'
);
exception when duplicate_object then null;
end $$;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 120),
  status public.account_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  currency char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  timezone text not null default 'America/El_Salvador',
  status public.entity_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.household_memberships (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.household_role not null,
  status public.membership_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, user_id)
);

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  owner_user_id uuid references auth.users(id) on delete set null,
  type public.workspace_type not null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  status public.entity_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (type = 'personal' and owner_user_id is not null)
    or (type <> 'personal')
  )
);

create unique index workspaces_one_store_per_household
  on public.workspaces (household_id)
  where type = 'store';

create unique index workspaces_one_family_per_household
  on public.workspaces (household_id)
  where type = 'family';

create unique index workspaces_one_personal_per_owner_per_household
  on public.workspaces (household_id, owner_user_id)
  where type = 'personal' and owner_user_id is not null;

create table public.workspace_memberships (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.workspace_role not null,
  status public.membership_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);

create index household_memberships_user_status_idx
  on public.household_memberships (user_id, status);

create index household_memberships_household_status_idx
  on public.household_memberships (household_id, status);

create index workspace_memberships_user_status_idx
  on public.workspace_memberships (user_id, status);

create index workspace_memberships_workspace_status_idx
  on public.workspace_memberships (workspace_id, status);

create index workspaces_household_type_idx
  on public.workspaces (household_id, type);

create index workspaces_owner_user_idx
  on public.workspaces (owner_user_id)
  where owner_user_id is not null;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
      nullif(btrim(split_part(new.email, '@', 1)), ''),
      'Usuario'
    )
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

create or replace function public.prevent_profile_status_self_update()
returns trigger
language plpgsql
as $$
begin
  if old.status is distinct from new.status and auth.uid() is not null then
    raise exception 'No puedes modificar el estado de tu perfil directamente.';
  end if;
  return new;
end;
$$;

create trigger profiles_guard_status_update
  before update on public.profiles
  for each row execute function public.prevent_profile_status_self_update();

create or replace function public.validate_workspace_membership_role()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_type public.workspace_type;
begin
  select type into v_workspace_type
  from public.workspaces
  where id = new.workspace_id;

  if v_workspace_type is null then
    raise exception 'El espacio de trabajo no existe.';
  end if;

  if v_workspace_type = 'store' and new.role not in ('store_admin', 'store_manager', 'store_cashier') then
    raise exception 'El rol no corresponde al espacio comercial.';
  elsif v_workspace_type = 'family' and new.role not in ('family_admin', 'family_collaborator', 'family_viewer') then
    raise exception 'El rol no corresponde al espacio familiar.';
  elsif v_workspace_type = 'personal' and new.role <> 'personal_owner' then
    raise exception 'El espacio personal solo admite su propietario.';
  end if;

  if v_workspace_type = 'personal' then
    if not exists (
      select 1
      from public.workspaces
      where id = new.workspace_id
        and owner_user_id = new.user_id
    ) then
      raise exception 'Solo el propietario puede tener membresía en su espacio personal.';
    end if;
  end if;

  return new;
end;
$$;

create trigger workspace_memberships_validate_role
  before insert or update on public.workspace_memberships
  for each row execute function public.validate_workspace_membership_role();

create or replace function public.is_active_profile()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and status = 'active'
  );
$$;

create or replace function public.is_active_household_member(p_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.households h
    join public.household_memberships hm on hm.household_id = h.id
    join public.profiles p on p.id = hm.user_id
    where h.id = p_household_id
      and h.status = 'active'
      and hm.user_id = auth.uid()
      and hm.status = 'active'
      and p.status = 'active'
  );
$$;

create or replace function public.is_household_admin(p_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.households h
    join public.household_memberships hm on hm.household_id = h.id
    join public.profiles p on p.id = hm.user_id
    where h.id = p_household_id
      and h.status = 'active'
      and hm.user_id = auth.uid()
      and hm.role = 'admin'
      and hm.status = 'active'
      and p.status = 'active'
  );
$$;

create or replace function public.has_workspace_access(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.workspaces w
    join public.workspace_memberships wm on wm.workspace_id = w.id
    join public.profiles p on p.id = wm.user_id
    where w.id = p_workspace_id
      and w.status = 'active'
      and wm.user_id = auth.uid()
      and wm.status = 'active'
      and p.status = 'active'
      and (w.type <> 'personal' or w.owner_user_id = wm.user_id)
  );
$$;

create or replace function public.has_workspace_role(p_workspace_id uuid, p_roles public.workspace_role[])
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.workspaces w
    join public.workspace_memberships wm on wm.workspace_id = w.id
    join public.profiles p on p.id = wm.user_id
    where w.id = p_workspace_id
      and w.status = 'active'
      and wm.user_id = auth.uid()
      and wm.status = 'active'
      and p.status = 'active'
      and wm.role = any(p_roles)
      and (w.type <> 'personal' or w.owner_user_id = wm.user_id)
  );
$$;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger households_set_updated_at
  before update on public.households
  for each row execute function public.set_updated_at();

create trigger household_memberships_set_updated_at
  before update on public.household_memberships
  for each row execute function public.set_updated_at();

create trigger workspaces_set_updated_at
  before update on public.workspaces
  for each row execute function public.set_updated_at();

create trigger workspace_memberships_set_updated_at
  before update on public.workspace_memberships
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;
alter table public.households enable row level security;
alter table public.household_memberships enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_memberships enable row level security;

create policy profiles_select_own
  on public.profiles
  for select
  to authenticated
  using (id = auth.uid());

create policy profiles_update_own_display_name
  on public.profiles
  for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

create policy households_select_active_member
  on public.households
  for select
  to authenticated
  using (public.is_active_household_member(id));

create policy household_memberships_select_own_or_household_admin
  on public.household_memberships
  for select
  to authenticated
  using (
    user_id = auth.uid()
    or public.is_household_admin(household_id)
  );

create policy workspaces_select_accessible
  on public.workspaces
  for select
  to authenticated
  using (public.has_workspace_access(id));

create policy workspace_memberships_select_own_active_profile
  on public.workspace_memberships
  for select
  to authenticated
  using (user_id = auth.uid() and public.is_active_profile());

revoke all on table public.profiles from anon, authenticated;
revoke all on table public.households from anon, authenticated;
revoke all on table public.household_memberships from anon, authenticated;
revoke all on table public.workspaces from anon, authenticated;
revoke all on table public.workspace_memberships from anon, authenticated;

grant select on table public.profiles to authenticated;
grant update (display_name) on table public.profiles to authenticated;
grant select on table public.households to authenticated;
grant select on table public.household_memberships to authenticated;
grant select on table public.workspaces to authenticated;
grant select on table public.workspace_memberships to authenticated;

revoke all on function public.is_active_profile() from public;
revoke all on function public.is_active_household_member(uuid) from public;
revoke all on function public.is_household_admin(uuid) from public;
revoke all on function public.has_workspace_access(uuid) from public;
revoke all on function public.has_workspace_role(uuid, public.workspace_role[]) from public;

grant execute on function public.is_active_profile() to authenticated;
grant execute on function public.is_active_household_member(uuid) to authenticated;
grant execute on function public.is_household_admin(uuid) to authenticated;
grant execute on function public.has_workspace_access(uuid) to authenticated;
grant execute on function public.has_workspace_role(uuid, public.workspace_role[]) to authenticated;

commit;
