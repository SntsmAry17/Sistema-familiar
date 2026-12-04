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
| `npm run test:run` | 19 pruebas aprobadas en 5 archivos |
| `npm run build` | Correcto con Vite 6.4.6 |
| `npm audit` | 0 vulnerabilidades reportadas |
| Pruebas RLS/integridad reales | Pendientes por falta de proyecto Supabase configurado |
| Escáner físico USB/Bluetooth | Pendiente de dispositivo real |
| Reconocimiento de voz real | Pendiente de navegador y micrófono reales |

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

### Interfaz e integración

- Login real, persistencia y rutas de la Fase 1.
- Búsqueda por texto con tildes.
- Escáner físico real.
- Micrófono, permiso rechazado, cancelación y navegadores incompatibles.
- Paginación, filtros y responsive.
- Dos dispositivos trabajando simultáneamente.

`supabase/tests/rls_phase1.sql` debe ampliarse con consultas equivalentes para las tablas de la Fase 2.

## Limitaciones

- La migración de inventario fue revisada estáticamente, pero todavía no se aplicó a PostgreSQL real.
- Las funciones RPC deben probarse contra Supabase antes de cargar datos reales.
- No se generaron datos comerciales reales ni ficticios masivos.
