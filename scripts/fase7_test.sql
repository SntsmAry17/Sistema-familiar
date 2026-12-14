-- Fase 7: verificacion del espacio Personal y su aislamiento.
-- Ejecutar en una base con la cadena completa de migraciones.
-- Requiere usuarios: 11111111-1111-1111-1111-111111111111 (admin comercial)
-- y aaaaaaaa-0000-0000-0000-000000000001 (segundo integrante del hogar).

-- Espacio personal propio del segundo usuario.
insert into workspaces (id, household_id, owner_user_id, name, type, status)
values ('77777777-7777-7777-7777-777777777777','55555555-5555-5555-5555-555555555555','aaaaaaaa-0000-0000-0000-000000000001','Personal Ana','personal','active')
on conflict do nothing;
insert into workspace_memberships (workspace_id, user_id, role, status)
values ('77777777-7777-7777-7777-777777777777','aaaaaaaa-0000-0000-0000-000000000001','personal_owner','active')
on conflict do nothing;

-- El dueno opera su espacio: cuenta con saldo inicial, meta con prioridad,
-- compromiso con cuota e intereses conocidos.
select set_config('app.uid','aaaaaaaa-0000-0000-0000-000000000001',false);
select save_finance_account(jsonb_build_object('workspace_id','77777777-7777-7777-7777-777777777777','name','Banco','account_type','bank','opening_balance',250,'idempotency_key','pers-acc-0002'));
select save_finance_goal(jsonb_build_object('workspace_id','77777777-7777-7777-7777-777777777777','name','Laptop','target_amount',800,'priority',1));
select save_finance_obligation(jsonb_build_object('workspace_id','77777777-7777-7777-7777-777777777777','name','Curso financiado','original_amount',300,'installment_amount',50,'interest_amount',15,'frequency','monthly','due_date','2027-02-01'));
select name, priority, target_amount from finance_goals where workspace_id='77777777-7777-7777-7777-777777777777';
select name, installment_amount, interest_amount from finance_obligations where workspace_id='77777777-7777-7777-7777-777777777777';

-- Aislamiento: el admin comercial NO accede al espacio personal ajeno.
-- Ambas llamadas deben fallar.
select set_config('app.uid','11111111-1111-1111-1111-111111111111',false);
select get_finance_summary('77777777-7777-7777-7777-777777777777');
-- ERROR: No tienes acceso a este espacio.
select save_finance_goal(jsonb_build_object('workspace_id','77777777-7777-7777-7777-777777777777','name','Intruso'));
-- ERROR: No tienes permisos para gestionar metas.
