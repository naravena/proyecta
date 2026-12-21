# language: es
Característica: Sincronización

  @QA-SIN-001 @P0 @integración @automatizada
  Escenario: Reconciliar identificadores sin duplicar subidas
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/cloud.rs :: reconciles_original_ids_and_setlist_references_without_uploading_duplicates
    Dada una canción existente en local y nube con referencias de repertorio
    Cuando se reconcilian las identidades
    Entonces se actualizan referencias al ID original sin subir duplicados

  @QA-SIN-002 @P0 @integración @automatizada
  Escenario: Rebase atómico ante cambios compatibles y replay
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/cloud.rs :: compatible_pull_rebases_pending_atomically_and_survives_replay
    Dada una edición local pendiente y cambios remotos compatibles
    Cuando se aplica el pull y luego se repite
    Entonces la operación se rebasa sin perder datos y el replay no cambia su efecto

  @QA-SIN-003 @P0 @integración @automatizada
  Escenario: Rebase manual conserva el borrador original
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/api.rs :: manual_rebase_is_atomic_and_retains_original_draft
    Dado un borrador pendiente que requiere rebase
    Cuando se solicita un rebase manual
    Entonces se actualiza atómicamente y se conserva el original

  @QA-SIN-004 @P0 @integración @automatizada
  Escenario: Snapshot interrumpido no sustituye cache ni borradores
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/api.rs :: interrupted_snapshot_never_replaces_cache_or_pending_drafts
    Dado un cliente con caché y borradores pendientes
    Cuando se interrumpe una descarga de snapshot
    Entonces siguen disponibles la caché y los borradores anteriores

  @QA-SIN-005 @P0 @integración @automatizada
  Escenario: Publicaciones y confirmaciones no vacían otras operaciones
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/api.rs :: publications_and_confirmations_are_sent_alone_and_keep_other_pending_operations
    Dada una cola que contiene publicaciones o confirmaciones junto con otras operaciones
    Cuando se envía el elemento especial
    Entonces viaja solo y las demás operaciones siguen pendientes

  @QA-SIN-006 @P0 @integración @automatizada
  Escenario: Dos clientes conservan versiones, historial y resolución de conflictos
    # Entorno: Ensayo; dos clientes Rust con libSQL local, feature local-tests
    # Prueba: crates/turso-sync/src/lib.rs :: two_clients_preserve_versions_retries_conflicts_and_history
    Dados dos clientes y un transporte libSQL local
    Cuando se sincronizan versiones, se reintenta y se producen conflictos
    Entonces se mantiene el historial y los cambios no se aplican dos veces

  @QA-SIN-007 @P0 @componente @automatizada
  Escenario: Los cambios compatibles convergen sin alterar IDs ni música
    # Entorno: Rust local; transporte y reconciliación para clientes nativos
    # Prueba: crates/turso-sync/src/reconciliation.rs :: compatible_changes_converge_without_changing_ids_or_musical_content
    Dadas dos ediciones disjuntas sobre la misma base
    Cuando se combinan en ambos órdenes
    Entonces ambas combinaciones dan la misma canción con los campos editados e identidad y música intactas

  @QA-SIN-008 @P0 @componente @automatizada
  Escenario: Los cambios incompatibles requieren resolución manual
    # Entorno: Rust local; transporte y reconciliación para clientes nativos
    # Prueba: crates/turso-sync/src/reconciliation.rs :: conflicting_edits_deletes_and_coupled_music_require_manual_resolution
    Dado ediciones concurrentes, borrados y cambios musicales acoplados
    Cuando se intenta combinar cada par conflictivo
    Entonces se devuelve conflicto y no se elige una versión automáticamente

  @QA-SIN-009 @P0 @componente @automatizada
  Escenario: Replay y lado sin cambios conservan borrados y contenido
    # Entorno: Rust local; transporte y reconciliación para clientes nativos
    # Prueba: crates/turso-sync/src/reconciliation.rs :: replay_and_unchanged_side_preserve_deletions_and_exact_content
    Dada una base con borrado o inserciones idénticas repetidas
    Cuando se reconcilia con el lado intacto y se repite el evento
    Entonces se conserva exactamente el borrado o una sola copia del contenido

  @QA-SIN-010 @P0 @integración @automatizada
  Escenario: Una operación solo se aplica una vez y el feed conserva borrados
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/schema.test.mjs :: operation IDs cannot be applied twice; the change feed is ordered and preserves tombstones
    Dado un registro y feed de cambios locales
    Cuando se intenta aplicar el mismo ID otra vez y se lee el feed
    Entonces no se duplica la operación y el feed ordenado contiene las marcas de borrado

  @QA-SIN-011 @P0 @integración @automatizada
  Escenario: Recuperar cambios del transporte retirado y conservar descarga LAN
    # Entorno: UI Ensayo en Chromium; IPC Tauri simulado, bridge Rust/SQLite real; no dispositivo Android
    # Prueba: apps/ensayo/tests/smoke.mjs :: Recuperación local de Turso y descarga LAN sin transporte heredado
    Dado Ensayo con un conflicto heredado en una base sintética y un servicio LAN simulado
    Cuando se actualiza, se revisa el conflicto, se añade una copia local y se prueba la descarga LAN
    Entonces no hay formulario ni envío Turso directo, se conserva la biblioteca y LAN sigue funcionando

  @QA-SIN-030 @P0 @integración @automatizada
  Escenario: Archivar cambios heredados de Turso de forma atómica
    # Entorno: Rust y SQLite local sintético, sin transporte remoto
    # Prueba: crates/songbook-store/src/cloud.rs :: retired_transport_preserves_legacy_changes_and_credentials_without_requeueing
    Dada una biblioteca anterior con un borrador, un conflicto y un borrado pendiente
    Cuando falla la actualización, se reintenta y se vuelve a editar la biblioteca local
    Entonces no queda migración parcial, se preservan ambas versiones y la credencial original sin reenviar la cola

  @QA-SIN-031 @P0 @integración_de_sistemas @automatizada
  Escenario: Una variante offline se conserva y se resuelve explícitamente tras una carrera
    # Entorno: PWA Chromium, IndexedDB y WASM reales; API workerd/libSQL locales; segundo dispositivo por sesión
    # Prueba: apps/ensayo/tests/local-api.test.mjs :: PWA y API local: miembro edita offline y sincroniza una canción real aislada por iglesia
    Dada una variante guardada de un integrante con dos sesiones
    Cuando una sesión edita sin Internet y la otra confirma otra versión
    Entonces la cola local no sobrescribe la revisión remota y tras resolver se lee el arreglo confirmado con sus acordes y tono
    Y si se pierde el ACK de la primera escritura de catálogo ya confirmada, el reintento conserva el ID y no crea otra revisión

  @QA-SIN-012 @P0 @sistema @automatizada
  Esquema del escenario: Cola PWA y aislamiento ante ACK perdido en <motor>
    # Entorno: PWA en Chromium y WebKit; WASM/IndexedDB/SW reales, HTTP simulado cuando aplica; no dispositivo físico
    # Prueba: apps/ensayo/tests/web.mjs :: chromium: Sincronización API, aislamiento multi-iglesia, ACK perdido, 403/401 y exclusión de caché SW
    # Prueba: apps/ensayo/tests/web.mjs :: webkit: Sincronización API, aislamiento multi-iglesia, ACK perdido, 403/401 y exclusión de caché SW
    Dado un contexto <motor> y una API HTTP interceptada
    Cuando se pierde el ACK, se reconecta y se prueban conflictos, cambios de perfil y errores 403 y 401
    Entonces se recupera la cola sin duplicar la operación, la revocación detiene el perfil y las respuestas privadas no entran en la caché

    Ejemplos:
      | motor |
      | Chromium |
      | WebKit |

  @QA-SIN-013 @P0 @integración_de_sistemas @automatizada
  Escenario: Reintento tras perder respuesta vinculado al actor y contenido
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: API writes reuse operation registry; lost-response retry binds actor/hash and commits feed atomically
    Dada una operación ya aplicada y su respuesta perdida
    Cuando se reintenta igual y luego con otro actor o contenido
    Entonces solo el replay autorizado conserva el resultado y no duplica el efecto ni el feed

  @QA-SIN-014 @P0 @integración_de_sistemas @automatizada
  Escenario: Lote atómico y replay autorizado antes de responder
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd sync: transactional batches, concurrent replay, lost responses and authorization before replay
    Dado un lote sintético y un miembro con permisos
    Cuando se repite concurrentemente y se prueban un lote inválido, un fallo de auditoría y una revocación
    Entonces solo hay una escritura para el replay, los fallos no dejan cambios parciales y el revocado recibe 401

  @QA-SIN-015 @P0 @integración_de_sistemas @automatizada
  Escenario: Cursor de sincronización ligado al alcance
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd sync: consistent snapshot, cursor scope isolation, tampering and newly granted visibility
    Dado un snapshot y un cursor válidos de un usuario
    Cuando se manipula o reutiliza el cursor y se concede visibilidad a un grupo
    Entonces el cursor ajeno o alterado recibe 409 y un cambio de permisos obliga a reiniciar el cursor

  @QA-SIN-016 @P0 @integración_de_sistemas @automatizada
  Escenario: Snapshot paginado sin mezclar versiones
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd sync: page watermark rejects mixed snapshots, no proposal data crosses bands
    Dado un snapshot con 120 documentos repartidos en páginas
    Cuando se escribe un documento entre páginas y luego se solicita un snapshot nuevo
    Entonces el cursor antiguo devuelve CURSOR_RESET y el último tramo nuevo contiene 21 documentos

  @QA-SIN-017 @P0 @integración_de_sistemas @automatizada
  Escenario: Autoridad editorial, control de versión y retirada por autoría
    # Entorno: workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd songbook: only authorized editors can publish and projector music changes are denied
    Dado un integrante, un administrador y una autorización explícita de proyección
    Cuando se reintenta un alta, se editan acordes y se intenta retirar una canción propia o ajena
    Entonces el replay no duplica revisiones, se rechazan ediciones obsoletas, solo el administrador edita música oficial y el proyeccionista confirma la retirada de su propia canción

  @QA-SIN-018 @P0 @integración_de_sistemas @automatizada
  Escenario: Sincronización aislada, revocable y atómica
    # Entorno: workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd song sync: isolates churches, rejects revoked membership and rolls back audit failure
    Dadas dos iglesias y un miembro de una de ellas
    Cuando se sincroniza una canción, falla la auditoría o se revoca al miembro
    Entonces la otra iglesia no ve la canción, el fallo revierte la escritura y la sesión revocada se rechaza

  @QA-SIN-019 @P0 @integración @automatizada
  Escenario: Ediciones nativas se encolan explícitamente con su revisión de origen
    # Entorno: Rust y SQLite local en memoria
    # Prueba: crates/songbook-store/src/api.rs :: shared_song_edits_are_scoped_durable_and_only_queued_explicitly
    Dada una edición local de una canción de una iglesia
    Cuando se vuelve a editar, se encola y cambia durante el envío
    Entonces se conserva la revisión inicial, no se duplica la cola y la edición posterior conserva la nueva revisión

  @QA-SIN-020 @P0 @integración @automatizada
  Escenario: Cancionero local conserva procedencia y no duplica altas
    # Entorno: Rust y SQLite local en memoria
    # Prueba: crates/songbook-store/src/api.rs :: local_songbook_sync_tracks_acknowledged_versions_without_duplicate_creates
    # Prueba: crates/songbook-store/src/api.rs :: identical_local_and_shared_song_is_not_a_conflict_or_upload
    Dadas canciones locales y dos iglesias sintéticas
    Cuando se encolan, confirman y vuelven a sincronizar
    Entonces se evita duplicar altas, se mantiene el alcance y las colisiones ambiguas no alteran la cola

  @QA-SIN-021 @P0 @integración @automatizada
  Escenario: Edición compartida no resube copia local antigua
    # Entorno: Rust y SQLite local en memoria
    # Prueba: crates/songbook-store/src/api.rs :: shared_edit_does_not_reupload_an_unchanged_older_local_copy
    # Prueba: crates/songbook-store/src/api.rs :: rebasing_local_operation_preserves_identity_without_duplicate_upload
    # Prueba: crates/songbook-store/src/api.rs :: choosing_remote_removes_active_overlay_but_preserves_recoverable_draft
    # Prueba: crates/songbook-store/src/api.rs :: choosing_remote_does_not_resend_same_local_song_on_next_sync
    Dadas una copia local y una edición compartida o un conflicto
    Cuando se confirma una nueva revisión o se resuelve el conflicto
    Entonces no se reenvía una copia antigua y se conservan los borradores recuperables

  @QA-SIN-022 @P0 @integración @automatizada
  Escenario: Editor nativo comprueba la revisión observada
    # Entorno: Rust y SQLite local en memoria
    # Prueba: crates/songbook-store/src/api.rs :: editing_seen_shared_song_stages_revision_and_rejects_stale_editor
    # Prueba: crates/songbook-store/src/collaboration.rs :: staged_song_command_queues_explicitly_without_network_and_survives_restart
    Dada una canción compartida abierta en el editor
    Cuando se guarda y se solicita sincronización
    Entonces se conserva la revisión observada, se rechaza una edición obsoleta y la cola sobrevive al reinicio

  @QA-SIN-023 @P1 @integración @automatizada
  Escenario: Guardar y sincronizar explícitamente desde Desktop integrado
    # Entorno: Chromium y transporte sintético; almacenamiento real cubierto por QA-SIN-022
    # Prueba: apps/desktop/tests/collaboration.mjs :: Desktop integrado: guardar canción local y sincronizar explícitamente
    # Prueba: apps/desktop/tests/collaboration.mjs :: Desktop integrado con bridge Rust real: cargar documentos y encolar propuesta
    Dada la biblioteca compartida activa
    Cuando se guarda una canción y se pulsa Sincronizar cancionero
    Entonces primero se conserva la edición local y después se solicita su envío

  @QA-SIN-024 @P0 @integración_de_sistemas @automatizada
  Escenario: PWA y API local sincronizan cambios de un miembro sin cruzar iglesias
    # Entorno: Chromium, WASM e IndexedDB reales; workerd y libSQL en memoria; puente HTTP/CORS sintético, sin servicio remoto
    # Prueba: apps/ensayo/tests/local-api.test.mjs :: PWA y API local: miembro edita offline y sincroniza una canción real aislada por iglesia
    Dado un miembro vinculado a una iglesia y una segunda iglesia aislada
    Cuando crea una canción sin conexión, la sincroniza y edita su letra y acordes
    Entonces el servidor guarda ambas revisiones y la otra iglesia no recibe la canción

  @QA-SIN-025 @P0 @integración_de_sistemas @automatizada
  Escenario: PWA usa un perfil precreado para sincronizar
    # Entorno: Chromium, API workerd y libSQL locales
    # Prueba: apps/ensayo/tests/local-api.test.mjs :: PWA y API local: miembro edita offline y sincroniza una canción real aislada por iglesia
    Dado un perfil de miembro creado antes de tener dispositivo
    Cuando se selecciona al vincular la PWA y sincroniza canciones
    Entonces conserva su identidad y sus cambios no cruzan a otra iglesia

  @QA-SIN-026 @P0 @integración @automatizada
  Escenario: Descarga del cancionero informa avance real cuando conoce el total o progreso indeterminado sin bloquear
    # Entorno: Rust/SQLite local (api.rs), workerd (/sync/snapshot) y Chromium integrado
    # Prueba: crates/songbook-store/src/api.rs :: snapshot_progress_tracks_downloaded_songs_and_handles_missing_total
    # Prueba: apps/desktop/tests/collaboration.mjs :: Desktop integrado: barra de progreso real, indeterminada, finalización y error sin bloquear
    Dado un cancionero remoto en descarga paginada con o sin total conocido
    Cuando progresa la descarga, finaliza o se produce un error
    Entonces se muestra progreso real cuando el total es conocido, indeterminado sin porcentajes inventados cuando no lo es, y la interfaz sigue utilizable

  @QA-SIN-027 @P0 @integración @automatizada
  Escenario: Descarga fallida o interrumpida conserva el cancionero local y no altera la proyección activa
    # Entorno: Rust/SQLite local (api.rs)
    # Prueba: crates/songbook-store/src/api.rs :: interrupted_snapshot_preserves_existing_songbook_cache_for_offline_use
    Dada una copia local previa del cancionero en caché
    Cuando se inicia una descarga nueva y falla o se interrumpe antes de completarse
    Entonces la copia local anterior permanece íntegra y disponible offline

  @QA-SIN-028 @P0 @integración @automatizada
  Escenario: Ensayo restaura el perfil activo al reiniciar y conserva las canciones oficiales offline
    # Entorno: Rust y almacenamiento privado de dispositivo aislado
    # Prueba: crates/songbook-store/src/collaboration.rs :: device_profiles_restore_last_active_profile_without_exposing_secrets
    # Prueba: crates/songbook-store/src/collaboration.rs :: device_profiles_respect_explicit_user_lock_across_restart
    Dado un dispositivo móvil con un perfil de iglesia activado y canciones oficiales en caché
    Cuando se reinicia el adaptador nativo y se reabre el almacén del dispositivo sin bloqueo manual ni Turso heredado con envío
    Entonces se reactiva automáticamente el último perfil y banda sin pedir clave ni guardar credenciales fuera de la bóveda
    Y las canciones oficiales descargadas siguen disponibles en la biblioteca aunque no haya conexión
    Y si el usuario bloqueó explícitamente los perfiles, la reapertura no reactiva ninguno automáticamente

  @QA-SIN-029 @P0 @integración_de_sistemas @parcial
  Escenario: Dos dispositivos del mismo integrante no sobrescriben una revisión concurrente
    # Entorno: workerd y libSQL locales, incorporación individual y vínculo por dispositivo; resolución en los tres consumidores pendiente
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: membership updates and revocation apply to both device sessions before sync replay
    Dada una canción sincronizada y dos sesiones del mismo integrante
    Cuando cada dispositivo envía una edición incompatible sobre la misma revisión observada
    Entonces se confirma una única revisión nueva, la otra edición recibe un conflicto y ambos dispositivos leen la revisión confirmada
