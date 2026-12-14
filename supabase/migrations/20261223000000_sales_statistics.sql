-- Fase 7 (roadmap Fase 6): estadisticas comerciales del período:
-- productos mas vendidos, ventas por dia y por hora, metodos de pago
-- y ticket promedio.

create or replace function public.get_sales_statistics(
  p_workspace_id uuid,
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_from timestamptz := coalesce(p_from, date_trunc('month', now()));
  v_to timestamptz := coalesce(p_to, now());
  v_top_products jsonb;
  v_by_day jsonb;
  v_by_hour jsonb;
  v_by_method jsonb;
  v_count integer;
  v_total numeric;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  if p_workspace_id is null or not public.has_store_sales_access(p_workspace_id) then
    raise exception 'No tienes permisos para consultar estadísticas.';
  end if;
  if v_to <= v_from then
    raise exception 'El rango de fechas no es válido.';
  end if;

  select count(*), coalesce(sum(total_amount), 0)
  into v_count, v_total
  from public.sales
  where workspace_id = p_workspace_id
    and completed_at >= v_from
    and completed_at < v_to;

  select coalesce(jsonb_agg(row_to_json(bucket)), '[]'::jsonb)
  into v_top_products
  from (
    select
      si.product_name as name,
      round(sum(si.base_quantity - si.returned_quantity * si.conversion_factor), 3) as quantity,
      round(sum(si.line_total - si.line_total * (si.returned_quantity / si.quantity)), 2) as revenue
    from public.sale_items si
    join public.sales s on s.workspace_id = si.workspace_id and s.id = si.sale_id
    where si.workspace_id = p_workspace_id
      and s.completed_at >= v_from
      and s.completed_at < v_to
    group by si.product_id, si.product_name
    order by revenue desc
    limit 10
  ) bucket;

  select coalesce(jsonb_agg(row_to_json(bucket) order by bucket.day), '[]'::jsonb)
  into v_by_day
  from (
    select completed_at::date as day, count(*) as sales, round(sum(total_amount), 2) as total
    from public.sales
    where workspace_id = p_workspace_id
      and completed_at >= v_from
      and completed_at < v_to
    group by completed_at::date
  ) bucket;

  select coalesce(jsonb_agg(row_to_json(bucket) order by bucket.hour), '[]'::jsonb)
  into v_by_hour
  from (
    select extract(hour from completed_at)::int as hour, count(*) as sales, round(sum(total_amount), 2) as total
    from public.sales
    where workspace_id = p_workspace_id
      and completed_at >= v_from
      and completed_at < v_to
    group by extract(hour from completed_at)
  ) bucket;

  select coalesce(jsonb_object_agg(bucket.method, bucket.total), '{}'::jsonb)
  into v_by_method
  from (
    select sp.method::text as method, round(sum(sp.amount), 2) as total
    from public.sale_payments sp
    join public.sales s on s.workspace_id = sp.workspace_id and s.id = sp.sale_id
    where sp.workspace_id = p_workspace_id
      and s.completed_at >= v_from
      and s.completed_at < v_to
    group by sp.method
  ) bucket;

  return jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'sales_count', v_count,
    'sales_total', v_total,
    'average_ticket', case when v_count > 0 then round(v_total / v_count, 2) else 0 end,
    'top_products', v_top_products,
    'sales_by_day', v_by_day,
    'sales_by_hour', v_by_hour,
    'payments_by_method', v_by_method
  );
end;
$$;

revoke all on function public.get_sales_statistics(uuid, timestamptz, timestamptz) from public;
grant execute on function public.get_sales_statistics(uuid, timestamptz, timestamptz) to authenticated;

comment on function public.get_sales_statistics(uuid, timestamptz, timestamptz) is 'Estadísticas del período: productos más vendidos, ventas por día/hora, métodos de pago y ticket promedio.';
