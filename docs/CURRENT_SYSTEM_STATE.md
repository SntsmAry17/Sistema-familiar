# Estado actual del sistema (consolidado)

Documento de referencia única tras la consolidación de efectivo, jornada comercial, inventario de granos y saldo electrónico de recargas. Rama `feature/phase-03-pos`.

## Migraciones nuevas por aplicar en Supabase

- `20261215000000_mandatory_pos_tiles.sql`
- `20261216000000_shared_store_cash.sql`
- `20261217000000_grain_open_stock.sql`
- `20261218000000_recharge_ebalance.sql`
- `20261219000000_recharge_package_consumption.sql`
- `20261220000000_suppliers_purchases.sql`
- `20261221000000_supplier_orders.sql`
- `20261222000000_accounting.sql`
- `20261223000000_sales_statistics.sql`
- `20261224000000_finance_core.sql`
- `20261225000000_inter_space_transfers.sql`
- `20261226000000_finance_simulations.sql`
- `20261227000000_test_environment.sql`
- `20261228000000_shared_cash_reuse.sql`
- `20261229000000_workspace_backups.sql`
- `20261230000000_diagnostics.sql`
- `20261231000000_open_stock_decrement_order.sql`
- `20270101000000_inventory_tools.sql`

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

## Compras, proveedores y cuentas por pagar

- `suppliers`, `purchases`, `purchase_items`, `supplier_debts`, `supplier_payments` con RLS por workspace.
- `register_purchase`: valida líneas, inserta compra, repone inventario por `record_inventory_movement`, registra pago en efectivo compartido (`manual_out`, `supplier_payment`) y crea deuda por el saldo no pagado. Idempotente por `claim_inventory_operation`.
- `register_supplier_payment`: abona deuda con movimiento de efectivo; marca la deuda `inactive` al saldarla.
- `supplier_orders` + `save_supplier_order`, `mark_supplier_order_ordered`, `receive_supplier_order` (recepción = compra integrada, idempotente). Recepción **parcial** soportada: `supplier_order_items.received_quantity` + estado `partially_received`; cada recepción genera su compra enlazada.
- `product_suppliers`: relación proveedor-producto con último coste, precio ofrecido, presentación de compra y última fecha (trigger sobre `purchase_items` + backfill histórico). `is_preferred` alimenta la lista por comprar.
- `purchase_returns` + `return_purchase`: devolución a proveedor por líneas de la compra original — descuenta inventario vía `record_inventory_movement`, repone efectivo (`refund_amount`) y/o reduce deuda (`debt_reduction`, capada al saldo real). Idempotente.
- `get_purchase_list`: lista por comprar con bajo stock (+sugerido + proveedor preferido), solicitudes activas y pedidos pendientes.
- Ficha del distribuidor en `/app/tienda/proveedores/:id`: datos, próxima visita calculada, productos con costes, compras con devolución por línea, deudas/pagos e historial de devoluciones.
- Grupo "Compras" en Tienda: proveedores, compras con recepción, cuentas por pagar, pedidos; la agenda muestra pedidos pendientes de recepción. Lista por comprar integrada en Compras.

## Contabilidad y estadísticas

- `get_accounting_summary(workspace, from, to)`: ventas brutas, devoluciones, ventas netas, COGS vía `inventory_movement_costs` (con `uncosted_items` cuando falta coste — nunca se asume cero), ganancia bruta, gastos operativos por categoría, resultado operativo estimado, entradas/salidas por tipo, compras, CxC/CxP, activos (efectivo compartido, cajones, fondos, inventario y saldo electrónico valorados) y obligaciones periódicas.
- `AccountingPage` con secciones internas (resumen, ventas y cobros, gastos, costes y ganancias, flujo, activos y obligaciones, transferencias y retiros) y periodos día/semana/mes/año/rango en America/El_Salvador.
- `store_expense_categories` (configurables, sembradas con Electricidad/Transporte/Limpieza/Mantenimiento/Servicios/Materiales/Otros; el formulario de salida en Caja permite categoría nueva que queda registrada) y `store_expense_obligations` (gasto periódico con frecuencia; el pago real vía `register_cash_outflow` avanza `next_due_date`, nunca descuenta automáticamente).
- `reverse_cash_movement(movement_id, reason)`: corrección autorizada (admin/manager) que crea el asiento contrario enlazado (`reversal_of_movement_id`/`reversed_by_movement_id`) conservando el original.
- `AccountingPage` en Tienda; `StatisticsPage` con pestañas (Ventas, Inventario, Proveedores, Recargas), periodos predefinidos (hoy/ayer/7 días/semana/mes/mes anterior/año/rango), exportación CSV compatible con Excel e impresión/PDF.
- `get_sales_statistics` ampliado: brutas, devoluciones, netas, fiados, COGS, ganancia bruta, sin coste conocido, ticket promedio, por día/hora/operador/caja/categoría/método; `get_inventory_stats` (agotados, bajos, valoración, pérdidas, consumos, rotación), `get_supplier_stats` (compras, pagos, deuda, entregas, ranking) y `get_recharge_stats` (operaciones, consumo, ganancia, fallos, reversiones, reposiciones, bonificaciones, por compañía) — todo agregado en Postgres.

## Finanzas Familia / Personal

- Núcleo compartido `finance_accounts`, `finance_categories`, `finance_movements`, `finance_budgets`, `finance_goals`, `finance_obligations` (workspace-scoped, RLS, saldos por cuenta).
- `FinanceNav` con menú lateral completo en ambos espacios: resumen, cuentas, movimientos, presupuestos, metas, obligaciones, transferencias, simulaciones, respaldos y diagnóstico.
- `transfer_store_to_finance` / `transfer_finance_to_store` mueven dinero Tienda ↔ Familia/Personal (efectivo comercial compartido, funciona con la jornada cerrada, una sola transacción, enlazado por `source_cash_movement_id`).
- `transfer_finance_to_finance`: Familia ↔ Personal con movimientos cruzados (`related_finance_movement_id`) y permisos validados en ambos espacios.
- `transfer_store_to_goal`: aportación de Tienda directa a una meta — entra a la cuenta elegida y queda reservado; rechaza exceso sobre el objetivo.
- `pay_finance_expense_from_store`: gasto familiar/personal pagado desde la tienda — baja el efectivo comercial y registra el gasto con `account_id` nulo (nunca infla el saldo del espacio).
- Reversión de transferencias = transferencia compensatoria en sentido contrario (conserva historial y valida disponibilidad); `finance_movements.account_id` admite nulo solo para gastos directos externos.
- `get_family_store_consumption` sirve a Familia (`family_consumption`) y Personal (`personal_consumption`).
- Tipos de cuenta: efectivo, banco, ahorro, billetera digital (`digital_wallet`), otra. Metas: aportación (reserva) y `release_finance_goal` (liberación) — nunca crean saldo adicional. `reverse_finance_movement` genera asiento contrario enlazado conservando el original. `delete_finance_account` solo borra cuentas sin movimientos (con historial → desactivar).
- `finance_simulations` + `run_finance_simulation`: plan de ahorro, remuneración desde utilidad de tienda, reducción de gastos.
- `run_store_simulation`: escenarios comerciales en Estadísticas → Simulaciones (precio/margen, compra-reposición con punto de equilibrio, variación de ventas). Solo calculan y archivan en `finance_simulations`; nunca modifican datos reales; eliminación permitida a miembros del espacio.
- Las pantallas provisionales fueron sustituidas por módulos operativos reales.
- Metas con `priority` (normal/alta/urgente) y `account_id` (cuenta o fondo asociado opcional); obligaciones/compromisos con `installment_amount` (cuota) e `interest_amount` (intereses conocidos declarados, nunca estimados). El menú del espacio Personal etiqueta «Compromisos»; la privacidad se garantiza por membresía (`has_workspace_access`/`has_finance_write_access`): el admin comercial no accede a espacios personales ajenos.
- Metas de ahorro sin objetivo monetario obligatorio (`target_amount` nullable → tarjeta "Libre") ni fecha límite; presupuestos semanales, mensuales y personalizados (`period_kind` + `period_end`, nunca representan dinero adicional).
- `get_finance_summary` incluye `store_contributions` (aportaciones Tienda→Familia del periodo) y `get_family_store_consumption` lista el consumo familiar de mercancía valorado al coste conocido (sin venta ficticia ni salida monetaria); tarjetas dedicadas en el inicio familiar junto a acciones rápidas.
- Categorías de gasto/ingreso sembradas en los espacios familiares y personales existentes (Alimentación, Vivienda, Servicios, Educación, Transporte, Salud, Compras, Otros; Salario, Aportación de tienda/integrante, Ingreso externo, Otros ingresos).

## Datos iniciales y deudas históricas

- `register_historical_debt`: cuentas por cobrar/pagar existentes antes de adoptar el sistema — `sale_id`/`purchase_id` nulos, `is_opening_balance=true`, sin movimientos de inventario ni operaciones ficticias. Saldos iniciales de efectivo, inventario y saldo electrónico se declaran con los flujos existentes (creación de cuenta, entrada manual, reposición).

## Interfaz y navegación (revisión Fase 14)

- **Tienda**: Inicio prioriza jornada/efectivo/fondos/cajas/acciones; Inventario es el catálogo con fichas internas; Caja y fondos agrupa efectivo general, jornada, cajas virtuales y fondos con acciones según estado; Ventas = Historial + Cuentas por cobrar (devoluciones y abonos dentro del detalle); Compras agrupa proveedores/pedidos/compras/CXP; Contabilidad y Estadísticas con pestañas y selector de periodo; Configuración con categorías-unidades, tarjetas, respaldos, diagnóstico, usuarios y accesos.
- **Familia/Personal**: mismo diseño (Inicio, Movimientos, Cuentas, Ahorros, Obligaciones/Compromisos).
- **Formularios**: motivos opcionales salvo diferencias de arqueo; guard global que evita que la rueda del ratón altere campos numéricos.
- **Estados**: `Loading`, `Alert`, mensajes de sin-registros/sin-acceso en todas las páginas; acciones destructivas diferenciadas (desactivar, cancelar, reiniciar con confirmación escrita).
- **Pendientes para fase 16**: revisión visual en dispositivos reales (tablet/teléfono), tema oscuro y preferencias por usuario (§14.15 viable, no priorizado), atajos de teclado ampliados, actualización entre dispositivos (realtime Supabase evaluable), prueba de restauración de respaldo.

## Respaldos, almacenamiento y diagnóstico

- `workspace_backups`: snapshots JSONB por espacio con manifiesto (format_version, fecha, tipo, conteos de integridad) que cubre todas las tablas operativas; crear/descargar/eliminar desde Respaldos con permisos de gestión; sin secretos.
- `get_storage_stats`: conteos por tabla del espacio, tamaños físicos de tablas clave y tamaño total de la base — visible en Diagnóstico para administradores.
- `get_workspace_diagnostics`: pendientes operativos + último respaldo. Restauración y archivado anual = procedimientos documentados (§1c OWNER_FINAL_ACTIONS).

## Entorno de pruebas

- Espacios `is_test` por tipo y hogar, con índices únicos independientes de los reales.
- `create_test_workspace`, `seed_test_workspace` (datos ficticios mínimos: unidad, categoría, producto, cuenta con saldo, meta), `preview_test_reset` (conteo previo de registros afectados y datos conservados) y `reset_test_workspace` (borrado operativo completo por dominio: ventas, devoluciones, deudas, compras, devoluciones de compra, caja, jornadas, inventario, recargas o módulo financiero según tipo; conserva catálogo, proveedores, clientes, cuentas y membresías).
- Panel en el dashboard (solo admin del hogar): crear, entrar (`?ws=`), generar datos ficticios y reiniciar con confirmación escrita `REINICIAR PRUEBAS` y etiqueta permanente «MODO DE PRUEBAS».

## Usuarios y accesos

- `list_household_users`: miembros del hogar con correo, estado, rol de hogar, fecha de alta y accesos por espacio (admin de hogar o de espacio).
- `save_workspace_membership`: alta/edición/desactivación de acceso por espacio; solo admin del hogar o del propio espacio (anti-escalamiento); protege al último administrador activo; los espacios personales solo admiten a su propietario.
- Desactivación por `membership_status`/`profiles.status` bloquea operaciones conservando historial (todos los chequeos de permisos exigen `status='active'`).
- Auth: login, recuperación y restablecimiento de contraseña (Supabase Auth), perfil con espacios y cierre de sesión. Invitación por correo = Edge Function pendiente (§1b de OWNER_FINAL_ACTIONS).
- `AdminUsersPage` en Tienda → Configuración → Usuarios y accesos.

## Datos iniciales y deudas históricas

- `register_historical_debt`: cuentas por cobrar/pagar existentes antes de adoptar el sistema — `sale_id`/`purchase_id` nulos, `is_opening_balance=true`, sin movimientos de inventario ni operaciones ficticias. Saldos iniciales de efectivo, inventario y saldo electrónico se declaran con los flujos existentes (creación de cuenta, entrada manual, reposición).

## Interfaz y navegación (revisión Fase 14)

- **Tienda**: Inicio prioriza jornada/efectivo/fondos/cajas/acciones; Inventario es el catálogo con fichas internas; Caja y fondos agrupa efectivo general, jornada, cajas virtuales y fondos con acciones según estado; Ventas = Historial + Cuentas por cobrar (devoluciones y abonos dentro del detalle); Compras agrupa proveedores/pedidos/compras/CXP; Contabilidad y Estadísticas con pestañas y selector de periodo; Configuración con categorías-unidades, tarjetas, respaldos, diagnóstico, usuarios y accesos.
- **Familia/Personal**: mismo diseño (Inicio, Movimientos, Cuentas, Ahorros, Obligaciones/Compromisos).
- **Formularios**: motivos opcionales salvo diferencias de arqueo; guard global que evita que la rueda del ratón altere campos numéricos.
- **Estados**: `Loading`, `Alert`, mensajes de sin-registros/sin-acceso en todas las páginas; acciones destructivas diferenciadas (desactivar, cancelar, reiniciar con confirmación escrita).
- **Pendientes para fase 16**: revisión visual en dispositivos reales (tablet/teléfono), tema oscuro y preferencias por usuario (§14.15 viable, no priorizado), atajos de teclado ampliados, actualización entre dispositivos (realtime Supabase evaluable), prueba de restauración de respaldo.

## Respaldos, almacenamiento y diagnóstico

- `workspace_backups`: snapshots JSONB por espacio con manifiesto (format_version, fecha, tipo, conteos de integridad) que cubre todas las tablas operativas; crear/descargar/eliminar desde Respaldos con permisos de gestión; sin secretos.
- `get_storage_stats`: conteos por tabla del espacio, tamaños físicos de tablas clave y tamaño total de la base — visible en Diagnóstico para administradores.
- `get_workspace_diagnostics`: pendientes operativos + último respaldo. Restauración y archivado anual = procedimientos documentados (§1c OWNER_FINAL_ACTIONS).

## Entorno de pruebas, respaldos y diagnóstico

- `workspaces.is_test` + `create_test_workspace` / `reset_test_workspace` (borrado completo por módulo, solo en espacios de prueba; guardas `is_test`).
- `workspace_backups`: `create_workspace_backup` archiva snapshot JSON de todas las tablas del espacio; lista, descarga (`get_workspace_backup`) y eliminación. Restauración pendiente (destructiva, requiere mapeo de dependencias).
- `get_workspace_diagnostics`: pendientes (CxC, CxP, pedidos, recargas, obligaciones), jornadas/turnos abiertos, sin stock, respaldos — visible en los tres espacios.
- PWA básica: `manifest.webmanifest`, icono SVG, `theme-color`.

## Fase 2 — verificaciones adicionales

- `ensure_recharge_ebalance` resuelve `fund_provider_id`: reposición/venta vía compañía dependiente abona el fondo único del proveedor (verificado: depósito vía Movistar cayó en fondo Claro; `list_recharge_companies` muestra proveedor).
- `bulk_update_prices`: actualiza presentaciones + historial en `product_price_changes`, idempotente.
- `find_duplicate_products`: agrupa por nombre normalizado (y por código compartido, aunque la restricción única de barcodes lo hace improbable).

## Incidencias detectadas en la regresión de fase 1 (resueltas)

- **ALTA — `complete_sale` fallaba al vender stock suelto cuando `open_quantity = quantity`**: el core rebajaba `quantity` antes que `open` y el check `open_within_total` abortaba. Además, un reintento idempotente devolvía la respuesta cacheada pero repetía consumo de saldo electrónico, `recharge_operations` y descuento de `open`. Corregido en `20261231000000`: retorno anticipado idempotente + descuento de `open` antes del core.
- **ALTA — `record_inventory_movement` tenía el mismo fallo de orden**: salidas de stock suelto (devolución a proveedor, consumos, daños, conteos a la baja) violaban `open_within_total` cuando el suelto igualaba el total; y el reintento duplicaba el descuento de `open`. Corregido en `20270103000000` con el mismo patrón (retorno idempotente anticipado + pre-decremento del suelto antes del core).
- El "efectivo contado" en apertura/cierre es el **total del cajón físico** (compartido + fondos `reserve`/`bank`/`other` activos); contar solo el saldo libre genera una "diferencia" legítima registrada como ajuste.

## Pendientes conocidos

- Integración automática con la operadora (la confirmación hoy es manual vía `recharge_operations`).
- Las devoluciones de líneas de recarga no reponen el saldo electrónico (decisión deliberada; recuperación solo con confirmación del proveedor vía ajuste auditado).
- Fondo electrónico compartido entre compañías: **implementado** (`recharge_companies.fund_provider_id`, resolución interna en `ensure_recharge_ebalance`, selector en el formulario). Multi-proveedor externo: documentado, sin integración automática.
- Restauración de respaldos (destructiva; exportación/lista/descarga/borrado operativos).
- Importación/exportación CSV, precios masivos (`bulk_update_prices` con historial), detección de duplicados (`find_duplicate_products`, sin fusión automática) y conteo físico asistido: implementados en Inventario → Herramientas. Fusión de duplicados: deliberadamente manual.
- Despliegue productivo y pruebas autenticadas multiusuario: pendientes; ver `docs/REQUIREMENTS_TRACEABILITY.md`.
- Aplicar las migraciones pendientes listadas arriba en Supabase.

## Verificación

- Migraciones probadas en PostgreSQL 16 real (cadena completa + escenarios integrados de jornada, grano y recarga).
- `npm run typecheck`, `npm run test -- --run` (35 tests), `npm run build` — todos limpios.
- RPCs de fases 4–15 verificados en PostgreSQL 16 real (compra con deuda y abono, pedido→recepción, resumen contable, finanzas, transferencias, simulaciones, reset de prueba, respaldo, diagnóstico).
- Cadena completa de 23 migraciones ejecutada desde cero en base limpia (`pgtest_clean`) sin errores; 67/67 tablas con RLS habilitado, 89 políticas.
- Acciones del propietario consolidadas en `docs/OWNER_FINAL_ACTIONS.md`.
