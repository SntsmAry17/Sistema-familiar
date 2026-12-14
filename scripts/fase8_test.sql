-- Fase 8: integracion entre espacios. Requiere la cadena completa y los datos
-- semilla de pruebas (tienda 2222, familia 4444, personal 7777 de Ana).
-- Resultados observados en pgtest3:
--   aportacion 50:  tienda 72.50 -> 22.50, familia 355 -> 405
--   devolucion 20:  tienda -> 42.50, familia -> 385 (reintento idempotente)
--   familia->personal 10: enlazado, 375 / 260
--   tienda->meta 15: meta 15, familia 390 (exceso sobre objetivo rechazado)
--   gasto directo 5: tienda -> 22.50, movimiento expense con account_id nulo

select set_config('app.uid','11111111-1111-1111-1111-111111111111',false);

-- Tienda -> Familia (jornada cerrada, efectivo compartido)
select transfer_store_to_finance(jsonb_build_object(
  'store_workspace_id','22222222-2222-2222-2222-222222222222',
  'finance_workspace_id','44444444-4444-4444-4444-444444444444',
  'cash_account_id','9d42e801-80f5-4363-b221-cb9cc98aa284',
  'finance_account_id','b9b787bc-feb9-49c1-810b-1b85671ce993',
  'amount',50,'reason','Aporte mensual','idempotency_key','fase8-aport-01'));

-- Familia -> Tienda (devolucion)
select transfer_finance_to_store(jsonb_build_object(
  'finance_workspace_id','44444444-4444-4444-4444-444444444444',
  'store_workspace_id','22222222-2222-2222-2222-222222222222',
  'finance_account_id','b9b787bc-feb9-49c1-810b-1b85671ce993',
  'cash_account_id','9d42e801-80f5-4363-b221-cb9cc98aa284',
  'amount',20,'reason','Devolucion parcial','idempotency_key','fase8-devol-01'));

-- Familia -> Personal (Ana es family_collaborator y personal_owner)
select set_config('app.uid','aaaaaaaa-0000-0000-0000-000000000001',false);
select transfer_finance_to_finance(jsonb_build_object(
  'source_workspace_id','44444444-4444-4444-4444-444444444444',
  'target_workspace_id','77777777-7777-7777-7777-777777777777',
  'source_account_id','b9b787bc-feb9-49c1-810b-1b85671ce993',
  'target_account_id','0a42c504-8873-4fa5-8c52-f819b288a394',
  'amount',10,'reason','Prestamo a Ana','idempotency_key','fase8-f2f-01'));

-- Permiso insuficiente: un miembro sin rol en el espacio destino es rechazado
select set_config('app.uid','aaaaaaaa-0000-0000-0000-000000000002',false);
select transfer_finance_to_finance(jsonb_build_object(
  'source_workspace_id','44444444-4444-4444-4444-444444444444',
  'target_workspace_id','77777777-7777-7777-7777-777777777777',
  'source_account_id','b9b787bc-feb9-49c1-810b-1b85671ce993',
  'target_account_id','0a42c504-8873-4fa5-8c52-f819b288a394',
  'amount',10,'idempotency_key','fase8-f2f-deny'));
-- ERROR esperado: sin acceso al espacio origen/destino

-- Tienda -> meta familiar (reserva en cuenta, sin jornada abierta)
select set_config('app.uid','11111111-1111-1111-1111-111111111111',false);
select transfer_store_to_goal(jsonb_build_object(
  'store_workspace_id','22222222-2222-2222-2222-222222222222',
  'finance_workspace_id','44444444-4444-4444-4444-444444444444',
  'cash_account_id','9d42e801-80f5-4363-b221-cb9cc98aa284',
  'finance_account_id','b9b787bc-feb9-49c1-810b-1b85671ce993',
  'goal_id','fa894de5-44e6-4fa9-a990-c83bcd1f1d16',
  'amount',15,'idempotency_key','fase8-goal-01'));

-- Gasto familiar pagado directo desde Tienda (no sube el saldo familiar)
select pay_finance_expense_from_store(jsonb_build_object(
  'store_workspace_id','22222222-2222-2222-2222-222222222222',
  'finance_workspace_id','44444444-4444-4444-4444-444444444444',
  'cash_account_id','9d42e801-80f5-4363-b221-cb9cc98aa284',
  'amount',5,'reason','Utiles escolares','idempotency_key','fase8-dir-01'));
