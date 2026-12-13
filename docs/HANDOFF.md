# Handoff — Estado del proyecto

## Estado actual

- Rama de trabajo: `feature/phase-03-pos`.
- Fase actual: Fase 3.5, mejoras de usabilidad comercial.
- Estado: Fase 3.5 implementada localmente; typecheck, pruebas unitarias y build pasan.
- Migración ya aplicada: `20261205000000_commercial_pos.sql`.
- `20261207000000_fix_inventory_cost_status_casts.sql` está reportada como aplicada en el entorno de trabajo; confirmarla si se despliega desde cero.
- Aplicadas en Supabase: `20261213000000_cash_register_control.sql` y `20261214000000_recharge_company_config.sql` (esta última tras corregir la unicidad `unique (workspace_id, id)` requerida por las claves compuestas).
- Pendiente: aplicar `20261215000000_mandatory_pos_tiles.sql` para crear/reactivar una tarjeta de POS por producto activo.
- Pendiente funcional: aprobación visual del propietario antes de iniciar la Fase 4.

## Funcionalidades completadas

### Fase 1

- React + TypeScript estricto + Vite.
- Supabase Auth, login, logout, recuperación y restablecimiento.
- Persistencia de sesión configurable.
- Perfiles, hogares, workspaces, membresías y roles.
- Protección de rutas y panel de tres espacios.
- RLS base y procedimiento `bootstrap.sql`.

### Fase 2

- Unidades base configurables.
- Categorías.
- Productos físicos indivisibles/divisibles y servicios digitales.
- Presentaciones con factor de conversión y precio independiente.
- Códigos de barras únicos por tienda.
- Stock único por producto en unidad base.
- Inventario inicial.
- Entrada rápida de existencias.
- Ajustes, consumos familiares/personales/internos, daños, vencimientos y extravíos.
- Conteo físico con detección de stock cambiado.
- Coste promedio ponderado y valoración.
- Historial de movimientos, precios y costes.
- Búsqueda por texto normalizado, escáner tipo teclado y voz mediante Web Speech API.
- Panel de indicadores.
- RLS y RPC transaccionales con idempotencia.

### Fase 3

- Cuentas de efectivo separadas y saldos auditados.
- Apertura/cierre de caja con esperado, contado y diferencia.
- Entradas, retiros y transferencias internas.
- Punto de venta continuo con tarjetas rápidas paginadas y ticket lateral.
- Búsqueda manual, escáner global/contextual y voz.
- Modelo/RPC de pagos en efectivo, tarjeta, transferencia u otro; cuenta destino opcional para pagos no monetarios.
- Cambio, saldo pendiente, clientes, fiado y cobros.
- Descuento automático de inventario por presentación.
- Devoluciones con restauración de stock y reembolso/reducción de deuda.
- Ticket imprimible y reimpresión de la última venta.
- Tarjetas POS personalizables por producto, presentación, página, orden, icono, color y forma.
- Menú lateral colapsable, persistente, responsive y filtrado por permisos.
- Solicitudes de productos para códigos desconocidos.
- Idempotencia reutilizando `inventory_operations`.

### Fase 3.3 — Rediseño de interfaz

- Layout de aplicación de ancho completo con encabezado compacto y menú pegado al extremo izquierdo.
- `StoreShell` persistente entre rutas comerciales; el menú conserva desplazamiento, grupos abiertos y estado contraído.
- Sistema visual compartido basado en fondo gris claro, tarjetas blancas, bordes sutiles, color principal verde petróleo y Lucide Icons.
- Navegación reorganizada en General, Inventario, Caja y fondos, Ventas, Agenda y Módulos futuros.
- Panel de la tienda enfocado en la jornada: estado de caja, nueva venta, resumen, pendientes y accesos compactos.
- Punto de venta dividido entre búsqueda/tarjetas y ticket persistente; la Fase 3.5 consolidó después esas operaciones en una sola pantalla de venta.
- Organización interna de tarjetas con pestañas, flechas de posición, visibilidad, formas y orden alfabético/personalizado.
- Configuración de tarjeta rápida integrada en el formulario del producto, con vista previa y nombre corto.
- Catálogo reorganizado como lista densa con filtros compactos y acciones contextuales.
- Formulario de producto dividido en secciones comprensibles.
- Caja y fondos simplificada con cuentas destacadas, estado de sesión y operaciones en modales.
- Clientes, cuentas pendientes, devoluciones e historiales reorganizados sin eliminar datos ni permisos.
- Agenda comercial presentada como vista operativa con prioridades y acceso a las solicitudes existentes.
- Familia y Personal muestran estados de preparación sin simular funcionalidades todavía inexistentes.

### Fase 3.4 — Simplificación de flujos

- Ficha unificada de producto con una primera decisión: producto normal, grano/producto a granel o servicio digital.
- Producto normal con nombre, categoría, precio de compra, precio de venta, existencias iniciales opcionales y código de barras opcional; genera código interno, unidad base y presentación unitaria automáticamente.
- Productos normales sin existencias pueden guardarse y aparecen como agotados; el precio de compra conocido se conserva como referencia.
- Presentaciones adicionales por paquete/caja usan campos cotidianos: nombre, cantidad que contiene, precio y código.
- Grano usa una sola ficha para peso del saco, precio por saco, sacos disponibles, grano suelto y tabla editable de presentaciones sugeridas.
- Apariencia en Nueva venta integrada en la ficha con vista previa, nombre corto, color, icono, forma y grupo.
- POS divide tarjetas entre accesos fijos para productos a granel y productos frecuentes; los accesos fijos no participan en ordenamiento ni organización de frecuentes.
- Tarjeta agrupada de grano abre un selector de presentaciones activas con sus precios reales.
- Tarjeta fija “Recargas” abre un selector compacto con compañías, saldos y paquetes activos leídos de Supabase; la venta real sigue deshabilitada a la espera del modelo monetario.
- Cobro progresivo: primero se seleccionan productos y después el botón Cobrar muestra la confirmación monetaria; la Fase 3.5 lo convirtió en ventana amplia de efectivo.
- Terminología visible adaptada: existencias, precio de compra, cantidad que contiene, producto normal, producto a granel y código interno.

### Fase 3.5 — Usabilidad comercial

- Catálogo con menú de acciones agrupadas e iconos: ver, editar, agregar existencias, consumo, pérdida, ajuste e historial.
- Movimientos rápidos con operación preseleccionada, presentación principal por defecto, selector de presentación solo cuando hay alternativas y cambio interno entre consumo familiar/personal o dañado/vencido/perdido.
- Detalle de producto resumido con existencias, precio principal, coste de referencia, estado, acciones directas y secciones plegables de presentaciones, costes e historiales.
- Formulario de producto con creación inline de categoría, selección automática y protección contra nombres duplicados.
- Campos numéricos sin botones de incremento y sin cambio accidental con la rueda; el desplazamiento de página sigue disponible.
- POS de una sola operación: se eliminaron las pestañas Nueva venta/Cobrar fiado/Devolución; fiado y devolución se acceden como operaciones secundarias.
- Ticket simplificado con cantidad mediante botones +/−, retiro explícito y sin edición de precio en caja.
- Cobro en efectivo dentro de una ventana amplia: total destacado, sugerencias monetarias, pago exacto, campo grande, cambio y saldo pendiente.
- Fiado completo o pago parcial desde el mismo cobro, con cliente existente o creación rápida y observaciones solo cuando el modo está activo.
- Confirmación posterior con total, efectivo recibido, cambio, saldo pendiente, impresión y acción principal “Siguiente venta”.
- Historial de ventas enlaza directamente a devoluciones por número; la devolución precarga la venta, permite devolver todo el ticket y estima reembolso/ajuste de deuda.
- La navegación usa `Tienda → Cuentas por cobrar` para cobrar fiados anteriores sin abandonar el carrito guardado localmente.
- El menú operativo se redujo a Inicio, Nueva venta, Inventario, Caja y fondos y Agenda; historial/fiados quedan bajo Ventas y categorías/tarjetas bajo Configuración.
- `StoreCashProvider` centraliza cajas, sesiones, turno activo y operador; Inicio, POS, deudas, devoluciones y Caja comparten el mismo estado.
- Las cajas de venta tienen operador exclusivo mediante `cash_sessions.controlled_by`; una sesión liberada queda “Sin asignar” hasta que otro operador tome el control.
- La apertura de turno admite efectivo contado, entradas adicionales incluidas o no en el conteo y apartados hacia fondos, con conciliación respecto al saldo registrado.
- El POS solo ofrece cajas libres para apertura, distingue cajas liberadas de cajas ocupadas y aísla el carrito por workspace/usuario/turno.
- Cobros de fiado y devoluciones con reembolso quedan ligados al turno activo controlado por el usuario; administración puede liberar, recuperar o transferir turnos con auditoría.

## Requisitos internos pendientes — prioridad alta

### Diseño completado

- Separación visual del formulario por tipo de producto.
- Área de accesos fijos separada de productos frecuentes.
- Selector de presentaciones de grano.
- Flujo de cobro separado del armado del ticket en una ventana amplia.
- Identificación visual de Recargas como módulo pendiente.
- Aviso explícito de que el modelo actual solo conoce existencias totales del grano.

### Funcionalidad reutilizada y verificada localmente

- `save_product` sigue creando productos, unidades base, presentaciones, códigos e inventario inicial.
- Tarjetas POS, orden personalizado, alfabético, favoritos y más vendidos reutilizan la implementación existente.
- El carrito, precios por presentación, stock total, caja, fiado, devoluciones e idempotencia no fueron reconstruidos.
- El precio de compra se convierte internamente a coste por unidad base; para granos se divide el precio del saco entre su peso.

### Funcionalidad interna pendiente

- Separación persistente de sacos completos y grano abierto: requiere estados o ubicaciones internas de inventario, sin duplicar producto ni stock total.
- Traslado interno al abrir un saco: debe mover una cantidad cerrada al inventario abierto sin compra, venta, ingreso, gasto, ganancia ni pérdida automática.
- Venta diferenciada de saco cerrado y grano abierto: una presentación de peso equivalente no siempre es la misma operación comercial.
- Confirmación explícita al abrir saco durante una venta y protección de concurrencia para impedir vender/trasladar simultáneamente el mismo saco.
- Recargas telefónicas con proveedor, monto, saldo electrónico, saldo adicional, bonificaciones, comisiones y costes. La configuración de compañías, denominaciones y paquetes ya es persistente (ver `save_recharge_company`); falta el flujo de venta real.
- Compras, proveedores, recepción y lista de compras consolidada.
- Agenda comercial completa y planificación por visitas de proveedores.
- Gestión visual de usuarios y asignación de roles dentro del workspace.

### Verificación pendiente

- Aplicar `20261213000000_cash_register_control.sql` y `20261214000000_recharge_company_config.sql` en Supabase; confirmar `20261207000000_fix_inventory_cost_status_casts.sql` y `20261206000000_pos_tile_display_names.sql` si el entorno todavía no las tiene.
- Probar los escenarios de usabilidad, apertura distribuida y control exclusivo con datos ficticios en Supabase.
- Capturar pantallas reales en computadora, tablet horizontal, tablet vertical y teléfono.
- Validar con el propietario que los textos sean comprensibles y que el flujo no exija conocer el modelo interno.

## Archivos importantes

- `supabase/migrations/20261203000000_foundation.sql`
- `supabase/migrations/20261204000000_inventory.sql`
- `supabase/migrations/20261205000000_commercial_pos.sql`
- `supabase/migrations/20261206000000_pos_tile_display_names.sql`
- `supabase/migrations/20261207000000_fix_inventory_cost_status_casts.sql`
- `supabase/migrations/20261213000000_cash_register_control.sql`
`supabase/migrations/20261214000000_recharge_company_config.sql`
- `src/services/inventoryService.ts`
- `src/services/commercialService.ts`
- `src/lib/inventory.ts`
- `src/lib/pos.ts`
- `src/types/inventory.ts`
- `src/types/commercial.ts`
- `src/features/workspaces/WorkspaceRoute.tsx`
- `src/features/store/StoreShell.tsx`
- `src/features/store/StoreNav.tsx`
- `src/features/store/ScannerContext.tsx`
- `src/features/store/CashContext.tsx`
- `src/features/store/PosPage.tsx`
- `src/features/store/PosTilesPage.tsx`
- `src/features/store/CashPage.tsx`
- `src/features/store/SalesHistoryPage.tsx`
- `src/features/store/CustomersPage.tsx`
- `src/features/store/DebtsPage.tsx`
- `src/features/store/ReturnsPage.tsx`
- `src/features/store/AgendaPage.tsx`
- `src/features/store/SaleTicket.tsx`
- `src/features/store/StorePage.tsx`
- `src/features/store/CatalogPage.tsx`
- `src/features/store/ProductFormPage.tsx`
- `src/features/store/ProductDetailPage.tsx`
- `src/features/store/InventoryMovementModal.tsx`
- `src/features/store/StockEntryPage.tsx`
- `src/features/store/CategoriesPage.tsx`
- `src/features/store/HistoryPage.tsx`
- `src/features/store/VoiceSearchButton.tsx`
- `docs/INVENTORY.md`
- `docs/INVENTORY_USER_GUIDE.md`
- `docs/COMMERCIAL_POS.md`
- `docs/FUTURE_COMMERCIAL_REQUIREMENTS.md`

## Versiones principales

- React 18.3.1
- TypeScript 5.8.3
- Vite 6.4.6
- React Router 7.18.7
- Supabase JS 2.119.2
- Vitest 5.1.2

## Decisiones técnicas

- El stock se guarda en unidad base, no por presentación.
- Precio y equivalencia son independientes.
- Costes se guardan en tablas restringidas; cajeros no los leen.
- Las escrituras críticas usan RPC `security definer`, no inserciones directas.
- `SELECT ... FOR UPDATE` serializa movimientos por producto.
- `inventory_operations` proporciona idempotencia por workspace y clave.
- Un coste desconocido es `NULL`; coste cero requiere justificación.
- Servicios digitales no tienen inventario físico.
- El efectivo de ventas solo puede entrar a la cuenta de la sesión abierta.
- Los pagos no monetarios no alteran el efectivo de la caja; pueden registrarse opcionalmente en otra cuenta interna.
- Un turno abierto solo acepta ventas, abonos y devoluciones del usuario guardado en `cash_sessions.controlled_by`; los movimientos internos permiten administración de caja para recuperación.
- `controlled_by = null` significa turno liberado: no se hereda de `opened_by`, se muestra como sin asignar y puede reclamarse explícitamente.
- El carrito se guarda solo localmente por workspace, usuario y turno para conservar ventas en curso sin mezclar operadores.
- La confirmación de venta redondea cada línea a dos decimales igual que PostgreSQL.
- Los movimientos de apertura/cierre se registran como ajustes auditables sin alterar el esperado guardado.
- Las ventas y devoluciones bloquean producto/inventario dentro de una transacción para evitar stock negativo.
- El rediseño usa componentes y clases compartidas de `src/styles/global.css`; las pantallas futuras deben reutilizarlos antes de crear estilos locales.
- Lucide Icons es la iconografía principal; no se usan emojis como iconos operativos.
- El menú se contrae a iconos en escritorio/tablet y se convierte en panel superpuesto en pantallas estrechas.
- Todos los productos activos tienen tarjeta en Nueva venta de forma obligatoria (excepto compañías de recargas, que se consultan desde la tarjeta fija); `20261215000000_mandatory_pos_tiles.sql` crea/reactiva las que faltaban.
- El cobro ofrece tres caminos: cobro en efectivo, fiado total y pago parcial; el cliente se auto-registra por nombre (o "Cliente general") y el pago parcial admite marcar productos pagados o un importe manual, con descripción siempre.
- Las denominaciones de recarga solo configuran el monto de saldo; el cliente paga el mismo monto (sin precio de venta separado).
- La búsqueda del POS oculta accesos fijos y productos frecuentes mientras haya texto, con búsqueda automática al escribir, micrófono que enfoca la barra y botón ✕/Escape para volver a las tarjetas.
- El nombre corto de tarjeta se guarda en `product_pos_tiles.display_name`; cuando la migración pendiente no esté aplicada, el POS sigue usando el nombre del producto/presentación.
- El orden “Más vendidos” usa frecuencia de aparición en tickets de los últimos 30 días, no cantidades físicas; excluye ventas completamente devueltas y líneas totalmente devueltas.
- Las ventas con caja cerrada no se registran sobre sesiones cerradas; la apertura de una sesión adicional debe confirmarse desde Caja y fondos.
- La ficha unificada construye internamente presentaciones estándar; el usuario no configura unidades, factores ni presentaciones básicas manualmente.
- Los productos `physical_divisible` aparecen como accesos fijos agrupados por producto en Nueva venta; no se codifican nombres de granos específicos.
- Las existencias de grano siguen siendo una sola cantidad total en unidad base; la interfaz no muestra cantidades cerradas/abiertas como datos reales.
- El acceso Recargas consulta compañías, denominaciones y paquetes reales, pero no registra ventas ni saldo electrónico hasta que exista la capa monetaria (fondos, proveedores, costes, comisiones, confirmación y reversas).

## Configuración externa necesaria

1. Crear/configurar proyecto Supabase.
2. Aplicar `20261203000000_foundation.sql`.
3. Aplicar `20261204000000_inventory.sql`.
4. Ejecutar `bootstrap.sql` después de crear el usuario inicial.
5. Verificar que `inventory_units` contenga las unidades predefinidas.
6. Aplicar `20261205000000_commercial_pos.sql` (ya aplicada).
7. Confirmar `20261206000000_pos_tile_display_names.sql` y `20261207000000_fix_inventory_cost_status_casts.sql`; `20261213000000_cash_register_control.sql` y `20261214000000_recharge_company_config.sql` ya están aplicadas; aplicar `20261215000000_mandatory_pos_tiles.sql`.
8. Crear una cuenta de caja de ventas, abrir un turno y tomar control del operador correspondiente.
9. Crear categorías, productos, presentaciones, códigos y tarjetas POS ficticias.
10. Probar roles `store_admin`, `store_manager` y `store_cashier`.

## Pruebas realizadas

- `npm run typecheck` — correcto.
- `npm run test:run` — 35 pruebas aprobadas en 7 archivos.
- `npm run build` — correcto.

## Pruebas pendientes

- Aplicar `20261213000000_cash_register_control.sql` en PostgreSQL real y repetir apertura, venta, abono, devolución, liberación, toma y cierre.
- Confirmar `20261207000000_fix_inventory_cost_status_casts.sql` en PostgreSQL real si el entorno no la tiene aplicada.
- Aprobación visual del propietario en las resoluciones objetivo.
- RLS con usuarios ficticios.
- RPC de catálogo, inventario, caja, venta, devolución y fiado con datos reales de prueba.
- Concurrencia e idempotencia reales de ventas y movimientos.
- Escáner físico USB/Bluetooth.
- Impresora física y recuperación de enfoque después de imprimir.
- Reconocimiento de voz real.
- Responsive en teléfono/tablet/computadora.
- Revisión de SQL en Supabase antes de producción.

## Problemas conocidos

- La migración de Fase 3 ya fue aplicada; `20261207000000_fix_inventory_cost_status_casts.sql` está reportada como aplicada, pero debe confirmarse en despliegues nuevos. La migración `20261213000000_cash_register_control.sql` queda pendiente en Supabase, igual que `20261214000000_recharge_company_config.sql`.
- La detección del escáner por velocidad/prefijo debe validarse con el modelo físico real.
- Los reembolsos registrados actualmente son en efectivo; no hay reversa a tarjeta o transferencia.
- `store_manager` actualmente tiene los mismos permisos de costes que `store_admin`; puede subdividirse después.
- El historial muestra ID de usuario abreviado porque `profiles` solo expone el perfil propio.
- No hay gestión visual de usuarios ni asignación de roles.
- El filtro por estado de stock se aplica en cliente dentro de la página solicitada.
- La organización de tarjetas usa controles accesibles de flecha; arrastrar y soltar queda como mejora posterior.
- `assert_cash_session_operator_or_manager` queda definida como helper reservado, aunque los triggers actuales solo usan la validación estricta de operador o la variante específica de movimientos.
- Distribuidores, contabilidad y estadísticas son accesos informativos, no módulos implementados.
- Familia y Personal conservan solo identidad visual y acceso; sus finanzas no están implementadas.
- El modelo actual no separa sacos completos de grano abierto; el POS solo informa que usa existencias totales.
- Las recargas telefónicas ya tienen configuración persistente de compañías/denominaciones/paquetes, pero no modelo de saldo electrónico, proveedores, costes, comisiones ni confirmación de prestación real.
- La ficha unificada administra una sola tarjeta POS principal; tarjetas adicionales ya existentes se conservan, pero su edición completa sigue en Organizar tarjetas.

## Siguiente fase recomendada

No iniciar Fase 4 hasta obtener aprobación visual del rediseño, aplicar `20261213000000_cash_register_control.sql`, confirmar `20261207000000_fix_inventory_cost_status_casts.sql` y `20261206000000_pos_tile_display_names.sql`, y verificar ventas, caja, control de turnos, RLS, concurrencia, escáner e impresión en Supabase de prueba.

Luego implementar Fase 4:

- Proveedores y días de visita.
- Pedidos y recepción individual/múltiple.
- Historial de costes y facturas/comprobantes.
- Pagos desde caja/fondos o cuentas por pagar.
- Reposiciones vinculadas a compras.

## Cómo continuar

Leer:

1. `README.md`
2. `docs/ARCHITECTURE.md`
3. `docs/DATABASE.md`
4. `docs/INVENTORY.md`
5. `docs/COMMERCIAL_POS.md`
6. `docs/AUTH_AND_SECURITY.md`
7. `docs/TESTING.md`
8. `docs/FUTURE_COMMERCIAL_REQUIREMENTS.md`
