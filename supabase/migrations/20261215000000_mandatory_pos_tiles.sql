begin;

-- Every product must have a POS card: reactivate hidden tiles for active
-- products, except products configured as recharge companies (they are reached
-- through the fixed "Recargas" card instead).
update public.product_pos_tiles tile
set status = 'active'
from public.products product
where product.workspace_id = tile.workspace_id
  and product.id = tile.product_id
  and product.status = 'active'
  and tile.status = 'inactive'
  and not exists (
    select 1
    from public.recharge_companies company
    where company.workspace_id = product.workspace_id
      and company.product_id = product.id
  );

-- Create a default card for every active product that does not have one yet.
-- Cards are grouped by category name like the product form does.
insert into public.product_pos_tiles (
  workspace_id,
  product_id,
  presentation_id,
  icon_key,
  color_key,
  shape,
  page_number,
  sort_order,
  status,
  created_by
)
select
  product.workspace_id,
  product.id,
  presentation.id,
  product.pos_icon_key,
  product.pos_color_key,
  product.pos_shape,
  dense_rank() over (partition by product.workspace_id order by category.name) as page_number,
  (row_number() over (partition by product.workspace_id, category.name order by product.name) - 1) as sort_order,
  'active',
  product.created_by
from public.products product
join public.product_categories category
  on category.workspace_id = product.workspace_id
 and category.id = product.category_id
left join lateral (
  select candidate.id
  from public.product_presentations candidate
  where candidate.workspace_id = product.workspace_id
    and candidate.product_id = product.id
    and candidate.status = 'active'
  order by candidate.is_primary desc, candidate.is_for_sale desc, candidate.created_at
  limit 1
) presentation on true
where product.status = 'active'
  and not exists (
    select 1
    from public.recharge_companies company
    where company.workspace_id = product.workspace_id
      and company.product_id = product.id
  )
  and not exists (
    select 1
    from public.product_pos_tiles tile
    where tile.workspace_id = product.workspace_id
      and tile.product_id = product.id
  );

commit;
