# Requisitos comerciales futuros

Este documento concentra funcionalidades contempladas, pero **no implementadas** en la Fase 2.

## Fase 3.1 — Cajas y fondos de efectivo

La tienda puede mantener dinero físicamente separado. No debe modelarse todo como una única caja.

Cuentas previstas:

- Caja de ventas.
- Fondo de distribuidores.
- Reservas comerciales.
- Cuentas bancarias.
- Otras cuentas configurables.

Una transferencia entre fondos no es venta, gasto ni ganancia. Debe ser atómica, auditable e idempotente.

La apertura/cierre deberá registrar efectivo contado, esperado, diferencias, arqueos intermedios, responsables y observaciones. Las ventas no efectuadas en efectivo no aumentan el efectivo físico.

Varios usuarios podrán operar una misma caja o cajas físicas diferentes; cada operación deberá identificar usuario y caja.

## Fase 3.2 — Punto de venta

Pendiente:

- Carrito.
- Cobros y métodos de pago.
- Cambio.
- Recibos.
- Ventas simultáneas desde varios dispositivos.
- Descuento automático de inventario.
- Precios por presentación y cantidades excepcionales autorizadas.
- Integración con caja.
- Devoluciones y cierre.

La búsqueda por texto, voz y escáner de la Fase 2 se diseñó para reutilizarse en el punto de venta.

## Fase 4 — Proveedores y compras

Pendiente:

- Proveedores y vendedores.
- Días de visita y productos suministrados.
- Reabastecimiento individual.
- Recepción de pedidos con varios productos.
- Historial de costes.
- Facturas/comprobantes.
- Pagos, saldos y vencimientos.

Al confirmar una compra se deberá poder generar en una operación consistente:

- Recepción.
- Movimientos de inventario.
- Nuevos costes promedio.
- Historial de costes.
- Pago desde caja, fondo de distribuidores, reserva, banco, aporte externo o crédito.
- Cuenta por pagar si corresponde.

Comprar inventario transforma efectivo en mercancía; no equivale automáticamente a una pérdida de ganancias.

## Fase 5 — Servicios digitales y contabilidad comercial

Las recargas tendrán configuración por operador/proveedor:

- Saldo nominal y promocional.
- Saldo adicional.
- Comisiones inmediatas o posteriores.
- Coste efectivo.
- Restricciones.
- Reposiciones desde fondos.
- Recargas externas registradas.
- Fallos, anulaciones y conciliación.

El saldo adicional no se registrará automáticamente como ganancia realizada; primero deben verificarse las condiciones reales de cada proveedor.

## Integración futura entre espacios

Retiros comerciales podrán generar movimientos vinculados:

- Salida de tienda.
- Ingreso familiar.
- Ingreso/remuneración personal.

Las operaciones deberán ser autorizadas, atómicas, auditables e idempotentes. El acceso comercial no concederá lectura automática de finanzas privadas.

## Migración futura de catálogo

Antes de importar desde la aplicación anterior se debe conocer su formato. Se prevé:

- Mapeo CSV/Excel.
- Vista previa.
- Validación.
- Detección de duplicados.
- Reporte de errores.
- Prevención de importaciones repetidas.
- Conciliación física.

## Archivado y almacenamiento

No se eliminará información automáticamente para liberar espacio. Antes de archivar o borrar se verificarán respaldos, restauración, dependencias, saldos y obligaciones de conservación.
