# Handoff — Estado del proyecto

## Estado actual

- Rama de trabajo: `feature/phase-02-inventory`.
- Fase actual: Fase 2, catálogo e inventario.
- Estado: implementación local completada; typecheck, pruebas unitarias y build pasan.
- Pendiente crítico: aplicar ambas migraciones a un Supabase de prueba y verificar RLS/RPC/concurrencia antes de datos reales.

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

## Archivos importantes

- `supabase/migrations/20261203000000_foundation.sql`
- `supabase/migrations/20261204000000_inventory.sql`
- `src/services/inventoryService.ts`
- `src/lib/inventory.ts`
- `src/types/inventory.ts`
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

## Configuración externa necesaria

1. Crear/configurar proyecto Supabase.
2. Aplicar `20261203000000_foundation.sql`.
3. Aplicar `20261204000000_inventory.sql`.
4. Ejecutar `bootstrap.sql` después de crear el usuario inicial.
5. Verificar que `inventory_units` contenga las unidades predefinidas.
6. Crear categorías y productos ficticios.
7. Probar roles `store_admin`, `store_manager` y `store_cashier`.

## Pruebas realizadas

- `npm run typecheck` — correcto.
- `npm run test:run` — 19 pruebas aprobadas.
- `npm run build` — correcto.

## Pruebas pendientes

- Aplicar migración en PostgreSQL real.
- Ejecutar `bootstrap.sql`.
- RLS con usuarios ficticios.
- RPC de producto/movimiento con datos reales de prueba.
- Concurrencia e idempotencia reales.
- Escáner físico.
- Reconocimiento de voz real.
- Responsive en teléfono/tablet/computadora.
- Revisión de SQL en Supabase antes de producción.

## Problemas conocidos

- La migración no fue ejecutada contra una base real; puede requerir ajustes SQL.
- `store_manager` actualmente tiene los mismos permisos de costes que `store_admin`; puede subdividirse después.
- El historial muestra ID de usuario abreviado porque `profiles` solo expone el perfil propio.
- No hay gestión visual de usuarios ni asignación de roles.
- El filtro por estado de stock se aplica en cliente dentro de la página solicitada.

## Siguiente fase recomendada

No iniciar Fase 3.1 hasta verificar la migración y RLS en Supabase de prueba.

Luego implementar Fase 3.1:

- Cuentas/fondos físicos.
- Caja de ventas.
- Fondo de distribuidores.
- Transferencias internas.
- Entradas/salidas manuales.
- Apertura, arqueo y estructura de cierre.

## Cómo continuar

Leer:

1. `README.md`
2. `docs/ARCHITECTURE.md`
3. `docs/DATABASE.md`
4. `docs/INVENTORY.md`
5. `docs/AUTH_AND_SECURITY.md`
6. `docs/TESTING.md`
7. `docs/FUTURE_COMMERCIAL_REQUIREMENTS.md`
