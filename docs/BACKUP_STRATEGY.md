# Estrategia de respaldo y archivado

## Objetivos

- Proteger información financiera privada.
- Poder restaurar sin depender de un solo dispositivo.
- Conservar historial suficiente para comparaciones anuales.
- No eliminar información automáticamente al terminar un año.

## Estado actual

La Fase 1 no implementa respaldos automatizados ni archivado. El plan gratuito de Supabase no incluye backups gestionados completos en todos los casos; la responsabilidad inicial recae sobre exportaciones periódicas y restauración verificada.

## Procedimiento preliminar

### Respaldo manual

1. Desde Supabase, exportar el esquema/migraciones desde el repositorio.
2. Ejecutar una exportación lógica de tablas cuando exista información real:
   - `pg_dump --data-only` para datos.
   - `pg_dump --schema-only` para esquema.
3. Guardar copias cifradas o protegidas con acceso restringido en al menos dos ubicaciones.
4. Registrar fecha, versión del esquema y responsable del respaldo.

### Restauración verificada

1. Crear un proyecto Supabase o base de datos de prueba.
2. Aplicar migraciones.
3. Restaurar datos.
4. Verificar conteos, relaciones y RLS.
5. Probar autenticación con un usuario ficticio.
6. Documentar resultados y problemas.

No se debe restaurar sobre producción sin una copia previa y autorización.

## Estrategia futura

Cuando existan datos comerciales:

- Respaldos diarios en períodos de uso intensivo.
- Exportaciones periódicas CSV para reportes externos.
- Exportación SQL completa mensual.
- Prueba de restauración al menos una vez por mes.
- Monitoreo del tamaño de base de datos y almacenamiento.
- Registro de cambios de esquema antes de aplicar migraciones.

## Archivado histórico futuro

Antes de trasladar registros antiguos fuera de la base activa:

- Verificar respaldo completo.
- Validar dependencias entre ventas, inventario, cajas, pagos y saldos.
- Confirmar obligaciones legales de conservación.
- Generar resúmenes por día, mes, categoría y período.
- Exportar datos detallados a medio externo.
- Mantener referencias de período y totales para comparaciones.
- Documentar proceso de restauración puntual.

La eliminación será una operación autorizada, revisada y reversible durante un período de gracia; nunca automática solo por fin de año.

## Información sensible

Las copias de seguridad contienen datos financieros privados. Deben:

- Cifrarse o almacenarse en medios controlados.
- Tener acceso limitado.
- No subirse a repositorios.
- Conservarse con inventario de fechas y ubicación.
- Destruirse de forma segura cuando ya no sean necesarias, tras verificación de copias posteriores.
