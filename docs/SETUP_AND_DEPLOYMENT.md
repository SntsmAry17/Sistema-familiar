# Configuración y despliegue

## Entorno local en Windows

1. Instalar Node.js 20 o superior desde https://nodejs.org.
2. Verificar:

```powershell
node --version
npm --version
```

3. Clonar o abrir el proyecto.
4. Instalar dependencias:

```powershell
npm install
```

5. Crear `.env.local` a partir de `.env.example`:

```powershell
Copy-Item .env.example .env.local
```

6. Completar:

```env
VITE_SUPABASE_URL=https://tu-proyecto.supabase.co
VITE_SUPABASE_ANON_KEY=clave-anon-publica
VITE_APP_NAME=Gestión Integral
```

7. Ejecutar:

```powershell
npm run dev
```

Abrir `http://localhost:5173`.

## Crear proyecto Supabase

1. Crear una cuenta en https://supabase.com.
2. Crear un proyecto nuevo.
3. Anotar:
   - `Project URL`
   - `anon public key`
4. No copiar `service_role` al frontend ni al repositorio.

## Aplicar migraciones

### Opción A: SQL Editor

1. Abrir `SQL Editor`.
2. Ejecutar `supabase/migrations/20261203000000_foundation.sql`.
3. Ejecutar `supabase/migrations/20261204000000_inventory.sql`.
4. Ejecutar `bootstrap.sql` después de crear el usuario administrador.
5. Confirmar que `inventory_units` tenga unidades para el workspace `store`.
6. Ejecutar `supabase/migrations/20261205000000_commercial_pos.sql` para habilitar caja y punto de venta.

### Opción B: Supabase CLI

Requisitos:

- Supabase CLI instalado.
- Cuenta autenticada con `supabase login`.
- Proyecto enlazado con `supabase link --project-ref <ref>`.
- Docker solo si se desea levantar Supabase local; no es obligatorio para aplicar migraciones a un proyecto remoto.

Comandos típicos:

```powershell
supabase link --project-ref <project-ref>
supabase db push
```

## Deshabilitar registro público

En el panel de Supabase:

- Ir a `Authentication`.
- Desactivar la opción de registro de nuevos usuarios / sign-ups públicos.
- Mantener Email habilitado.

## Crear usuarios

Desde `Authentication → Users → Add user`:

- Crear el usuario inicial con correo ficticio en desarrollo o correo autorizado en producción.
- Confirmar el correo si el panel lo permite.
- Asignar una contraseña inicial segura que el usuario cambie después.

## Inicializar grupo familiar y espacios

1. Editar `supabase/bootstrap.sql` y cambiar `correo-del-admin@ejemplo.com` por el correo real del primer administrador.
2. Ejecutar el script una sola vez en `SQL Editor`.
3. Verificar en `Table Editor`:
   - `households`
   - `household_memberships`
   - `workspaces`
   - `workspace_memberships`

El usuario inicial debe tener:

- `household_memberships.role = admin`
- `store_admin` en el workspace `store`
- `family_admin` en el workspace `family`
- `personal_owner` en el workspace `personal`

## Configurar recuperación de contraseña

En `Authentication → URL Configuration`:

- Site URL: `http://localhost:5173` en desarrollo.
- Redirect URL: `http://localhost:5173/restablecer`.
- En producción agregar `https://tu-dominio/restablecer`.

Si los correos no llegan, revisar límites del plan o configurar SMTP. La app no simula envío de correos.

## Comandos de verificación

```powershell
npm run typecheck
npm run test:run
npm run build
npm audit
npm run preview
```

Resultados de esta sesión: typecheck correcto, 35 pruebas aprobadas en 7 archivos, build correcto y `npm audit` sin vulnerabilidades.

## Despliegue en Cloudflare Pages

1. Subir el repositorio a GitHub.
2. Crear un proyecto Cloudflare Pages.
3. Configurar:
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Node version: 22 o compatible
4. Agregar variables de entorno en Cloudflare:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_APP_NAME`
5. En Supabase agregar la URL HTTPS de producción a Site URL y Redirect URLs.
6. Verificar que `public/_headers` se copie al build y se aplique en Pages.
7. Mantener `robots.txt` como privacidad auxiliar, no como mecanismo de seguridad.

## Restricciones operativas

- No desplegar públicamente sin autorización del propietario.
- No usar datos reales de la familia hasta validar RLS con usuarios ficticios.
- No activar registro público.
- No usar `service_role` en frontend.
- No guardar contraseñas en navegador ni en el código.
