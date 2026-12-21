# language: es
Característica: Persistencia

  @QA-PST-001 @P0 @componente @automatizada
  Escenario: Abrir servicios de formato anterior
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/lib.rs :: old_service_files_without_metadata_still_open
    Dado un servicio anterior que no tiene metadatos recientes
    Cuando se abre el archivo
    Entonces el servicio carga con los valores por defecto verificables

  @QA-PST-002 @P0 @integración @automatizada
  Escenario: Persistir cambios musicales sin alterar el servicio
    # Entorno: Windows; Rust/SQLite local, sin interfaz física
    # Prueba: apps/desktop/src-tauri/src/persistence.rs :: music_changes_survive_restart_without_changing_live_preview_or_private_service_data
    Dada una biblioteca y un servicio con preview, directo y notas
    Cuando se guarda la música y se reinicia
    Entonces los cambios sobreviven y el estado del servicio y notas se conservan

  @QA-PST-003 @P0 @integración @automatizada
  Escenario: Recuperación tras fallar al guardar el servicio
    # Entorno: Windows; Rust/SQLite local, sin interfaz física
    # Prueba: apps/desktop/src-tauri/src/persistence.rs :: failed_production_commit_keeps_a_recoverable_pending_file_and_can_be_retried
    Dado un almacenamiento temporal con un fallo de escritura inducido
    Cuando se guarda y después se reintenta
    Entonces queda un archivo pendiente recuperable y el reintento permite completar el guardado

  @QA-PST-004 @P0 @integración @automatizada
  Escenario: No sobrescribir otra conexión con una edición obsoleta
    # Entorno: Windows; Rust/SQLite local, sin interfaz física
    # Prueba: apps/desktop/src-tauri/src/persistence.rs :: another_connection_cannot_be_overwritten_by_navigation_or_a_stale_music_edit
    Dadas dos conexiones al mismo almacenamiento temporal
    Cuando una modifica la música y la otra navega e intenta un cambio obsoleto
    Entonces la navegación no pisa la música y se rechaza la edición obsoleta

  @QA-PST-005 @P0 @integración @automatizada
  Escenario: Persistir catálogo y repertorios con rollback
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/lib.rs :: songs_and_setlists_survive_restart_and_failed_edit_is_rolled_back
    Dada una base temporal con canciones y repertorios
    Cuando se reabre tras guardar y se induce una edición fallida
    Entonces los datos válidos sobreviven y la edición fallida no cambia la base

  @QA-PST-006 @P0 @integración @automatizada
  Escenario: Informar datos guardados malformados sin reiniciar biblioteca
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/lib.rs :: malformed_saved_data_is_reported_instead_of_reset
    Dado un registro local malformado
    Cuando se intenta cargar el almacenamiento
    Entonces se recibe un error en lugar de reemplazar los datos

  @QA-PST-007 @P0 @integración @automatizada
  Escenario: Migrar IDs y repertorios sin importar el estado de producción
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/legacy.rs :: migration_preserves_ids_setlists_and_backup_without_importing_production
    Dado un archivo legado con catálogo y servicio
    Cuando se migra a SQLite
    Entonces se conservan IDs, repertorios y respaldo sin importar el estado de producción

  @QA-PST-008 @P0 @integración @automatizada
  Escenario: Migración fallida se revierte y reutiliza el respaldo
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/legacy.rs :: database_failure_rolls_back_marker_and_data_then_retry_uses_the_same_backup
    Dada una migración sobre SQLite temporal con escritura fallida
    Cuando se migra y se reintenta al restituir la escritura
    Entonces no queda marca ni datos parciales y el reintento usa el mismo respaldo

  @QA-PST-009 @P0 @integración @automatizada
  Escenario: Una instalación nueva no reimporta el antiguo archivo
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/legacy.rs :: fresh_install_is_marked_once_and_never_reimports_production_json
    Dado un SQLite nuevo inicializado y un JSON legado disponible después
    Cuando se vuelve a abrir la biblioteca
    Entonces no se reimporta el JSON

  @QA-PST-010 @P0 @integración @automatizada
  Escenario: Rechazar duplicados legados sin respaldo ni importación parcial
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/legacy.rs :: duplicate_song_ids_are_rejected_without_backup_or_partial_import
    Dado un archivo legado con UUID de canción duplicado
    Cuando se inicia la migración
    Entonces se rechaza sin respaldo ni importación parcial

  @QA-PST-011 @P0 @integración @automatizada
  Escenario: Migración conserva JSON malformado hasta corregirlo
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/legacy.rs :: malformed_json_is_not_replaced_and_can_be_repaired_before_retry
    Dado un archivo legado que no se puede interpretar
    Cuando se intenta migrar y luego se corrige el archivo y se reintenta
    Entonces el original defectuoso no se reemplaza y luego puede migrarse

  @QA-PST-012 @P0 @integración @automatizada
  Escenario: No sobrescribir otro respaldo ni datos existentes
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/legacy.rs :: different_backup_or_existing_database_is_never_overwritten
    Dado un destino que ya contiene datos o un respaldo diferente
    Cuando se intenta migrar
    Entonces no se sobrescriben los datos ni el respaldo existente

  @QA-PST-013 @P0 @integración @automatizada
  Escenario: Restaurar el catálogo anterior y conservar evidencia de corrupción
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/legacy.rs :: backup_can_restore_the_pre_migration_library_and_corrupt_sqlite_is_not_reset
    Dado un respaldo previo y una copia de almacenamiento dañada
    Cuando se restaura desde el respaldo y se prueba abrir la copia corrupta
    Entonces se recupera la biblioteca y SQLite corrupto no se reinicia silenciosamente

  @QA-PST-014 @P0 @integración @automatizada
  Escenario: Inicializar esquema repetidamente sin datos de muestra
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/schema.test.mjs :: initialization is repeatable and contains no sample or user data
    Dada una base local nueva
    Cuando se inicializa más de una vez
    Entonces no se generan datos de usuarios ni ejemplos y el esquema queda utilizable

  @QA-PST-015 @P0 @integración @automatizada
  Escenario: Proteger migraciones aplicadas
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/schema.test.mjs :: edited or missing applied migrations are rejected without modifying data
    Dado un registro local de migraciones aplicadas
    Cuando se edita o elimina una migración aplicada
    Entonces se rechaza y no cambian los datos

  @QA-PST-016 @P0 @integración @automatizada
  Escenario: No tocar una base no administrada
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/schema.test.mjs :: initialization refuses an unmanaged database and preserves its data
    Dada una base local con datos sin registro de Proyecta
    Cuando se solicita inicializar el esquema
    Entonces se rechaza conservando sus datos

  @QA-PST-017 @P0 @integración @automatizada
  Escenario: Rollback de migración SQL y registro
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/schema.test.mjs :: SQL failure rolls back every pending migration including its registry
    Dado un lote de migraciones pendientes con un fallo inducido
    Cuando se intenta migrar
    Entonces se revierten los cambios y su registro

  @QA-PST-018 @P0 @integración @automatizada
  Escenario: Actualizar el esquema sin perder datos previos
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/ecosystem.test.mjs :: upgrade preserves previous identities, revisions, roles, feed and idempotent retry
    Dada una base local de versión anterior con identidades, roles e historial
    Cuando se aplica la migración y se reintenta
    Entonces siguen disponibles identidades, revisiones, roles y feed sin duplicar la aplicación

  @QA-PST-019 @P0 @integración @automatizada
  Escenario: Restaurar y actualizar un respaldo cerrado
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/ecosystem.test.mjs :: closed synthetic backup restores and upgrades without changing the source
    Dada una copia cerrada de una base sintética
    Cuando se restaura y migra la copia
    Entonces la copia es utilizable y la base de origen no cambia

  @QA-PST-020 @P0 @integración @automatizada
  Escenario: Revertir una actualización fallida y continuar luego
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/ecosystem.test.mjs :: failed upgrade rolls back expanded feed and registry, then retries safely
    Dada una base anterior y un fallo de actualización inducido
    Cuando se ejecuta la actualización y se reintenta
    Entonces el fallo revierte feed y registro y el reintento concluye

  @QA-PST-021 @P0 @sistema @automatizada
  Escenario: Reabrir un servicio con dos apariciones tras reiniciar Desktop
    # Entorno: Windows interactivo; Tauri y WebView2 reales por CDP, local o CI con integridad Medium
    # Prueba: apps/desktop/tests/e2e.mjs :: Crear canción, añadirla dos veces al servicio, persistir y reabrir tras reinicio real
    Dado un binario debug actual con datos y perfil WebView2 temporales
    Cuando se crea una canción, se añade dos veces y se reinicia la aplicación
    Entonces se reabren ambas entradas y la canción sigue en el catálogo

  @QA-PST-022 @P2 @integración @automatizada
  Escenario: Tema persistente y diseño adaptable
    # Entorno: UI Ensayo en Chromium; IPC Tauri simulado, bridge Rust/SQLite real; no dispositivo Android
    # Prueba: apps/ensayo/tests/smoke.mjs :: Servidor estático, tema persistente y diseño responsive (200% texto / 48px)
    Dado Ensayo sin datos reales y con IPC simulado
    Cuando se cambia el tema y se prueba el diseño con texto al 200 por ciento
    Entonces persiste el tema y se comprueba la adaptación y los objetivos táctiles del caso

  @QA-PST-023 @P0 @integración @automatizada
  Escenario: Actualización de cancionero no altera revisiones previas ni cruza iglesias
    # Entorno: herramientas de migración, libSQL local y datos sintéticos
    # Prueba: tools/turso/test/ecosystem.test.mjs :: collaborative songbook upgrade preserves legacy revisions and isolates immutable arrangements
    Dada una base anterior con una canción sin autoría verificada
    Cuando se interrumpe la actualización, se reintenta y se prueban referencias musicales inválidas
    Entonces se preserva la revisión anterior sin inventar autoría y se rechazan cambios a revisiones inmutables y referencias a otra iglesia

  @QA-PST-024 @P0 @componente @automatizada
  Escenario: Formato de copia versionado valida integridad SHA-256 y cifrado opcional portátil
    # Entorno: Rust puro; formato compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/backup.rs :: backup_archive_roundtrip_verifies_sha256_and_optional_encryption
    Dado un respaldo local con canciones, repertorios, variantes personales, servicio y preferencias portables
    Cuando se empaqueta en formato versionado sin contraseña y con contraseña opcional
    Entonces el manifiesto conserva versión, inventario y huellas SHA-256, descifra con la clave correcta y rechaza claves erróneas

  @QA-PST-025 @P0 @componente @automatizada
  Escenario: Formato de copia rechaza archivos corruptos, truncados, versiones incompatibles, rutas inválidas y tamaños excesivos
    # Entorno: Rust puro; formato compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/backup.rs :: backup_archive_rejects_corrupt_truncated_incompatible_traversal_and_oversized
    # Prueba: crates/core-engine/src/backup.rs :: backup_archive_rejects_embedded_secrets_and_tampered_media
    Dada una colección de archivos de copia alterados o maliciosos
    Cuando se validan previo a cualquier restauración
    Entonces se rechazan bytes corruptos o truncados, versiones incompatibles, rutas traversal y bombas de compresión sin aplicar cambios

  @QA-PST-026 @P0 @integración @automatizada
  Escenario: Creación de copia respalda la lista permitida y excluye credenciales, sesiones, caché e historial compartido
    # Entorno: Windows y Android; Rust/SQLite local con instantánea coherente, sin servicios externos
    # Prueba: crates/songbook-store/src/backup.rs :: create_backup_exports_allowlist_under_concurrent_writes_and_excludes_secrets
    Dado un espacio local con canciones, repertorios, variantes propias, medios, credenciales, sesiones y caché de iglesia
    Cuando se crea una copia manual incluso con escrituras concurrentes
    Entonces incluye el estado coherente permitido y excluye bóvedas, tokens, caché compartida, historial y datos de otros integrantes

  @QA-PST-027 @P0 @integración @automatizada
  Escenario: Copias automáticas diarias nativas rotan siete copias y preservan la copia anterior al cancelar o fallar
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/backup.rs :: auto_daily_backups_rotate_seven_and_cancel_or_failure_preserves_prior_file
    Dado un directorio de copias automáticas y una copia destino previa válida
    Cuando rotan copias diarias o se cancela/interrumpe una creación nueva
    Entonces retiene como máximo siete copias diarias automáticas, la pre-migración permanece intacta y la copia previa no se daña ni queda incompleta

  @QA-PST-028 @P0 @componente @automatizada
  Escenario: Previsualización selectiva, resolución de conflictos e idempotencia sin duplicados ni envío a iglesia
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/backup.rs :: restore_preview_and_apply_handles_conflicts_selectivity_and_idempotence
    Dado un espacio local con canciones, repertorios con múltiples apariciones y conflictos frente a una copia
    Cuando se previsualiza, se resuelven conflictos con mantener, reemplazar o conservar ambas y se restaura dos veces seguidas
    Entonces muestra nuevos, idénticos y conflictos, exige decisión ante conflicto, conserva todas las relaciones y la segunda restauración no duplica elementos

  @QA-PST-029 @P0 @integración @automatizada
  Escenario: Variantes personales sin canción original se archivan desvinculadas, re-enlazan y promueven sin duplicar
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/backup.rs :: detached_variants_restore_without_base_song_relink_on_sync_and_promote_explicitly
    Dada una copia con una variante personal cuya canción compartida no está en local
    Cuando se restaura, luego reaparece la canción en caché de iglesia y otra variante desvinculada se promueve manualmente
    Entonces la variante restaurada no se pierde ni genera falsos duplicados, se re-enlaza por songId al volver la canción y puede convertirse en canción propia bajo demanda

  @QA-PST-030 @P0 @integración @automatizada
  Escenario: Restauración transaccional con recursos externos relocalizables y recuperación sin envíos automáticos
    # Entorno: Windows y Android; Rust/SQLite local con medios externos, sin servicios externos
    # Prueba: crates/songbook-store/src/backup.rs :: transactional_restore_handles_media_relocation_rollback_and_zero_outbox_writes
    Dado un almacén local con caché/cola previa y una copia con recursos embebidos y grandes ausentes
    Cuando se relocaliza un medio por SHA-256, se inducen un fallo en SQLite y un conflicto en el destino de un medio, y luego se restaura correctamente
    Entonces esos fallos dejan intactos la biblioteca y los recursos preexistentes y la restauración válida no añade operaciones a outbox ni sesiones

  @QA-PST-031 @P0 @integración @automatizada
  Escenario: Recuperación de base dañada conserva original con marca temporal, distingue causas y recupera sin bucle ni reemplazo silencioso
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/backup.rs :: damaged_database_preserves_original_distinguishes_causes_and_recovers_without_silent_reset
    # Prueba: apps/desktop/src-tauri/src/persistence.rs :: desktop_open_or_diagnose_handles_corrupt_json_and_sqlite_without_losing_data
    Dadas bases locales con archivo corrupto, truncado, versión incompatible, bloqueo o permisos insuficientes
    Cuando se diagnostica el arranque y se elige restaurar una copia verificada o iniciar un espacio local separado
    Entonces no confunde una base dañada con una instalación nueva, distingue la causa, conserva intacto el original en cuarentena e informa los límites de recuperación

  @QA-PST-032 @P0 @integración @automatizada
  Escenario: Actualización local v2 a v3 crea copia pre-migración, conserva entidades y revierte ante fallo
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/lib.rs :: sqlite_v2_to_v3_migration_preserves_all_entities_creates_premig_backup_and_rolls_back_on_error
    Dada una base SQLite local en versión anterior con canciones, autorías, referencias, repertorios, variantes, borradores y recuperación Turso
    Cuando falla la migración y luego se reintenta correctamente
    Entonces crea copia pre-migración, el fallo revierte sin cambios parciales y al completar conserva intactos UUID, revisiones, relaciones y borradores

  @QA-PST-033 @P0 @integración_de_sistemas @automatizada
  Escenario: Iglesias nuevas y legadas coexisten aisladas sin reasignar administradores ni aceptar identidades legadas en iglesias nuevas
    # Entorno: Migrador central libSQL y API workerd locales con datos sintéticos; nunca iglesias reales
    # Prueba: tools/turso/test/ecosystem.test.mjs :: legacy vs single_admin churches preserve model, reject automatic admin reassignment, and isolate legacy identities
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: legacy vs single_admin churches enforce identity isolation and prevent legacy cross-tenant escalation
    Dadas una iglesia legada existente y una iglesia nueva con modelo de administrador único
    Cuando se aplican las migraciones e intentan acceder identidades antiguas o promover segundos administradores
    Entonces las iglesias nuevas exigen administrador único, las legadas conservan su modelo sin reasignación automática y el aislamiento entre iglesias bloquea accesos cruzados

  @QA-PST-034 @P0 @integración @automatizada
  Escenario: Restauración local mantiene independencia de sincronización, revocaciones, colas bloqueadas y directo activo
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/backup.rs :: restore_preserves_sync_independence_revocations_blocked_queues_and_never_reactivates_credentials
    # Prueba: apps/desktop/src-tauri/src/backup.rs :: desktop_restore_during_live_projection_keeps_live_service_isolated_and_untouched
    Dado un entorno con sesión revocada, cola bloqueada, credenciales retiradas y una proyección en directo activa
    Cuando se restaura una copia local de biblioteca o se intenta sustituir el servicio en directo
    Entonces no envía operaciones ni restaura sesiones ni credenciales, respeta revocaciones/colas bloqueadas y el servicio en directo no se altera

  @QA-PST-035 @P1 @sistema @automatizada
  Escenario: Interfaz Fluent 2 y Material 3 para copias, previsualización de conflictos y recuperación ante base dañada
    # Entorno: WebView2 Windows y navegador con puente Rust/SQLite sintético
    # Prueba: apps/desktop/tests/e2e.mjs :: Copias de seguridad: crear copia cifrada, previsualizar conflictos, conservar preferencias y recuperar base dañada en WebView2
    # Prueba: apps/ensayo/tests/smoke.mjs :: Copias de seguridad M3: crear copia, previsualizar, resolver conflicto, variantes desvinculadas y recuperación ante SQLite dañada
    Dado un operador o músico en Desktop Windows o Ensayo
    Cuando crea una copia cifrada, inspecciona el manifiesto, resuelve conflictos en la previsualización o arranca ante una base SQLite dañada
    Entonces la UI guía paso a paso sin acciones sin implementar y preserva el archivo dañado en quarantine al recuperar

  @QA-PST-036 @P1 @sistema @automatizada
  Escenario: PWA offline respalda en IndexedDB/WASM sin promesas falsas de persistencia y recupera registro dañado
    # Entorno: Chromium y WebKit con Service Worker y IndexedDB aislados
    # Prueba: apps/ensayo/tests/web.mjs :: chromium: PWA copias .proyectabackup offline en IndexedDB/WASM, advertencia persistencia y recuperación ante registro dañado
    # Prueba: apps/ensayo/tests/web.mjs :: webkit: PWA copias .proyectabackup offline en IndexedDB/WASM, advertencia persistencia y recuperación ante registro dañado
    Dada la PWA Ensayo ejecutándose offline con IndexedDB
    Cuando muestra la advertencia de volatilidad del navegador, exporta o restaura una copia cifrada y arranca tras corromper el registro local
    Entonces genera y valida el archivo con WASM sin prometer copias automáticas locales y conserva el registro corrupto bajo corrupt-library-* al recuperar

  @QA-PST-037 @P0 @integración @automatizada
  Escenario: Matriz de resiliencia negativa ante copias vacías, repetidas, IDs duplicados, cuota IndexedDB, ENOSPC y compatibilidad entre versiones
    # Entorno: Rust/SQLite local + WASM + Playwright Chromium/WebKit aislados
    # Prueba: crates/core-engine/src/backup.rs :: rejects_duplicate_ids_and_supports_legacy_app_version_compatibility
    # Prueba: crates/songbook-store/src/backup.rs :: resilience_empty_repeated_no_space_reconnect_android_upgrade_and_external_media_errors
    # Prueba: apps/ensayo/tests/web.mjs :: chromium: PWA maneja QuotaExceededError en IndexedDB sin corrupción ni pérdida de datos
    # Prueba: apps/ensayo/tests/web.mjs :: webkit: PWA maneja QuotaExceededError en IndexedDB sin corrupción ni pérdida de datos
    Dadas condiciones adversas de biblioteca vacía, IDs duplicados, versiones heredadas, falta de espacio, fallo de medio externo, reconexión y límite de cuota IndexedDB
    Cuando se crean o restauran copias bajo cada fallo sintético determinista
    Entonces rechaza entradas inválidas o duplicadas, revierte cambios fallidos sin pérdida ni corrupción y mantiene compatibilidad hacia atrás

  @QA-PST-038 @P0 @integración @automatizada
  Escenario: Ida y vuelta semántica completa conserva biblioteca, relaciones, apariciones, variantes, servicio y preferencias entre plataformas
    # Entorno: Rust/SQLite local multiplataforma Desktop ↔ Ensayo Android
    # Prueba: crates/songbook-store/src/backup.rs :: semantic_roundtrip_equivalence_preserves_full_library_relations_variants_service_and_prefs
    Dada una biblioteca completa con canciones, repertorios repetidos por tono, variantes personales, servicio con medios y preferencias visuales
    Cuando se respalda con contraseña y se restaura en Windows Desktop y en Ensayo Android
    Entonces conserva equivalencia semántica y relaciones intactas sin duplicados al repetir, informando los elementos omitidos por plataforma





