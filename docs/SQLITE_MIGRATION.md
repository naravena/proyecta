# F1 — Biblioteca musical SQLite y recuperación local

## Archivos e invariantes

La identidad Tauri y el directorio de datos de cada producto permanecen intactos. Desktop mantiene `library.json` y `media/`; añade `songbook.sqlite3` en el mismo directorio privado. Ensayo conserva su `songbook.sqlite3` y sus formatos originales. No se conectan automáticamente las bases físicas de ambos productos ni se ejecutan operaciones Turso.

- `songbook.sqlite3`: `RehearsalLibrary` (canciones y repertorios) mediante el `songbook-store` existente, con transacciones/WAL y cola local existente. El formato de canciones, UUID, metadatos y entradas repetidas no cambia.
- `library.json`: el mismo formato `AppSnapshot`; tras guardar, `songs` queda vacío y el adaptador reconstruye ese campo desde SQLite para la interfaz. Servicio, preview, directo, pantalla negra, temas, Biblia, historial y notas siguen separados de la biblioteca musical. Los cambios de biblioteca no sustituyen las copias del servicio.
- `library.json.pre-sqlite.bak`: copia byte a byte anterior a la migración, creada exclusivamente si no existe; nunca se sobrescribe. Contiene también datos privados de producción y debe permanecer local.
- `library.json.<UUID>.pending`: estado de producción preparado y sincronizado a disco antes del reemplazo atómico. Si falla la escritura/confirmación se conserva para recuperación explícita, no se aplica automáticamente al directo.

## Migración y reintento

1. Validar el JSON antes de sustituirlo; errores de lectura, JSON o SQLite detienen la apertura, sin reemplazarlo por una biblioteca vacía.
2. Abrir el store existente y una transacción inmediata. El marcador opcional `desktop_json_import` pertenece únicamente a la importación local Desktop; no cambia ninguna migración cloud ni el esquema `user_version=2` de Ensayo.
3. Si ya hay marcador, no reimportar el JSON (que puede contener solo producción). Una instalación nueva también se marca, para no interpretar su primer archivo de producción como una importación posterior.
4. Verificar identidad/referencias y reutilizar las reglas de repertorio del dominio; no regenerar UUID. Rechazar duplicados y conflictos con una biblioteca SQLite distinta. No sobrescribir una copia de seguridad diferente.
5. Escribir/sincronizar el backup antes de importar. Canciones, repertorios, cola aplicable y marcador se confirman juntos. Si falla SQL, todo se revierte y se puede reintentar con el mismo backup. El JSON original no se modifica durante la importación.

Después, música y producción tienen confirmaciones independientes. Un cambio de diapositiva no reescribe canciones si no cambiaron en esa sesión, ni importa cambios externos al directo. Una edición musical comprueba dentro de la transacción que su base sigue vigente; si otra conexión la cambió, se rechaza sin sobrescribirla. Si se confirma música pero falla el rename de producción, el error identifica el pendiente: SQLite sigue siendo autoritativo para música y el último archivo de producción confirmado sigue intacto. Reintentar es seguro. No se promete una transacción distribuida entre SQLite y el filesystem.

## Recuperación y rollback

Siempre cerrar la aplicación antes de restaurar archivos. Copiar primero el directorio completo a otra ubicación privada, incluyendo SQLite y sus archivos `-wal`/`-shm` si existen, JSON, backup, pendientes y medios. No borrar la copia dañada ni reemplazar backups sin comprobarlos.

- **Fallo de migración/SQL:** resolver la causa (espacio, permisos, etc.) y reabrir. El marcador no queda confirmado a medias. Si un backup quedó incompleto por un fallo de escritura, conservarlo aparte, verificar el original y preparar una nueva copia; no ignorar el desacuerdo automáticamente.
- **JSON de producción corrupto:** conservarlo; seleccionar una copia/pending íntegro cuyo servicio se quiera recuperar explícitamente. Restaurar ese JSON con la aplicación cerrada. La biblioteca musical se carga desde SQLite sin reimportar canciones antiguas. Los pendientes pueden contener una operación no confirmada: comprobar su contenido antes de restaurar.
- **SQLite corrupta:** no se recrea vacía ni se altera silenciosamente. Preferir una copia SQLite consistente posterior a la migración. Conservar la dañada y sus archivos auxiliares para recuperación. El backup pre-SQLite permite reconstruir la biblioteca inicial en un directorio de recuperación separado; esto se probó, pero **no incluye ediciones posteriores**. No usarlo como sustituto silencioso de datos nuevos.
- **Rollback al Desktop anterior:** conservar íntegra la nueva base y restaurar el JSON pre-SQLite antes de abrir la versión anterior. Es un rollback al punto de migración, no una conversión automática de las ediciones posteriores. No abrir el JSON de producción con `songs: []` esperando que una versión antigua conozca SQLite.

Pruebas: backup/identidades/repertorios/reapertura, instalaciones nuevas, IDs repetidos, error SQL inducido con rollback+reintento, JSON/SQLite corruptos, backup/base en conflicto, reconstrucción desde backup, persistencia de música sin alterar ningún campo de producción y fallo de rename con pendiente recuperable.

## Dominio y WASM

Se recuperó `rehearsal.rs` de `77ca5dd212d72dc4c33cf0adb72dea6ec0e10348`, conservando el core actual de Desktop. La validación de canciones se reutiliza sin construir un agregado de proyección dentro de la biblioteca musical. Cargo Metadata verifica un solo core local, sin dependencias transitivas Tauri, SQLite o Turso. Las interfaces serializadas permanecen compatibles.

Windows y el target Android ya instalado pasan. La prueba `cargo check -p lumenstage-core --target wasm32-unknown-unknown --locked` falla con E0463: ese target no está instalado. No se instalaron herramientas/componentes nuevos ni se duplicó lógica musical en JavaScript. **WASM no queda validado**: falta comprobar el target, bindings de entropía UUID/entorno browser y ejecución real de transposición/ChordPro. Evaluación documentada como bloqueo técnico de validación web, no de los consumidores nativos; no se ejecuta F2 ni se anticipa la PWA.
