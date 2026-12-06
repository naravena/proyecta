# Integración con Proyecta Ensayo

La aplicación Android y su workflow de APK están en [naravena/Proyecta-Ensayo](https://github.com/naravena/Proyecta-Ensayo). Consulta allí su README para instalar, compilar y conocer las limitaciones.

## Núcleo compartido

`crates/core-engine` es la fuente de las reglas de canciones y ensayo. El repositorio móvil depende de `lumenstage-core` mediante la URL Git de Proyecta y un commit SHA completo. Publicar un cambio de escritorio no modifica automáticamente una APK ya compilada: hay que actualizar la revisión, validar y generar otra APK.

## Transferir canciones

- Archivo: Biblioteca → Importar / exportar → Exportar para Android. El móvil importa ese JSON y puede exportar canciones nuevas para importarlas en Windows.
- LAN: con ambos dispositivos en la misma red, activa LAN y pega el enlace de Escenario en Conectar de la app. No hace falta Internet.

`GET /api/songbook?role=stage&key=…` exige el token de Escenario. Devuelve canciones y notas de ensayo, sin estado del directo, imágenes ni rutas locales. Trata ese enlace como una credencial de lectura.

Las importaciones añaden canciones nuevas y omiten duplicados. Todavía no actualizan ediciones existentes ni transfieren repertorios. No son sincronización bidireccional.

## Fuente de datos central

El proveedor elegido es Turso. La integración sigue pendiente: requiere API autenticada, versiones y resolución explícita de conflictos, persistencia local y cola de cambios. El token administrativo de Turso nunca debe distribuirse en aplicaciones cliente. El historial de interpretaciones y las asignaciones del equipo aún no se comparten ni están implementados en Android.
