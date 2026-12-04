# Requisitos comerciales futuros

Este documento concentra funcionalidades comerciales futuras. La Fase 3 base ya está implementada localmente; quedan pendientes pruebas reales y extensiones posteriores.

## Fase 3.1 — Cajas y fondos de efectivo

Implementado:

- Caja de ventas.
- Fondo de distribuidores.
- Reservas comerciales.
- Cuentas bancarias.
- Otras cuentas configurables.
- Transferencias internas atómicas e idempotentes.
- Entradas y salidas manuales con motivo.
- Apertura/cierre con efectivo contado, esperado, diferencia y responsables.
- Varias sesiones sobre cuentas físicas diferentes.

Pendiente:

- Arqueos intermedios sin cerrar sesión.
- Reporte formal de cierre.
- Reembolsos a tarjeta/transferencia.
- Integración de movimientos entre espacios.

## Fase 3.2 — Punto de venta

Implementado:

- Carrito persistente.
- Cobros y métodos de pago.
- Cambio y saldo pendiente.
- Recibos imprimibles y reimpresión de la última venta.
- Descuento automático de inventario.
- Precios por presentación y precios excepcionales solo para administración.
- Integración con caja.
- Devoluciones parciales/totales.
- Tarjetas configurables por página, icono, color y forma.
- Clientes, fiado, cobro de deuda y solicitudes de productos.
- Captura global/contextual de escáner.

Pendiente:

- Verificación con escáner, impresora y ventas simultáneas reales.
- Edición avanzada de tarjetas existentes.
- Historial detallado de impresiones.
- Arqueos intermedios.
- Integración con suscripciones Realtime.

La búsqueda por texto, voz y escáner de la Fase 2 se reutilizó en el punto de venta.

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
