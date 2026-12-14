\set ws '22222222-2222-2222-2222-222222222222'
select set_config('app.uid','11111111-1111-1111-1111-111111111111',false);
select public.record_inventory_movement(jsonb_build_object(
  'workspace_id', :'ws'::text,
  'product_id', 'ca919357-352e-435c-9b1c-14adea14330a',
  'movement_type', 'damaged',
  'quantity', 2,
  'reason', 'Test fase3 damaged',
  'idempotency_key', 'fase3-dmg-00000001'
)) as dmg_result;
select quantity, open_quantity from product_inventory where workspace_id=:'ws' and product_id='ca919357-352e-435c-9b1c-14adea14330a';
-- reintento idempotente: no debe duplicar descuento
select public.record_inventory_movement(jsonb_build_object(
  'workspace_id', :'ws'::text,
  'product_id', 'ca919357-352e-435c-9b1c-14adea14330a',
  'movement_type', 'damaged',
  'quantity', 2,
  'reason', 'Test fase3 damaged',
  'idempotency_key', 'fase3-dmg-00000001'
)) as retry_result;
select quantity, open_quantity from product_inventory where workspace_id=:'ws' and product_id='ca919357-352e-435c-9b1c-14adea14330a';
