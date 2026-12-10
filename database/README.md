# Inicializar la base compartida de Proyecta

## Estado F2/F3 (arquitectura 1.1)

Esquema incremental `0002_ecosystem.sql` y `0003_passkey_metadata.sql`, validado solo en bases sintéticas. Worker de seguridad en `apps/api`; ningún cliente existente está migrado aún a API. No ejecutar las instrucciones operacionales históricas siguientes en producción: antes de despliegue se exige inspección autorizada del esquema real, backup y staging. No se ha aplicado esta ampliación a Turso remoto. Ver [contratos](../contracts/README.md) y [seguridad API](../docs/API_SECURITY.md).

El perfil reutiliza users/workspace_members/people; bandas, sesiones, invitaciones, propuestas, repertorios publicados y auditoría se añaden sin cambiar migraciones previas ni UUID. La biblioteca musical sigue siendo única por iglesia, sin variantes por banda.


Base de desarrollo elegida:

```text
libsql://proyecta-dev-naravena.aws-eu-west-1.turso.io
```

La URL no es una contraseña. El token sí es secreto y solo se usa en operaciones de base de datos o en el futuro servidor. El esquema no se aplica al subir código: el estado remoto se comprueba y actualiza ejecutando el workflow manual. Crear las tablas no conecta la APK ni el escritorio: la API y la sincronización siguen pendientes.

## Aplicar desde GitHub, con el ordenador apagado

1. En [Proyecta-Ensayo → Settings → Secrets and variables → Actions](https://github.com/naravena/Proyecta-Ensayo/settings/secrets/actions), crea un **Repository secret** llamado exactamente `TURSO_AUTH_TOKEN`.
2. Pega como valor el token de lectura y escritura de **proyecta-dev**. No uses un token de administración de la cuenta u organización. No lo pongas en una variable pública ni en el repositorio.
3. Abre [Actions → Proyecta · Base de datos Turso](https://github.com/naravena/Proyecta-Ensayo/actions/workflows/turso.yml), pulsa **Run workflow**, selecciona `main` y ejecuta.
4. Primero se validará el esquema con una base libSQL local temporal. Después, **Inicializar proyecta-dev** aplicará la migración remota. Comprueba que ambos trabajos terminen en verde y que aparezca `Migraciones aplicadas: 0001_initial.sql`.

El workflow usa la URL de desarrollo fija, solo aplica en ejecuciones manuales de `main` y serializa las migraciones. Los pushes y PR ejecutan únicamente pruebas sin acceder al token. Volver a ejecutarlo con el mismo esquema no duplica tablas ni datos. Si ya hay tablas ajenas sin registro de migraciones, se detiene sin modificarlas. No borres tablas para solucionar un error: revisa el estado antes de continuar.

Turso permite crear un token para una única base con caducidad; por ejemplo, desde su CLI:

```sh
turso db tokens create proyecta-dev --expiration 90d
```

Si caduca o se revoca, actualiza el secreto de GitHub. Este proceso no solicita ni muestra el token en los registros. Referencia: [tokens de Turso](https://docs.turso.tech/cli/db/tokens/create).

## Cargar el cancionero inicial sin instalar herramientas

Una vez creadas las tablas, usa el [workflow de carga inicial puntual](imports/README.md). Carga las 87 canciones desde GitHub usando el token existente. No necesita Turso CLI, WSL ni secretos adicionales.

## Modelo inicial

| Tablas | Información |
| --- | --- |
| `workspaces`, `users`, `workspace_members` | Grupos musicales, usuarios y permisos previstos para la API. No incluyen contraseñas ni implementan autenticación por sí solos. |
| `people` | Personas del equipo; pueden existir sin una cuenta de la aplicación. |
| `songs`, `song_revisions` | Identidad y versión actual de cada canción; revisiones inmutables del documento `Song` del núcleo Rust, con diapositivas, acordes y metadatos. |
| `events` | Ensayos, cultos y otras reuniones, fecha UTC y zona horaria. |
| `setlists`, `setlist_items` | Repertorios y apariciones ordenadas de canciones, cada una con su propio tono acordado absoluto. |
| `event_assignments` | Personas y funciones/instrumentos de cada reunión. Una persona puede tener varias funciones. |
| `performances`, `performance_participants`, `performance_voids` | Lo realmente interpretado, revisión y tono, y nombres/funciones registrados entonces; anulación auditable para corregir errores. |
| `sync_operations`, `sync_changes` | Identificadores idempotentes, resultados y secuencia de cambios/bajas para la futura sincronización. |
| `schema_migrations` | Migraciones aplicadas y sus checksums SHA-256. |

La vista `performed_song_history` excluye registros sin cerrar y anulaciones. Mantiene el título de la revisión interpretada, el tono y la fecha reales y los datos de la reunión capturados al registrar la interpretación. Los músicos y sus funciones se consultan en `performance_participants` por `workspace_id` y `performance_id`.

Cada relación de grupo incluye `workspace_id` en sus claves foráneas. Esto evita enlaces accidentales entre grupos; **no sustituye la autorización de la API**. La base Turso no sabe quién está usando el móvil si todos comparten un token. El futuro servidor debe autenticar al usuario, comprobar su pertenencia/rol y filtrar cada consulta por el grupo autorizado.

## Invariantes de datos para API (seguridad F3, sincronización F4)

- Usar UUID estables, conservar los UUID de las canciones del núcleo y validar/sanitizar `Song` con las reglas compartidas. `song_json` contiene una canción por revisión, nunca toda la biblioteca. No subir rutas, imágenes locales ni metadatos privados del PC.
- Crear una canción y su primera revisión en una misma transacción; la clave foránea de la revisión actual se comprueba al confirmar. Para editar, insertar una nueva revisión y actualizar el puntero con control de versión.
- Guardar `target_key` como tono compartido absoluto del elemento. `NULL` significa sin tono especificado. El transporte personal de lectura permanece local. `pinned_revision = NULL` usa la revisión actual; un valor explícito fija una revisión del repertorio.
- Actualizar registros editables con versión esperada, incrementar `version` y `updated_at` desde el servidor y conservar bajas con `deleted_at`. Los timestamps son ISO-8601 UTC y no deciden conflictos. La API valida fechas, zonas horarias, tonos y el resto de reglas de dominio.
- Reordenar elementos en una transacción usando posiciones temporales libres antes del orden definitivo; el índice único se aplica a los elementos activos.
- Registrar una interpretación y todos sus participantes en una transacción, capturar el tipo/nombre/zona de la reunión y los nombres/funciones de los participantes, y finalmente establecer `sealed_at`. Solo entonces aparece en el historial. No contar los clics de proyección ni un repertorio planificado como interpretaciones realizadas.
- Una interpretación cerrada y sus participantes no se reescriben: se añade una anulación con motivo y, si procede, un registro corregido. Un cambio posterior de canción, tono o nombre de persona no modifica lo cantado antes.
- La API debe escribir la operación, el cambio de dominio y el feed en una misma transacción. Verificar actor y hash del contenido al repetir un UUID de operación; ante conflicto de versión, devolverlo al cliente sin sobrescribir. Las tablas preparan este protocolo, pero no lo ejecutan automáticamente.
- Activar y comprobar `PRAGMA foreign_keys=ON` en cada conexión de la API antes de iniciar transacciones. Mantener el token de Turso solo en el servidor. No eliminar operaciones, bajas ni feed hasta diseñar confirmaciones de los clientes y retención.

## Aplicación local opcional

Las operaciones usan un paquete Node independiente con el SDK oficial `@libsql/client`, elegido por la URL `libsql://`. No añade dependencias a la APK ni cambia el núcleo Rust. Referencia: [SDK y transacciones de libSQL](https://docs.turso.tech/sdk/ts/reference).

Con Bun 1.4.5, desde la raíz del repositorio:

```sh
bun install --frozen-lockfile
bun run test:tools
```

Para aplicar la base remota, copia `.env.example` a `.env`, completa el token solo en ese archivo local ignorado por Git y ejecuta:

```sh
node --env-file=.env tools/turso/migrate.mjs
```

Las migraciones están en `database/migrations/0001_initial.sql`. Cada bloque separado por `-- statement-breakpoint` contiene una sentencia SQLite completa, incluido el cuerpo entero de un trigger. El SDK aplica todos los bloques pendientes y su registro mediante un único `batch(..., 'write')`, con rollback si falla cualquier sentencia. No hay `BEGIN`/`COMMIT` manuales en los archivos SQL. Tras aplicar una migración, no la edites: añade `0002_nombre.sql` y siguientes.

Las pruebas usan libSQL real sobre archivos temporales: repetición segura, rechazo de bases ajenas, integridad entre grupos, rollback, canciones repetidas con tonos independientes, historial tras cambios posteriores y registro idempotente/ordenado de operaciones. No sustituyen la comprobación remota que hará el workflow con el secreto configurado.
