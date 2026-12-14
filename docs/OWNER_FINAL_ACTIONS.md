# Acciones pendientes del propietario (acumulado para fase 16)

Registro consolidado de intervenciones que solo puede ejecutar el propietario.
No ejecutar antes de la fase 16 salvo autorización expresa.

## 1. Migraciones pendientes en Supabase (orden exacto)

Aplicar en el SQL Editor del proyecto o vía `supabase db push`, en este orden:

| # | Archivo |
|---|---|
| 1 | `20261215000000_mandatory_pos_tiles.sql` |
| 2 | `20261216000000_shared_store_cash.sql` |
| 3 | `20261217000000_grain_open_stock.sql` |
| 4 | `20261218000000_recharge_ebalance.sql` |
| 5 | `20261219000000_recharge_package_consumption.sql` |
| 6 | `20261220000000_suppliers_purchases.sql` |
| 7 | `20261221000000_supplier_orders.sql` |
| 8 | `20261222000000_accounting.sql` |
| 9 | `20261223000000_sales_statistics.sql` |
| 10 | `20261224000000_finance_core.sql` |
| 11 | `20261225000000_inter_space_transfers.sql` |
| 12 | `20261226000000_finance_simulations.sql` |
| 13 | `20261227000000_test_environment.sql` |
| 14 | `20261228000000_shared_cash_reuse.sql` |
| 15 | `20261229000000_workspace_backups.sql` |
| 16 | `20261230000000_diagnostics.sql` |
| 17 | `20261231000000_open_stock_decrement_order.sql` |
| 18 | `20270101000000_inventory_tools.sql` |
| 19 | `20270102000000_purchase_tools.sql` |
| 20 | `20270103000000_movement_open_stock_decrement.sql` |
| 21 | `20270104000000_commercial_accounting.sql` |
| 22 | `20270105000000_finance_infra.sql` |
| 23 | `20270106000000_family_space.sql` |
| 24 | `20270107000000_personal_space.sql` |
| 25 | `20270108000000_space_integration.sql` |
| 26 | `20270109000000_statistics.sql` |
| 27 | `20270110000000_store_simulations.sql` |
| 28 | `20270111000000_user_admin.sql` |
| 29 | `20270112000000_test_env_tools.sql` |
| 30 | `20270113000000_backup_manifest.sql` |

Verificación posterior: `docs/REQUIREMENTS_TRACEABILITY.md`, sección
"Pruebas que el propietario debe ejecutar en Supabase real" (deben existir las 15 RPC listadas).

## 1b. Configuración de autenticación y correo (Fase 11)

- **Edge Function `invite-user`** (pendiente de desplegar): recibir `{ email, display_name, accesses: [{workspace_id, role}] }`, validar que el llamante es admin del hogar o del espacio, crear el usuario con `auth.admin.inviteUserByEmail` (service_role SOLO en la función, nunca en el frontend), registrar `household_memberships` + `workspace_memberships` y devolver el estado de la invitación.
- **Plantillas y URLs de Supabase Auth**: configurar Site URL, redirect URLs (login, `/reset-password`), plantillas de invitación y recuperación, SMTP propio si se desea remitente personalizado.
- **Revocar sesiones**: posible vía `auth.admin.signOut(user_id)` en la misma Edge Function o desde el dashboard de Supabase; no requiere código adicional.
- Las acciones actuales (alta de acceso, cambio de rol, desactivar/reactivar) ya funcionan con `save_workspace_membership`; la invitación real por correo requiere la Edge Function anterior.

## 1c. Respaldos y archivado (Fase 13)

- **Restauración**: procedimiento manual documentado — descargar el JSON del respaldo y restaurarlo en un entorno separado con mapeo de llaves; no se expone restauración destructiva desde la app (§13.4).
- **Archivado anual** (§13.5): exportar respaldo anual por espacio, verificar integridad del manifiesto (`record_counts`), probar recuperación en entorno de pruebas y solo entonces, con autorización, considerar depuración. Sin borrado automático.
- **pg_dump / respaldo de esquema completo**: programar desde el panel de Supabase o CLI (respaldos automáticos del proyecto); la app cubre respaldos lógicos por espacio.

## 1d. Verificaciones pendientes del entorno remoto (Fase 15)

- **Concurrencia real**: dos usuarios simultáneos (ventas sobre el mismo producto, adquisición de caja virtual, transferencias sobre el mismo saldo) — el backend usa `for update` e idempotencia; falta la prueba multi-sesión autenticada.
- **Pérdida de internet**: desconexión antes/durante/después de confirmar; las operaciones usan `idempotency_key` + `inventory_operations`, falta la prueba real con cortes de red.
- **Accesos no autorizados remotos**: usuarios de distintos hogares, RLS y sesiones expiradas reales (se verificó con `app.uid` simulado).
- **Restauración de respaldo**: descargar JSON y restaurar en el espacio de pruebas.
- **Rendimiento**: bundle único 804 kB (gzip 210 kB); evaluar code-splitting si la carga inicial resulta lenta.
- **npm audit** y revisión de políticas RLS/SECURITY DEFINER en el proyecto remoto.

## 2. Despliegue del frontend

- Desplegar el build de Vite (`npm run build` → `dist/`) en el hosting elegido
  (Vercel/Netlify plan gratuito recomendado; ver `docs/SETUP_AND_DEPLOYMENT.md`).
- Configurar variables `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` en el hosting
  (mismos valores que `.env.local`).
- Desplegar frontend y migraciones juntos: `list_recharge_companies` cambió de firma
  (frontend viejo + migraciones nuevas = error hasta redesplegar).

## 3. Verificación funcional con usuarios reales

- Jornada completa: apertura con saldo anterior, dos turnos, ventas, devolución,
  cierre de turno y de jornada, venta rápida, reapertura.
- Roles: un `store_cashier` no puede registrar compras de saldo ni abrir cajas de otros.
- Recarga real: comprar saldo, vender denominación y paquete, confirmar operación.
- Compra a proveedor con deuda y abono; pedido → recepción.
- Transferencia Tienda → Familia con la jornada cerrada.
- Crear espacio de pruebas, poblarlo, reiniciarlo; verificar que los datos reales quedan intactos.
- Crear y descargar un respaldo JSON por espacio.
- Concurrencia: dos dispositivos vendiendo el mismo grano suelto y la misma recarga.

## 4. Opcional (post-producción)

- Dominio propio y HTTPS.
- Instalación PWA en dispositivos (manifest ya incluido).
- Revisión de costes: Supabase free tier + hosting gratuito.
- Invitar a los integrantes del hogar con sus roles (`household_memberships`,
  `workspace_memberships`).


---

# ENTREGA FASE 16

La lista completa y ordenada de instrucciones para el propietario (respaldo, proyecto Supabase, 38 migraciones con verificación, autenticación y correo, Edge Function de invitaciones, hosting, verificación post-despliegue, datos iniciales y operación continua) está consolidada en **docs/DEPLOYMENT_RUNBOOK.md**. El manual de usuario final está en **docs/USER_GUIDE.md**.
