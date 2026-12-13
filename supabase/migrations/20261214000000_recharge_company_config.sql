begin;

create table public.recharge_companies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  product_id uuid not null,
  presentation_id uuid,
  status public.entity_status not null default 'active',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, product_id),
  foreign key (workspace_id, product_id)
    references public.products(workspace_id, id) on delete cascade,
  foreign key (workspace_id, presentation_id)
    references public.product_presentations(workspace_id, id) on delete set null
);

create table public.recharge_denominations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  recharge_company_id uuid not null,
  amount_delivered numeric(24, 9) not null check (amount_delivered > 0),
  sale_price numeric(24, 9) not null check (sale_price >= 0),
  status public.entity_status not null default 'active',
  sort_order integer not null default 0,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, recharge_company_id)
    references public.recharge_companies(workspace_id, id) on delete cascade
);

create table public.recharge_packages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  recharge_company_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  sale_price numeric(24, 9) not null check (sale_price >= 0),
  description text,
  validity text,
  status public.entity_status not null default 'active',
  sort_order integer not null default 0,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, recharge_company_id)
    references public.recharge_companies(workspace_id, id) on delete cascade
);

create index recharge_companies_workspace_status_idx
  on public.recharge_companies (workspace_id, status, product_id);
create index recharge_denominations_company_status_idx
  on public.recharge_denominations (workspace_id, recharge_company_id, status, sort_order);
create index recharge_packages_company_status_idx
  on public.recharge_packages (workspace_id, recharge_company_id, status, sort_order);

create trigger recharge_companies_set_updated_at
  before update on public.recharge_companies
  for each row execute function public.set_updated_at();
create trigger recharge_denominations_set_updated_at
  before update on public.recharge_denominations
  for each row execute function public.set_updated_at();
create trigger recharge_packages_set_updated_at
  before update on public.recharge_packages
  for each row execute function public.set_updated_at();

alter table public.recharge_companies enable row level security;
alter table public.recharge_denominations enable row level security;
alter table public.recharge_packages enable row level security;

create policy recharge_companies_select_accessible
  on public.recharge_companies for select to authenticated
  using (public.has_workspace_access(workspace_id));
create policy recharge_denominations_select_accessible
  on public.recharge_denominations for select to authenticated
  using (public.has_workspace_access(workspace_id));
create policy recharge_packages_select_accessible
  on public.recharge_packages for select to authenticated
  using (public.has_workspace_access(workspace_id));

create or replace function public.list_recharge_companies(p_workspace_id uuid)
returns table (
  id uuid,
  product_id uuid,
  name text,
  status public.entity_status,
  pos_icon_key text,
  pos_color_key text,
  pos_shape text,
  denominations jsonb,
  packages jsonb
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    rc.id,
    rc.product_id,
    p.name,
    rc.status,
    p.pos_icon_key,
    p.pos_color_key,
    p.pos_shape,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rd.id,
        'amount_delivered', rd.amount_delivered,
        'sale_price', rd.sale_price,
        'status', rd.status,
        'sort_order', rd.sort_order
      ) order by rd.sort_order, rd.amount_delivered, rd.created_at)
      from public.recharge_denominations rd
      where rd.workspace_id = rc.workspace_id
        and rd.recharge_company_id = rc.id
    ), '[]'::jsonb) as denominations,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rp.id,
        'name', rp.name,
        'sale_price', rp.sale_price,
        'description', rp.description,
        'validity', rp.validity,
        'status', rp.status,
        'sort_order', rp.sort_order
      ) order by rp.sort_order, rp.name, rp.created_at)
      from public.recharge_packages rp
      where rp.workspace_id = rc.workspace_id
        and rp.recharge_company_id = rc.id
    ), '[]'::jsonb) as packages
  from public.recharge_companies rc
  join public.products p
    on p.workspace_id = rc.workspace_id
   and p.id = rc.product_id
  where rc.workspace_id = p_workspace_id
    and public.has_workspace_access(p_workspace_id)
    and p.item_type = 'digital_service'
  order by p.name;
$$;

create or replace function public.save_recharge_company(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_company_id uuid := coalesce((p_payload ->> 'id')::uuid, gen_random_uuid());
  v_product_id uuid := nullif(p_payload ->> 'product_id', '')::uuid;
  v_presentation_id uuid;
  v_company public.recharge_companies%rowtype;
  v_operation_id uuid;
  v_existing jsonb;
  v_item jsonb;
  v_item_id uuid;
  v_denominator_ids uuid[] := '{}';
  v_package_ids uuid[] := '{}';
  v_product_response jsonb;
  v_product_payload jsonb;
  v_presentation_payload jsonb;
  v_status public.entity_status := coalesce((p_payload ->> 'status')::public.entity_status, 'active');
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  if v_workspace_id is null or not public.has_store_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para configurar recargas.';
  end if;

  if p_payload ? 'id' then
    select * into v_company
    from public.recharge_companies
    where workspace_id = v_workspace_id
      and id = v_company_id
    for update;

    if v_company.id is null then
      raise exception 'La compañía de recargas no existe en este espacio comercial.';
    end if;

    v_product_id := v_company.product_id;
    v_presentation_id := v_company.presentation_id;
  end if;

  select operation_id, existing_response
  into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'save_recharge_company',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );

  if v_existing is not null then
    return v_existing;
  end if;

  if btrim(coalesce(p_payload ->> 'name', '')) = '' then
    raise exception 'Introduce el nombre de la compañía.';
  end if;
  if nullif(btrim(coalesce(p_payload ->> 'category_id', '')), '') is null then
    raise exception 'Selecciona una categoría para la compañía.';
  end if;

  if coalesce(jsonb_typeof(p_payload -> 'denominations'), '') <> 'array'
     or coalesce(jsonb_typeof(p_payload -> 'packages'), '') <> 'array' then
    raise exception 'Las opciones de saldo y paquetes deben enviarse como listas.';
  end if;

  v_presentation_payload := jsonb_build_object(
    'name', 'Configuración de recargas',
    'conversion_factor', 1,
    'sale_price', null,
    'is_for_sale', false,
    'is_for_purchase', false,
    'is_primary', true,
    'status', 'active',
    'barcodes', '[]'::jsonb
  );
  if v_presentation_id is not null then
    v_presentation_payload := v_presentation_payload || jsonb_build_object('id', v_presentation_id);
  end if;

  v_product_payload := jsonb_build_object(
    'workspace_id', v_workspace_id,
    'category_id', p_payload ->> 'category_id',
    'sku', p_payload ->> 'sku',
    'name', p_payload ->> 'name',
    'description', p_payload ->> 'description',
    'brand', p_payload ->> 'brand',
    'aliases', coalesce(p_payload -> 'aliases', '[]'::jsonb),
    'item_type', 'digital_service',
    'base_unit_id', null,
    'allows_fractional', false,
    'min_stock', 0,
    'status', v_status,
    'presentations', jsonb_build_array(v_presentation_payload),
    'initial_stock', 0,
    'initial_cost', null,
    'change_reason', coalesce(nullif(btrim(p_payload ->> 'change_reason'), ''), 'Configuración de recargas'),
    'idempotency_key', (p_payload ->> 'idempotency_key') || ':product'
  );
  if v_product_id is not null then
    v_product_payload := v_product_payload || jsonb_build_object('id', v_product_id);
  end if;

  v_product_response := public.save_product(v_product_payload);

  v_product_id := (v_product_response ->> 'product_id')::uuid;

  select pp.id into v_presentation_id
  from public.product_presentations pp
  where pp.workspace_id = v_workspace_id
    and pp.product_id = v_product_id
    and pp.is_for_sale = false
    and pp.status = 'active'
  order by pp.created_at
  limit 1;

  insert into public.recharge_companies (
    id,
    workspace_id,
    product_id,
    presentation_id,
    status,
    created_by
  )
  values (
    v_company_id,
    v_workspace_id,
    v_product_id,
    v_presentation_id,
    v_status,
    auth.uid()
  )
  on conflict (workspace_id, product_id) do update
  set
    presentation_id = excluded.presentation_id,
    status = excluded.status
  returning * into v_company;

  v_company_id := v_company.id;

  for v_item in
    select value from jsonb_array_elements(p_payload -> 'denominations')
  loop
    if coalesce((v_item ->> 'amount_delivered')::numeric, 0) <= 0 then
      raise exception 'Cada opción de saldo necesita un monto entregado mayor que cero.';
    end if;
    if coalesce((v_item ->> 'sale_price')::numeric, -1) < 0 then
      raise exception 'El precio de venta del saldo no puede ser negativo.';
    end if;

    if v_item ->> 'id' is not null then
      begin
        v_item_id := (v_item ->> 'id')::uuid;
      exception when invalid_text_representation then
        raise exception 'Identificador de opción de saldo no válido.';
      end;
      if not exists (
        select 1
        from public.recharge_denominations rd
        where rd.workspace_id = v_workspace_id
          and rd.recharge_company_id = v_company_id
          and rd.id = v_item_id
      ) then
        raise exception 'Una opción de saldo no pertenece a esta compañía.';
      end if;
    else
      v_item_id := gen_random_uuid();
    end if;

    insert into public.recharge_denominations (
      id,
      workspace_id,
      recharge_company_id,
      amount_delivered,
      sale_price,
      status,
      sort_order,
      created_by
    )
    values (
      v_item_id,
      v_workspace_id,
      v_company_id,
      (v_item ->> 'amount_delivered')::numeric,
      (v_item ->> 'sale_price')::numeric,
      coalesce((v_item ->> 'status')::public.entity_status, 'active'),
      coalesce((v_item ->> 'sort_order')::integer, 0),
      auth.uid()
    )
    on conflict (id) do update
    set
      amount_delivered = excluded.amount_delivered,
      sale_price = excluded.sale_price,
      status = excluded.status,
      sort_order = excluded.sort_order;

    v_denominator_ids := array_append(v_denominator_ids, v_item_id);
  end loop;

  update public.recharge_denominations
  set status = 'inactive'
  where workspace_id = v_workspace_id
    and recharge_company_id = v_company_id
    and not (id = any(v_denominator_ids));

  for v_item in
    select value from jsonb_array_elements(p_payload -> 'packages')
  loop
    if btrim(coalesce(v_item ->> 'name', '')) = '' then
      raise exception 'Cada paquete necesita un nombre.';
    end if;
    if coalesce((v_item ->> 'sale_price')::numeric, -1) < 0 then
      raise exception 'El precio de venta del paquete no puede ser negativo.';
    end if;

    if v_item ->> 'id' is not null then
      begin
        v_item_id := (v_item ->> 'id')::uuid;
      exception when invalid_text_representation then
        raise exception 'Identificador de paquete no válido.';
      end;
      if not exists (
        select 1
        from public.recharge_packages rp
        where rp.workspace_id = v_workspace_id
          and rp.recharge_company_id = v_company_id
          and rp.id = v_item_id
      ) then
        raise exception 'Un paquete no pertenece a esta compañía.';
      end if;
    else
      v_item_id := gen_random_uuid();
    end if;

    insert into public.recharge_packages (
      id,
      workspace_id,
      recharge_company_id,
      name,
      sale_price,
      description,
      validity,
      status,
      sort_order,
      created_by
    )
    values (
      v_item_id,
      v_workspace_id,
      v_company_id,
      btrim(v_item ->> 'name'),
      (v_item ->> 'sale_price')::numeric,
      nullif(btrim(coalesce(v_item ->> 'description', '')), ''),
      nullif(btrim(coalesce(v_item ->> 'validity', '')), ''),
      coalesce((v_item ->> 'status')::public.entity_status, 'active'),
      coalesce((v_item ->> 'sort_order')::integer, 0),
      auth.uid()
    )
    on conflict (id) do update
    set
      name = excluded.name,
      sale_price = excluded.sale_price,
      description = excluded.description,
      validity = excluded.validity,
      status = excluded.status,
      sort_order = excluded.sort_order;

    v_package_ids := array_append(v_package_ids, v_item_id);
  end loop;

  update public.recharge_packages
  set status = 'inactive'
  where workspace_id = v_workspace_id
    and recharge_company_id = v_company_id
    and not (id = any(v_package_ids));

  update public.products
  set
    pos_icon_key = coalesce(nullif(btrim(p_payload ->> 'pos_icon_key'), ''), pos_icon_key),
    pos_color_key = coalesce(nullif(btrim(p_payload ->> 'pos_color_key'), ''), pos_color_key),
    pos_shape = coalesce(nullif(btrim(p_payload ->> 'pos_shape'), ''), pos_shape)
  where workspace_id = v_workspace_id
    and id = v_product_id;

  update public.product_pos_tiles
  set status = 'inactive'
  where workspace_id = v_workspace_id
    and product_id = v_product_id;

  update public.inventory_operations
  set response = jsonb_build_object(
    'recharge_company_id', v_company_id,
    'product_id', v_product_id
  )
  where id = v_operation_id;

  return jsonb_build_object(
    'recharge_company_id', v_company_id,
    'product_id', v_product_id
  );
end;
$$;

grant select on table public.recharge_companies to authenticated;
grant select on table public.recharge_denominations to authenticated;
grant select on table public.recharge_packages to authenticated;

revoke all on function public.list_recharge_companies(uuid) from public;
revoke all on function public.save_recharge_company(jsonb) from public;
grant execute on function public.list_recharge_companies(uuid) to authenticated;
grant execute on function public.save_recharge_company(jsonb) to authenticated;

commit;
