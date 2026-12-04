# Visión del proyecto

## Objetivo

Construir una única plataforma web privada, centralizada, modular y multidispositivo para administrar:

1. La gestión comercial de una tienda familiar.
2. Las finanzas compartidas del hogar.
3. Las finanzas personales de cada integrante autorizado.

No se trata de tres aplicaciones independientes. Todos los espacios comparten una infraestructura y una base de datos PostgreSQL, pero mantienen separados sus datos, permisos y operaciones.

## Prioridades

- Seguridad y privacidad.
- Integridad y exactitud financiera.
- Facilidad de uso para personas no técnicas.
- Rendimiento y bajo coste operativo.
- Mantenimiento sencillo.
- Capacidad de ampliación por fases.
- Independencia de servicios de inteligencia artificial y suscripciones externas.

## Modelo de acceso

Cada integrante dispone de una cuenta individual de Supabase Auth. La pertenencia a un grupo familiar no concede automáticamente acceso a todos los espacios. El acceso se resuelve mediante `workspace_memberships`.

Un mismo usuario puede tener roles distintos en cada espacio. Por ejemplo, puede ser cajero en la tienda, colaborador en las finanzas familiares y propietario de su espacio personal.

## Espacios previstos

### Tienda

Módulos implementados y futuros:

- Catálogo, categorías, precios, costes y códigos de barras.
- Inventario y movimientos.
- Punto de venta, carrito, totales, cambio, métodos de pago y recibos.
- Apertura/cierre de caja y ventas simultáneas.
- Proveedores, compras y reabastecimiento.
- Gastos operativos, pérdidas y ajustes.
- Ganancias, flujo de efectivo, capital de trabajo y retiros.
- Estadísticas, comparaciones, reportes y exportaciones.

### Familia

Módulos futuros:

- Ingresos provenientes de la tienda, salarios y otros aportes.
- Egresos clasificados.
- Cuentas de efectivo y bancarias.
- Presupuestos, deudas, cuotas y calendario de pagos.
- Fondos de ahorro, dinero apartado y metas.
- Transferencias, estadísticas, proyecciones y reportes.

### Personal

Módulos futuros:

- Ingresos individuales y remuneraciones desde la tienda.
- Gastos, presupuestos, cuotas y deudas.
- Fondos de ahorro y metas.
- Historial, estadísticas y proyecciones.
- Simulador de remuneraciones según días trabajados, necesidades personales y capacidad financiera.

## Relación entre espacios

Las transferencias futuras deberán registrarse como operaciones autorizadas, relacionadas e idempotentes. Conceptualmente, una salida de $50 desde la tienda podría registrar $35 al hogar y $15 como remuneración personal. El sistema deberá crear los tres registros relacionados en una sola operación transaccional o mediante una transacción compensatoria documentada.

Una ganancia no distribuida no debe aparecer automáticamente como ingreso familiar o personal. Solo las operaciones confirmadas y autorizadas deberán crear movimientos entre espacios.

## Reglas de información financiera

- Las ganancias históricas no deben cambiar si posteriormente cambia el coste o precio de un producto.
- Deben distinguirse ventas, costes, ganancias, inventario, efectivo disponible y dinero destinado a reinversión.
- Los saldos del negocio no son automáticamente dinero disponible del hogar.
- Las reglas financieras definitivas se especificarán antes de implementar contabilidad.

## Alcance actual

La Fase 1 estableció fundamentos: autenticación, identidades, espacios, membresías, roles, protección de rutas, navegación, pruebas y documentación.

La Fase 2 añade el módulo comercial de catálogo e inventario. La Fase 3 añade caja, cuentas de efectivo, punto de venta, clientes, fiado, devoluciones, tickets y escáner comercial. Las compras, los proveedores, las recargas, la contabilidad y las finanzas familiares/personales siguen pendientes.
