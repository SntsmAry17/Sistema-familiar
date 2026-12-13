# Roadmap por fases

| Fase | Alcance | Estado |
|---|---|---|
| 1 | Fundamentos: arquitectura, autenticación, perfiles, espacios, membresías, roles, RLS, navegación, pruebas y documentación | Completada localmente |
| 2 | Catálogo, categorías, unidades base, presentaciones, conversiones, precios independientes, códigos de barras, costes, existencias, entradas rápidas, consumos, pérdidas, conteos, búsqueda e historial | Implementada; pendiente pruebas reales de RLS/concurrencia |
| 3.1 | Cajas físicas, fondos separados, fondo para distribuidores, transferencias internas, entradas, salidas, apertura y estructura de conciliación | Implementada; pendiente aplicar migración y pruebas reales |
| 3.2 | Punto de venta: carrito, cobros, recibos, búsqueda rápida, ventas simultáneas, inventario automático, devoluciones y cierre | Implementada; migración aplicada, pendiente escáner e impresora reales |
| 3.3 | Rediseño integral de interfaz: layout persistente, sistema visual, panel comercial, POS reorganizado, tarjetas desde producto, caja simplificada y agenda | Implementada; pendiente aprobación visual y migración `display_name` |
| 3.4 | Simplificación de experiencia: ficha unificada de producto, grano en una ficha, tarjetas agrupadas, accesos fijos y cobro progresivo | Implementada; pendiente aprobación visual y pruebas reales |
| 3.5 | Usabilidad comercial: acciones agrupadas del catálogo, detalle resumido, categoría inline, menú operativo, caja/fondos centralizados, control exclusivo de turnos, apertura con entradas/apartados, ticket simplificado, cobro en efectivo y devolución integrada | Implementada localmente; pendiente migración de control de caja, aprobación visual y pruebas reales |
| 4 | Proveedores, compras, recepción individual/múltiple, reposiciones, pagos desde fondos y cuentas pendientes | Pendiente |
| 5 | Contabilidad comercial y servicios digitales: ganancias, gastos, reinversión, flujo, retiros y recargas telefónicas | Pendiente |
| 6 | Estadísticas comerciales: períodos, productos más vendidos, rentabilidad, transacciones y horarios | Pendiente |
| 7 | Finanzas familiares: ingresos, egresos, presupuestos, cuotas, deudas, cuentas y ahorro | Pendiente |
| 8 | Finanzas personales: ingresos, gastos, presupuestos, cuotas, metas y ahorros privados | Pendiente |
| 9 | Simulaciones financieras, incluido el simulador de remuneraciones | Pendiente |
| 10 | Reportes PDF, exportaciones, respaldos automatizados, restauración y archivado histórico | Pendiente |
| 11 | Implementación final: migración, pruebas integrales, seguridad, rendimiento y operación real | Pendiente |

## Condiciones para avanzar a la Fase 4

1. Aplicar `20261213000000_cash_register_control.sql` en Supabase; confirmar también `20261207000000_fix_inventory_cost_status_casts.sql` y `20261206000000_pos_tile_display_names.sql` si todavía no estaban aplicadas.
2. Obtener aprobación visual del rediseño.
3. Crear una caja de ventas, abrir un turno con conteo real, entradas/apartados de prueba y registrar una venta ficticia.
4. Verificar descuento de inventario, cambio, saldo pendiente, devolución y cobro de fiado desde el turno controlado.
5. Probar liberación, toma, recuperación y transferencia de control entre operadores.
6. Probar dos ventas simultáneas y confirmar que el stock nunca quede negativo.
7. Verificar RLS real para `store_admin`, `store_manager` y `store_cashier`.
8. Probar escáner USB/Bluetooth e impresora reales.
9. Revisar la conciliación de apertura/cierre con efectivo contado.
10. Definir proveedores, comprobantes y reglas de pago antes de programar compras.
