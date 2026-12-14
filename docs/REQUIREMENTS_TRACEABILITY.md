# Matriz de trazabilidad de requisitos

Auditoría transversal del plan maestro contra el código real de `feature/phase-03-pos`.

Estados: **OK** = implementado y verificado en PostgreSQL real / tests · **PARCIAL** = implementado con alcance menor · **SOLO-UI** = interfaz sin operación real · **PENDIENTE** = no implementado · **PEND-SUPABASE** = implementado, pendiente de aplicar la migración en el proyecto real.

Convención: "PG real" = probado en contenedor PostgreSQL 16 con la cadena completa de migraciones.

## Fase 3.6 — Sistema comercial (§6–§23)

| Req | Implementación | Función/componente | Pruebas realizadas | Estado |
|---|---|---|---|---|
| §6 Saldo permanente | `cash_accounts.is_shared_cash` + `current_balance` persisten entre jornadas | `ensure_shared_cash_account`, `get_cash_day_state` | PG real: cierre $130 → salida $50 → esperado $80 | OK |
| §7 Apertura con saldo real | Conteo único, esperado automático, diferencia, entradas, apartados | `open_cash_day`, `CashPage` | PG real | OK |
| §8 Movimientos fuera de jornada | Salidas/entradas/transferencias sin turno abierto | `register_cash_outflow`, `record_cash_movement` | PG real (afecta esperado siguiente) | OK |
| §9 Una caja física + virtuales | Cajas `sales_drawer` son virtuales (saldo 0, atribución por `register_account_id`) | `add_cash_movement` | PG real: dos turnos, compartido único | OK |
| §10 Turnos virtuales | Apertura sin conteo; cierre solo con resumen | `open_virtual_shift`, `close_virtual_shift` | PG real | OK |
| §11 Cierre general | Arqueo compartido, fotografía histórica en `cash_days`, bloqueo con turnos abiertos | `close_cash_day` | PG real (bloqueo verificado) | OK |
| §12 Venta rápida | Jornada+turno en un paso, esperado = último cierre | `open_quick_day`, POS | PG real | OK |
| §13 Entradas/retiros/gastos | Tipos de salida con motivo opcional | `register_cash_outflow`, `CashPage` | PG real | OK |
| §14 Fondos | Cuentas fondo físicas aparte; reservas al abrir jornada | `open_cash_day` (apartados), `CashPage` | PG real ($20 a fondo) | OK |
| §15 Granos suelto/cerrado | `open_quantity` + `is_closed_package`, apertura = traslado interno | `open_product_package`, wrappers de `complete_sale`/`process_sale_return` | PG real escenario §124 completo (500→487.5→387.5→287.5) | OK |
| §16 Costes | `inventory_cost_status` corregido; coste histórico por venta | `product_valuations`, `sale_items` | Migraciones verificadas | OK (costes pendientes se marcan) |
| §17–18 Recargas: consumo por paquete | `recharge_packages.ebalance_amount` configurable; denominaciones consumen `amount_delivered` | `save_recharge_company`, `complete_sale` | PG real §125 exacto: $110→$100.50 | OK |
| §19 Fondos electrónicos compartidos | Un saldo por compañía; **sin** fondo compartido entre compañías ni multi-proveedor | `recharge_ebalances` | — | PARCIAL |
| §20 Confirmación de prestación | `recharge_operations` pending/confirmed/failed/reverted; confirmación manual en modal | `set_recharge_operation_status`, `PosPage` | PG real (pending→confirmed) | OK (reversión no repone saldo, por diseño §21) |
| §21 Devoluciones de recarga | Reembolso de dinero sin reposición automática de saldo | `process_sale_return` | PG real: reembolso $10, saldo intacto | OK |
| §22 POS | Conservado; opciones de recarga vendibles con precio bloqueado | `PosPage` | typecheck/tests/build | OK |
| §23 Fiados/abonos | Venta fiada, pago parcial, abonos, devoluciones | `complete_sale`, `collect_customer_debt` | PG real + tests | OK · asignación por producto: PENDIENTE |

## Invariantes globales verificadas

| Invariante | Evidencia | Estado |
|---|---|---|
| El dinero no aparece/desaparece sin movimiento | Todo saldo cambia solo vía `cash_movements`/`add_cash_movement`; aperturas/cierres son conciliaciones | OK |
| Cajas virtuales no duplican efectivo | `sales_drawer` quedan en 0; redirección al compartido | PG real OK |
| Venta no se duplica por reintento | `claim_inventory_operation` + huella de payload: misma clave → misma venta; clave con payload distinto → rechazo | PG real OK |
| Saldo electrónico no se consume dos veces | Único punto de consumo en `complete_sale` con `for update` en `ensure_recharge_ebalance` | OK |
| Jornadas cerradas conservan historial | `cash_days` inmutable tras cierre; `last_closed_day` visible | PG real OK |
| Operaciones fallidas sin efectos parciales | RPCs transaccionales (excepción → rollback completo) | OK |
| Inventario sin operación no cambia | Toda mutación vía `record_inventory_movement`/venta/devolución/apertura de saco | OK |
| Fondos reservados no duplican | Fondos = cuentas físicas separadas, no reserva contable sobre el mismo dinero | OK |
| RLS/aislamiento por hogar | Políticas `has_workspace_access`/`has_store_*` en todas las tablas nuevas | OK (pendiente prueba autenticada con usuario real) |

## Incidencias encontradas en la auditoría (resueltas)

| Severidad | Incidencia | Resolución |
|---|---|---|
| ALTA | Wrapper de grano descontaba `open_quantity` también en ventas de servicios digitales (habría roto toda venta de recarga) | Corregido en `20261219`: `item_type <> 'digital_service'` |
| ALTA | Typecheck de HEAD fallaba por caché de `tsc -b` (fixtures sin campos nuevos de Bloque F) | Fixtures + `open_stock` corregidos; typecheck limpio real |
| MEDIA | `save_recharge_company` no persistía `presentation_id`/`ebalance_amount` en paquetes nuevos | Wrapper los sincroniza por id o nombre+precio |
| ALTA | `complete_sale` violaba `open_within_total` al vender lo suelto final y un reintento idempotente duplicaba consumo de saldo/stock | Corregido en `20261231`: retorno idempotente anticipado + descuento de `open` previo al core |
| MEDIA | Devoluciones de recarga no documentan que el saldo queda consumido | Documentado; reposición manual vía ajuste auditado |

## Requisitos pendientes o parciales (relación exacta)

| Req | Alcance | Estado |
|---|---|---|
| §18–19 | Fondo electrónico compartido entre compañías / multi-proveedor, comisiones | PEND-SUPABASE — `fund_provider_id` verificado en PG; multi-proveedor/comisiones pendientes |
| §20–21 | Integración automática con operadora (hoy: confirmación manual) | PENDIENTE (bloqueado por API externa) |
| §23 | Asignación de abonos a líneas concretas de la venta | PENDIENTE |
| §24–38 | Fase 4 Distribuidores/compras/CxP/pedidos/agenda comercial | PEND-SUPABASE — migraciones `20261220`/`20261221`/`20270102` + páginas verificadas en PG; ficha, devoluciones, recepción parcial y lista por comprar implementadas |
| §39–48 | Fase 5 Contabilidad y control financiero | PEND-SUPABASE — `get_accounting_summary` ampliado (devoluciones, gastos por categoría, resultado operativo, activos) + categorías/obligaciones/reversión verificadas en PG |
| §49–57 | Fase 6 Estadísticas y exportaciones | PEND-SUPABASE — 4 RPC de estadísticas por sección verificadas en PG; pestañas, periodos, CSV e imprimir/PDF implementados |
| §58–68 | Fase 7 Espacio Familia | PEND-SUPABASE — núcleo `finance_*` + metas sin objetivo + presupuestos semanales/custom + aportaciones y consumo de Tienda en inicio, verificado en PG |
| §69–77 | Fase 8 Espacio Personal | PEND-SUPABASE — núcleo `finance_*` + prioridad/cuenta en metas + cuota/intereses en compromisos; aislamiento entre usuarios verificado en PG (lectura y escritura rechazadas) |
| §78–87 | Fase 9 Transferencias entre espacios | PEND-SUPABASE — aportación/devolución/Familia↔Personal/Tienda→meta/gasto directo verificados atómicos e idempotentes en PG; consumo en especie enlazado a ambos espacios |
| §88–94 | Fase 10 Simulaciones | PEND-SUPABASE — finanzas (ahorro/remuneración/reducción) + comerciales (precio-margen/compra/variación) verificadas en PG con valores inválidos rechazados; aislamiento de datos reales garantizado por diseño |
| §95–102 | Fase 11 Respaldos/archivado/adjuntos | PARCIAL — exportación/lista/descarga/borrado JSON OK en PG; restauración y adjuntos pendientes |
| §114–132 | Fase 14 Revisión de interfaz y UX | PARCIAL (navegación final agrupada, guard de rueda, estados y confirmaciones verificados en código; revisión visual en dispositivos, tema oscuro y atajos pendientes — fase 16) |
| §133–149 | Fase 15 Validación integral, seguridad y calidad | PARCIAL (cadena de 37 migraciones verificada en base limpia, invariantes monetarios/integridad comprobados en PG real, typecheck+35 tests+build limpios; concurrencia real multi-sesión, pérdida de internet y accesos remotos autenticados pendientes — fase 16) |
| §150–171 | Fase 16 Despliegue y entrega | PARCIAL (runbook completo + guía de usuario + deudas históricas implementadas y verificadas; despliegue real pendiente de autorización — DEPLOYMENT_RUNBOOK.md) |
| §103–113 | Fase 12 Configuración central, navegación final, preferencias | PARCIAL (administración de usuarios implementada; invitaciones por Edge Function y preferencias visuales pendientes — §1b OWNER_FINAL_ACTIONS) |
| §114–120 | RLS/RPC/concurrencia/idempotencia/errores | OK en lo implementado; re-verificar al agregar módulos |
| §122–128 | Pruebas integradas específicas | Efectivo OK, granos OK, recargas OK, fiado parcial (devolución tras pago parcial: no ejecutada en PG) |
| §129 | `npm run typecheck/test/build` | OK (35 tests) |
| §131 | Verificación visual de pantallas | PENDIENTE (sin acceso a app desplegada) |
| §141–146 | Configuración inicial, deudas históricas, importación CSV, precios masivos, duplicados | PEND-SUPABASE — CSV/precios/duplicados verificados en PG; deudas históricas pendientes |
| §147–152 | Solicitudes de clientes (existe `product_requests` + agenda básica), conteo físico, correcciones, historial de actividad, resúmenes | PARCIAL — conteo físico implementado (Inventario → Herramientas); historial de actividad pendiente |
| §153–157 | Atajos, preferencias visuales, estados de carga, aviso de cambios sin guardar | PARCIAL (estados de carga OK; resto pendiente) |
| §158–165 | Pérdida de conexión (idempotencia + "Comprobar venta" OK), despliegue, PWA | PARCIAL — base PWA (manifest+icono) OK; despliegue productivo pendiente |
| §166–170 | Costes, estimación, diagnóstico, mantenimiento | PARCIAL — `get_workspace_diagnostics` + página OK en PG; costes/estimación documentados |
| §171–177 | Separación pruebas/producción, checklist, jornada completa, seguridad multiusuario, documentación producción | PARCIAL — `docs/` actualizados; pruebas autenticadas pendientes |
| §182–193 | Entorno de pruebas aislado + reinicio seguro | PEND-SUPABASE — `is_test` + create/reset verificados en PG (reset no toca datos reales) |
| §194–232 | Arquitectura de navegación final, acciones contextuales, sincronización entre dispositivos | PARCIAL (estructura actual coherente; refinamientos pendientes) |

## Pruebas que el propietario debe ejecutar en Supabase real

1. Aplicar en orden (16 migraciones): `20261215` mandatory_pos_tiles, `20261216` shared_store_cash, `20261217` grain_open_stock, `20261218` recharge_ebalance, `20261219` recharge_package_consumption, `20261220` suppliers_purchases, `20261221` supplier_orders, `20261222` accounting, `20261223` sales_statistics, `20261224` finance_core, `20261225` inter_space_transfers, `20261226` finance_simulations, `20261227` test_environment, `20261228` shared_cash_reuse, `20261229` workspace_backups, `20261230` diagnostics, `20261231` open_stock_decrement_order, `20270101` inventory_tools, `20270102` purchase_tools, `20270103` movement_open_stock_decrement, `20270104` commercial_accounting.
2. Verificar: `select count(*) from recharge_ebalances`, `select proname from pg_proc where proname in ('open_cash_day','open_virtual_shift','open_product_package','register_ebalance_movement','set_recharge_operation_status')` (deben existir las 15+, incluyendo `register_purchase`, `receive_supplier_order`, `get_accounting_summary`, `register_inter_space_transfer`, `run_finance_simulation`, `reset_test_workspace`, `create_workspace_backup`, `get_workspace_diagnostics`).
3. Jornada completa con usuario real (§173): apertura con saldo anterior, dos turnos, ventas, devolución, cierre, venta rápida, reapertura.
4. Roles: intentar `register_ebalance_movement` con `store_cashier` (debe fallar), vender con cajero (debe pasar).
5. Recarga real: comprar saldo, vender denominación y paquete con `ebalance_amount`, confirmar operación, verificar saldo.
6. Concurrencia: dos navegadores vendiendo el mismo grano suelto y la misma recarga simultáneamente.

## Riesgos conocidos

- `save_recharge_company`: paquetes NUEVOS se enlazan a `ebalance_amount` por `name`+`sale_price`; dos paquetes nuevos idénticos en la misma compañía recibirían el mismo consumo (caso improbable; documentado).
- Las devoluciones de recargas con operación `confirmed` dejan una inconsistencia contable potencial (reembolso sin reversión de saldo): decisión deliberada §21 — el saldo solo se recupera con confirmación del proveedor vía `register_ebalance_movement` (ajuste).
- `list_recharge_companies` cambió de firma: si el frontend viejo corre contra migraciones nuevas sin redesplegar, fallará — desplegar frontend y migraciones juntos.
- Bundle único de ~656 kB (advertencia de Vite); code-splitting pendiente, no bloqueante.
