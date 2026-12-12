# Guía de uso: catálogo e inventario

## Antes de empezar

Necesitas una cuenta autorizada para el espacio **Tienda**. Un cajero puede consultar productos, pero solo el administrador comercial o el encargado pueden crear productos y modificar existencias.

## Crear categorías

1. Entra a **Tienda → Categorías**.
2. Escribe el nombre y una descripción opcional.
3. Pulsa **Crear categoría**.
4. Para desactivarla, edítala y cambia el estado a inactiva. No se borran categorías para conservar el historial.

## Crear unidades base

En **Tienda → Categorías → Configuración avanzada de unidades** puedes crear una unidad, por ejemplo `arroba`, `caja` o `galón`. Indica si admite cantidades fraccionarias. Las unidades habituales se seleccionan automáticamente según el tipo de producto.

## Registrar un producto

1. Entra a **Tienda → Catálogo → Nuevo producto**.
2. Elige qué vas a registrar:
   - **Producto normal**: se vende por unidad, paquete o caja.
   - **Grano o producto a granel**: se controla en libras.
   - **Servicio digital**: no usa existencias físicas.
3. Escribe nombre y categoría. Si la categoría no existe, usa **Nueva categoría** dentro del mismo formulario; se creará, seleccionará automáticamente y se rechazará un nombre duplicado.
4. Para un producto normal, introduce precio de compra, precio de venta, existencias opcionales y código de barras opcional. La unidad, la presentación individual y el código interno se generan automáticamente.
5. Para un grano, introduce peso del saco, precio de compra por saco, sacos disponibles y grano suelto. Revisa la tabla de presentaciones sugeridas y desactiva las que no uses.
6. Para un servicio, introduce solamente el precio.
7. Configura opcionalmente su apariencia en Nueva venta.
8. Guarda una sola vez.

Puedes registrar un producto sin existencias. Aparecerá como agotado y podrás agregar mercadería después. Si conoces el precio de compra, puedes conservarlo aunque las existencias sean cero.

## Presentaciones adicionales

Un producto normal puede venderse por paquetes o cajas sin crear un producto duplicado. Usa:

- Nombre de la presentación.
- Cantidad que contiene.
- Precio de venta.
- Código de barras, si existe.

Un grano trae presentaciones sugeridas como media libra, libra, media arroba, arroba, medio quintal, quintal y saco completo. Cada una puede tener precio propio y desactivarse si el establecimiento no la utiliza.

La separación entre sacos completos cerrados y grano abierto todavía está pendiente. El formulario solo registra existencias totales; no muestra cantidades abiertas como si fueran datos reales.

## Buscar productos

En **Catálogo** puedes:

- Escribir nombre, alias, marca, código interno, código de barras, categoría o presentación.
- Pulsar **Micrófono** y hablar. El texto puede corregirse antes de buscar.
- Escanear un código en el campo de escáner y presionar Enter.

La búsqueda por voz depende del navegador y puede usar servicios externos del navegador. No se guardan grabaciones.

## Agregar existencias

1. Entra a **Tienda → Agregar existencias**.
2. Busca o escanea el producto.
3. Pulsa **Agregar**.
4. Selecciona la presentación recibida.
5. Escribe la cantidad recibida. Esta cantidad se suma a las existencias.
6. Introduce el precio de compra por unidad base o el total recibido.
7. Si el precio de compra no cambió, marca **Usar último precio de compra**.
8. Revisa opcionalmente los precios de venta.
9. Confirma.

Esta operación no registra una compra ni descuenta dinero. La recepción completa de proveedores llegará en una fase posterior.

## Registrar consumos o pérdidas

Desde **Acciones** en el catálogo o desde el detalle puedes registrar:

- **Registrar consumo**: consumo familiar o consumo personal.
- **Registrar pérdida**: producto dañado, producto vencido o producto perdido.

El modal usa la presentación principal por defecto y solo muestra el selector si hay más de una presentación. Escribe cantidad, motivo y observaciones; el sistema muestra las existencias resultantes antes de confirmar.

## Hacer un conteo físico

1. Abre la acción **Ajustar existencias**.
2. Selecciona la presentación cuando el producto tenga más de una.
3. Escribe la cantidad real encontrada.
4. Confirma.

El sistema calcula la diferencia. Si otro usuario cambió las existencias mientras contabas, la operación se bloquea y debes revisar la cantidad actualizada.

## Cambiar precios

Puedes editar el producto o cambiar precios durante una entrada de existencias. Cada cambio queda registrado en el historial.

## Consultar movimientos

En **Historial** puedes filtrar por producto, tipo, fecha y usuario responsable. Los movimientos no se editan ni eliminan; los errores deben corregirse con un movimiento compensatorio autorizado.

## Alertas

- **Agotado**: existencias en cero.
- **Existencias bajas**: existencias positivas iguales o menores que el mínimo configurado.
- **Precio de compra pendiente**: no existe precio de compra conocido.
- Los servicios digitales no muestran estado de agotado.
