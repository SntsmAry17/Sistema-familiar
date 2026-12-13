# Punto de venta y caja comercial

## Alcance implementado

La Fase 3 añade la primera versión operativa del punto de venta:

- Cuentas de efectivo separadas: cajas de ventas, fondo de distribuidores, reservas, banco y otras cuentas.
- Apertura contada de turnos con entradas adicionales, apartados opcionales hacia fondos y conciliación respecto al saldo registrado.
- Control exclusivo por turno: ventas, abonos, devoluciones y movimientos asociados solo pueden ejecutarse bajo el operador que controla la caja, salvo la recuperación administrativa.
- Cierre de sesiones con monto esperado, conteo final y diferencia.
- Entradas, retiros y transferencias internas auditadas.
- Venta con tarjetas rápidas, búsqueda manual, escáner, ticket lateral y cobro en efectivo simplificado.
- Descuento automático de inventario por presentación y factor de conversión.
- Ventas a crédito con cliente y cobro posterior del fiado.
- Devoluciones que restauran inventario y reducen deuda o efectivo.
- Impresión/reimpresión del último ticket.
- Menú lateral colapsable, persistente, responsive y filtrado por permisos.
- Interfaz rediseñada en Fase 3.3 con layout de ancho completo, sistema visual compartido y tarjetas configurables desde el producto.
- Fase 3.4: tarjetas agrupadas por producto a granel, accesos fijos separados de productos frecuentes y cobro progresivo.
- Fase 3.5: navegación operativa simplificada, panel e historial monetario reutilizables, caja como centro de turnos/fondos, control exclusivo de operador, ticket simplificado, cobro en una ventana amplia, sugerencias de efectivo, fiado parcial/completo y devolución directa desde el historial.
- Captura global del escáner dentro del espacio Tienda.
- Solicitudes de productos para códigos desconocidos.

## Preparación inicial

1. Aplicar `supabase/migrations/20261205000000_commercial_pos.sql` después de las migraciones de Fases 1 y 2.
2. Aplicar `supabase/migrations/20261213000000_cash_register_control.sql` para habilitar apertura distribuida, operador exclusivo y recuperación administrativa.
3. Aplicar `supabase/migrations/20261206000000_pos_tile_display_names.sql` para habilitar nombres cortos de tarjeta.
4. Entrar a `Tienda → Caja y fondos`.
5. Crear al menos una cuenta de tipo `Caja de ventas` y registrar su saldo físico inicial.
6. Abrir un turno con el efectivo real contado. En esa misma operación pueden registrarse entradas adicionales y apartados hacia fondos.
7. Configurar tarjetas desde `Inventario → Catálogo → producto → Editar`, activando `Mostrar como tarjeta rápida` dentro del formulario.

Sin una sesión abierta y controlada por el usuario actual, el punto de venta no confirma ventas. Un código escaneado antes de abrir o tomar una caja queda retenido para procesarlo después. Si una caja aparece liberada, primero debe tomarse su control desde `Caja y fondos`; no debe abrirse una segunda sesión sobre la misma cuenta.

## Uso del punto de venta

- El punto de venta conserva una sola operación: la venta actual. Cobrar fiado se abre desde **Cuentas por cobrar** y devoluciones desde su propia pantalla o el historial.
- La izquierda muestra búsqueda, accesos fijos y productos frecuentes.
- La derecha muestra el ticket activo, cantidades mediante +/−, subtotal por línea y total.
- Los accesos fijos agrupan productos a granel por producto; no se ordenan con los frecuentes ni cambian al organizar tarjetas.
- Al pulsar una tarjeta de grano se abre un selector con todas las presentaciones activas y precios reales. La presentación elegida se agrega al ticket.
- Recargas abre un selector que lista las compañías activas con sus opciones de saldo y paquetes (precios configurados en Catálogo → Servicio digital). Todavía no confirma ventas ni crea saldo electrónico: falta el modelo monetario (fondos de saldo, proveedores, costes, comisiones, confirmación y reversas).
- Un clic en una tarjeta frecuente agrega una unidad de la presentación configurada.
- Escanear varias veces la misma presentación incrementa su cantidad.
- El carrito se conserva en el navegador por workspace, usuario y turno activo mientras no se confirma.
- Si la venta falla, el carrito no se borra.
- Si hay incertidumbre por conexión, usar **Comprobar venta** antes de reintentar.
- Después de una venta exitosa se limpia el carrito y aparece una confirmación con total, recibido, cambio y saldo pendiente hasta pulsar **Siguiente venta**; el ticket queda disponible para imprimir/reimprimir.
- **Cobrar** abre una ventana amplia con el total destacado, sugerencias de billetes sencillos, pago exacto y el efectivo recibido.
- **Fiado o pago parcial** reduce el cobro inicial, exige cliente existente o creación rápida y muestra observaciones solo cuando es necesario. **Sin pago inicial** registra un fiado completo.
- El pago en efectivo siempre se registra en la cuenta de la sesión. La base y el RPC conservan soporte para otros métodos, pero la interfaz actual solo muestra efectivo para reducir errores de caja.
- **Organizar tarjetas** activa un modo interno para reordenar, mover de pestaña, mostrar/ocultar y ajustar apariencia sin entrar a cada producto; no altera los accesos fijos de granos.
- El orden alfabético, personalizado, favoritos locales y más vendidos está implementado. “Más vendidos” cuenta apariciones en tickets de los últimos 30 días, excluye ventas devueltas por completo y descuenta líneas totalmente devueltas.

Los cajeros pueden vender, pero no cambiar precios excepcionales. Solo `store_admin` y `store_manager` pueden autorizar un precio distinto del precio de la presentación.

## Granos: diseño operativo y límite actual

La interfaz ya agrupa cada producto a granel en una sola tarjeta y muestra sus presentaciones configuradas. Esto evita una tarjeta separada para libra, arroba, quintal o saco.

La base actual solo almacena existencias totales en unidad base. Todavía no distingue:

- sacos completos cerrados;
- grano abierto para venta a granel;
- traslados internos al abrir un saco;
- venta diferenciada entre saco cerrado y cantidad equivalente a granel.

Por eso el selector informa que usa existencias totales. No se muestran cantidades abiertas/cerradas como si fueran datos reales ni existe un botón que simule traslados.

La implementación interna futura debe crear estados o ubicaciones de inventario, serializar los traslados con el producto bloqueado y exigir confirmación antes de abrir un saco. Abrir un saco será un traslado interno, no compra, venta, ingreso, gasto, ganancia ni pérdida.

## Escáner de códigos

El escáner debe funcionar como teclado USB o Bluetooth. La configuración se encuentra al final del menú lateral (o dentro del panel superpuesto en pantallas estrechas):

- Activación/desactivación de captura global.
- Prefijo opcional.
- Sufijo `Enter` o `Tab`.
- Intervalo máximo entre caracteres.

La captura global está activa solo en el espacio comercial. Desde pantallas generales, un código válido abre Nueva venta y lo agrega al carrito. Los campos explícitos de búsqueda/código conservan su comportamiento local. La captura se pausa en formularios protegidos, modales y operaciones monetarias con datos pendientes.

La detección por velocidad no es una garantía universal. No se declara compatibilidad con todos los modelos. La prueba física debe hacerse con el hardware real antes de producción.

### Prueba física recomendada

1. Conectar el escáner y escanear un código conocido en un editor de texto.
2. Confirmar que envía el código seguido de `Enter` o configurar el sufijo correspondiente.
3. Escanear desde el panel comercial y verificar que abra Nueva venta.
4. Escanear repetidamente el mismo producto y confirmar que aumente la cantidad.
5. Escanear el código de una unidad y de una caja para confirmar que agrega la presentación correcta.
6. Escanear un código desconocido y registrar una solicitud.
7. Verificar que la escritura normal en buscadores y formularios no active una venta.

## Turnos, devoluciones y fiado

- Al abrir caja, `controlled_by` queda asignado al operador. Ese turno solo acepta ventas, cobros de deuda y devoluciones iniciadas por ese operador.
- **Liberar** deja `controlled_by` vacío. La sesión sigue abierta, pero queda visible como sin asignar y cualquier usuario con permiso de venta puede tomarla desde `Caja y fondos → Control`.
- `store_admin`/`store_manager` pueden liberar, recuperar o transferir el control con motivo; cada acción queda en `cash_session_control_events`.
- Una devolución reduce primero la deuda pendiente de esa venta; el resto se devuelve en efectivo desde el turno controlado por el usuario actual.
- El historial enlaza cada venta con **Registrar devolución** usando su número; la pantalla precarga el ticket, permite devolver todo y estima reembolso/ajuste de deuda antes de confirmar.
- Un cobro de fiado exige un turno controlado y entra a su cuenta; desde el ticket hay un acceso secundario a **Cuentas por cobrar**.
- La versión actual procesa reembolsos monetarios en efectivo. Reembolsos a tarjeta/transferencia deben definirse en una fase posterior.
- Si la caja está cerrada, la interfaz permite abrir un turno desde Nueva venta o desde Caja y fondos. Si está liberada, primero se toma el control; no se escribe sobre una sesión cerrada ni se abre una segunda sesión en la misma cuenta.

## Integridad

Las operaciones usan RPC `security definer` e `inventory_operations` para idempotencia:

- `open_cash_register` (`open_cash_session` permanece como envoltorio compatible)
- `claim_cash_session_control`
- `release_cash_session_control`
- `transfer_cash_session_control`
- `close_cash_session`
- `record_cash_movement`
- `list_cash_registers`
- `list_cash_operators`
- `complete_sale`
- `process_sale_return`
- `collect_customer_debt`

Los triggers de `sales`, `debt_payments` y `sale_refunds` verifican que `cash_session_id` pertenezca a una sesión abierta controlada por `auth.uid()`. Los movimientos monetarios asociados a sesión admiten además administración de caja para recuperaciones. Los movimientos de venta/devolución de inventario no pueden insertarse manualmente por API. El stock se bloquea por producto durante la venta para evitar inventario negativo en operaciones simultáneas.
