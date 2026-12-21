# SPEC-DATA — Persistencia, intercambio y migraciones

Estado: bloque 8 de S6 ratificado; respaldo y restauración nuevos pendientes.

**Alcance:** SQLite nativo, IndexedDB y migración central; formatos de canción y servicio.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-DATA-001 | observado | Reabrir formatos compatibles preserva datos; un guardado fallido, obsoleto o malformado no reemplaza silenciosamente un estado válido. | QA-PST-001, QA-PST-003, QA-PST-004, QA-PST-005, QA-PST-006 |
| REQ-DATA-002 | observado | Migrar conserva identificadores, respalda el origen y permite recuperar o reintentar sin importar parcialmente ni sobrescribir datos previos. | QA-PST-007, QA-PST-008, QA-PST-009, QA-PST-010, QA-PST-011, QA-PST-012, QA-PST-013, QA-PST-014, QA-PST-015, QA-PST-016, QA-PST-017, QA-PST-018, QA-PST-019, QA-PST-020, QA-PST-023, QA-PST-032, QA-OFF-007 |
| REQ-DATA-003 | observado | Importación y exportación conservan música y recursos compatibles; un origen ambiguo, inválido o repetido no causa duplicados ni cambios parciales. | QA-IMP-001, QA-IMP-002, QA-IMP-004, QA-IMP-006, QA-IMP-007, QA-IMP-008, QA-IMP-009 |
| REQ-DATA-004 | confirmado | Además de exportar canciones, se puede respaldar el espacio local: canciones propias, repertorios, variantes propias y recursos asociados recuperables. El respaldo excluye credenciales, sesiones, caché de iglesia e historial compartido. | QA-PST-024, QA-PST-026, QA-PST-027, QA-PST-035, QA-PST-036, QA-PST-038 |
| REQ-DATA-005 | confirmado | Restaurar incorpora lo nuevo, omite lo idéntico y pide decisión ante contenidos en conflicto; un archivo inválido no aplica cambios parciales. Restaurar no envía datos a la iglesia. | QA-PST-025, QA-PST-028, QA-PST-029, QA-PST-030, QA-PST-034, QA-PST-035, QA-PST-036, QA-PST-037, QA-PST-038 |
| REQ-DATA-006 | confirmado | Si la base local no se puede abrir, se conserva el original. Se ofrece restaurar una copia verificada o iniciar un espacio local separado, indicando los límites de recuperación y sin reemplazar el original en silencio. | QA-PST-031, QA-PST-035, QA-PST-036 |
| REQ-DATA-007 | confirmado | El modelo de administrador único y de integrantes exclusivos por iglesia se aplica a iglesias nuevas. Las iglesias ya existentes conservan su modelo de identidad y administración; no se reasignan identidades ni administradores automáticamente. | QA-PST-033 |

## Evidencia y límites

[Persistencia Desktop](../../apps/desktop/src-tauri/src/persistence.rs), [migrador central](../../tools/turso/migrations.mjs) y [migraciones](../../database/migrations/).

En la restauración nativa, un fallo al instalar un medio no debe confirmar
cambios en la biblioteca local ni sustituir un recurso preexistente (QA-PST-030).

No asumir que el respaldo de canciones contiene repertorios. La restauración sintética no prueba actualización de APK firmada ni restauración remota.


## Ratificación S6 — bloque 8

Fuente: decisiones 1B, 2A, 3A y 4C. La coexistencia de modelos administrativos
no concede acceso a datos de otra iglesia. S7 debe probar el límite entre
iglesias nuevas y existentes, incluida una identidad legada que intente entrar
en una iglesia nueva. Aún no se definió una conversión voluntaria de iglesias
existentes. El respaldo nuevo no está cubierto por exportar canciones ni por
la recuperación manual de una base legada.

## Inventario S7.5-A — Modelo de respaldo y lista permitida

Regla arquitectónica: nunca volcar íntegras `songbook.sqlite3`, `api-*.sqlite3` ni el almacén `records` de IndexedDB. Exportar únicamente categorías explícitas de una lista permitida (*allowlist*).

| Categoría real en el repositorio | Ubicación real por plataforma | Propietario | Estado en respaldo (S7.5-A) | Dependencias y notas |
| --- | --- | --- | --- | --- |
| Biblioteca propia (`songs`) | Desktop/Android: `songbook.sqlite3` (`rehearsal_state.document.songs`); PWA: IndexedDB `proyecta-ensayo` (`records['library'].library.songs`); Desktop legado: `library.json` (solo migración) | Integrante / operador local | **Incluido** (`REQ-DATA-004`) | Identificador estable `Song.id` (UUID), revisión local y metadatos musicales. |
| Repertorios locales (`setlists`) | Desktop/Android: `songbook.sqlite3` (`rehearsal_state.document.setlists`); PWA: IndexedDB `records['library'].library.setlists` | Integrante / operador local | **Incluido** (`REQ-DATA-004`) | Referencias por `songId` y apariciones (`SetlistEntry`: orden, clave asignada, variant/notas locales). Un repertorio puede apuntar a canciones locales o ausentes. |
| Variantes musicales personales y tono propio | Desktop/Android: `api-{profileId}.sqlite3` (`api_private_catalog` claves `variants:<song>` → campo `own`, `key:<song>:<userId>`); PWA: IndexedDB `records[<scope>].privateCatalog`; ediciones locales pendientes en `api_song_edits` / `songEdits` sin cola compartida | Autor de la variante / cantante | **Incluido (propio)** (`REQ-DATA-004`) | Depende de `songId` (y `revision`/`anchor` si existían). Nunca incluye `variants[]` de otros integrantes; si la canción base es de iglesia y no está en local, la estrategia de restauración queda pendiente de decisión funcional. |
| Servicios locales de proyección | Desktop: `library.json` (`service`, `serviceName`, `serviceDate`, `theme`); exportables puntuales `.proyecta` (`ServiceFile` v3) | Operador Desktop | **Pendiente de decisión** | Referencia `song.id`, `backgroundImage`, `mediaPath` y `slides[].imagePath`; `sharedPublication` es puntero de publicación de iglesia (excluir o tratar aparte). |
| Recursos multimedia asociados | Desktop: `data_dir/media/` (`assets_dir`: imágenes de fondo/diapositiva, audio, vídeo) | Operador Desktop | **Incluido si recuperable / pendiente alcance multimedia** (`REQ-DATA-004`) | Dependientes de ruta local en `ServiceEntry`/`Slide`; archivos grandes (audio/vídeo) y tratamiento ante tamaño/plataforma sujetos a decisión. |
| Biblias locales (`bible.sqlite3`) | Desktop: `data_dir/bible.sqlite3` (`BibleModule`) | Operador Desktop (licencia local) | **Excluido del respaldo portátil** | Módulos extensos importados por separado; se preservan referencias de citas en `service`, no redistribuibles sin su archivo OSIS/SQLite. |
| Perfiles de pantalla y asignaciones | Desktop: `displays.json` (`profiles`, `assignments`, `rescue_key`) | Dispositivo Desktop | `assignments` (EDID/PnP): **Excluido**; `profiles`: **Pendiente de decisión** | `assignments` depende del hardware físico conectado; `profiles` describe disposición lógica reutilizable. |
| Preferencias de interfaz y tema | Desktop `localStorage`: `proyecta-ui-theme`, `proyecta-layout-prefs`, `proyecta-panel-order`, `proyecta-panel-visibility`, `proyecta-library-compact`, `proyecta-service-slide-mode`, `proyecta-preview-target`, `proyecta-rail-width`; Ensayo `localStorage`: `ensayo-dark`, `ensayo-font` | Usuario local / navegador | **Pendiente de decisión** | No contienen secretos; su inclusión opcional mejora continuidad de experiencia. |
| Borradores e importación legada | `api_drafts` / `drafts` (borradores de operaciones pendientes de sync), `desktop_json_import` / `library.json.pre-sqlite.bak`, `legacy_cloud_recovery` | Integrante local (con alcance de iglesia) | **Excluido del respaldo portátil automático**; recuperación local específica en `REQ-DATA-002`/`REQ-DATA-006` | `api_drafts` está ligado a cola/alcance de iglesia (`REQ-SYNC`); los datos recuperados de Turso se mantienen legibles aparte y nunca se reenvían automáticamente. |
| Colas, bloqueo y cursores de sincronización | SQLite: `api_outbox`, `api_blocked_operations`, `api_revocation`, `api_cursors`, `api_sync_times`, `api_song_links`, `api_local_song_*`; PWA: `pending`, `quarantined`, `staging`, `cursor`, `revocation:*` | Transporte de iglesia / dispositivo | **Excluido** (`REQ-DATA-004`, `REQ-DATA-005`) | Evita duplicados, reenvíos automáticos tras restaurar, reactivación de colas revocadas o alteración del servicio activo. |
| Caché e historial compartido de iglesia | SQLite: `api_cache`, `api_snapshot`; PWA: `records[<scope>].documents`; Desktop: `library.json` (`projectionHistory`, `sharedPublication`) | Iglesia / banda compartida | **Excluido** (`REQ-DATA-004`) | No se respaldan contenidos ni historial compartidos de otros integrantes sin autorización; al reconectar se resincroniza con permisos vigentes. |
| Credenciales, bóvedas, sesiones y claves | `profiles.vault`, `profiles.device-vault`, `profiles.device-key`, `profiles.windows-key` (DPAPI), PWA `records['vault']`/`records['local-profiles']`, `cloud_binding`/`cloud_config` legados | Seguridad local y sesión | **Excluido terminantemente** (`REQ-DATA-004`) | Nunca exportar tokens, sesiones, claves DPAPI ni secretos heredados de Turso directo. |

## Ratificación S7.5 — decisiones 1B, 2A, 3A, 4B, 5B, 6B, 7B, 8B y 9B

- **Manual y automático**: copia manual en Windows, Android y PWA; copias automáticas locales únicamente en nativo (Windows y Android), máximo una diaria cuando haya cambios reales y una previa por migración, con retención rotativa de las últimas **7** automáticas (sin incluir adjuntos multimedia pesados por defecto). PWA advierte que la persistencia del navegador no sustituye descargar la copia fuera del dispositivo.
- **Formato único portátil (S7.5-B)**: contenedor `.proyectabackup` (ZIP Deflate + CRC32, especificado en [`backup-manifest-v1.json`](../../contracts/schemas/backup-manifest-v1.json)) válido en Desktop, Android y PWA. Incluye `manifest.json`, `payload.json` o `payload.enc` (`PROYECTA-BACKUP-ENC-1\0` + `salt` 16 B + `nonce` 24 B + `Argon2id` + `XChaCha20Poly1305`, cifrado opcional por contraseña) y entradas `media/<id>-<nombre>` cuando se embeben recursos. Verifica `formatVersion == 1`, `CRC32`, `payloadSha256`, `sha256` por medio y límites estrictos de ruta (`zip-slip`), tamaño y razón de descompresión (`zip-bomb`).
- **Alcance portátil**: además de canciones, repertorios y variantes propias (`REQ-DATA-004`), respalda opcionalmente preferencias portables (tema, disposición de paneles, `ensayo-dark`, `ensayo-font` y perfiles lógicos de `displays.json`, nunca `assignments`/EDID) y el servicio local activo de Desktop (`service`, `serviceName`, `serviceDate`, `theme`, excluyendo `sharedPublication` y `projectionHistory`). Los archivos multimedia se embeben por defecto hasta `25 MiB` (ampliable de forma explícita en Desktop) y siempre conservan su referencia `{ nombre, tamaño, sha256, relativePath }` para relocalización o aviso de medio ausente.
- **Conflictos, variantes huérfanas y corrupción**: ante conflicto, el operador elige por ítem o lote **mantener actual**, **reemplazar con la copia** o **conservar ambas (nuevo UUID)**. Las variantes personales cuya canción base no esté en local se restauran como **variantes desvinculadas (`detached`)** re-enlazables por `songId` al sincronizar, con acción explícita para promoverlas a canción propia. Ante base dañada, se preserva el archivo original intacto en copia con marca temporal (`.corrupt-<timestamp>`) antes de restaurar o abrir un espacio local limpio.
