\set ws '22222222-2222-2222-2222-222222222222'
select set_config('app.uid','11111111-1111-1111-1111-111111111111',false);

-- Recepción parcial: 4 de 10
select public.receive_supplier_order(jsonb_build_object(
  'workspace_id', :'ws'::text,
  'order_id', '5b692164-83f8-4968-82fd-f89e905c8a3b',
  'items', jsonb_build_array(jsonb_build_object('order_item_id','07a44682-d0fa-4b76-ac1a-6a13c78c6b99','quantity',4)),
  'paid_amount', 0,
  'idempotency_key', 'fase3-rcv-00000001'
)) as partial_result;

select status, received_quantity from supplier_orders so join supplier_order_items soi on soi.order_id=so.id where so.id='5b692164-83f8-4968-82fd-f89e905c8a3b';

-- Recepción del resto (6)
select public.receive_supplier_order(jsonb_build_object(
  'workspace_id', :'ws'::text,
  'order_id', '5b692164-83f8-4968-82fd-f89e905c8a3b',
  'paid_amount', 0,
  'idempotency_key', 'fase3-rcv-00000002'
)) as full_result;

select status from supplier_orders where id='5b692164-83f8-4968-82fd-f89e905c8a3b';
select public.get_purchase_list(:'ws'::uuid) as purchase_list;
