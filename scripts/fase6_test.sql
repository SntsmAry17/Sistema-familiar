\set fam '44444444-4444-4444-4444-444444444444'
select set_config('app.uid','11111111-1111-1111-1111-111111111111',false);
-- meta sin objetivo monetario
select public.save_finance_goal(jsonb_build_object('workspace_id',:'fam'::text,'name','Fondo libre')) as goal_sin_objetivo;
-- aportación sin techo
with a as (select id from finance_accounts where workspace_id=:'fam' and name='Billetera'),
     g as (select id from finance_goals where workspace_id=:'fam' and name='Fondo libre')
select public.contribute_finance_goal(jsonb_build_object(
  'workspace_id',:'fam'::text,'goal_id',(select id::text from g),'account_id',(select id::text from a),
  'amount',500,'idempotency_key','f6-contrib-sin-objetivo')) as contrib_sin_techo;
-- categorías semilla
select kind, count(*) from finance_categories where workspace_id=:'fam' group by kind;
-- presupuesto semanal
with c as (select id from finance_categories where workspace_id=:'fam' and kind='expense' limit 1)
select public.save_finance_budget(jsonb_build_object(
  'workspace_id',:'fam'::text,'category_id',(select id::text from c),
  'period_kind','weekly','period_month','2027-01-05','limit_amount',75)) as budget_sem;
-- resumen + consumo tienda
select public.get_finance_summary(:'fam'::uuid) -> 'budgets' as budgets_activos;
select public.get_family_store_consumption(:'fam'::uuid) as consumo_tienda;
