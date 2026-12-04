# Autenticación y seguridad

## Flujo implementado

La plataforma usa Supabase Auth con un único inicio de sesión para todos los espacios.

- `src/features/auth/LoginPage.tsx` — correo, contraseña, mostrar/ocultar, mantener sesión.
- `src/features/auth/ForgotPasswordPage.tsx` — solicitud de enlace de recuperación.
- `src/features/auth/ResetPasswordPage.tsx` — nueva contraseña mediante el flujo autorizado.
- `src/features/auth/RequireAuth.tsx` — protección de rutas y validación del perfil.

No existe registro público. Las cuentas deben crearse por un administrador del proyecto Supabase.

## Persistencia de sesión

La opción **Mantener sesión iniciada en este dispositivo** usa mecanismos oficiales de Supabase Auth con un adaptador de almacenamiento propio.

| Opción | Almacenamiento | Comportamiento |
|---|---|---|
| Activada | `localStorage` | Recupera sesión tras recargar, apagar pantalla, cambiar de app o reabrir navegador mientras la sesión siga válida |
| Desactivada | `sessionStorage` | Recupera sesión solo en el mismo tab durante recargas; se elimina al cerrar el tab según el navegador |

No se almacenan contraseñas. Al iniciar o cerrar sesión se limpian tokens Supabase de ambos almacenamientos para impedir que una sesión antigua reaparezca.

La persistencia no evita expiración ni revocación. Si el refresh token expira, es revocado o el perfil se deshabilita, el acceso se bloquea.

## Sesiones expiradas o revocadas

- Supabase renueva sesiones automáticamente mientras el token sea válido.
- `onAuthStateChange` actualiza el estado cuando se revoca o cierra sesión.
- Las consultas protegidas fallan por RLS si el perfil o la membresía quedan inactivos.
- La interfaz muestra un error y permite reintentar o cerrar sesión.

## Roles

### Administración general

`household_memberships.role = admin` permite administrar el grupo familiar y futuras membresías. No otorga acceso a workspaces ni a espacios personales ajenos.

### Tienda

- `store_admin`: gestiona catálogo, presentaciones, precios, costes, existencias, ajustes, consumos, pérdidas, conteos e historial completo.
- `store_manager`: actualmente dispone de los mismos permisos operativos de catálogo e inventario, incluidos costes. En una fase posterior puede subdividirse si se requiere un permiso financiero separado.
- `store_cashier`: consulta productos activos, presentaciones, precios, códigos y existencias necesarias; no puede ejecutar movimientos ni leer tablas de costes.

### Familia

- `family_admin`
- `family_collaborator`
- `family_viewer`

### Personal

- `personal_owner`

El espacio personal exige que `workspaces.owner_user_id` coincida con el usuario. Una membresía personal para otro usuario se rechaza por trigger y además por RLS.

## Seguridad en base de datos

- RLS habilitado en todas las tablas privadas.
- Políticas no recursivas mediante funciones `security definer` de solo lectura.
- `authenticated` tiene permisos limitados: lectura y actualización solo de `profiles.display_name`.
- En catálogo, solo hay escritura directa para categorías y unidades restringidas por RLS.
- Productos, presentaciones, códigos, stock, costes y movimientos se escriben mediante RPC transaccionales.
- No hay inserciones ni eliminaciones directas desde la API para tablas administrativas.
- Los estados inactivos bloquean acceso en PostgreSQL.

## Procedimiento inicial seguro

1. Crear el proyecto Supabase.
2. Aplicar la migración `20261203000000_foundation.sql`.
3. Deshabilitar el registro público.
4. Crear el usuario inicial en Supabase Auth.
5. Editar el correo en `supabase/bootstrap.sql`.
6. Ejecutar el script una sola vez desde el SQL Editor.
7. Iniciar sesión con ese usuario y verificar sus tres espacios.

Este procedimiento no usa `service_role` en el navegador ni requiere habilitar registro público.

## Configuración necesaria de Supabase

### Deshabilitar registros públicos

En Supabase Dashboard:

`Authentication → Sign In / Providers` o `Authentication → Settings`, según la versión del panel:

- Desactivar registro de nuevos usuarios.
- Mantener habilitado el proveedor Email.
- Crear usuarios desde `Authentication → Users → Add user` o mediante invitaciones administrativas.

### URL y redirecciones

Configurar en `Authentication → URL Configuration`:

- `Site URL`: URL oficial de la aplicación.
- Redirect URLs locales:
  - `http://localhost:5173/restablecer`
  - `http://localhost:5173/login`
- Redirect URLs de producción:
  - `https://tu-dominio/restablecer`
  - `https://tu-dominio/login`

### Correo

Supabase puede enviar correos básicos en el plan gratuito, con límites. Para producción conviene configurar SMTP propio y personalizar plantillas en `Authentication → Email Templates`. No se simula envío de correos en la aplicación.

## Nivel administrativo de infraestructura

El propietario del proyecto Supabase y cualquier cuenta con acceso al dashboard, service role o SQL Editor representan un nivel administrativo superior al de los usuarios de la aplicación. Debe:

- Usar cuentas personales con MFA.
- No compartir service role.
- No incluir secretos en el repositorio.
- Revisar periódicamente usuarios Auth y membresías.

## Medidas futuras documentadas

- Bloqueo manual de la app.
- Verificación adicional para acceder a espacios sensibles desde dispositivos compartidos.
- Revocación por dispositivo perdido.
- Inventario de sesiones/dispositivos de confianza.
- MFA.
- Reautenticación para operaciones administrativas sensibles.
- Registro de auditoría para operaciones financieras y membresías.

Estas medidas deben diseñarse para no bloquear ventas cotidianas en la tienda.

## Encabezados y privacidad

`public/_headers` configura encabezados básicos para Cloudflare Pages:

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy`
- `Permissions-Policy`

`public/robots.txt` y la meta `noindex` reducen indexación. Esto no sustituye autenticación ni RLS.
