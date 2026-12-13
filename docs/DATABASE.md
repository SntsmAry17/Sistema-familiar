# Base de datos

## Enfoque

El modelo inicial se organiza alrededor de un grupo familiar (`households`), espacios de trabajo (`workspaces`) y membresías (`workspace_memberships`). Esto permite que el acceso sea independiente por espacio y no heredado automáticamente desde el hogar.

Las migraciones se encuentran en:

- `supabase/migrations/20261203000000_foundation.sql`
- `supabase/migrations/20261204000000_inventory.sql`
- `supabase/migrations/20261205000000_commercial_pos.sql`
- `supabase/migrations/20261206000000_pos_tile_display_names.sql`
- `supabase/migrations/20261207000000_fix_inventory_cost_status_casts.sql`

El procedimiento controlado de inicialización se encuentra en:

- `supabase/bootstrap.sql`

## Enumeraciones

| Enum | Valores | Uso |
|---|---|---|
| `account_status` | `active`, `disabled` | Estado del perfil |
| `membership_status` | `active`, `inactive` | Estado de membresías |
| `entity_status` | `active`, `inactive` | Hogares y workspaces |
| `household_role` | `admin`, `member` | Administración general |
| `workspace_type` | `store`, `family`, `personal` | Tipo de espacio |
| `workspace_role` | `store_admin`, `store_manager`, `store_cashier`, `family_admin`, `family_collaborator`, `family_viewer`, `personal_owner` | Rol por espacio |
| `cash_account_type` | `sales_drawer`, `distributor_fund`, `reserve`, `bank`, `other` | Tipo de cuenta de efectivo |
| `cash_session_status` | `open`, `closed` | Estado de sesión de caja |
| `cash_movement_type` | `manual_in`, `manual_out`, `transfer_in`, `transfer_out`, `sale_payment`, `sale_refund`, `debt_collection`, `adjustment` | Movimiento monetario |
| `sale_status` | `completed`, `partially_returned`, `returned` | Estado de venta |
| `sale_payment_method` | `cash`, `card`, `transfer`, `other` | Método de pago |
| `customer_debt_status` | `pending`, `paid`, `cancelled` | Estado de cuenta pendiente |
| `inventory_item_type` | `physical_discrete`, `physical_divisible`, `digital_service` | Tipo de producto |
| `inventory_movement_type` | `initial_inventory`, `stock_in`, `adjustment_increase`, `adjustment_decrease`, `family_consumption`, `personal_consumption`, `internal_consumption`, `damaged`, `expired`, `lost`, `physical_count` | Movimiento de inventario |
| `inventory_cost_status` | `known`, `pending`, `free` | Estado de valoración del coste |
| `inventory_cost_change_type` | `purchase_cost`, `reference_cost`, `average_cost`, `valuation_correction` | Cambio histórico de coste |

## Tablas

### `public.profiles`

- `id uuid PK` → `auth.users(id)` `on delete cascade`
- `display_name text NOT NULL`
- `status account_status NOT NULL DEFAULT active`
- `created_at timestamptz`
- `updated_at timestamptz`

Un trigger crea el perfil automáticamente cuando Supabase Auth crea un usuario.

### `public.households`

- `id uuid PK`
- `name text NOT NULL`
- `currency char(3) NOT NULL DEFAULT 'USD'`
- `timezone text NOT NULL DEFAULT 'America/El_Salvador'`
- `status entity_status`
- `created_at`, `updated_at`

### `public.household_memberships`

- `id uuid PK`
- `household_id uuid FK` → `households`
- `user_id uuid FK` → `auth.users`
- `role household_role`
- `status membership_status`
- `unique(household_id, user_id)`

Este rol administra integrantes y configuración general, pero **no concede acceso a workspaces** ni a finanzas personales ajenas.

### `public.workspaces`

- `id uuid PK`
- `household_id uuid FK` → `households`
- `owner_user_id uuid FK` → `auth.users`, nullable
- `type workspace_type`
- `name text`
- `status entity_status`
- `created_at`, `updated_at`

Restricciones:

- `owner_user_id` es obligatorio si `type = personal`.
- Un índice único permite una tienda por hogar.
- Un índice único permite un espacio familiar por hogar.
- Un índice único permite un espacio personal por propietario dentro de un hogar.

### `public.workspace_memberships`

- `id uuid PK`
- `workspace_id uuid FK` → `workspaces`
- `user_id uuid FK` → `auth.users`
- `role workspace_role`
- `status membership_status`
- `unique(workspace_id, user_id)`

Un trigger valida que el rol corresponda al tipo de workspace y que el único miembro de un espacio personal sea su propietario.

## Índices justificados

- `household_memberships(user_id, status)` y `(household_id, status)` para autorización.
- `workspace_memberships(user_id, status)` y `(workspace_id, status)` para acceso por workspace.
- `workspaces(household_id, type)` para localizar espacios de un hogar.
- `workspaces(owner_user_id)` para resolver espacios personales.

## Funciones auxiliares

- `is_active_profile()` — verifica que el usuario autenticado tenga perfil activo.
- `is_active_household_member(uuid)` — verifica membresía familiar activa.
- `is_household_admin(uuid)` — verifica administrador general activo.
- `has_workspace_access(uuid)` — verifica workspace activo, membresía activa, perfil activo y propietario correcto para personal.
- `has_workspace_role(uuid, workspace_role[])` — verificación futura de permisos por rol.

Todas son `security definer`, `stable`, con `search_path` explícito y `grant execute` solo a `authenticated`. Se usan en políticas RLS para evitar recursión.

## RLS y permisos de tabla

RLS está habilitado en todas las tablas de dominio.

Permisos `authenticated`:

- `profiles`: `SELECT` y `UPDATE(display_name)` únicamente.
- `households`, `household_memberships`, `workspaces`, `workspace_memberships`: `SELECT` únicamente.

No hay `INSERT`, `UPDATE` ni `DELETE` directos para `anon` o `authenticated`, salvo `profiles.display_name`. La administración de integrantes se realiza por procedimientos controlados o funciones futuras con validación explícita.

### Políticas

- `profiles_select_own`: el usuario solo ve su propio perfil.
- `profiles_update_own_display_name`: solo actualiza su propio nombre; la columna está limitada por privilegios y el estado no puede modificarse desde la API.
- `households_select_active_member`: solo hogares donde el usuario es miembro activo y su perfil está activo.
- `household_memberships_select_own_or_household_admin`: el usuario ve sus membresías y un administrador activo puede ver las de su hogar.
- `workspaces_select_accessible`: solo workspaces con acceso válido.
- `workspace_memberships_select_own_active_profile`: solo membresías propias si el perfil está activo.

## Propiedades de seguridad

- Un usuario no autenticado no puede leer tablas privadas.
- Un usuario sin membresía no puede ver un workspace.
- Un administrador general no accede a finanzas personales de otros usuarios.
- Una membresía inactiva bloquea el acceso al workspace correspondiente.
- Un perfil deshabilitado bloquea acceso a hogares y workspaces protegidos.
- La interfaz y PostgreSQL aplican controles complementarios.

## Inicialización controlada

`supabase/bootstrap.sql`:

1. Localiza en `auth.users` el correo del administrador inicial.
2. Crea su perfil si el trigger no lo había creado.
3. Crea el hogar, la membresía administrativa y los workspaces de tienda, familia y personal.
4. Crea las membresías de workspace correspondientes.

Debe ejecutarse una sola vez en el SQL Editor de Supabase por el propietario del proyecto. No utiliza ni expone `service_role` en el frontend.

## Verificación

`supabase/tests/rls_phase1.sql` contiene consultas administrativas para revisar políticas, privilegios y RLS. Las pruebas de acceso reales con usuarios ficticios quedan pendientes hasta disponer de un proyecto Supabase de prueba.

## Catálogo e inventario — Fase 2

La migración `supabase/migrations/20261204000000_inventory.sql` añade:

| Tabla | Propósito |
|---|---|
| `inventory_units` | Unidades base configurables por tienda (`unidad`, `lb`, `kg`, `l`, etc.) |
| `product_categories` | Categorías por espacio comercial; nombre único sin distinguir mayúsculas |
| `products` | Productos físicos y servicios digitales, SKU único, categoría, unidad base, mínimos y estado |
| `product_presentations` | Nombre, factor de conversión, precio propio, disponibilidad y estado |
| `product_barcodes` | Códigos únicos por tienda, asociados a producto y opcionalmente a una presentación |
| `product_inventory` | Stock actual único por producto, siempre en unidad base |
| `product_valuations` | Coste promedio, último coste, coste de referencia y estado del coste |
| `inventory_operations` | Claves de idempotencia, hash de solicitud y respuesta |
| `inventory_movements` | Auditoría de entradas, salidas, consumos, pérdidas y conteos |
| `inventory_movement_costs` | Costes aplicados a movimientos; tabla restringida |
| `product_price_changes` | Historial de cambios de precio por presentación |
| `product_cost_changes` | Historial de cambios de coste y valoración |

Las relaciones utilizan claves compuestas `(workspace_id, id)` para impedir que categorías, unidades, productos, presentaciones o movimientos se relacionen entre espacios distintos. Los códigos conservan ceros iniciales porque se almacenan como texto.

### Reglas principales

- Todo stock se almacena en unidad base.
- Las presentaciones comparten el mismo inventario mediante `conversion_factor > 0`.
- Cada presentación tiene su propio `sale_price`; nunca se recalcula automáticamente desde otra.
- Productos `physical_discrete` no admiten fracciones; `physical_divisible` sí.
- `digital_service` no tiene unidad base ni movimientos físicos.
- Los movimientos guardan equivalencias y stock histórico; no se actualizan ni borran por la API.
- El stock no puede quedar negativo por restricción y validación transaccional.
- Un coste desconocido es `NULL`; un coste de cero solo se acepta con justificación.
- El coste promedio se recalcula solo en entradas valoradas, no en salidas ordinarias.

### Funciones transaccionales

- `save_product(jsonb)`: creación/edición atómica del producto, presentaciones, códigos, valoración e inventario inicial.
- `record_inventory_movement(jsonb)`: movimiento atómico con bloqueo del stock, idempotencia, conversiones, coste promedio y cambios de precio opcionales.
- `get_inventory_summary(uuid)`: indicadores del panel; devuelve valor monetario solo a roles autorizados.
- `claim_inventory_operation(...)`: uso interno para idempotencia.
- `list_recharge_companies(uuid)`: compañías de recargas con sus denominaciones y paquetes (JSONB) para el POS.
- `save_recharge_company(jsonb)`: creación/edición atómica de una compañía de recargas — crea el `digital_service` asociado con una presentación técnica no vendible, luego upserts de denominaciones (`recharge_denominations`: monto entregado + precio + estado + orden) y paquetes (`recharge_packages`: nombre + precio + descripción + vigencia + estado + orden). Las opciones omitidas quedan `inactive`, nunca se borran.

Todas validan `auth.uid()`, tipo de workspace, rol y relaciones antes de escribir.

### RLS de Fase 2

Los usuarios con acceso al workspace pueden leer unidades, categorías, productos, presentaciones, códigos, stock y movimientos no económicos.

Solo `store_admin` y `store_manager` pueden:

- Crear o editar categorías y unidades.
- Ejecutar las RPC de catálogo e inventario.
- Consultar `product_valuations`, `inventory_movement_costs` y `product_cost_changes`.

No hay permisos directos `INSERT`, `UPDATE` ni `DELETE` sobre productos, presentaciones, códigos, stock, valoraciones, movimientos ni historiales. Las escrituras pasan por funciones controladas.

## Caja y punto de venta — Fase 3

La migración `supabase/migrations/20261205000000_commercial_pos.sql` añade:

| Tabla | Propósito |
|---|---|
| `product_pos_tiles` | Tarjetas rápidas del POS por producto/presentación, página, orden, apariencia y nombre corto |
| `product_requests` | Códigos o productos solicitados durante ventas |
| `customers` | Clientes mínimos para ventas a crédito |
| `cash_accounts` | Caja, fondo de distribuidores, reservas, banco y cuentas configurables |
| `cash_sessions` | Apertura/cierre con fondo, esperado, contado y diferencia |
| `sales` | Ventas con sesión, cliente, total, recibido, cambio y saldo |
| `sale_items` | Líneas vendidas con presentación, factor, precio y devoluciones |
| `sale_payments` | Métodos de pago y cuenta interna asociada cuando corresponda |
| `customer_debts` | Saldos pendientes originados por una venta |
| `debt_payments` | Cobros parciales o totales de fiado |
| `sale_returns` | Cabecera de devolución con motivo e importes |
| `sale_return_items` | Cantidades devueltas por línea de venta |
| `sale_refunds` | Reembolsos monetarios registrados |
| `cash_movements` | Auditoría de saldos, ventas, retiros, transferencias y ajustes |

También añade `pos_icon_key`, `pos_color_key` y `pos_shape` a `products`, `sale_id` a `inventory_movements` y los tipos de movimiento `sale`/`sale_return`.

La migración `supabase/migrations/20261206000000_pos_tile_display_names.sql` añade `product_pos_tiles.display_name` para guardar el nombre corto configurado desde el formulario del producto. Si no está aplicada, la interfaz conserva las tarjetas existentes y usa el nombre estándar del producto/presentación.

La migración `supabase/migrations/20261213000000_cash_register_control.sql` amplía caja sin reemplazar el modelo base:

| Elemento | Propósito |
|---|---|
| `cash_accounts.description` | Ubicación, propósito o turno visible en Caja y fondos |
| `cash_sessions.controlled_by` | Operador exclusivo actual del turno abierto |
| `cash_sessions.control_claimed_at` | Momento de apertura, toma o transferencia de control |
| `cash_session_control_events` | Auditoría de toma, liberación, transferencia y cierre |

### Reglas principales

- Una cuenta de efectivo solo admite una sesión abierta.
- Un turno abierto queda controlado por `controlled_by`; al liberarse queda `NULL`, se muestra sin asignar y puede reclamarse explícitamente.
- Los triggers de `sales`, `debt_payments` y `sale_refunds` exigen que el autor autenticado sea el operador que controla la sesión.
- Los movimientos de `cash_movements` con `cash_session_id` exigen el operador del turno o permisos administrativos de caja.
- El saldo inicial de una cuenta y las reconciliaciones de apertura/cierre quedan como movimientos de ajuste.
- El esperado de cierre es el saldo contable actual de la caja; los movimientos hechos durante la apertura ya forman parte de ese saldo.
- El efectivo de una venta entra siempre a la cuenta asociada a la sesión.
- Los pagos no monetarios no aumentan la caja física; pueden registrar una cuenta interna opcional.
- Una venta con saldo pendiente exige cliente y crea `customer_debts`.
- Los cobros de fiado exigen sesión abierta y actualizan deuda y saldo de venta.
- Las devoluciones restauran inventario, reducen deuda primero y reembolsan el resto en efectivo.
- Los movimientos `sale`/`sale_return` de inventario deben venir de ventas reales y no pueden crearse manualmente.
- Las operaciones usan `inventory_operations` para idempotencia.

### Funciones transaccionales

- `open_cash_register(jsonb)`
- `open_cash_session(jsonb)` (envoltorio compatible)
- `claim_cash_session_control(jsonb)`
- `release_cash_session_control(jsonb)`
- `transfer_cash_session_control(jsonb)`
- `close_cash_session(jsonb)`
- `record_cash_movement(jsonb)`
- `list_cash_registers(uuid)`
- `list_cash_operators(uuid)`
- `complete_sale(jsonb)`
- `process_sale_return(jsonb)`
- `collect_customer_debt(jsonb)`
- `save_cash_account(jsonb)`
- `update_product_visual(jsonb)`
- `get_commercial_operation(uuid, text)`

`open_cash_register` valida el conteo físico, crea el turno y registra en la misma transacción entradas adicionales, transferencias entre cuentas, apartados hacia fondos y el ajuste de conciliación. `cash_entries[].included_in_count` indica si una entrada ya estaba dentro del conteo; las no incluidas aumentan el efectivo disponible antes de apartar fondos.

`complete_sale` bloquea el producto/inventario, valida presentación, precio excepcional por rol, stock, pagos y cliente antes de insertar la venta, movimientos, cobros y deuda en la misma transacción.

`claim_cash_session_control` permite tomar únicamente un turno liberado o ya controlado por el mismo usuario. `release_cash_session_control` lo deja sin asignar. `transfer_cash_session_control` y la recuperación administrativa quedan restringidas a administración de caja y auditadas en `cash_session_control_events`.

### RLS de Fase 3

Los roles comerciales pueden leer datos de ventas, caja, clientes y solicitudes. `store_admin` y `store_manager` administran tarjetas POS, solicitudes y fondos. Los cajeros pueden vender y crear clientes/solicitudes, pero no mover fondos ni cambiar precios excepcionales.

No hay permisos directos de escritura para ventas, sesiones, pagos, deudas, devoluciones ni movimientos de efectivo; se accede mediante funciones controladas. La tabla `cash_session_control_events` solo es legible por usuarios con acceso comercial y se escribe desde los RPC `security definer`.
