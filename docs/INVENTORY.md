# Catálogo e inventario

## Modelo

El inventario pertenece al workspace `store` y se organiza en:

- `inventory_units`: unidad base configurable.
- `product_categories`: clasificación del catálogo.
- `products`: producto físico o servicio digital.
- `product_presentations`: forma comercial de compra/venta.
- `product_barcodes`: códigos por producto/presentación.
- `product_inventory`: stock único en unidad base.
- `product_valuations`: costes actuales protegidos.
- `inventory_movements`: historial físico auditable.
- `inventory_movement_costs`: coste aplicado a cada movimiento, protegido.
- `product_price_changes` y `product_cost_changes`: historiales.
- `inventory_operations`: idempotencia.

## Tipos de elementos

- `physical_discrete`: unidades enteras, por ejemplo bebidas o huevos.
- `physical_divisible`: peso/volumen, por ejemplo arroz o azúcar.
- `digital_service`: representación básica para recargas futuras; no tiene stock físico ni aparece como agotado.

## Unidades y conversiones

Cada producto físico tiene una unidad base. Las presentaciones multiplican esa unidad mediante `conversion_factor`.

Ejemplo: frijol en libras puede tener media libra `0.5`, libra `1`, arroba `25`, medio quintal `50` y quintal `100`. Un saco no se asume automáticamente de 100 libras; debe configurarse con su peso real.

Los movimientos guardan el factor usado. Cambios posteriores no alteran historiales. La unidad base y los factores quedan bloqueados cuando existe historial.

## Precios independientes

Cada presentación guarda `sale_price`. Una arroba puede ser más o menos proporcional que una libra. La interfaz puede advertir cuando el precio es inferior al coste equivalente, pero la decisión queda a cargo de un usuario autorizado.

## Costes y valoración

Se utiliza coste promedio ponderado:

```text
nuevo promedio = (valor anterior + valor de la entrada) / stock resultante
```

Las salidas usan el promedio vigente y no lo recalculan. Cuando el stock llega a cero, el último promedio conocido se conserva como referencia, sin asumir que será el coste de la próxima entrada.

Un coste desconocido es `NULL`, no cero. Un coste cero exige justificación.

Si hay existencias con coste desconocido, una nueva entrada rápida no adivina el valor anterior; exige corregir la valoración o revisar el coste.

## Movimientos

Tipos implementados:

- Inventario inicial.
- Entrada rápida de existencias.
- Ajuste positivo y negativo.
- Consumo familiar.
- Consumo personal.
- Consumo interno del negocio.
- Dañado.
- Vencido.
- Pérdida/extravío.
- Conteo físico.

Los movimientos no generan ventas, ingresos ni salidas de efectivo. La entrada rápida de esta fase no es una compra a proveedor.

## Concurrencia e idempotencia

`record_inventory_movement` bloquea la fila `product_inventory` con `FOR UPDATE`. Dos movimientos sobre el mismo producto se serializan; si el segundo dejaría stock negativo, se rechaza.

Toda operación requiere `idempotency_key`. La misma clave y parámetros devuelve la respuesta original. La misma clave con parámetros distintos se rechaza.

## Búsqueda

- Texto: `search_text` normalizado con minúsculas y `unaccent`; incluye SKU, nombre, marca, descripción y alias. El servicio también consulta categorías, presentaciones y códigos.
- Escáner: campo dedicado que espera Enter y busca el código exacto sin distinguir mayúsculas.
- Voz: Web Speech API en `es-SV`, botón explícito, cancelación, estados de error y sin almacenamiento de audio.

La compatibilidad con escáner físico y micrófono queda pendiente de prueba con dispositivos reales.

## Permisos

- `store_admin`, `store_manager`: gestión completa del catálogo, movimientos, precios y costes.
- `store_cashier`: lectura de productos, precios, stock y movimientos no económicos.

Los costes están en tablas separadas y protegidos por RLS. Ocultarlos en pantalla no es la única medida de seguridad.

## Limitaciones actuales

- No hay punto de venta, compras, proveedores ni efectivo.
- No hay cámara para escaneo.
- No hay importación masiva definitiva.
- No se probó la migración contra una base real en esta sesión.
- Los nombres de responsables se muestran como identificador abreviado; puede mejorarse en una fase posterior.
