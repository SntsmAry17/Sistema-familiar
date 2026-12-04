# Handoff — Estado del proyecto

## Estado actual

- Rama de trabajo: `feature/phase-02-inventory`.
- Fase actual: Fase 3, caja y punto de venta.
- Estado: implementación local completada; typecheck, pruebas unitarias y build pasan.
- Pendiente crítico: aplicar `20261205000000_commercial_pos.sql` en Supabase y verificar RLS/RPC/concurrencia, escáner e impresión antes de datos reales.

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
- Pagos en efectivo, tarjeta, transferencia u otro; cuenta destino opcional para pagos no monetarios.
- Cambio, saldo pendiente, clientes, fiado y cobros.
- Descuento automático de inventario por presentación.
- Devoluciones con restauración de stock y reembolso/reducción de deuda.
- Ticket imprimible y reimpresión de la última venta.
- Tarjetas POS personalizables por producto, presentación, página, orden, icono, color y forma.
- Menú lateral colapsable, persistente, responsive y filtrado por permisos.
- Solicitudes de productos para códigos desconocidos.
- Idempotencia reutilizando `inventory_operations`.

## Archivos importantes

- `supabase/migrations/20261203000000_foundation.sql`
- `supabase/migrations/20261204000000_inventory.sql`
- `supabase/migrations/20261205000000_commercial_pos.sql`
- `src/services/inventoryService.ts`
- `src/services/commercialService.ts`
- `src/lib/inventory.ts`
- `src/lib/pos.ts`
- `src/types/inventory.ts`
- `src/types/commercial.ts`
- `src/features/store/StoreShell.tsx`
- `src/features/store/StoreNav.tsx`
- `src/features/store/ScannerContext.tsx`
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
- El carrito se guarda solo localmente por workspace para conservar ventas en curso.
- La confirmación de venta redondea cada línea a dos decimales igual que PostgreSQL.
- Los movimientos de apertura/cierre se registran como ajustes auditables sin alterar el esperado guardado.
- Las ventas y devoluciones bloquean producto/inventario dentro de una transacción para evitar stock negativo.

## Configuración externa necesaria

1. Crear/configurar proyecto Supabase.
2. Aplicar `20261203000000_foundation.sql`.
3. Aplicar `20261204000000_inventory.sql`.
4. Ejecutar `bootstrap.sql` después de crear el usuario inicial.
5. Verificar que `inventory_units` contenga las unidades predefinidas.
6. Aplicar `20261205000000_commercial_pos.sql`.
7. Crear una cuenta de caja de ventas y abrir una sesión.
8. Crear categorías, productos, presentaciones, códigos y tarjetas POS ficticias.
9. Probar roles `store_admin`, `store_manager` y `store_cashier`.

## Pruebas realizadas

- `npm run typecheck` — correcto.
- `npm run test:run` — 30 pruebas aprobadas.
- `npm run build` — correcto.

## Pruebas pendientes

- Aplicar la migración de Fase 3 en PostgreSQL real.
- RLS con usuarios ficticios.
- RPC de catálogo, inventario, caja, venta, devolución y fiado con datos reales de prueba.
- Concurrencia e idempotencia reales de ventas y movimientos.
- Escáner físico USB/Bluetooth.
- Impresora física y recuperación de enfoque después de imprimir.
- Reconocimiento de voz real.
- Responsive en teléfono/tablet/computadora.
- Revisión de SQL en Supabase antes de producción.

## Problemas conocidos

- La migración de Fase 3 no fue ejecutada contra una base real; puede requerir ajustes SQL.
- La detección del escáner por velocidad/prefijo debe validarse con el modelo físico real.
- Los reembolsos registrados actualmente son en efectivo; no hay reversa a tarjeta o transferencia.
- `store_manager` actualmente tiene los mismos permisos de costes que `store_admin`; puede subdividirse después.
- El historial muestra ID de usuario abreviado porque `profiles` solo expone el perfil propio.
- No hay gestión visual de usuarios ni asignación de roles.
- El filtro por estado de stock se aplica en cliente dentro de la página solicitada.

## Siguiente fase recomendada

No iniciar Fase 4 hasta aplicar la migración de Fase 3 y verificar ventas, caja, RLS, concurrencia, escáner e impresión en Supabase de prueba.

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
