# Pruebas

## Comandos

```powershell
npm run typecheck
npm run test:run
npm run build
npm audit
npm run preview
```

## Resultados ejecutados en esta sesión

| Verificación | Resultado |
|---|---|
| `npm run typecheck` | Correcto |
| `npm run test:run` | 35 pruebas aprobadas en 7 archivos |
| `npm run build` | Correcto con Vite 6.4.6 |
| `npm audit` | 0 vulnerabilidades reportadas |
| Pruebas RLS/integridad reales | Pendientes; falta aplicar `20261207000000_fix_inventory_cost_status_casts.sql` en Supabase real |
| Análisis sintáctico SQL | `20261207000000_fix_inventory_cost_status_casts.sql` analizado correctamente con `pglast` (8 sentencias) |
| Escáner físico USB/Bluetooth | Pendiente de dispositivo real |
| Impresora física | Pendiente de dispositivo real |
| Reconocimiento de voz real | Pendiente de navegador y micrófono reales |
| Aprobación visual multidispositivo | Pendiente de revisión del propietario |

## Pruebas implementadas

### `src/lib/supabase.test.ts`

- Persistencia en `localStorage` cuando se selecciona mantener sesión.
- Persistencia en `sessionStorage` cuando no se selecciona.
- Limpieza de tokens Supabase en ambos almacenamientos.

### `src/lib/access.test.ts`

- Acceso a tienda con membresía activa.
- Bloqueo cuando la membresía está inactiva.
- Bloqueo del espacio personal de otro usuario.
- Acceso del propietario a su espacio personal.

### `src/features/auth/authErrors.test.ts`

- Credenciales incorrectas.
- Sesión expirada.
- Error genérico.

### `src/features/auth/RequireAuth.test.tsx`

- Estado de carga.
- Redirección a login sin sesión.
- Acceso con sesión y perfil activo.

### `src/lib/inventory.test.ts`

- Conversión de presentaciones a unidad base.
- Coste promedio ponderado.
- Coste equivalente de presentación.
- Ganancia bruta y margen estimados.
- Valoración de inventario.
- Estados disponible, stock bajo, agotado, archivado y servicio.
- Normalización de búsqueda con mayúsculas y tildes.

### `src/lib/pos.test.ts`

- Incremento de la misma presentación y separación entre unidad/paquete.
- Normalización de cantidades y eliminación de líneas vacías.
- Validación de stock mediante factor de conversión.
- Redondeo por línea igual que `complete_sale`.
- Cálculo de total, recibido, cambio y saldo pendiente.
- Sugerencias de efectivo con entero superior y denominaciones sencillas.
- Construcción de carga idempotente.
- Detección de secuencias rápidas del escáner.
- Rechazo de escritura lenta como si fuera escáner.
- Prefijo, sufijo y longitud configurable.
- Permisos de venta por rol.

## Pruebas funcionales pendientes contra Supabase real

### Catálogo y presentaciones

- Crear/editar categorías y evitar duplicados.
- Crear productos sin código y conservar ceros iniciales.
- Rechazar códigos duplicados.
- Crear varias presentaciones y códigos.
- Rechazar factores cero/negativos y fracciones inválidas.
- Archivar productos elegibles y bloquear archivado con stock positivo.
- Restringir cambio de unidad/factor con historial.

### Inventario y concurrencia

- Inventario inicial.
- Entradas rápidas por unidad/presentación.
- Ajustes, consumos, daños, vencimientos, extravíos.
- Conteos físicos y conflicto por stock cambiado.
- Dos retiros simultáneos válidos.
- Dos retiros simultáneos donde solo uno pueda completarse.
- Idempotencia por reintento y rechazo de clave con parámetros distintos.
- Rollback completo ante un cambio de precio inválido.

### Seguridad

- `store_cashier` no puede ejecutar RPC de modificación.
- `store_cashier` no puede leer `product_valuations`, `inventory_movement_costs` ni `product_cost_changes`.
- Usuario sin membresía no puede leer ni modificar el catálogo.
- Membresía inactiva bloquea nuevas operaciones.
- No se pueden relacionar productos, unidades o presentaciones de workspaces distintos.
- Movimientos no pueden actualizarse ni borrarse por API.

### Caja y punto de venta

- Crear cuentas y registrar saldo inicial auditado.
- Impedir dos sesiones abiertas en la misma cuenta.
- Apertura contada, entradas incluidas/no incluidas, apartados hacia fondos, venta, movimiento manual, transferencia y cierre.
- Un operador no puede vender, cobrar fiado ni devolver desde una caja controlada por otro usuario.
- Una caja liberada se muestra sin asignar, puede tomarse desde Control y no permite abrir un segundo turno.
- Liberar, recuperar y transferir un turno con auditoría y motivo.
- Venta pagada, venta a crédito y venta mixta.
- Cambio correcto y pago no monetario sin aumentar la caja física.
- Descuento de stock por cada presentación.
- Dos ventas simultáneas sin stock negativo.
- Reintento con la misma clave de idempotencia sin duplicar venta.
- Cobro parcial/total de fiado.
- Devolución parcial/total, restauración de stock y ajuste de deuda/efectivo.
- Reembolso bloqueado cuando no hay sesión abierta.
- Precio excepcional permitido a administración y rechazado a cajero.
- Tarjetas POS únicas por producto/presentación.
- Código desconocido conservado y registrado como solicitud.

### Interfaz e integración

- Login real, persistencia y rutas de la Fase 1.
- Registrar un producto normal sin configurar unidades, factores ni presentación básica manualmente.
- Registrar un producto sin existencias y comprobar que aparece como agotado.
- Configurar todas las presentaciones de un grano desde una sola ficha.
- Personalizar la tarjeta rápida durante el registro del producto.
- Abrir una tarjeta agrupada de grano y agregar una presentación al ticket.
- Realizar una venta rápida con Cobrar → Confirmar venta.
- Finalizar una venta y permanecer en Nueva venta para atender al siguiente cliente.
- Organizar productos frecuentes sin mover los accesos fijos de granos.
- Búsqueda por texto con tildes.
- Venta continua, permanencia en Nueva venta y reimpresión del último ticket.
- Carrito conservado ante errores, navegación y recarga.
- Escáner físico real desde panel, POS, inventario y formularios contextuales.
- Menú lateral expandido, contraído, grupos, persistencia y responsive.
- Panel comercial, POS, catálogo, formulario, caja, agenda y modos de operación en resoluciones de escritorio, tablet y teléfono.
- Organización interna de tarjetas y configuración desde el formulario del producto.
- Impresora física y retorno del enfoque.
- Micrófono, permiso rechazado, cancelación y navegadores incompatibles.
- Paginación, filtros y responsive.
- Dos dispositivos trabajando simultáneamente.

`supabase/tests/rls_phase1.sql` debe ampliarse con consultas equivalentes para las tablas de las Fases 2 y 3.

## Limitaciones

- Las migraciones de inventario y punto de venta fueron aplicadas; `20261207000000_fix_inventory_cost_status_casts.sql` está reportada como aplicada y debe confirmarse en entornos nuevos. `20261213000000_cash_register_control.sql` está revisada localmente pero pendiente de ejecución real.
- Las funciones RPC deben probarse contra Supabase antes de cargar datos reales.
- No se generaron datos comerciales reales ni ficticios masivos.
- Las pruebas físicas de escáner e impresora quedan pendientes por falta de hardware.
- La separación real entre sacos completos y grano abierto requiere una migración/modelo transaccional posterior; no puede validarse con el inventario actual.
- Las recargas telefónicas son solo una referencia visual hasta existir saldo, proveedores, costes y confirmación real.
