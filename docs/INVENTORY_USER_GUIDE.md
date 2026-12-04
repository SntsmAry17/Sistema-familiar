# Guía de uso: catálogo e inventario

## Antes de empezar

Necesitas una cuenta autorizada para el espacio **Tienda**. Un cajero puede consultar productos, pero solo el administrador comercial o el encargado pueden crear productos y modificar existencias.

## Crear categorías

1. Entra a **Tienda → Categorías**.
2. Escribe el nombre y una descripción opcional.
3. Pulsa **Crear categoría**.
4. Para desactivarla, edítala y cambia el estado a inactiva. No se borran categorías para conservar el historial.

## Crear unidades base

En **Tienda → Categorías** también puedes crear una unidad, por ejemplo `arroba`, `caja` o `galón`. Indica si admite cantidades fraccionarias.

## Registrar un producto

1. Entra a **Tienda → Catálogo → Nuevo producto**.
2. Escribe el nombre y selecciona la categoría.
3. Elige el tipo:
   - Producto indivisible: se vende en unidades enteras.
   - Producto divisible: se vende por peso o volumen.
   - Servicio digital: no usa existencias físicas.
4. Selecciona la unidad base.
5. El código interno puede dejarse vacío; el sistema lo genera.
6. Crea al menos una presentación.
7. Indica su equivalencia a la unidad base y su precio propio.
8. Añade códigos de barras si existen.
9. Si ya conoces el stock inicial, indica cantidad y coste por unidad base.
10. Guarda.

Si todavía no conoces el coste, deja las existencias en cero y regístralo después en **Agregar existencias**.

## Crear presentaciones

Desde el formulario puedes añadir varias presentaciones. Ejemplos:

- Media libra: `0.5 lb`.
- Arroba: `25 lb`.
- Caja de 24 botellas: `24 unidades`.
- Docena de huevos: `12 unidades`.

Cada presentación tiene su propio precio. Cambiar una no cambia las demás.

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
5. Escribe la cantidad recibida. Esta cantidad se suma al stock.
6. Introduce el coste por unidad base o el coste total recibido.
7. Si el coste no cambió, marca **Usar último coste**.
8. Revisa opcionalmente los precios de venta.
9. Confirma.

Esta operación no registra una compra ni descuenta dinero. La recepción completa de proveedores llegará en una fase posterior.

## Registrar consumos o pérdidas

Desde el catálogo o el detalle del producto puedes registrar:

- Consumo familiar.
- Consumo personal.
- Consumo interno.
- Dañado.
- Vencido.
- Pérdida o extravío.

Selecciona la presentación, escribe cantidad, motivo y observaciones. El sistema muestra el stock resultante antes de confirmar.

## Hacer un conteo físico

1. Abre la acción **Conteo físico**.
2. Selecciona la presentación o la unidad base.
3. Escribe la cantidad real encontrada.
4. Confirma.

El sistema calcula la diferencia. Si otro usuario cambió el stock mientras contabas, la operación se bloquea y debes revisar la cantidad actualizada.

## Cambiar precios

Puedes editar el producto o cambiar precios durante una entrada de existencias. Cada cambio queda registrado en el historial.

## Consultar movimientos

En **Historial** puedes filtrar por producto, tipo, fecha y usuario responsable. Los movimientos no se editan ni eliminan; los errores deben corregirse con un movimiento compensatorio autorizado.

## Alertas

- **Agotado**: stock en cero.
- **Stock bajo**: stock positivo igual o menor que el mínimo configurado.
- **Coste pendiente**: no existe coste conocido.
- Los servicios digitales no muestran estado de agotado.
