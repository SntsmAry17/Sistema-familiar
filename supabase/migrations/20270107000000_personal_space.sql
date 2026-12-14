-- Fase 7: espacio Personal.
-- Campos que faltan en el nucleo compartido: prioridad y cuenta asociada en
-- metas; cuota e intereses conocidos en obligaciones/compromisos. No se
-- crean estructuras paralelas: se extienden las tablas existentes.

alter table public.finance_goals
  add column if not exists priority smallint not null default 0,
  add column if not exists account_id uuid references public.finance_accounts(id) on delete set null;

alter table public.finance_obligations
  add column if not exists installment_amount numeric(14,2),
  add column if not exists interest_amount numeric(14,2);

-- save_finance_goal con prioridad y cuenta/fondo asociado.
create or replace function public.save_finance_goal(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_goal_id uuid := nullif(p_payload ->> 'id', '')::uuid;
  v_name text := btrim(coalesce(p_payload ->> 'name', ''));
  v_target numeric := nullif(p_payload ->> 'target_amount', '')::numeric;
  v_account_id uuid := nullif(p_payload ->> 'account_id', '')::uuid;
  v_row public.finance_goals%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  perform public.assert_finance_workspace(v_workspace_id);
  if not public.has_finance_write_access(v_workspace_id) then
    raise exception 'No tienes permisos para gestionar metas.';
  end if;

  if v_account_id is not null and not exists (
    select 1 from public.finance_accounts
    where id = v_account_id and workspace_id = v_workspace_id
  ) then
    raise exception 'La cuenta asociada no pertenece a este espacio.';
  end if;

  if v_goal_id is not null then
    update public.finance_goals
    set
      name = coalesce(nullif(v_name, ''), name),
      target_amount = case
        when (p_payload ? 'target_amount') then greatest(coalesce(v_target, target_amount), current_amount)
        else target_amount
      end,
      target_date = coalesce(nullif(p_payload ->> 'target_date', '')::date, target_date),
      notes = coalesce(nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''), notes),
      status = coalesce((p_payload ->> 'status')::public.entity_status, status),
      priority = coalesce(nullif(p_payload ->> 'priority', '')::smallint, priority),
      account_id = case when (p_payload ? 'account_id') then v_account_id else account_id end,
      updated_at = now()
    where workspace_id = v_workspace_id and id = v_goal_id
    returning * into v_row;
    if v_row.id is null then
      raise exception 'La meta no existe.';
    end if;
  else
    if v_name = '' then
      raise exception 'Introduce el nombre de la meta.';
    end if;
    if v_target is not null and v_target <= 0 then
      raise exception 'El monto objetivo debe ser mayor que cero.';
    end if;
    insert into public.finance_goals (
      workspace_id, name, target_amount, target_date, notes, priority, account_id, created_by
    )
    values (
      v_workspace_id, v_name, v_target,
      nullif(p_payload ->> 'target_date', '')::date,
      nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''),
      coalesce(nullif(p_payload ->> 'priority', '')::smallint, 0),
      v_account_id,
      auth.uid()
    )
    returning * into v_row;
  end if;

  return jsonb_build_object('goal_id', v_row.id, 'current_amount', v_row.current_amount, 'target_amount', v_row.target_amount);
end;
$$;

-- save_finance_obligation con cuota e intereses conocidos (nunca se inventan
-- tasas: solo se almacena lo que el usuario declara).
create or replace function public.save_finance_obligation(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid := (p_payload ->> 'workspace_id')::uuid;
  v_obligation_id uuid := nullif(p_payload ->> 'id', '')::uuid;
  v_name text := btrim(coalesce(p_payload ->> 'name', ''));
  v_amount numeric := (p_payload ->> 'original_amount')::numeric;
  v_row public.finance_obligations%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  perform public.assert_finance_workspace(v_workspace_id);
  if not public.has_finance_write_access(v_workspace_id) then
    raise exception 'No tienes permisos para gestionar obligaciones.';
  end if;

  if v_obligation_id is not null then
    update public.finance_obligations
    set
      name = coalesce(nullif(v_name, ''), name),
      due_date = coalesce(nullif(p_payload ->> 'due_date', '')::date, due_date),
      frequency = coalesce(nullif(p_payload ->> 'frequency', ''), frequency),
      notes = coalesce(nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''), notes),
      status = coalesce((p_payload ->> 'status')::public.entity_status, status),
      installment_amount = case
        when (p_payload ? 'installment_amount') then nullif(p_payload ->> 'installment_amount', '')::numeric
        else installment_amount
      end,
      interest_amount = case
        when (p_payload ? 'interest_amount') then nullif(p_payload ->> 'interest_amount', '')::numeric
        else interest_amount
      end,
      updated_at = now()
    where workspace_id = v_workspace_id and id = v_obligation_id
    returning * into v_row;
    if v_row.id is null then
      raise exception 'La obligación no existe.';
    end if;
  else
    if v_name = '' or coalesce(v_amount, 0) <= 0 then
      raise exception 'Introduce el nombre y el monto de la obligación.';
    end if;
    insert into public.finance_obligations (
      workspace_id, name, original_amount, due_date, frequency, notes,
      installment_amount, interest_amount, created_by
    )
    values (
      v_workspace_id, v_name, v_amount,
      nullif(p_payload ->> 'due_date', '')::date,
      nullif(p_payload ->> 'frequency', ''),
      nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''),
      nullif(p_payload ->> 'installment_amount', '')::numeric,
      nullif(p_payload ->> 'interest_amount', '')::numeric,
      auth.uid()
    )
    returning * into v_row;
  end if;

  return jsonb_build_object('obligation_id', v_row.id);
end;
$$;
