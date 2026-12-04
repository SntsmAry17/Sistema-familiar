# Handoff — Estado del proyecto

## Estado actual

- Rama de trabajo: `feature/phase-01-foundation`.
- Fase actual: Fase 1, fundamentos de la plataforma.
- Estado: implementación local completada y verificada mediante typecheck, pruebas unitarias y build.
- Pendiente: configurar Supabase real, aplicar migración, crear usuarios ficticios y probar RLS contra la base de datos.

## Funcionalidades completadas

- Proyecto React + TypeScript estricto + Vite.
- Supabase Auth integrado.
- Login, logout, recuperación y restablecimiento de contraseña.
- Opción de mantener sesión iniciada con almacenamiento diferenciado.
- Contexto de autenticación y carga de contexto de acceso.
- Protección de rutas.
- Panel principal con tres tarjetas uniformes.
- Rutas independientes:
  - `/app/tienda`
  - `/app/familia`
  - `/app/personal`
- Perfil de usuario con roles y membresías.
- Modelo inicial: profiles, households, household_memberships, workspaces, workspace_memberships.
- RLS, privilegios de tabla, triggers y funciones de autorización.
- `robots.txt`, meta `noindex` y encabezados básicos para Cloudflare Pages.
- Pruebas unitarias de sesión, autorización, errores y rutas.
- Documentación completa en `docs/`.

## Archivos importantes

- `src/App.tsx` — rutas principales.
- `src/features/auth/AuthContext.tsx` — sesión y contexto de acceso.
- `src/features/auth/LoginPage.tsx` — inicio de sesión.
- `src/features/auth/RequireAuth.tsx` — protección de rutas.
- `src/lib/supabase.ts` — cliente y almacenamiento de sesión.
- `src/services/accessService.ts` — consultas de perfil y membresías.
- `src/lib/access.ts` — resolución de acceso por tipo de workspace.
- `src/features/dashboard/DashboardPage.tsx` — panel principal.
- `src/features/dashboard/ProfilePage.tsx` — perfil.
- `src/features/workspaces/WorkspaceRoute.tsx` — guardia por workspace.
- `supabase/migrations/20261203000000_foundation.sql` — esquema y RLS.
- `supabase/bootstrap.sql` — inicialización controlada.
- `supabase/tests/rls_phase1.sql` — verificación administrativa de RLS.

## Versiones principales

- React 18.3.1
- TypeScript 5.8.3
- Vite 6.4.6
- React Router 7.18.7
- Supabase JS 2.119.2
- Vitest 5.1.2

Las versiones se ajustaron después de `npm audit` para eliminar vulnerabilidades conocidas y quedaron con 0 avisos.

## Decisiones técnicas

- Una sola SPA para los tres espacios.
- Autorización por workspace, no por pertenencia al hogar.
- Espacio personal controlado por `owner_user_id` + `personal_owner`.
- No hay backend propio en esta fase.
- No se guardan datos comerciales en localStorage; solo tokens de sesión de Supabase.
- La opción de persistencia usa `localStorage` vs `sessionStorage` mediante adaptador.
- La administración directa de membresías no está abierta a usuarios normales.

## Configuración externa necesaria

1. Crear proyecto Supabase.
2. Copiar `.env.example` a `.env.local` y completar valores.
3. Aplicar la migración inicial.
4. Deshabilitar registro público.
5. Crear primer usuario Auth.
6. Editar correo en `supabase/bootstrap.sql`.
7. Ejecutar el bootstrap una sola vez.
8. Probar login y acceso a los tres espacios.

## Pruebas realizadas

- `npm run typecheck` — correcto.
- `npm run test:run` — 13 pruebas aprobadas.
- `npm run build` — correcto.
- `npm audit` — 0 vulnerabilidades.

## Pruebas pendientes

- Login real contra Supabase.
- Credenciales incorrectas reales.
- Recuperación de contraseña con correo real.
- Sesión tras recarga y reapertura del navegador.
- Revocación de sesión.
- RLS con dos usuarios ficticios.
- Acceso simultáneo desde dos navegadores/dispositivos.
- Navegación real entre espacios.
- Revisión visual en teléfono, tablet y desktop.
- Procedimiento completo de bootstrap en Supabase.

## Problemas conocidos

- No hay proyecto Supabase configurado en el entorno actual.
- No se verificaron políticas RLS con consultas reales.
- No hay capturas ni pruebas visuales automatizadas.
- No hay gestión visual de usuarios; la incorporación es administrativa.
- La aplicación muestra marcadores de módulos futuros, no funciones comerciales.

## Siguiente fase recomendada

Fase 2: catálogo de productos e inventario, pero solo después de:

1. Configurar Supabase real.
2. Ejecutar bootstrap.
3. Crear usuarios ficticios.
4. Probar RLS real.
5. Definir reglas de productos, costes, categorías, códigos e inventario.

## Cómo continuar

Leer en este orden:

1. `README.md`
2. `docs/ARCHITECTURE.md`
3. `docs/DATABASE.md`
4. `docs/AUTH_AND_SECURITY.md`
5. `docs/SETUP_AND_DEPLOYMENT.md`
6. `docs/TESTING.md`
