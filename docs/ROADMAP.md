# Roadmap por fases

| Fase | Alcance | Estado |
|---|---|---|
| 1 | Fundamentos: arquitectura, autenticación, perfiles, espacios, membresías, roles, RLS, navegación, pruebas y documentación | Completada localmente |
| 2 | Catálogo, categorías, unidades base, presentaciones, conversiones, precios independientes, códigos de barras, costes, existencias, entradas rápidas, consumos, pérdidas, conteos, búsqueda e historial | Implementada; pendiente verificación con Supabase real |
| 3.1 | Cajas físicas, fondos separados, fondo para distribuidores, transferencias internas, entradas, salidas, apertura y estructura de conciliación | Pendiente |
| 3.2 | Punto de venta: carrito, cobros, recibos, búsqueda rápida, ventas simultáneas, inventario automático, devoluciones y cierre | Pendiente |
| 4 | Proveedores, compras, recepción individual/múltiple, reposiciones, pagos desde fondos y cuentas pendientes | Pendiente |
| 5 | Contabilidad comercial y servicios digitales: ganancias, gastos, reinversión, flujo, retiros y recargas telefónicas | Pendiente |
| 6 | Estadísticas comerciales: períodos, productos más vendidos, rentabilidad, transacciones y horarios | Pendiente |
| 7 | Finanzas familiares: ingresos, egresos, presupuestos, cuotas, deudas, cuentas y ahorro | Pendiente |
| 8 | Finanzas personales: ingresos, gastos, presupuestos, cuotas, metas y ahorros privados | Pendiente |
| 9 | Simulaciones financieras, incluido el simulador de remuneraciones | Pendiente |
| 10 | Reportes PDF, exportaciones, respaldos automatizados, restauración y archivado histórico | Pendiente |
| 11 | Implementación final: migración, pruebas integrales, seguridad, rendimiento y operación real | Pendiente |

## Condiciones para avanzar a la Fase 3.1

1. Aplicar `20261203000000_foundation.sql` y `20261204000000_inventory.sql` en Supabase.
2. Ejecutar `bootstrap.sql` y comprobar que existan las unidades base del espacio comercial.
3. Crear usuarios ficticios con roles `store_admin`, `store_manager` y `store_cashier`.
4. Verificar RLS real del catálogo, existencias, movimientos y tablas de costes.
5. Probar dos movimientos simultáneos y confirmar que el stock nunca quede negativo.
6. Confirmar con datos de prueba que el escáner USB/Bluetooth opera como teclado.
7. Definir las cuentas/fondos físicos y reglas de apertura/cierre antes de programar cajas.
