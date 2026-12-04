# Roadmap por fases

| Fase | Alcance | Estado |
|---|---|---|
| 1 | Fundamentos: arquitectura, autenticación, perfiles, espacios, membresías, roles, RLS, navegación, pruebas y documentación | En desarrollo / lista para revisión local |
| 2 | Catálogo de productos, categorías, precios, costes, códigos de barras e inventario | Pendiente |
| 3 | Punto de venta, carrito, métodos de pago, recibos y apertura/cierre de cajas | Pendiente |
| 4 | Compras, proveedores, distribuidores, reabastecimiento e historial de costes | Pendiente |
| 5 | Contabilidad comercial: gastos, pérdidas, ganancias, flujo de efectivo, capital y retiros | Pendiente |
| 6 | Estadísticas comerciales y comparaciones entre períodos | Pendiente |
| 7 | Finanzas familiares: ingresos, egresos, cuentas, presupuestos, deudas, cuotas y metas | Pendiente |
| 8 | Finanzas personales: ingresos, gastos, presupuestos, deudas, ahorro y metas | Pendiente |
| 9 | Simulaciones financieras, incluido el simulador de remuneraciones | Pendiente |
| 10 | Reportes PDF, exportaciones, respaldos automatizados y archivado histórico | Pendiente |
| 11 | Implementación en negocio, pruebas integrales, capacitación y endurecimiento operativo | Pendiente |

## Criterios para avanzar a la Fase 2

- La migración inicial debe aplicarse correctamente en el proyecto Supabase real.
- El primer grupo familiar y el administrador inicial deben inicializarse mediante el procedimiento controlado.
- Deben existir al menos dos cuentas de prueba para verificar acceso por espacio.
- Las políticas RLS deben probarse contra una base de datos real antes de cargar datos sensibles.
- Deben definirse las reglas de catálogo: moneda, unidades, categorías, códigos únicos y tratamiento de costes.
