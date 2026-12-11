begin;

-- Corrige conversiones implícitas que PostgreSQL resuelve como text en CASE
-- usados para columnas/variables inventory_cost_status. No modifica datos.
create or replace function public.save_product(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_product_id uuid := coalesce((p_payload ->> 'id')::uuid, gen_random_uuid());
  v_operation_id uuid;
  v_existing jsonb;
  v_workspace_type public.workspace_type;
  v_product public.products%rowtype;
  v_has_history boolean := false;
  v_item_type public.inventory_item_type := (p_payload ->> 'item_type')::public.inventory_item_type;
  v_base_unit_id uuid := nullif(p_payload ->> 'base_unit_id', '')::uuid;
  v_allows_fractional boolean := coalesce((p_payload ->> 'allows_fractional')::boolean, false);
  v_initial_stock numeric := coalesce((p_payload ->> 'initial_stock')::numeric, 0);
  v_initial_cost numeric := nullif(p_payload ->> 'initial_cost', '')::numeric;
  v_presentation jsonb;
  v_presentation_id uuid;
  v_old_presentation public.product_presentations%rowtype;
  v_old_price numeric;
  v_presentation_ids uuid[] := '{}';
  v_primary_id uuid;
  v_first_presentation_id uuid;
  v_barcode text;
  v_movement_id uuid;
  v_status public.entity_status := coalesce((p_payload ->> 'status')::public.entity_status, 'active'::public.entity_status);
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  if v_workspace_id is null or not public.has_store_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para gestionar el catálogo.';
  end if;

  select type into v_workspace_type
  from public.workspaces
  where id = v_workspace_id;

  if v_workspace_type is distinct from 'store' then
    raise exception 'El catálogo solo puede utilizarse en un espacio comercial.';
  end if;

  select operation_id, existing_response
  into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'save_product',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );

  if v_existing is not null then
    return v_existing;
  end if;

  if v_item_type = 'digital_service' then
    v_base_unit_id := null;
    v_allows_fractional := false;
  elsif v_base_unit_id is null then
    raise exception 'Los productos físicos requieren una unidad base.';
  elsif v_item_type = 'physical_discrete' then
    v_allows_fractional := false;
  elsif v_item_type = 'physical_divisible' then
    v_allows_fractional := true;
  end if;

  if v_initial_stock < 0 then
    raise exception 'Las existencias iniciales no pueden ser negativas.';
  end if;

  if v_initial_cost is not null and v_initial_cost < 0 then
    raise exception 'El coste inicial no puede ser negativo.';
  end if;

  if v_initial_cost = 0 and btrim(coalesce(p_payload ->> 'cost_justification', '')) = '' then
    raise exception 'Un coste igual a cero requiere una justificación.';
  end if;

  if coalesce(jsonb_typeof(p_payload -> 'presentations'), '') <> 'array'
     or jsonb_array_length(p_payload -> 'presentations') = 0 then
    raise exception 'Debe registrar al menos una presentación comercial.';
  end if;

  select * into v_product
  from public.products
  where workspace_id = v_workspace_id
    and id = v_product_id
  for update;

  if p_payload ? 'id' then
    if v_product.id is null then
      raise exception 'El producto no existe en este espacio comercial.';
    end if;

    select exists (
      select 1
      from public.inventory_movements im
      where im.workspace_id = v_workspace_id
        and im.product_id = v_product_id
    ) or exists (
      select 1
      from public.product_inventory pi
      where pi.workspace_id = v_workspace_id
        and pi.product_id = v_product_id
        and pi.quantity > 0
    ) into v_has_history;

    if v_has_history and (
      v_product.item_type is distinct from v_item_type
      or v_product.base_unit_id is distinct from v_base_unit_id
      or v_product.allows_fractional is distinct from v_allows_fractional
    ) then
      raise exception 'No puedes cambiar el tipo o unidad base cuando existe historial de inventario.';
    end if;

    if v_status = 'inactive' and exists (
      select 1
      from public.product_inventory pi
      where pi.workspace_id = v_workspace_id
        and pi.product_id = v_product_id
        and pi.quantity > 0
    ) then
      raise exception 'No puedes archivar un producto con existencias positivas.';
    end if;
  else
    if v_item_type = 'digital_service' and v_initial_stock <> 0 then
      raise exception 'Los servicios digitales no admiten existencias físicas.';
    end if;

    if v_initial_stock > 0 and v_initial_cost is null then
      raise exception 'Las existencias iniciales requieren un coste válido.';
    end if;
  end if;

  insert into public.products (
    id,
    workspace_id,
    category_id,
    sku,
    name,
    description,
    brand,
    aliases,
    item_type,
    base_unit_id,
    allows_fractional,
    min_stock,
    status,
    created_by
  )
  values (
    v_product_id,
    v_workspace_id,
    (p_payload ->> 'category_id')::uuid,
    coalesce(
      nullif(btrim(p_payload ->> 'sku'), ''),
      'P-' || upper(substr(replace(v_product_id::text, '-', ''), 1, 10))
    ),
    btrim(p_payload ->> 'name'),
    nullif(btrim(p_payload ->> 'description'), ''),
    nullif(btrim(p_payload ->> 'brand'), ''),
    coalesce(
      (select array_agg(alias_value.value) from jsonb_array_elements_text(p_payload -> 'aliases') as alias_value),
      '{}'
    ),
    v_item_type,
    v_base_unit_id,
    v_allows_fractional,
    coalesce((p_payload ->> 'min_stock')::numeric, 0),
    v_status,
    auth.uid()
  )
  on conflict (id) do update
  set
    category_id = excluded.category_id,
    sku = excluded.sku,
    name = excluded.name,
    description = excluded.description,
    brand = excluded.brand,
    aliases = excluded.aliases,
    item_type = excluded.item_type,
    base_unit_id = excluded.base_unit_id,
    allows_fractional = excluded.allows_fractional,
    min_stock = excluded.min_stock,
    status = excluded.status;

  for v_presentation in
    select value from jsonb_array_elements(p_payload -> 'presentations')
  loop
    if coalesce((v_presentation ->> 'conversion_factor')::numeric, 0) <= 0 then
      raise exception 'Las presentaciones requieren un factor de conversión mayor que cero.';
    end if;

    if coalesce((v_presentation ->> 'is_for_sale')::boolean, true)
       and nullif(v_presentation ->> 'sale_price', '') is null then
      raise exception 'Las presentaciones habilitadas para venta requieren un precio.';
    end if;

    if (v_presentation ->> 'sale_price') is not null
       and (v_presentation ->> 'sale_price')::numeric < 0 then
      raise exception 'El precio de venta no puede ser negativo.';
    end if;

    v_presentation_id := coalesce((v_presentation ->> 'id')::uuid, gen_random_uuid());

    if v_presentation ? 'id' then
      select * into v_old_presentation
      from public.product_presentations
      where workspace_id = v_workspace_id
        and product_id = v_product_id
        and id = v_presentation_id
      for update;

      if v_old_presentation.id is null then
        raise exception 'Una presentación indicada no pertenece al producto.';
      end if;

      if v_has_history
         and v_old_presentation.conversion_factor is distinct from (v_presentation ->> 'conversion_factor')::numeric then
        raise exception 'No puedes cambiar factores de conversión cuando existe historial.';
      end if;

      v_old_price := v_old_presentation.sale_price;

      update public.product_presentations
      set
        name = btrim(v_presentation ->> 'name'),
        conversion_factor = (v_presentation ->> 'conversion_factor')::numeric,
        sale_price = nullif(v_presentation ->> 'sale_price', '')::numeric,
        is_for_sale = coalesce((v_presentation ->> 'is_for_sale')::boolean, true),
        is_for_purchase = coalesce((v_presentation ->> 'is_for_purchase')::boolean, true),
        is_primary = false,
        status = coalesce((v_presentation ->> 'status')::public.entity_status, 'active'::public.entity_status)
      where id = v_presentation_id;
    else
      insert into public.product_presentations (
        id,
        workspace_id,
        product_id,
        name,
        conversion_factor,
        sale_price,
        is_for_sale,
        is_for_purchase,
        is_primary,
        status
      )
      values (
        v_presentation_id,
        v_workspace_id,
        v_product_id,
        btrim(v_presentation ->> 'name'),
        (v_presentation ->> 'conversion_factor')::numeric,
        nullif(v_presentation ->> 'sale_price', '')::numeric,
        coalesce((v_presentation ->> 'is_for_sale')::boolean, true),
        coalesce((v_presentation ->> 'is_for_purchase')::boolean, true),
        false,
        'active'::public.entity_status
      );
      v_old_price := null;
    end if;

    v_presentation_ids := array_append(v_presentation_ids, v_presentation_id);
    v_first_presentation_id := coalesce(v_first_presentation_id, v_presentation_id);
    if coalesce((v_presentation ->> 'is_primary')::boolean, false) then
      if v_primary_id is not null then
        raise exception 'Solo puede existir una presentación principal.';
      end if;
      v_primary_id := v_presentation_id;
    end if;

    if v_old_price is distinct from nullif(v_presentation ->> 'sale_price', '')::numeric
       and nullif(v_presentation ->> 'sale_price', '') is not null then
      insert into public.product_price_changes (
        workspace_id,
        product_id,
        presentation_id,
        old_value,
        new_value,
        reason,
        created_by,
        operation_id
      )
      values (
        v_workspace_id,
        v_product_id,
        v_presentation_id,
        v_old_price,
        (v_presentation ->> 'sale_price')::numeric,
        coalesce(nullif(btrim(p_payload ->> 'change_reason'), ''), 'Registro de catálogo'),
        auth.uid(),
        v_operation_id
      );
    end if;

    delete from public.product_barcodes
    where workspace_id = v_workspace_id
      and product_id = v_product_id
      and presentation_id = v_presentation_id;

    if jsonb_typeof(v_presentation -> 'barcodes') = 'array' then
      for v_barcode in
        select barcode_value.value from jsonb_array_elements_text(v_presentation -> 'barcodes') as barcode_value
      loop
        if btrim(v_barcode) <> '' then
          insert into public.product_barcodes (
            workspace_id,
            product_id,
            presentation_id,
            code,
            is_internal
          )
          values (
            v_workspace_id,
            v_product_id,
            v_presentation_id,
            btrim(v_barcode),
            coalesce((v_presentation ->> 'barcode_is_internal')::boolean, false)
          );
        end if;
      end loop;
    end if;
  end loop;

  v_primary_id := coalesce(v_primary_id, v_first_presentation_id);

  update public.product_presentations
  set is_primary = (id = v_primary_id)
  where workspace_id = v_workspace_id
    and product_id = v_product_id
    and status = 'active'::public.entity_status;

  update public.product_presentations
  set status = 'inactive'::public.entity_status, is_primary = false
  where workspace_id = v_workspace_id
    and product_id = v_product_id
    and not (id = any(v_presentation_ids));

  insert into public.product_inventory (workspace_id, product_id, quantity)
  values (v_workspace_id, v_product_id, 0)
  on conflict (workspace_id, product_id) do nothing;

  insert into public.product_valuations (
    workspace_id,
    product_id,
    average_cost,
    last_purchase_cost,
    reference_cost,
    cost_status
  )
  values (
    v_workspace_id,
    v_product_id,
    v_initial_cost,
    v_initial_cost,
    v_initial_cost,
    case
      when v_initial_cost is null then 'pending'::public.inventory_cost_status
      when v_initial_cost = 0 then 'free'::public.inventory_cost_status
      else 'known'::public.inventory_cost_status
    end
  )
  on conflict (workspace_id, product_id) do nothing;

  if not (p_payload ? 'id') and v_initial_stock > 0 then
    update public.product_inventory
    set quantity = v_initial_stock
    where workspace_id = v_workspace_id
      and product_id = v_product_id;

    insert into public.inventory_movements (
      workspace_id,
      product_id,
      presentation_id,
      movement_type,
      quantity_entered,
      conversion_factor,
      base_quantity,
      stock_before,
      stock_after,
      reason,
      notes,
      created_by,
      operation_id
    )
    values (
      v_workspace_id,
      v_product_id,
      v_primary_id,
      'initial_inventory'::public.inventory_movement_type,
      v_initial_stock,
      1,
      v_initial_stock,
      0,
      v_initial_stock,
      coalesce(nullif(btrim(p_payload ->> 'initial_reason'), ''), 'Inventario inicial'),
      nullif(btrim(p_payload ->> 'notes'), ''),
      auth.uid(),
      v_operation_id
    )
    returning id into v_movement_id;

    insert into public.inventory_movement_costs (
      movement_id,
      unit_cost,
      total_cost,
      average_cost_before,
      average_cost_after,
      cost_status
    )
    values (
      v_movement_id,
      v_initial_cost,
      round(v_initial_stock * v_initial_cost, 4),
      null,
      v_initial_cost,
      case when v_initial_cost = 0 then 'free'::public.inventory_cost_status else 'known'::public.inventory_cost_status end
    );

    insert into public.product_cost_changes (
      workspace_id,
      product_id,
      movement_id,
      change_type,
      old_value,
      new_value,
      reason,
      created_by,
      operation_id
    )
    values (
      v_workspace_id,
      v_product_id,
      v_movement_id,
      'purchase_cost'::public.inventory_cost_change_type,
      null,
      v_initial_cost,
      'Coste inicial del producto',
      auth.uid(),
      v_operation_id
    );
  end if;

  update public.inventory_operations
  set response = jsonb_build_object('product_id', v_product_id)
  where id = v_operation_id;

  return jsonb_build_object('product_id', v_product_id);
end;
$$;

create or replace function public.record_inventory_movement(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_product_id uuid := (p_payload ->> 'product_id')::uuid;
  v_presentation_id uuid := nullif(p_payload ->> 'presentation_id', '')::uuid;
  v_type public.inventory_movement_type := (p_payload ->> 'movement_type')::public.inventory_movement_type;
  v_operation_id uuid;
  v_existing jsonb;
  v_product public.products%rowtype;
  v_presentation public.product_presentations%rowtype;
  v_factor numeric := 1;
  v_entered numeric := coalesce((p_payload ->> 'quantity')::numeric, 0);
  v_base numeric;
  v_before numeric;
  v_after numeric;
  v_delta numeric;
  v_expected numeric := nullif(p_payload ->> 'expected_stock', '')::numeric;
  v_valuation public.product_valuations%rowtype;
  v_unit_cost numeric := nullif(p_payload ->> 'unit_cost', '')::numeric;
  v_total_cost numeric := nullif(p_payload ->> 'total_cost', '')::numeric;
  v_cost_status public.inventory_cost_status := 'pending'::public.inventory_cost_status;
  v_new_average numeric;
  v_movement_id uuid;
  v_reason text := btrim(coalesce(p_payload ->> 'reason', ''));
  v_price_update jsonb;
  v_price_product uuid;
  v_old_price numeric;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  if v_type = 'initial_inventory' then
    raise exception 'El inventario inicial se registra al crear el producto.';
  end if;

  if v_workspace_id is null or not public.has_store_manage_access(v_workspace_id) then
    raise exception 'No tienes permisos para modificar el inventario.';
  end if;

  select operation_id, existing_response
  into v_operation_id, v_existing
  from public.claim_inventory_operation(
    v_workspace_id,
    'inventory_movement',
    p_payload ->> 'idempotency_key',
    md5(public.normalize_inventory_request(p_payload)::text)
  );

  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_product
  from public.products
  where workspace_id = v_workspace_id
    and id = v_product_id
  for update;

  if v_product.id is null then
    raise exception 'El producto no existe en este espacio comercial.';
  end if;

  if v_product.status <> 'active' then
    raise exception 'No puedes operar un producto archivado.';
  end if;

  if v_product.item_type = 'digital_service' then
    raise exception 'Los servicios digitales no utilizan inventario físico.';
  end if;

  if v_entered < 0 or (v_type <> 'physical_count' and v_entered = 0) then
    raise exception 'Introduce una cantidad válida.';
  end if;

  if v_presentation_id is not null then
    select * into v_presentation
    from public.product_presentations
    where workspace_id = v_workspace_id
      and product_id = v_product_id
      and id = v_presentation_id
      and status = 'active';

    if v_presentation.id is null then
      raise exception 'La presentación seleccionada no está disponible.';
    end if;
    v_factor := v_presentation.conversion_factor;
  end if;

  v_base := v_entered * v_factor;

  if not v_product.allows_fractional and (v_entered <> trunc(v_entered) or v_base <> trunc(v_base)) then
    raise exception 'Este producto no admite cantidades fraccionarias.';
  end if;

  insert into public.product_inventory (workspace_id, product_id, quantity)
  values (v_workspace_id, v_product_id, 0)
  on conflict (workspace_id, product_id) do nothing;

  select quantity into v_before
  from public.product_inventory
  where workspace_id = v_workspace_id
    and product_id = v_product_id
  for update;

  if v_type = 'physical_count' then
    if v_expected is not null and v_expected is distinct from v_before then
      raise exception 'Las existencias cambiaron desde que iniciaste el conteo. Revisa la cantidad actualizada.';
    end if;
    v_after := v_base;
    v_delta := v_after - v_before;
  elsif v_type in ('stock_in', 'adjustment_increase') then
    v_delta := v_base;
    v_after := v_before + v_base;
  else
    v_delta := -v_base;
    v_after := v_before - v_base;
  end if;

  if v_after < 0 then
    raise exception 'La operación dejaría existencias negativas.';
  end if;

  if v_reason = '' then
    raise exception 'Debes indicar un motivo.';
  end if;

  select * into v_valuation
  from public.product_valuations
  where workspace_id = v_workspace_id
    and product_id = v_product_id
  for update;

  if v_valuation.workspace_id is null then
    insert into public.product_valuations (workspace_id, product_id)
    values (v_workspace_id, v_product_id)
    returning * into v_valuation;
  end if;

  if v_total_cost is not null then
    if v_base <= 0 then
      raise exception 'No se puede calcular el coste unitario de una cantidad cero.';
    end if;
    v_unit_cost := v_total_cost / v_base;
  end if;

  if v_unit_cost is null
     and v_type = 'stock_in'
     and coalesce((p_payload ->> 'use_last_cost')::boolean, false) then
    v_unit_cost := v_valuation.last_purchase_cost;
  end if;

  if v_unit_cost is null
     and v_type in ('adjustment_increase')
     and v_delta > 0 then
    v_unit_cost := v_valuation.average_cost;
  end if;

  if v_unit_cost is null
     and v_type = 'physical_count'
     and v_delta > 0 then
    v_unit_cost := coalesce(nullif(p_payload ->> 'counted_unit_cost', '')::numeric, v_valuation.average_cost);
  end if;

  if v_type = 'stock_in' and v_unit_cost is null then
    raise exception 'Introduce el coste de la mercancía recibida o confirma el último coste.';
  end if;

  if v_delta > 0 and v_unit_cost is null then
    raise exception 'No se puede valorar la entrada porque el coste es desconocido.';
  end if;

  if v_unit_cost is not null and v_unit_cost < 0 then
    raise exception 'El coste no puede ser negativo.';
  end if;

  if v_unit_cost = 0 and btrim(coalesce(p_payload ->> 'cost_justification', '')) = '' then
    raise exception 'Un coste igual a cero requiere una justificación.';
  end if;

  if v_type = 'stock_in' and v_before > 0 and v_valuation.average_cost is null then
    raise exception 'Las existencias actuales tienen coste desconocido. Corrige la valoración antes de registrar una nueva entrada.';
  end if;

  v_after := round(v_after, 9);

  update public.product_inventory
  set quantity = v_after
  where workspace_id = v_workspace_id
    and product_id = v_product_id;

  insert into public.inventory_movements (
    workspace_id,
    product_id,
    presentation_id,
    movement_type,
    quantity_entered,
    conversion_factor,
    base_quantity,
    stock_before,
    stock_after,
    reason,
    notes,
    created_by,
    operation_id
  )
  values (
    v_workspace_id,
    v_product_id,
    v_presentation_id,
    v_type,
    v_entered,
    v_factor,
    v_base,
    v_before,
    v_after,
    v_reason,
    nullif(btrim(p_payload ->> 'notes'), ''),
    auth.uid(),
    v_operation_id
  )
  returning id into v_movement_id;

  if v_delta > 0 and v_unit_cost is not null then
    if v_after = 0 then
      v_new_average := v_unit_cost;
    elsif v_valuation.average_cost is null then
      v_new_average := v_unit_cost;
    else
      v_new_average := ((v_valuation.average_cost * v_before) + (v_unit_cost * v_delta)) / v_after;
    end if;

    v_cost_status := case when v_new_average = 0 then 'free'::public.inventory_cost_status else 'known'::public.inventory_cost_status end;

    update public.product_valuations
    set
      average_cost = v_new_average,
      last_purchase_cost = case when v_type = 'stock_in' then v_unit_cost else last_purchase_cost end,
      cost_status = v_cost_status
    where workspace_id = v_workspace_id
      and product_id = v_product_id;

    if v_valuation.average_cost is distinct from v_new_average then
      insert into public.product_cost_changes (
        workspace_id,
        product_id,
        movement_id,
        change_type,
        old_value,
        new_value,
        reason,
        created_by,
        operation_id
      )
      values (
        v_workspace_id,
        v_product_id,
        v_movement_id,
        'average_cost'::public.inventory_cost_change_type,
        v_valuation.average_cost,
        v_new_average,
        'Actualización por entrada de inventario',
        auth.uid(),
        v_operation_id
      );
    end if;

    if v_type = 'stock_in' then
      insert into public.product_cost_changes (
        workspace_id,
        product_id,
        movement_id,
        change_type,
        old_value,
        new_value,
        reason,
        created_by,
        operation_id
      )
      values (
        v_workspace_id,
        v_product_id,
        v_movement_id,
        'purchase_cost'::public.inventory_cost_change_type,
        v_valuation.last_purchase_cost,
        v_unit_cost,
        'Coste de entrada rápida',
        auth.uid(),
        v_operation_id
      );
    end if;
  else
    v_new_average := v_valuation.average_cost;
    v_cost_status := case
      when v_valuation.average_cost is null then 'pending'::public.inventory_cost_status
      when v_valuation.average_cost = 0 then 'free'::public.inventory_cost_status
      else 'known'::public.inventory_cost_status
    end;
    v_unit_cost := v_valuation.average_cost;
  end if;

  insert into public.inventory_movement_costs (
    movement_id,
    unit_cost,
    total_cost,
    average_cost_before,
    average_cost_after,
    cost_status
  )
  values (
    v_movement_id,
    v_unit_cost,
    case when v_unit_cost is null then null else round(abs(v_delta) * v_unit_cost, 4) end,
    v_valuation.average_cost,
    v_new_average,
    v_cost_status
  );

  if jsonb_typeof(p_payload -> 'price_updates') = 'array' then
    for v_price_update in
      select value from jsonb_array_elements(p_payload -> 'price_updates')
    loop
      v_price_product := null;
      select pp.product_id, pp.sale_price
      into v_price_product, v_old_price
      from public.product_presentations pp
      where pp.workspace_id = v_workspace_id
        and pp.id = (v_price_update ->> 'presentation_id')::uuid
      for update;

      if v_price_product is null or v_price_product <> v_product_id then
        raise exception 'Una actualización de precio no pertenece al producto.';
      end if;

      if (v_price_update ->> 'sale_price') is null
         or (v_price_update ->> 'sale_price')::numeric < 0 then
        raise exception 'El nuevo precio debe ser mayor o igual a cero.';
      end if;

      if v_old_price is distinct from (v_price_update ->> 'sale_price')::numeric then
        update public.product_presentations
        set sale_price = (v_price_update ->> 'sale_price')::numeric
        where id = (v_price_update ->> 'presentation_id')::uuid;

        insert into public.product_price_changes (
          workspace_id,
          product_id,
          presentation_id,
          old_value,
          new_value,
          reason,
          created_by,
          operation_id
        )
        values (
          v_workspace_id,
          v_product_id,
          (v_price_update ->> 'presentation_id')::uuid,
          v_old_price,
          (v_price_update ->> 'sale_price')::numeric,
          coalesce(nullif(btrim(v_price_update ->> 'reason'), ''), 'Actualización durante entrada de existencias'),
          auth.uid(),
          v_operation_id
        );
      end if;
    end loop;
  end if;

  update public.inventory_operations
  set response = jsonb_build_object(
    'movement_id', v_movement_id,
    'stock_before', v_before,
    'stock_after', v_after,
    'average_cost', v_new_average
  )
  where id = v_operation_id;

  return jsonb_build_object(
    'movement_id', v_movement_id,
    'stock_before', v_before,
    'stock_after', v_after,
    'average_cost', v_new_average
  );
end;
$$;

revoke all on function public.save_product(jsonb) from public;
revoke all on function public.record_inventory_movement(jsonb) from public;

grant execute on function public.save_product(jsonb) to authenticated;
grant execute on function public.record_inventory_movement(jsonb) to authenticated;

commit;
