# Runbook de despliegue y entrega — Gestión Integral (Fase 16)

Ejecutar los pasos en orden. No saltarse pasos ni repetir migraciones ya aplicadas.
Nada de esto se ejecutó remotamente durante el desarrollo; todo requiere autorización del propietario.

## PASO 1 — Respaldo previo (obligatorio antes de tocar producción)

1. Supabase → Project Settings → Database → verificar backups automáticos del proyecto.
2. Si ya existe un proyecto con datos: en la app, Respaldos → "Crear respaldo" por espacio y descargar el JSON.
3. Verificación: el JSON contiene `manifest.format_version` y `record_counts` coherentes.
4. Si el respaldo falla → detenerse y revisar que el usuario sea administrador del espacio.

## PASO 2 — Proyecto Supabase remoto

1. supabase.com → New project (región cercana; plan Free sirve para empezar).
2. Guardar de Settings → API: `Project URL` y `anon public key`.
3. La `service_role key` nunca va al frontend — solo Edge Functions o panel de administración.

## PASO 3 — Aplicar las 38 migraciones en orden

Herramienta: Supabase → SQL Editor (una por una en orden cronológico del nombre de archivo) o `supabase db push` con el CLI vinculado. Los archivos están en `supabase/migrations/`.

Orden exacto:

| # | Archivo | Propósito |
|---|---|---|
| 1 | 20261203000000_core_schema | Hogar, espacios, perfiles, funciones de acceso, trigger de usuario |
| 2 | 20261204000000_finance_core | Cuentas/movimientos/metas/presupuestos/obligaciones financieras |
| 3 | 20261205000000_commercial_pos | Productos, ventas, pagos, caja, fiados |
| 4 | 20261206000000_pos_tools | Barcode/SKU, tarjetas rápidas, devoluciones |
| 5 | 20261210000000_inventory_core | Unidades, movimientos y costes de inventario |
| 6 | 20261211000000_operational_cash | Efectivo operativo, salidas, fondos |
| 7 | 20261212000000_pos_enhancements | Carrito, clientes, recargas iniciales |
| 8 | 20261213000000_cash_register_control | Control de caja y arqueo |
| 9 | 20261214000000_sales_improvements | Mejoras de venta, cliente general |
| 10 | 20261216000000_shared_store_cash | Efectivo compartido, jornadas, cajas virtuales |
| 11 | 20261217000000_grain_open_stock | Granos: suelto vs. sacos, abrir saco |
| 12 | 20261219000000_recharge_ebalance | Saldo electrónico y recargas |
| 13 | 20261220000000_suppliers_purchases | Proveedores, compras, deudas a proveedor |
| 14 | 20261221000000_supplier_orders | Pedidos a proveedores |
| 15 | 20261222000000_purchase_returns | Devoluciones a proveedor |
| 16 | 20261223000000_purchase_docs_inventory | Documentos de compra |
| 17 | 20261224000000_operational_polish | Ajustes operativos |
| 18 | 20261225000000_fund_virtual_cash | Fondos y cajas virtuales refinados |
| 19 | 20261226000000_stats_accounting | Contabilidad y estadísticas base |
| 20 | 20261227000000_test_environment | Espacios `is_test`, reinicio seguro |
| 21 | 20261228000000_workspace_diagnostics | Diagnóstico del espacio |
| 22 | 20261229000000_workspace_backups | Respaldos JSONB por espacio |
| 23 | 20261231000000_open_stock_decrement_order | Orden de decremento suelto→sacos |
| 24 | 20270101000000_grain_modes | Modos de grano |
| 25 | 20270102000000_purchase_tools | Herramientas de compra |
| 26 | 20270103000000_movement_open_stock_decrement | Decremento por movimiento |
| 27 | 20270104000000_store_expense_obligations | Obligaciones de gasto de tienda |
| 28 | 20270105000000_admin_tools | Herramientas administrativas |
| 29 | 20270106000000_family_space | Espacio Familia |
| 30 | 20270107000000_personal_space | Espacio Personal |
| 31 | 20270108000000_space_integration | Transferencias entre espacios |
| 32 | 20270109000000_statistics | Estadísticas e informes |
| 33 | 20270110000000_store_simulations | Simulaciones comerciales |
| 34 | 20270111000000_user_admin | Administración de usuarios |
| 35 | 20270112000000_test_env_tools | Vista previa/semilla de pruebas |
| 36 | 20270113000000_backup_manifest | Manifiesto de respaldo + almacenamiento |
| 37 | 20270116000000_initial_data | Deudas históricas sin ventas/compras ficticias |

(Los nombres exactos pueden verificarse con `ls supabase/migrations` — si el listado difiere, prevalece el orden cronológico del nombre.)

Verificación tras cada migración: terminar sin `ERROR`. Verificación global al final:

```sql
select count(*) from information_schema.tables where table_schema='public';    -- ≈58
select count(*) from information_schema.routines where routine_schema='public'; -- ≈188
```

- Si una migración falla con "already exists": el objeto ya está aplicado → no reejecutar, verificar y continuar.
- Ante cualquier otro error → DETENERSE, copiar el mensaje completo; no improvisar correcciones sobre datos reales.

## PASO 4 — Autenticación y correo (Supabase → Authentication)

- Site URL: URL final de la app (ej. `https://gestion.vercel.app`).
- Redirect URLs: `https://<dominio>/**` incluyendo `/login` y `/reset-password`.
- Plantillas de invitación/recuperación en español. SMTP propio (Resend, SendGrid) recomendado: el SMTP integrado tiene límite bajo de correos.
- Verificar con un correo real: recuperación de contraseña antes de invitar a otros.

## PASO 5 — Edge Function `invite-user` (opcional pero recomendado)

1. `supabase functions new invite-user`.
2. Lógica: validar que el llamante es admin del hogar o del espacio → `auth.admin.inviteUserByEmail(email)` → insertar `household_memberships`/`workspace_memberships` con los roles → devolver estado (pendiente/aceptada).
3. `supabase functions deploy invite-user` con `SUPABASE_ACCESS_TOKEN`.
4. Usa `service_role` solo dentro de la función — nunca en el frontend.
5. Sin esta función, el alta manual funciona igual: Authentication → Users → Invite, y después asignar accesos en la app (Configuración → Usuarios y accesos).

## PASO 6 — Alojamiento del frontend

Recomendado: **Vercel** (Hobby: HTTPS, SPA, repo privado, uso comercial, coste 0). Alternativas: Netlify, Cloudflare Pages.

1. Conectar el repo privado → framework Vite, build `npm run build`, output `dist`.
2. Rewrite SPA: `/* → /index.html` (en Vercel, `vercel.json` con `"rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]` si no lo detecta).
3. Variables de entorno (todas públicas):
   - `VITE_SUPABASE_URL` = Project URL
   - `VITE_SUPABASE_ANON_KEY` = anon key
4. Deploy → registrar el dominio resultante en Supabase Auth (paso 4).

## PASO 7 — Verificación post-despliegue

1. Abrir el enlace → solo pantalla de autenticación.
2. Authentication → Users → Add user (correo del propietario) → iniciar sesión → se crea perfil/hogar.
3. Dashboard → Entorno de pruebas → crear, generar datos ficticios, probar venta y reinicio con `REINICIAR PRUEBAS`.
4. Probar desde teléfono y otra computadora (sesiones simultáneas y control de caja virtual).
5. Probar recuperación de contraseña e invitación de un segundo usuario.

## PASO 8 — Datos iniciales del negocio (sin movimientos ficticios)

- Efectivo/fondos: crear cuentas en Caja; el saldo inicial se declara al crear la cuenta o en la apertura de jornada.
- Inventario: entrada inicial por movimiento "Entrada manual/Ajuste" con coste real.
- Saldo electrónico: reposición inicial en Recargas.
- Deudas previas de clientes/proveedores: RPC `register_historical_debt(workspace_id, 'customer'|'supplier', party_id, monto, nota)` — quedan marcadas `is_opening_balance` sin venta/compra ficticia (si se requiere UI, usar SQL Editor mientras tanto).
- Cuentas de Familia/Personal: saldo inicial al crear cada cuenta.

## PASO 9 — Operación continua

- Respaldo por espacio desde la app (semanal sugerido) + backups automáticos de Supabase.
- Diagnóstico → Almacenamiento para vigilar el crecimiento.
- Archivado anual: exportar respaldo → verificar manifiesto → probar recuperación en espacio de pruebas → solo entonces, con autorización, evaluar depuración.
- Restauración: procedimiento manual en espacio de pruebas/proyecto separado con mapeo de llaves — no existe restauración automática en la app (limitación conocida).
- Actualizaciones: merge a la rama → Vercel redespliega; migraciones nuevas se aplican igual que el paso 3 antes de usar las funciones nuevas.

## Revertir

- **Código**: revertir el commit y redesplegar.
- **PostgreSQL**: nunca borrar tablas; aplicar una migración correctora incremental; para datos corruptos, restaurar desde respaldo en un entorno separado primero.
