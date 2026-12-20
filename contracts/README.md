# Contratos v1 — arquitectura 1.2

OpenAPI se guarda como JSON (subconjunto YAML válido) para lectura reproducible. Validador OpenAPI solo en pruebas. IDs de red UUID; SQL conserva identificadores heredados sin reescribirlos.

## Seguridad F3

Bearer opaco aleatorio de 256 bits, hash SHA-256 en servidor; nunca PIN ni token Turso. Solo Authorization, no cookies: sin credenciales ambientales, CORS limitado a origen configurado y sin credentials. Esto evita CSRF de cookies. Respuestas sin caché, cuerpos acotados, sin secretos en errores/logs. Bootstrap de un uso con secreto provisionado fuera de banda. Invitación de 24 horas, sesión de 30 días; revocación y permisos comprobados en cada operación. Refuerzo de cinco minutos ligado a sesión no sobrevive al cambio de credenciales. Contraseña mínimo 15 caracteres; scrypt Noble N=32768/r=8/p=3 verificado en workerd en F3; coste cloud pendiente de staging. Recuperación únicamente propietario con passkeys registradas o códigos de un uso; sin recuperación por PIN/nombre.

`users` conserva perfil global; `workspace_members` conserva vínculo a `people` y roles heredados (`editor`/`viewer` son miembros sin autoridad administrativa). `workspace_owners` identifica propietario sin cambiar enum ni IDs anteriores; no se asigna automáticamente propietario a bases heredadas. Cada banda tiene miembros ordinarios/directores protegidos. Miembro no nombra directores ni elimina responsables protegidos; publicar nunca concede permiso para modificar tonos globales.

## Sincronización HTTPS v1

`sync-operation-v1.json` no acepta actor del cliente. Servidor deriva actor/iglesia/banda desde sesión y ruta autorizada. Canonicalizar solicitud validada y calcular SHA-256; mismo UUID exige actor y hash idénticos o 409. Resultado, revisión, auditoría y feed se confirman juntos. Reintento devuelve resultado persistido sin duplicar efectos; autorizar también antes de devolver resultado repetido.

Revisión base obligatoria; timestamps servidor no resuelven conflictos. Conflicto devuelve 409 y no elimina borrador local. `song.sync` permite a un miembro activo escribir una revisión oficial auditada; el flujo de propuesta y aprobación continúa disponible. Una única variante oficial, sin arreglos por banda. Repertorio publicado fija revisión, orden, entradas UUID (permite repetir canción), tonos y revisiones musicales; no se aplica al directo activo. Purga exclusivamente propietario reforzado y solo sin referencias: revisiones/historial no se eliminan por cascada. Los clientes exponen el envío explícito de cambios; los permisos se verifican en la API.

Feed usa secuencia decimal como string para evitar pérdida de precisión JS. Cursor MAC por sujeto/iglesia/banda y versión de acceso, orden ascendente, página máxima 100 y 256 KiB, incluye tombstones. Snapshot keyset reiniciable si cambia el watermark entre páginas; no borra cola/borradores. Operaciones máximo 20 y 16 KiB por transacción. Cursor inválido u obsoleto devuelve `CONFLICT` y exige snapshot coherente/reanudable, nunca vaciar cola local. Sin retención/purga de feed en F2/F3. `sync_changes` existente se amplía preservando secuencias; no hay segundo feed. El transporte directo legado no forma parte del contrato HTTPS.

Generar esquema OpenAPI 3.0: `bun tools/turso/generate-sync-contract.mjs`; comprobar con `--check`. Esquema fuente JSON Schema específico por acción; invariantes adicionales y fixtures compartidas en Rust/TS.

## Migración y recuperación

Reutilizar [migrador](../tools/turso/migrations.mjs): batch write único con registro/checksum y rollback. `0001` permanece intacta. `0002` amplía datos sin sembrar identidades, asignar propietarios ni cambiar UUID, perfiles, roles o revisiones anteriores. Migración de feed conserva todos sus campos/secuencias y restaura triggers inmutables. Validar vacío y anterior sintético con FK habilitadas; fallo revierte pendientes y permite reintento. Antes de despliegue: comparar esquema remoto autorizado solo lectura, backup consistente y ensayo de restauración. Sin down destructivo: revertir despliegue manteniendo esquema ampliado o restaurar backup de prueba; nunca borrar producción para reparar.

F3 añade `/admin/login` (sesión sin refuerzo) y `/devices/link` (cinco minutos/un uso, mismo UUID; admin reforzado). Recuperación/cambio de contraseña revoca todas las sesiones. `0003_passkey_metadata.sql` añade metadata del autenticador y destino de vinculación. Límites y evidencia: [API_SECURITY](../docs/API_SECURITY.md).

S7.1-A requiere `userId` en `POST /invitations`: solo se emiten invitaciones individuales para perfiles existentes sin dispositivo. La migración `0008_individual_onboarding.sql` distingue este caso de los enlaces generales anteriores, que conservan la caducidad registrada. Con `includeKind=true`, `/invitations/profiles` reconoce sin enumerar un onboarding individual o un vínculo nuevo de dispositivo. El nombre oficial se devuelve al aceptar.

S7.1-B vincula cada enlace nuevo a su sesión emisora mediante `0009_device_link_source.sql`. Consumirlo crea una sesión propia, sin heredar el refuerzo y conservando la restricción de perfil original si aplica. Las rutas de dispositivos perdidos requieren autoridad de plataforma independiente y revocan únicamente sesiones del miembro, dispositivo e iglesia seleccionados.

## Acciones F4.2/F4.3

`proposal.decide` exige decisión approve/reject/return y autoApprove explícito. `song.trash/restore/purge` exigen versión y permisos reforzados; purga no reutiliza UUID ni elimina referencias históricas. `setlist.write/publish` acotan entradas a 50, publicaciones excluyen propuestas y fijan música/orden/repeticiones/tonos/fecha/evento. `event.write` acota participantes a 30 miembros de banda. `performance.confirm` usa UUID por interpretación, no por canción/evento; `performance.void` conserva registro original y requiere autor o director/admin. Publicación/confirmación se envían como operación única; conjunto de entradas/participantes del lote máximo 100. Todas pasan por la misma transacción/registro/feed.
