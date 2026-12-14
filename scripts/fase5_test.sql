\set fam '44444444-4444-4444-4444-444444444444'
select set_config('app.uid','11111111-1111-1111-1111-111111111111',false);

-- Meta + aportación (reserva) + liberación
select public.save_finance_goal(jsonb_build_object('workspace_id',:'fam'::text,'name','Vacaciones','target_amount',200)) as goal;
with a as (select id from finance_accounts where workspace_id=:'fam' and name='Billetera'),
     g as (select id from finance_goals where workspace_id=:'fam' and name='Vacaciones')
select public.contribute_finance_goal(jsonb_build_object(
  'workspace_id',:'fam'::text,'goal_id',(select id::text from g),'account_id',(select id::text from a),
  'amount',60,'idempotency_key','f5-contrib-001')) as contrib;
with a as (select id from finance_accounts where workspace_id=:'fam' and name='Billetera'),
     g as (select id from finance_goals where workspace_id=:'fam' and name='Vacaciones')
select public.release_finance_goal(jsonb_build_object(
  'workspace_id',:'fam'::text,'goal_id',(select id::text from g),'account_id',(select id::text from a),
  'amount',20,'idempotency_key','f5-release-001')) as rel;
select (select current_amount from finance_goals where workspace_id=:'fam' and name='Vacaciones') as meta,
       (select current_balance from finance_accounts where workspace_id=:'fam' and name='Billetera') as billetera;

-- Reversión de la liberación (vuelve 20 a la meta)
with m as (select id from finance_movements where workspace_id=:'fam' and reason like 'Liberación%' limit 1)
select public.reverse_finance_movement((select id from m),'corrección') as rev;
select (select current_amount from finance_goals where workspace_id=:'fam' and name='Vacaciones') as meta,
       (select current_balance from finance_accounts where workspace_id=:'fam' and name='Billetera') as billetera;

-- Borrado: con movimientos debe rechazar
select public.delete_finance_account((select id from finance_accounts where workspace_id=:'fam' and name='Billetera'));
