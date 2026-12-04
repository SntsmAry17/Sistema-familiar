# Arquitectura

## Vista general

La aplicación es una SPA React desplegable en Cloudflare Pages. Supabase proporciona autenticación, PostgreSQL y API PostgREST. No hay servidor Express ni servicios adicionales en esta fase.

```text
Navegador / tablet / teléfono
        │
        ▼
React + TypeScript + Vite
        │
        ├── Supabase Auth
        └── API PostgREST de Supabase
                    │
                    ▼
            PostgreSQL + RLS
```

## Principios

- Un solo inicio de sesión para todos los espacios.
- Autorización por espacio de trabajo mediante membresías.
- La base de datos es la frontera real de seguridad; la interfaz solo guía la navegación.
- El frontend nunca usa `service_role`.
- Datos de negocio en PostgreSQL centralizado; no se guardan datos comerciales en almacenamiento local.
- Los módulos futuros se añadirán dentro de `src/features` sin cambiar la arquitectura base.

## Estructura

```text
src/
  app/                  # reservado para configuración de aplicación futura
  components/           # componentes reutilizables de UI
  layouts/              # layout principal autenticado
  features/
    auth/               # proveedor de sesión, páginas y servicios de autenticación
    dashboard/          # panel principal y perfil
    workspaces/         # layout y protección de espacios
    store/              # navegación, catálogo, inventario, caja y punto de venta
    family/             # navegación inicial del espacio familiar
    personal/           # navegación inicial del espacio personal
    users/              # gestión futura de usuarios
  hooks/                # hooks compartidos futuros
  lib/                  # configuración, acceso y cliente Supabase
  services/             # acceso a datos
  types/                # contratos TypeScript
  styles/               # CSS global y variables
public/                 # robots.txt y encabezados de Cloudflare Pages
supabase/
  migrations/           # esquema versionado
  tests/                # consultas de verificación RLS
docs/                   # documentación operativa
```

## Autenticación y sesión

`AuthProvider` escucha `onAuthStateChange` de Supabase Auth, recupera la sesión con `getSession()` y carga el contexto de acceso desde PostgreSQL.

La opción **Mantener sesión iniciada en este dispositivo** se implementa con un adaptador de almacenamiento:

- Opción activada: tokens en `localStorage`; la sesión sobrevive a recargas y reapertura del navegador mientras siga válida.
- Opción desactivada: tokens en `sessionStorage`; la sesión sobrevive a recargas del mismo tab, pero se pierde al cerrar el tab según el comportamiento estándar del navegador.

La elección se registra en una clave no sensible. Al iniciar o cerrar sesión se eliminan tokens de Supabase de ambos almacenamientos para evitar resurrección de sesiones antiguas.

## Autorización

El contexto de acceso carga:

- `profiles` del usuario autenticado.
- `household_memberships` propias.
- `workspace_memberships` propias.
- `workspaces` accesibles según esas membresías.

La base de datos aplica RLS mediante funciones `security definer` de solo lectura para evitar políticas recursivas. Los espacios personales exigen membresía activa, perfil activo, workspace activo y que `owner_user_id` coincida con el usuario.

## Decisiones técnicas

- **React 18 + TypeScript estricto:** equilibrio entre estabilidad, soporte y claridad.
- **Vite 6.4.6:** build rápido, compatible con Vitest 5 y despliegue estático.
- **React Router 7.18.7:** versión corregida contra avisos de seguridad, manteniendo modo declarativo.
- **Supabase JS 2.119.2:** versión estable posterior al parche de `auth-js`.
- **Sin librería de componentes:** reduce dependencias y tamaño; se usan componentes propios y variables CSS.
- **Sin backend propio:** suficiente para la Fase 1; las operaciones transaccionales futuras se implementarán como funciones PostgreSQL controladas.

## Módulo de catálogo e inventario

La Fase 2 añade `src/features/store` con panel, catálogo, registro/edición, detalle, acciones rápidas, entrada de existencias, categorías/unidades e historial.

El inventario se guarda siempre en la unidad base del producto. Las presentaciones (`product_presentations`) solo definen equivalencias, precio propio, disponibilidad y códigos; no crean stock separado. Los movimientos (`inventory_movements`) conservan la presentación, la cantidad introducida, el factor utilizado, la cantidad equivalente y el stock antes/después.

Las operaciones críticas usan RPC `security definer`:

- `save_product(jsonb)` crea/actualiza producto, presentaciones, códigos, valoración inicial y movimiento inicial en una transacción.
- `record_inventory_movement(jsonb)` bloquea la fila de inventario, valida conversiones, impide stock negativo, registra el movimiento, actualiza coste promedio y puede aplicar cambios de precio confirmados.
- `get_inventory_summary(uuid)` calcula indicadores sin exponer costes a roles no autorizados.

`inventory_operations` guarda claves de idempotencia y el hash de la solicitud. Una clave repetida devuelve la respuesta original; una clave repetida con parámetros diferentes se rechaza.

Los costes se separan en `product_valuations`, `inventory_movement_costs` y `product_cost_changes`. Estas tablas solo pueden leerse por roles con autorización de costes (`store_admin`, `store_manager`). Los cajeros consultan productos, precios, stock y movimientos sin ver costes.

## Módulo de caja y punto de venta

La Fase 3 añade `StoreShell` con menú lateral persistente, `StoreScannerProvider` para captura contextual/global del escáner, páginas de caja, clientes, fiado, devoluciones, agenda y punto de venta.

El POS mantiene el carrito en memoria y `localStorage` por workspace, pero ninguna venta se confirma desde el navegador. `complete_sale(jsonb)` valida sesión, productos, presentaciones, stock, pagos y cliente dentro de una transacción PostgreSQL, descuenta inventario, registra pagos y crea deuda cuando corresponda.

La configuración visual usa `product_pos_tiles` y campos `pos_*` del producto. El escáner usa secuencias de teclado con prefijo/sufijo e intervalo configurables; los formularios protegidos y los campos con captura explícita conservan prioridad local.

Las sesiones de caja separan el efectivo por cuenta. Apertura y cierre crean ajustes auditables, mientras ventas, devoluciones, cobros de deuda, entradas, salidas y transferencias se registran en `cash_movements`.

## Operaciones futuras entre espacios

Las transferencias entre tienda, familia y personal deberán implementarse como funciones PostgreSQL `security definer` explícitas o transacciones de base de datos con:

- Validación del actor y del workspace origen.
- Registro único de operación con clave de idempotencia.
- Inserción relacionada en origen y destinos.
- Auditoría de autorización y resultado.
- Política de reintentos segura para evitar duplicados.
- Acceso al destino mediado por la función, sin conceder lectura completa al actor.

## Escalabilidad y concurrencia

Las ventas y operaciones de caja ya usan:

- Identificación de operador en cada operación.
- Transacciones PostgreSQL atómicas.
- Claves únicas de idempotencia por operación.
- Índices y restricciones de stock/caja.
- Bloqueo de producto, inventario, sesión y cuenta cuando corresponde.

Queda pendiente una actualización en tiempo real mediante suscripciones Realtime; por ahora las pantallas recargan datos después de cada operación.
