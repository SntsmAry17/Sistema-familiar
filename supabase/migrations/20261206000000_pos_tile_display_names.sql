alter table public.product_pos_tiles
  add column if not exists display_name text;

alter table public.product_pos_tiles
  drop constraint if exists product_pos_tiles_display_name_check;

alter table public.product_pos_tiles
  add constraint product_pos_tiles_display_name_check
  check (display_name is null or char_length(btrim(display_name)) between 1 and 60);

grant update (display_name) on table public.product_pos_tiles to authenticated;
