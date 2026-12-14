\set ws '22222222-2222-2222-2222-222222222222'
select set_config('app.uid','11111111-1111-1111-1111-111111111111',false);

with li as (
  select pi.id, pi.purchase_id from purchase_items pi
  join purchases p on p.id = pi.purchase_id
  where pi.purchase_id='540fbc79-515d-4c35-a30b-144f27233950' limit 1
)
select public.return_purchase(jsonb_build_object(
  'workspace_id', :'ws'::text,
  'purchase_id', (select purchase_id::text from li),
  'items', jsonb_build_array(jsonb_build_object('purchase_item_id',(select id::text from li),'quantity',4)),
  'refund_amount', 0,
  'debt_reduction', 2.40,
  'reason', 'Test fase 3',
  'idempotency_key', 'fase3-ret-00000001'
)) as return_result;

select quantity, open_quantity from product_inventory where workspace_id=:'ws' and product_id='ca919357-352e-435c-9b1c-14adea14330a';
select refund_amount, debt_reduction, reason from purchase_returns order by created_at desc limit 1;
select original_amount, paid_amount, status from supplier_debts where purchase_id='540fbc79-515d-4c35-a30b-144f27233950';
