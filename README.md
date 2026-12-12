# Gestión Integral

Plataforma web privada para administrar una tienda familiar, las finanzas compartidas del hogar y las finanzas personales de sus integrantes.

La Fase 1 estableció la plataforma base. La **Fase 2** añadió catálogo e inventario. La **Fase 3** añade caja y punto de venta: cuentas de efectivo, sesiones, tarjetas rápidas, carrito, cobros, cambio, fiado, devoluciones, tickets y escáner global/contextual. Aún no implementa compras, proveedores, contabilidad, estadísticas ni finanzas familiares/personales.

## Estado actual

### Implementado

- Aplicación React + TypeScript + Vite.
- Inicio de sesión con correo y contraseña mediante Supabase Auth.
- Recuperación y restablecimiento de contraseña.
- Persistencia opcional de sesión: **Mantener sesión iniciada en este dispositivo**.
- Cierre de sesión y limpieza de tokens del navegador.
- Protección de rutas privadas.
- Perfiles de usuario vinculados a `auth.users`.
- Grupo familiar, espacios de trabajo y membresías.
- Roles por espacio de trabajo.
- Panel principal con tres tarjetas del mismo tamaño: Tienda, Familia y Personal.
- Navegación inicial e identidad visual diferenciada por espacio.
- Espacio personal restringido a su propietario.
- Políticas RLS y permisos de tabla en PostgreSQL.
- Catálogo con categorías, unidades, presentaciones, precios y códigos.
- Inventario por unidad base con entradas, salidas, consumos, pérdidas y conteos.
- Coste promedio ponderado e historial de precios/costes.
- Operaciones transaccionales e idempotentes mediante funciones RPC.
- Búsqueda por texto normalizado, código de barras y voz cuando el navegador lo permite.
- Caja y fondos separados con apertura, cierre, transferencias y auditoría.
- Punto de venta con tarjetas configurables, carrito, cobro en efectivo, sugerencias de billetes, cambio y ticket.
- Descuento automático de inventario por presentación al vender.
- Clientes, ventas a crédito, cobro de fiado y devoluciones.
- Captura global/contextual del escáner dentro del espacio comercial.
- Menú lateral colapsable, persistente y filtrado por permisos.
- Interfaz responsive en español.
- Pruebas unitarias y de rutas.

### Pendiente de configuración externa

Para ejecutar la aplicación con datos reales debes crear un proyecto Supabase, configurar las variables de entorno, aplicar las tres migraciones, deshabilitar el registro público, crear usuarios y ejecutar el procedimiento de inicialización. Consulta `docs/SETUP_AND_DEPLOYMENT.md`.

## Requisitos

- Node.js 20 o superior.
- npm 10 o superior.
- Proyecto Supabase con PostgreSQL y Auth.
- Supabase CLI solo si deseas aplicar migraciones desde línea de comandos; no es obligatorio para desarrollo.

## Instalación

```bash
npm install
```

Copia `.env.example` como `.env.local` y completa las variables:

```env
VITE_SUPABASE_URL=https://tu-proyecto.supabase.co
VITE_SUPABASE_ANON_KEY=tu-clave-anonima-publica
VITE_APP_NAME=Gestión Integral
```

Nunca uses `service_role` en el frontend.

## Ejecución

```bash
npm run dev
```

La aplicación queda disponible en `http://localhost:5173`.

## Scripts

```bash
npm run dev        # servidor de desarrollo
npm run build      # typecheck + build de producción
npm run preview    # vista previa local del build
npm run test       # Vitest en modo observador
npm run test:run   # pruebas una sola vez
npm run typecheck  # revisión estricta de TypeScript
```

## Documentación

- `docs/PROJECT_VISION.md` — visión completa y módulos futuros.
- `docs/ROADMAP.md` — plan por fases.
- `docs/ARCHITECTURE.md` — arquitectura y decisiones técnicas.
- `docs/DATABASE.md` — modelo de datos, migraciones y RLS.
- `docs/INVENTORY.md` — arquitectura técnica del catálogo e inventario.
- `docs/INVENTORY_USER_GUIDE.md` — guía de uso del catálogo e inventario.
- `docs/COMMERCIAL_POS.md` — caja, punto de venta, escáner y operación diaria.
- `docs/AUTH_AND_SECURITY.md` — autenticación, sesiones, roles y administración inicial.
- `docs/FUTURE_COMMERCIAL_REQUIREMENTS.md` — compras, proveedores, contabilidad y recargas futuras.
- `docs/SETUP_AND_DEPLOYMENT.md` — instalación, Supabase y despliegue en Cloudflare Pages.
- `docs/TESTING.md` — pruebas ejecutadas y pendientes.
- `docs/BACKUP_STRATEGY.md` — respaldo y estrategia futura de archivado.
- `docs/HANDOFF.md` — estado actual y continuidad para la siguiente sesión.

## Seguridad

- La aplicación es privada, no tiene registro público.
- Toda tabla privada tiene RLS habilitada.
- El frontend usa únicamente la clave pública `anon`.
- Las políticas se evalúan en PostgreSQL, no solo en la interfaz.
- La URL no debe considerarse secreta; la protección real depende de autenticación, membresías y RLS.
