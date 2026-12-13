# Estado actual del sistema (consolidado)

Documento de referencia única tras la consolidación de efectivo, jornada comercial, inventario de granos y saldo electrónico de recargas. Rama `feature/phase-03-pos`.

## Migraciones nuevas por aplicar en Supabase

- `20261215000000_mandatory_pos_tiles.sql`
- `20261216000000_shared_store_cash.sql`
- `20261217000000_grain_open_stock.sql`
- `20261218000000_recharge_ebalance.sql`
- `20261219000000_recharge_package_consumption.sql`

## Efectivo físico: un solo fondo compartido

- `cash_accounts.is_shared_cash` marca la única cuenta de efectivo físico real ("Efectivo general"), creada por `ensure_shared_cash_account`.
- Las cuentas `sales_drawer` son **cajas virtuales**: su `current_balance` permanece en 0. Todo movimiento de un turno se postea contra el efectivo compartido y solo se atribuye al turno vía `register_account_id` en `cash_movements`.
- Fondos (`distributor_fund`, `reserve`, `bank`, `other`) siguen siendo cuentas físicas propias donde se aparta dinero.

## Jornada comercial (`cash_days`)

- `cash_days` agrupa una jornada: varios turnos (`cash_sessions.cash_day_id`) y sus movimientos (`cash_movements.cash_day_id`).
- `open_cash_day`: un solo conteo de efectivo físico; admite entradas adicionales y apartados hacia fondos; el esperado es el último cierre registrado (o saldo actual).
- `open_virtual_shift`: abre un turno sobre una caja virtual dentro de la jornada abierta; no pide efectivo.
- `close_virtual_shift`: solo resumen (ventas, entradas, salidas); **sin conteo**. Administración puede cerrar turnos ajenos.
- `close_cash_day`: arqueo único del efectivo compartido; bloquea mientras queden turnos abiertos.
- `open_quick_day`: venta rápida tras el cierre — jornada + turno en un paso, esperado = último cierre.
- `get_cash_day_state` devuelve el estado consolidado; `register_cash_outflow` registra salidas directas con motivo (`business_expense`, `family_expense`, `personal_expense`, `other_withdrawal`, `balance_purchase`).
- El POS ya no pide "abrir caja con monto": ofrece abrir jornada, turno virtual o venta rápida.
- `close_cash_session` heredado delega en `close_virtual_shift` cuando la sesión pertenece a una jornada.

## Granos: suelto vs. cerrado

- `product_presentations.is_closed_package` marca las presentaciones "saco completo".
- `product_inventory.open_quantity` separa el stock suelto; el resto (`quantity - open_quantity`) vive en sacos cerrados.
- `open_product_package` abre un saco: traslado interno (no compra, venta, ingreso, gasto ni pérdida) que mueve `conversion_factor` a `open_quantity`.
- `save_product` acepta `is_closed_package` por presentación e `initial_open_stock`.
- `record_inventory_movement` acepta `location: 'open' | 'closed'`; las entradas por defecto van a cerrado para `physical_divisible` con sacos, a suelto en caso contrario.
- `complete_sale` (wrapper sobre `complete_sale_core`): reserva `open_quantity` antes de vender suelto, descuenta `quantity`/`open_quantity` según el tipo de presentación y excluye servicios digitales. `process_sale_return` repone el cubo correcto.
- El POS muestra suelto/cerrado en el selector de grano y ofrece "abrir saco" desde la venta.

## Recargas: saldo electrónico

- `recharge_ebalances`: saldo electrónico por compañía (único por workspace+compañía), con `current_balance` y `total_invested` (coste real invertido).
- `recharge_ebalance_movements`: auditoría `purchase` | `bonus` | `adjustment` | `consumption`, con `cost_amount`, `cash_movement_id`, `sale_id`, `balance_after` y motivo.
- `register_ebalance_movement`: compra (exige coste real; puede pagarse desde efectivo físico → `manual_out` + `outflow_kind='balance_purchase'`), bonificación o ajuste (exige motivo). Solo `store_admin`/`store_manager`.
- `save_recharge_company` (wrapper sobre `save_recharge_company_core`) sincroniza una presentación vendible por opción (`recharge_denominations.presentation_id`, `recharge_packages.presentation_id`): precio oficial, `is_for_sale` ligado al estado de la opción y la compañía.
- `complete_sale` consume del saldo electrónico: `amount_delivered × cantidad` para denominaciones y `ebalance_amount × cantidad` para paquetes (unidades enteras; rechaza si no alcanza).
- `recharge_operations` registra cada venta de recarga como `pending`; el operador la marca `confirmed`, `failed` o `reverted` desde el modal (`set_recharge_operation_status`). La reversión no repone saldo por sí sola.
- El POS habilita la venta real: las opciones agregan líneas al ticket con precio bloqueado; el modal muestra el saldo electrónico, ofrece "Reponer saldo" a administradores/gerentes y lista las recargas pendientes de confirmar.
- `list_recharge_companies` devuelve `ebalance` y `presentation_id`/`ebalance_amount` por opción.

## Pendientes conocidos

- Integración automática con la operadora (la confirmación hoy es manual vía `recharge_operations`).
- Las devoluciones de líneas de recarga no reponen el saldo electrónico (decisión deliberada; recuperación solo con confirmación del proveedor vía ajuste auditado).
- Fondo electrónico compartido entre compañías y multi-proveedor: pendiente.
- Fases 4–13 del plan maestro (Distribuidores, Contabilidad, Estadísticas, Familia, Personal, transferencias entre espacios, simulaciones, respaldos, entorno de pruebas, despliegue): pendientes; ver `docs/REQUIREMENTS_TRACEABILITY.md`.
- Aplicar las migraciones pendientes listadas arriba en Supabase.

## Verificación

- Migraciones probadas en PostgreSQL 16 real (cadena completa + escenarios integrados de jornada, grano y recarga).
- `npm run typecheck`, `npm run test -- --run` (35 tests), `npm run build` — todos limpios.
