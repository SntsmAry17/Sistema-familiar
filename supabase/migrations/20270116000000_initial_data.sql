-- Fase 16 (§16.10-16.11): registro de deudas historicas sin ventas ni
-- compras ficticias. sale_id pasa a ser opcional solo para deudas previas.

alter table public.customer_debts
  alter column sale_id drop not null;

alter table public.customer_debts
  add column if not exists is_opening_balance boolean not null default false;

alter table public.supplier_debts
  add column if not exists is_opening_balance boolean not null default false;

create or replace function public.register_historical_debt(
  p_workspace_id uuid,
  p_kind text,
  p_party_id uuid,
  p_amount numeric,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_debt_id uuid := gen_random_uuid();
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;
  if not public.has_store_manage_access(p_workspace_id) then
    raise exception 'No tienes permisos para registrar deudas históricas.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'El monto debe ser mayor que cero.';
  end if;

  if p_kind = 'customer' then
    insert into public.customer_debts (
      id, workspace_id, sale_id, customer_id, original_amount, remaining_amount,
      status, is_opening_balance, created_by
    )
    select v_debt_id, p_workspace_id, null, p_party_id, p_amount, p_amount,
      'pending', true, auth.uid()
    where exists (
      select 1 from public.customers
      where id = p_party_id and workspace_id = p_workspace_id and status = 'active'
    );
    if not found then
      raise exception 'El cliente no existe en este espacio.';
    end if;
  elsif p_kind = 'supplier' then
    insert into public.supplier_debts (
      id, workspace_id, supplier_id, original_amount, paid_amount,
      status, is_opening_balance, created_by
    )
    select v_debt_id, p_workspace_id, p_party_id, p_amount, 0,
      'active', true, auth.uid()
    where exists (
      select 1 from public.suppliers
      where id = p_party_id and workspace_id = p_workspace_id and status = 'active'
    );
    if not found then
      raise exception 'El proveedor no existe en este espacio.';
    end if;
  else
    raise exception 'Tipo de deuda no válido (customer|supplier).';
  end if;

  return jsonb_build_object('debt_id', v_debt_id, 'kind', p_kind, 'amount', p_amount);
end;
$$;

revoke all on function public.register_historical_debt(uuid, text, uuid, numeric, text) from public;
grant execute on function public.register_historical_debt(uuid, text, uuid, numeric, text) to authenticated;

comment on column public.customer_debts.is_opening_balance is 'Deuda existente antes de adoptar el sistema; no proviene de una venta registrada.';
comment on column public.supplier_debts.is_opening_balance is 'Deuda existente antes de adoptar el sistema; no proviene de una compra registrada.';
