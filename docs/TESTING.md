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
| `npm run test:run` | 13 pruebas aprobadas en 4 archivos |
| `npm run build` | Correcto con Vite 6.4.6 |
| `npm audit` | 0 vulnerabilidades reportadas |
| Pruebas RLS reales | Pendientes por falta de proyecto Supabase configurado |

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

## Cobertura de requisitos

| Requisito | Estado | Método |
|---|---|---|
| 1. Login válido | Pendiente de Supabase real | Integración manual/E2E |
| 2. Credenciales incorrectas | Parcial | Mensaje unitario + integración pendiente |
| 3. Cierre de sesión | Parcial | Implementado + integración pendiente |
| 4. Protección de rutas | Implementado | Prueba unitaria y UI |
| 5. Recuperar sesión tras actualizar | Implementado | Prueba de almacenamiento + verificación manual pendiente |
| 6. Mantener sesión iniciada | Implementado | Prueba de almacenamiento |
| 7. Sesión expirada/revocada | Parcial | Manejo implementado + integración pendiente |
| 8. Acceso a tienda | Implementado en lógica/RLS | Prueba unitaria + RLS pendiente |
| 9. Acceso a familia | Implementado en lógica/RLS | RLS pendiente |
| 10. Acceso a personal | Implementado en lógica/RLS | Prueba unitaria + RLS pendiente |
| 11. Bloquear personal ajeno | Implementado en lógica/RLS | Prueba unitaria + RLS pendiente |
| 12. Bloquear otro grupo familiar | Implementado por RLS | RLS pendiente |
| 13. Evitar escalamiento de privilegios | Implementado por privilegios/trigger | Prueba SQL pendiente |
| 14. Membresía desactivada | Implementado en lógica/RLS | Prueba unitaria + RLS pendiente |
| 15. Dos sesiones simultáneas | Arquitectura soportada | Integración manual pendiente |
| 16. Cambiar espacio sin cerrar sesión | Implementado | Verificación manual pendiente |
| 17. Responsive básico | Implementado | Revisión visual pendiente |
| 18. Compilación y tipos | Correcto | `npm run typecheck`, `npm run build` |

## Pruebas RLS pendientes

Se requieren una base de datos Supabase de prueba y usuarios ficticios. Procedimiento propuesto:

1. Crear dos usuarios Auth de prueba.
2. Ejecutar `bootstrap.sql` para usuario A.
3. Crear una membresía familiar o workspace controlada para usuario B.
4. Ejecutar consultas con la clave `anon` y el JWT de cada usuario:
   - `profiles`
   - `households`
   - `household_memberships`
   - `workspaces`
   - `workspace_memberships`
5. Verificar que B no vea el espacio personal de A ni pueda escribir membresías.
6. Desactivar una membresía y repetir consultas.
7. Intentar inserciones/actualizaciones directas y confirmar rechazo.

`supabase/tests/rls_phase1.sql` incluye consultas administrativas para verificar RLS y privilegios.

## Limitaciones

- No hay proyecto Supabase real configurado en esta sesión.
- No se ejecutaron pruebas E2E con navegador ni conexión Auth real.
- No hay base de datos local Supabase/Docker configurada.
- Las pruebas de regresión visual responsive son manuales y siguen pendientes.
