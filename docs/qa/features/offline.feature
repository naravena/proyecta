# language: es
Característica: Offline

  @QA-OFF-013 @P0 @integración @parcial
  Escenario: La revocación oculta la caché y conserva los borradores sin reenviar la cola
    # Entorno: Rust/SQLite local y PWA Chromium con workerd/libSQL; aceptación física pendiente
    # Prueba: crates/songbook-store/src/api.rs :: revocation_quarantines_existing_operations_without_discarding_the_draft
    # Prueba: crates/songbook-store/src/collaboration.rs :: revoked_session_stops_sync_and_requires_relogin_preserving_local_data
    # Prueba: apps/ensayo/tests/local-api.test.mjs :: PWA y API local: revocar conserva borradores y bloquea el reenvío tras iniciar sesión
    Dada una sesión con cancionero compartido en caché y cambios locales en cola
    Cuando se detecta la revocación
    Entonces se oculta la caché sin borrarla y los borradores se conservan
    Y la cola anterior no se reenvía automáticamente
    Y el integrante puede usar solo este dispositivo sin bloquear el almacén local

  @QA-OFF-001 @P0 @integración @automatizada
  Escenario: Una edición offline sobrevive a un pull conflictivo
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/cloud.rs :: offline_edits_survive_pull_and_require_explicit_conflict_resolution
    Dada una edición local sin sincronizar y una versión remota incompatible
    Cuando se aplica el pull
    Entonces la edición se conserva y se exige resolución explícita

  @QA-OFF-002 @P0 @integración @automatizada
  Escenario: Un ACK tardío no descarta una edición más reciente
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/cloud.rs :: late_acknowledgement_never_discards_a_newer_local_edit
    Dada una operación pendiente y una edición posterior
    Cuando llega el ACK de la operación anterior
    Entonces la edición reciente permanece

  @QA-OFF-003 @P0 @integración @automatizada
  Escenario: Un borrado remoto no descarta cambios offline
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/cloud.rs :: cloud_delete_does_not_silently_discard_an_offline_edit
    Dada una edición local pendiente y un tombstone remoto
    Cuando se aplica la sincronización
    Entonces la edición local no desaparece silenciosamente

  @QA-OFF-004 @P0 @integración @automatizada
  Escenario: Desconectar conserva las canciones y elimina el token
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/cloud.rs :: disconnect_keeps_songs_and_forgets_the_token
    Dado un catálogo local con conexión configurada
    Cuando se desconecta la cuenta
    Entonces las canciones siguen disponibles y el token se elimina

  @QA-OFF-005 @P0 @integración @automatizada
  Escenario: Bloquear un guardado con versión obsoleta tras pull
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/cloud.rs :: stale_open_editor_becomes_a_conflict_if_a_background_pull_advanced_the_version
    Dado un editor abierto y una versión remota posterior
    Cuando avanza la versión en segundo plano y se intenta guardar
    Entonces se registra un conflicto en vez de sobreescribir

  @QA-OFF-006 @P0 @sistema @automatizada
  Esquema del escenario: PWA offline con cambio de Service Worker en <motor>
    # Entorno: PWA en Chromium y WebKit; WASM/IndexedDB/SW reales, HTTP simulado cuando aplica; no dispositivo físico
    # Prueba: apps/ensayo/tests/web.mjs :: chromium: PWA offline, IndexedDB, bóveda cifrada y actualización de Service Worker
    # Prueba: apps/ensayo/tests/web.mjs :: webkit: PWA offline, IndexedDB, bóveda cifrada y actualización de Service Worker
    Dado un contexto <motor> con IndexedDB y caché propias
    Cuando se usa la aplicación offline, se guarda en la bóveda y se actualiza el Service Worker
    Entonces se puede recuperar el estado mediante IndexedDB y la actualización no borra los datos verificados

    Ejemplos:
      | motor |
      | Chromium |
      | WebKit |

  @QA-OFF-007 @P0 @aceptación @manual
  Escenario: Actualizar Android sin perder el estado
    # Entorno: Android físico
    Dado un Android con APK previa de la misma firma y una biblioteca sintética
    Cuando se instala el candidato encima de la versión anterior
    Entonces se conservan la sesión y la biblioteca

  @QA-OFF-009 @P1 @sistema @automatizada
  Esquema del escenario: Conexión y aviso web adaptados al diseño en <motor>
    # Entorno: PWA en Chromium y WebKit; no dispositivo físico
    # Prueba: apps/ensayo/tests/web.mjs :: chromium: conexión web y aviso de actualización respetan el diseño
    # Prueba: apps/ensayo/tests/web.mjs :: webkit: conexión web y aviso de actualización respetan el diseño
    Dado que se abre la pantalla de conexión web
    Cuando se activa el tema oscuro
    Entonces las acciones de archivo aparecen agrupadas y explican que la exportación no incluye repertorios
    Y el aviso de actualización utiliza los colores del tema oscuro

    Ejemplos:
      | motor |
      | Chromium |
      | WebKit |

  @QA-OFF-010 @P1 @sistema @automatizada
  Esquema del escenario: Barra de transposición del lector en <motor>
    # Entorno: PWA en Chromium y WebKit; no dispositivo físico
    # Prueba: apps/ensayo/tests/web.mjs :: chromium: lector adapta la barra de transposición a móvil y tablet
    # Prueba: apps/ensayo/tests/web.mjs :: webkit: lector adapta la barra de transposición a móvil y tablet
    Dado un lector con una canción sintética
    Cuando se usan tamaños de móvil y tablet con temas claro y oscuro
    Entonces hay una sola pareja de controles de transposición en una barra visible

    Ejemplos:
      | motor |
      | Chromium |
      | WebKit |

  @QA-OFF-011 @P1 @sistema @automatizada
  Escenario: Visor y control PWA con red simulada en iPhone WebKit
    # Entorno: WebKit emulado; HTTP interceptado, no Safari ni LAN física
    # Prueba: apps/ensayo/tests/pwa-lan-acceptance.mjs :: iPhone WebKit: rechaza enlaces públicos o alterados sin enviar solicitudes
    # Prueba: apps/ensayo/tests/pwa-lan-acceptance.mjs :: iPhone WebKit: control avanza y restaura pantalla negra
    # Prueba: apps/ensayo/tests/pwa-lan-acceptance.mjs :: iPhone WebKit: visor escenario muestra acordes y no envía órdenes
    # Prueba: apps/ensayo/tests/pwa-lan-acceptance.mjs :: iPhone WebKit: visor no pierde contenido al cambiar orientación y tema
    # Prueba: apps/ensayo/tests/pwa-lan-acceptance.mjs :: iPhone WebKit: conexión interrumpida informa y recupera
    Dado un dispositivo emulado y una conexión sintética
    Cuando se usan el visor y el control o se interrumpe la conexión
    Entonces se respeta el rol, se muestra la proyección y se informa de la desconexión

  @QA-OFF-008 @P0 @aceptación @pendiente
  Escenario: PWA instalada en Safari sin conexión
    # Entorno: iPhone físico
    Dado un iPhone con la PWA de aceptación instalada y datos sintéticos
    Cuando se corta la red, se reabre y después se recupera la conexión
    Entonces la aplicación sigue leyendo los datos locales y no pierde la cola

  @QA-OFF-012 @P1 @integración @automatizada
  Escenario: Ensayo mantiene control/visor LAN y selector ChordPro tras alinear Android
    # Entorno: Rust/SQLite local y UI Ensayo en Chromium; IPC Tauri simulado
    # Prueba: apps/ensayo/src-tauri/src/lan.rs :: accepted_windows_socket_inherits_nonblocking_mode
    # Prueba: apps/ensayo/src-tauri/src/lan.rs :: bad_request_diagnostic_never_exposes_untrusted_response
    # Prueba: apps/ensayo/src-tauri/src/lan.rs :: desktop_remote_actions_match_windows_lan_contract
    # Prueba: apps/ensayo/src-tauri/src/lan.rs :: expired_remote_link_is_rejected_by_real_http
    # Prueba: apps/ensayo/src-tauri/src/lan.rs :: lan_state_distinguishes_invalid_response_from_connection_failure
    # Prueba: apps/ensayo/src-tauri/src/lan.rs :: parses_remote_and_stage_local_links_and_blocks_unsafe_origins
    # Prueba: apps/ensayo/src-tauri/src/lan.rs :: read_only_state_recovers_from_repeated_windows_would_block
    # Prueba: apps/ensayo/src-tauri/src/lan.rs :: real_http_state_and_action_use_expected_contract
    # Prueba: apps/ensayo/src-tauri/src/lan.rs :: stage_and_invalid_control_commands_never_reach_network
    # Prueba: apps/ensayo/src-tauri/src/lan.rs :: state_does_not_retry_other_400_or_authorization_failure
    # Prueba: apps/ensayo/src-tauri/src/lan.rs :: viewer_snapshot_exposes_outputs_and_respects_stage_vs_remote_notes
    # Prueba: apps/ensayo/src-tauri/src/lib.rs :: songbook_download_enforces_streaming_size_limit
    # Prueba: crates/songbook-store/src/cloud.rs :: offline_queue_survives_reopening_with_the_same_operation
    # Prueba: apps/ensayo/tests/smoke.mjs :: Servidor estático, tema persistente y diseño responsive (200% texto / 48px)
    Dado Proyecta Ensayo con soporte nativo LAN y selector de archivos ChordPro
    Cuando se conectan enlaces de Control o Escenario y se consulta la vista
    Entonces se respetan el modo de solo lectura, la estabilidad de sondeo y la compatibilidad de selector en Android
