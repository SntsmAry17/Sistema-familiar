-- Fase 3 fix: `record_inventory_movement` hit the same `open_within_total`
-- ordering bug as `complete_sale` -- the core lowers `quantity` before the
-- wrapper can reduce `open_quantity`, tripping the check whenever loose
-- stock equals the remaining total. Retry attempts also duplicated the
-- open-stock decrement. Same fix pattern: early idempotent return plus a
-- pre-core decrement of the loose bucket for outbound open-stock moves.

create or replace function public.record_inventory_movement(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_product_id uuid := (p_payload ->> 'product_id')::uuid;
  v_type public.inventory_movement_type := (p_payload ->> 'movement_type')::public.inventory_movement_type;
  v_presentation_id uuid := nullif(p_payload ->> 'presentation_id', '')::uuid;
  v_is_closed boolean;
  v_stock_target text;
  v_before numeric;
  v_after numeric;
  v_open_before numeric;
  v_open_after numeric;
  v_entered numeric;
  v_factor numeric;
  v_base numeric;
begin
  -- Closed-package purchases seal the stock; everything else loosens it.
  -- `stock_target` ('open' | 'closed') overrides that default.
  select pp.is_closed_package into v_is_closed
  from public.product_presentations pp
  where pp.workspace_id = v_workspace_id
    and pp.id = v_presentation_id;

  v_stock_target := coalesce(
    nullif(btrim(p_payload ->> 'stock_target'), ''),
    case when coalesce(v_is_closed, false) then 'closed' else 'open' end
  );

  if v_stock_target not in ('open', 'closed') then
    raise exception 'Ubicación de existencias no válida.';
  end if;

  select quantity, open_quantity into v_before, v_open_before
  from public.product_inventory
  where workspace_id = v_workspace_id
    and product_id = v_product_id
  for update;
  v_before := coalesce(v_before, 0);
  v_open_before := coalesce(v_open_before, 0);

  -- Idempotent retry: return the stored response before touching open stock
  -- again (the core would return it anyway, but the pre-decrement below
  -- must not run twice).
  select io.response into v_result
  from public.inventory_operations io
  where io.workspace_id = v_workspace_id
    and io.operation_type = 'inventory_movement'
    and io.idempotency_key = nullif(btrim(p_payload ->> 'idempotency_key'), '')
    and io.request_hash = md5(public.normalize_inventory_request(p_payload)::text)
    and io.response is not null;

  if v_result is not null then
    return v_result;
  end if;

  -- Keep the loose bucket consistent before the core moves the total:
  -- outbound open-stock movements (and recounts below the loose amount)
  -- would otherwise trip `product_inventory_open_within_total` mid-operation.
  v_entered := coalesce((p_payload ->> 'quantity')::numeric, 0);
  v_factor := coalesce(
    (select pp.conversion_factor
     from public.product_presentations pp
     where pp.workspace_id = v_workspace_id
       and pp.id = v_presentation_id),
    1
  );
  v_base := v_entered * v_factor;

  if v_stock_target = 'open' then
    if v_type = 'physical_count' then
      v_open_after := least(v_open_before, v_base);
    elsif v_type in (
      'adjustment_decrease', 'family_consumption', 'personal_consumption',
      'internal_consumption', 'damaged', 'expired', 'lost'
    ) then
      v_open_after := greatest(0, v_open_before - v_base);
    else
      v_open_after := null;
    end if;

    if v_open_after is not null and v_open_after < v_open_before then
      update public.product_inventory
      set open_quantity = v_open_after
      where workspace_id = v_workspace_id
        and product_id = v_product_id;
    end if;
  end if;

  v_result := public.record_inventory_movement_core(p_payload);

  select quantity into v_after
  from public.product_inventory
  where workspace_id = v_workspace_id
    and product_id = v_product_id;

  if v_type = 'physical_count' then
    -- A recount only guarantees the total; the loose portion can never
    -- exceed it and the discrepancy is charged against open stock first.
    v_open_after := least(v_open_before, v_after);
  elsif v_after > v_before then
    v_open_after := case when v_stock_target = 'closed' then v_open_before else v_open_before + (v_after - v_before) end;
  else
    v_open_after := case when v_stock_target = 'closed' then v_open_before else v_open_before - (v_before - v_after) end;
    if v_open_after < 0 then
      raise exception 'La operación dejaría grano suelto negativo; abre un paquete primero.';
    end if;
  end if;

  update public.product_inventory
  set open_quantity = greatest(0, least(v_open_after, v_after))
  where workspace_id = v_workspace_id
    and product_id = v_product_id
  returning open_quantity into v_open_after;

  update public.inventory_movements
  set open_stock_before = v_open_before,
      open_stock_after = v_open_after
  where id = (v_result ->> 'movement_id')::uuid;

  return v_result || jsonb_build_object('open_stock_after', v_open_after);
end;
$$;
