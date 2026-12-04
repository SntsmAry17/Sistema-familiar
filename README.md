# Gestión Integral

Plataforma web privada para administrar una tienda familiar, las finanzas compartidas del hogar y las finanzas personales de sus integrantes.

Esta versión corresponde a la **Fase 1: fundamentos de la plataforma**. Incluye autenticación, perfiles, espacios de trabajo, membresías, roles, navegación inicial y seguridad de base de datos. No implementa todavía catálogo, inventario, punto de venta ni operaciones financieras.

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
- Interfaz responsive en español.
- Pruebas unitarias y de rutas.

### Pendiente de configuración externa

Para ejecutar la aplicación con datos reales debes crear un proyecto Supabase, configurar las variables de entorno, aplicar la migración, deshabilitar el registro público, crear usuarios y ejecutar el procedimiento de inicialización. Consulta `docs/SETUP_AND_DEPLOYMENT.md`.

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
- `docs/AUTH_AND_SECURITY.md` — autenticación, sesiones, roles y administración inicial.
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
