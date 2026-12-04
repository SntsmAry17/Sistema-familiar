-- Verificación administrativa de la migración de inventario.
-- Ejecutar en SQL Editor con un proyecto de prueba; no usar datos reales.

select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in (
    'inventory_units',
    'product_categories',
    'products',
    'product_presentations',
    'product_barcodes',
    'product_inventory',
    'product_valuations',
    'inventory_operations',
    'inventory_movements',
    'inventory_movement_costs',
    'product_price_changes',
    'product_cost_changes'
  )
order by tablename;

select tablename, policyname, cmd, roles
from pg_policies
where schemaname = 'public'
  and (tablename like 'product_%' or tablename like 'inventory_%')
order by tablename, policyname;

select grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in (
    'product_valuations',
    'inventory_movement_costs',
    'product_cost_changes',
    'inventory_operations'
  )
order by table_name, grantee, privilege_type;

select proname, prosecdef, proconfig
from pg_proc
where pronamespace = 'public'::regnamespace
  and proname in (
    'save_product',
    'record_inventory_movement',
    'get_inventory_summary',
    'claim_inventory_operation'
  )
order by proname;
