-- Fase 1 (correccion de regresion): complete_sale fallaba con el check
-- product_inventory_open_within_total al vender stock suelto cuando
-- open_quantity = quantity (el core rebajaba quantity antes de open).
--
-- Ademas, un reintento idempotente devolvia la respuesta cacheada del core
-- pero volvia a consumir saldo electronico, a insertar recharge_operations
-- y a descontar open_quantity (doble efecto). Ahora:
--   1. se devuelve la respuesta registrada antes de cualquier mutacion;
--   2. open_quantity se descuenta antes del core (misma transaccion);
--   3. el ajuste open<=quantity queda solo como defensa.

create or replace function public.complete_sale(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_item jsonb;
  v_required numeric;
  v_result jsonb;
  v_sale_id uuid;
  v_opt record;
  v_balance public.recharge_ebalances%rowtype;
  v_recharges jsonb := '[]'::jsonb;
  v_operations jsonb := '[]'::jsonb;
  v_recharge record;
  v_need record;
declare
  v_cached jsonb;
begin
  -- Reintento idempotente: devuelve la respuesta registrada sin repetir efectos
  -- (evita doble consumo de saldo electronico y de stock suelto).
  if v_workspace_id is not null and nullif(btrim(p_payload ->> 'idempotency_key'), '') is not null then
    select io.response into v_cached
    from public.inventory_operations io
    where io.workspace_id = v_workspace_id
      and io.operation_type = 'complete_sale'
      and io.idempotency_key = btrim(p_payload ->> 'idempotency_key')
      and io.request_hash = md5(public.normalize_inventory_request(p_payload)::text)
      and io.response is not null
    limit 1;
    if v_cached is not null then
      return v_cached;
    end if;
  end if;

  if v_workspace_id is not null then
    -- Validar saldo electronico antes de registrar la venta.
    for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'items', '[]'::jsonb))
    loop
      if (v_item ->> 'presentation_id') is null then
        continue;
      end if;

      select o.*
        into v_opt
      from (
        select rd.presentation_id, rd.recharge_company_id, rd.status as option_status,
               rc.status as company_status, 'balance' as kind, null::text as option_name,
               rd.sale_price, rd.amount_delivered, null::numeric as ebalance_amount
        from public.recharge_denominations rd
        join public.recharge_companies rc
          on rc.workspace_id = rd.workspace_id
         and rc.id = rd.recharge_company_id
        where rd.workspace_id = v_workspace_id
        union all
        select rp.presentation_id, rp.recharge_company_id, rp.status,
               rc.status, 'package', rp.name,
               rp.sale_price, null::numeric, rp.ebalance_amount
        from public.recharge_packages rp
        join public.recharge_companies rc
          on rc.workspace_id = rp.workspace_id
         and rc.id = rp.recharge_company_id
        where rp.workspace_id = v_workspace_id
      ) o
      where o.presentation_id = (v_item ->> 'presentation_id')::uuid;

      if v_opt.presentation_id is not null then
        if v_opt.company_status <> 'active' or v_opt.option_status <> 'active' then
          raise exception 'Esta opción de recarga no está disponible.';
        end if;
        if (v_item ->> 'quantity')::numeric <> trunc((v_item ->> 'quantity')::numeric)
           or (v_item ->> 'quantity')::numeric <= 0 then
          raise exception 'Las recargas se venden en unidades enteras.';
        end if;

        if v_opt.kind = 'balance' then
          v_required := v_opt.amount_delivered * (v_item ->> 'quantity')::numeric;
        else
          v_required := v_opt.ebalance_amount * (v_item ->> 'quantity')::numeric;
        end if;

        if v_required > 0 then
          v_balance := public.ensure_recharge_ebalance(v_workspace_id, v_opt.recharge_company_id);

          if v_balance.current_balance < v_required then
            raise exception 'Saldo electrónico insuficiente para la recarga (disponible $%, requerido $%).',
              to_char(v_balance.current_balance, 'FM999999990.00'),
              to_char(v_required, 'FM999999990.00');
          end if;

          v_recharges := v_recharges || jsonb_build_object(
            'recharge_ebalance_id', v_balance.id,
            'recharge_company_id', v_opt.recharge_company_id,
            'amount', v_required
          );
        end if;

        v_operations := v_operations || jsonb_build_object(
          'recharge_company_id', v_opt.recharge_company_id,
          'kind', v_opt.kind,
          'option_label', coalesce(
            v_opt.option_name,
            'Saldo $' || btrim(to_char(v_opt.amount_delivered, 'FM999999990.00'))
          ),
          'amount_delivered', case
            when v_opt.kind = 'balance' then v_opt.amount_delivered * (v_item ->> 'quantity')::numeric
            else null
          end,
          'sale_price', v_opt.sale_price * (v_item ->> 'quantity')::numeric,
          'ebalance_consumed', v_required
        );
      end if;
    end loop;

    -- Reservar stock abierto: falla antes de tocar la venta cuando el grano
    -- suelto no cubre todas las lineas vendidas a granel.
    for v_need in
      select
        p.id as product_id,
        p.item_type,
        p.name as product_name,
        sum((item_value.value ->> 'quantity')::numeric * pp.conversion_factor) as open_needed
      from jsonb_array_elements(p_payload -> 'items') item_value
      join public.product_presentations pp
        on pp.workspace_id = v_workspace_id
       and pp.id = (item_value.value ->> 'presentation_id')::uuid
      join public.products p
        on p.workspace_id = v_workspace_id
       and p.id = (item_value.value ->> 'product_id')::uuid
      where p.item_type <> 'digital_service'
        and not (p.item_type = 'physical_divisible' and pp.is_closed_package)
      group by p.id, p.item_type, p.name
      order by p.id
    loop
      insert into public.product_inventory (workspace_id, product_id, quantity)
      values (v_workspace_id, v_need.product_id, 0)
      on conflict (workspace_id, product_id) do nothing;

      perform 1
      from public.product_inventory pi
      where pi.workspace_id = v_workspace_id
        and pi.product_id = v_need.product_id
      for update;

      if v_need.item_type = 'physical_divisible'
         and (
           select coalesce(pi.open_quantity, 0)
           from public.product_inventory pi
           where pi.workspace_id = v_workspace_id
             and pi.product_id = v_need.product_id
         ) < v_need.open_needed then
        raise exception 'No hay grano suelto suficiente de %; abre un paquete primero.', v_need.product_name;
      end if;

      -- Descontar el stock abierto ANTES de que el core rebaje quantity:
      -- el check open_within_total exige open <= quantity en cada escritura.
      update public.product_inventory pi
      set open_quantity = greatest(0, pi.open_quantity - v_need.open_needed)
      where pi.workspace_id = v_workspace_id
        and pi.product_id = v_need.product_id;
    end loop;
  end if;

  v_result := public.complete_sale_core(p_payload);
  v_sale_id := (v_result ->> 'sale_id')::uuid;

  -- Consumir saldo electronico una vez registrada la venta.
  for v_recharge in
    select value from jsonb_array_elements(v_recharges)
  loop
    update public.recharge_ebalances
    set
      current_balance = round(current_balance - (v_recharge.value ->> 'amount')::numeric, 2),
      updated_at = now()
    where id = (v_recharge.value ->> 'recharge_ebalance_id')::uuid
    returning * into v_balance;

    insert into public.recharge_ebalance_movements (
      workspace_id,
      recharge_company_id,
      recharge_ebalance_id,
      kind,
      balance_amount,
      sale_id,
      reason,
      balance_after,
      created_by
    )
    values (
      v_workspace_id,
      (v_recharge.value ->> 'recharge_company_id')::uuid,
      v_balance.id,
      'consumption',
      -1 * (v_recharge.value ->> 'amount')::numeric,
      v_sale_id,
      'Venta de recarga',
      v_balance.current_balance,
      auth.uid()
    );
  end loop;

  -- Registrar cada operacion de recarga como pendiente de confirmacion.
  for v_recharge in
    select value from jsonb_array_elements(v_operations)
  loop
    insert into public.recharge_operations (
      workspace_id,
      recharge_company_id,
      sale_id,
      kind,
      option_label,
      amount_delivered,
      sale_price,
      ebalance_consumed,
      status,
      created_by
    )
    values (
      v_workspace_id,
      (v_recharge.value ->> 'recharge_company_id')::uuid,
      v_sale_id,
      v_recharge.value ->> 'kind',
      v_recharge.value ->> 'option_label',
      (v_recharge.value ->> 'amount_delivered')::numeric,
      (v_recharge.value ->> 'sale_price')::numeric,
      (v_recharge.value ->> 'ebalance_consumed')::numeric,
      'pending',
      auth.uid()
    );
  end loop;

  -- El stock abierto ya se desconto antes del core; se mantiene un ajuste
  -- defensivo por si existieran datos anteriores con open > quantity.
  update public.product_inventory pi
  set open_quantity = pi.quantity
  where pi.workspace_id = v_workspace_id
    and pi.open_quantity > pi.quantity;

  return v_result;
end;
$$;

revoke all on function public.complete_sale(jsonb) from public;
grant execute on function public.complete_sale(jsonb) to authenticated;
