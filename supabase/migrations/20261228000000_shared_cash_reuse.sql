-- Corrección: ensure_shared_cash_account fallaba cuando ya existía una
-- cuenta física llamada "Efectivo general" (conflicto con el índice único
-- por nombre). Ahora la reutiliza marcándola como efectivo compartido.

create or replace function public.ensure_shared_cash_account(p_workspace_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_account_id uuid;
begin
  select id into v_account_id
  from public.cash_accounts
  where workspace_id = p_workspace_id
    and is_shared_cash
  limit 1;

  if v_account_id is null then
    select id into v_account_id
    from public.cash_accounts
    where workspace_id = p_workspace_id
      and lower(name) = 'efectivo general'
      and account_type <> 'sales_drawer'
      and status = 'active'
    limit 1;
    if v_account_id is not null then
      update public.cash_accounts
      set is_shared_cash = true
      where id = v_account_id;
    end if;
  end if;

  if v_account_id is null then
    insert into public.cash_accounts (
      workspace_id,
      name,
      account_type,
      current_balance,
      allow_negative,
      is_shared_cash,
      created_by
    )
    values (
      p_workspace_id,
      'Efectivo general',
      'other',
      0,
      false,
      true,
      auth.uid()
    )
    returning id into v_account_id;
  end if;

  return v_account_id;
end;
$$;

revoke all on function public.ensure_shared_cash_account(uuid) from public;
