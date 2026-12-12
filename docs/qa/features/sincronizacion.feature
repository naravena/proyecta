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
  Escenario: Validación de conexiones y conflictos sin red real
    # Entorno: UI Ensayo en Chromium; IPC Tauri simulado, bridge Rust/SQLite real; no dispositivo Android
    # Prueba: apps/ensayo/tests/smoke.mjs :: Nube Turso y LAN: validación URL, conflictos (edición/borrado), doble clic, solo consulta y pull tardío
    Dado Ensayo con IPC simulado y estados de nube y LAN de prueba
    Cuando se prueba una URL inválida, un conflicto, doble clic y una respuesta pull tardía
    Entonces se rechaza la URL, se conserva la resolución explícita y no se aplica el resultado tardío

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
