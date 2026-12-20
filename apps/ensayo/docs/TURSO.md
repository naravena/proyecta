# Recuperación local de Turso directo

En S7.2 se retira la conexión directa en Android. En **Conectar → Recuperación local de Turso** se muestran cambios, borrados pendientes y conflictos que estaban en el dispositivo. Para rescatar una versión, añádela como copia local. La biblioteca y los repertorios existentes se conservan; compartir por HTTPS es una acción independiente. Al actualizar, no se conecta a Turso ni se borra o exporta su credencial.

Lo que sigue describe Android 0.2 como referencia histórica, no como instrucciones para configurar la versión actual.

## Estado implementado en Android 0.2

- Conexión HTTPS nativa desde Rust al proveedor libSQL de Turso, con verificación de certificados mediante raíces WebPKI compatibles con Android.
- Descarga del cancionero actual y conservación en SQLite del dispositivo.
- Altas, ediciones y eliminaciones lógicas de canciones mediante versiones esperadas y transacciones remotas.
- Cola local persistente de cambios y UUID por operación; repetir una petición confirmada no crea otra revisión.
- Conflictos explícitos cuando otro dispositivo modificó o eliminó una canción. El borrador local no se descarta ni sobrescribe automáticamente la nube.
- Conservación de revisiones de canciones en Turso y registro de operaciones/cambios.
- Reconciliación de canciones importadas anteriormente desde Songbook por ID de origen o título/artista; actualiza las referencias de los repertorios locales al UUID central.
- Detección de un formulario antiguo si una descarga de fondo avanzó la versión mientras estaba abierto.

La aplicación usa el crate `proyecta-turso-sync`, sin servidor propio. El modelo y las reglas de canciones siguen en el núcleo Rust de Proyecta. La conexión aplica los permisos del JWT de Turso; no concede permisos nuevos por validar algo en la interfaz.

## Configurar en el móvil

1. Instala la APK 0.2 o posterior.
2. En **Conectar**, conserva la URL `libsql://proyecta-dev-naravena.aws-eu-west-1.turso.io` o introduce la de tu base.
3. Pega un token **de esa base** y elige si deseas enviar cambios. No uses un token de administración de la cuenta u organización. Un token de solo lectura funciona desmarcando el envío de cambios.
4. Pulsa **Guardar conexión y descargar**. La base debe tener las tablas de Proyecta y un grupo activo para su selección automática.
5. Revisa los cambios pendientes y conflictos antes de enviar una biblioteca local que ya tuviera ediciones. La primera conexión descarga y conserva la copia local; no ejecuta una subida masiva automática.

La base de desarrollo ya contiene el cancionero inicial de 87 canciones. El workflow de [comprobación directa](https://github.com/naravena/Proyecta-Ensayo/actions/workflows/turso-connection.yml) verifica el cliente Rust contra ella sin escrituras. La clave del repositorio solo se usa en ese trabajo de CI; no se transfiere al binario móvil.

## Permisos y confianza

Turso admite tokens limitados por base, caducidad y tablas/acciones. Es preferible generar un token exclusivo para el móvil, revocable y con los permisos mínimos. La app necesita leer grupos, canciones y revisiones. Para escribir utiliza también `users`, `workspace_members`, `sync_operations` y `sync_changes`: registra una identidad técnica del dispositivo para las operaciones; esto no equivale a autenticar a una persona ni asignarle un instrumento.

Un token de escritura sin restricciones permite modificar la base. El código de la app usa consultas parametrizadas y control de versiones, pero otro programa que posea ese mismo token puede actuar dentro de todos los permisos concedidos. Este modo es adecuado para un grupo de confianza. Una API con cuentas y permisos por usuario sigue siendo una opción futura; no es necesaria para la conexión directa.

El token se introduce en ejecución, nunca se incorpora al código ni al APK. Se almacena en SQLite privada de la aplicación, protegida por el aislamiento de Android, y se desactiva la copia automática de esos datos. No se afirma cifrado adicional mediante Android Keystore. No se devuelve por comandos de estado ni se añade al JSON de canciones. No reutilices el token al cambiar a otra URL; la app exige introducirlo de nuevo.

Referencias oficiales: [SQL sobre HTTP](https://docs.turso.tech/sdk/http/quickstart), [Rust/libSQL](https://docs.turso.tech/sdk/rust/reference), [permisos de tokens](https://docs.turso.tech/sdk/authorization).

## Operación sin conexión y conflictos

Cada cambio se guarda primero en la biblioteca local y su metadato de sincronización, en una misma transacción SQLite. Los cambios pendientes se conservan si no hay Internet, el token caduca o el servicio no responde. Se pueden enviar hasta 20 cambios en una llamada de sincronización; la interfaz continúa los lotes enviados correctamente. Las descargas de fondo no escriben cambios pendientes en Turso.

Al enviar, el cliente comprueba dentro de una transacción la versión actual y el UUID/hash de la operación. Si coincide la versión esperada, guarda la nueva revisión y el feed de cambios de forma atómica. Si cambió, no escribe la canción: conserva ambos estados para revisión. Un acuse de una operación anterior no elimina una edición local posterior. Las bajas se conservan como tombstones y no se reactivan por una importación rutinaria.

Elegir **Conservar mis cambios** prepara una nueva operación con la versión remota que acabas de revisar. Elegir **Usar versión del grupo** descarta la edición local de esa canción. Si otro usuario vuelve a editar antes de que se publique, se detecta otro conflicto.

La descarga actual es una instantánea completa del cancionero del grupo. Esto incluye las canciones de la carga inicial aunque se crearan antes de existir clientes sincronizados. Los cursores incrementales y la retención del feed quedan pendientes.

## Alcance pendiente

- Sincronización de repertorios, tono compartido por aparición y reuniones. Por ahora los repertorios y su transporte siguen en el dispositivo.
- Historial de interpretaciones realizadas y participantes en la interfaz móvil; las tablas están preparadas, la funcionalidad no está entregada.
- Integración de la conexión en el escritorio de Proyecta. Compartir el núcleo de canciones no conecta automáticamente el escritorio a Turso.
- Cuentas por persona y permisos independientes del token compartido, si el grupo los necesita.

## Validación

Ejecutar por separado para no unificar dos motores SQLite nativos en un mismo binario de pruebas:

```sh
cargo test -p proyecta-turso-sync --features local-tests --lib --locked
cargo test -p proyecta-songbook-store --locked
cargo build -p proyecta-songbook-store --example browser_bridge --locked
node tests/smoke.mjs
```

La compilación de producción de `proyecta-turso-sync` usa `remote` y `tls`; `local-tests` solo habilita el motor libSQL embebido para probar transacciones/versiones/conflictos de forma aislada. El almacenamiento del móvil sigue usando rusqlite y su esquema existente con metadatos añadidos, sin vaciar la biblioteca.
