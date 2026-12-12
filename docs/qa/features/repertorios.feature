# language: es
Característica: Repertorios

  @QA-REP-001 @P1 @componente @automatizada
  Escenario: Contar interpretaciones por entrada y no por diapositiva
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/lib.rs :: history_counts_song_entries_not_individual_slides
    Dado un servicio con entradas de canción de varias diapositivas
    Cuando se calcula el historial
    Entonces el conteo se basa en entradas y no infla las interpretaciones

  @QA-REP-002 @P1 @componente @automatizada
  Escenario: Convertir una publicación fijada sin cambiar el directo
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/publication.rs :: conversion_pins_music_repeats_and_key_without_touching_live
    Dada una publicación con revisiones, repetición y tono fijados
    Cuando se convierte en servicio de proyección
    Entonces se conservan música, orden, repeticiones y tono sin mutar el directo

  @QA-REP-003 @P1 @componente @automatizada
  Escenario: Rechazar publicaciones inconsistentes
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/publication.rs :: rejects_proposals_inconsistent_identity_order_revision_and_mode
    Dada una publicación candidata con identificadores, orden, modos o revisiones incoherentes
    Cuando se valida el contenido
    Entonces se rechazan las variantes inválidas del caso

  @QA-REP-004 @P1 @componente @automatizada
  Escenario: Tonos por aparición y borrado con integridad de referencias
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/rehearsal.rs :: repeated_song_has_independent_setlist_keys_and_delete_cleans_references
    Dada una canción en varias entradas de repertorio
    Cuando se guardan tonos distintos y se borra la canción
    Entonces los tonos son independientes y se limpian las referencias al borrar

  @QA-REP-005 @P1 @integración @automatizada
  Escenario: Publicación fijada conserva su procedencia tras reabrir
    # Entorno: Windows; Rust/SQLite local, sin interfaz física
    # Prueba: apps/desktop/src-tauri/src/persistence.rs :: publication_provenance_and_stable_production_survive_save_restart_and_other_connections
    Dado un servicio que deriva de un repertorio publicado
    Cuando se guarda, se reinicia y se comprueba desde otra conexión
    Entonces se conserva la procedencia y el estado de producción fijado

  @QA-REP-006 @P1 @integración @automatizada
  Escenario: Entradas repetidas mantienen tonos e identidad
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/schema.test.mjs :: repeated song entries keep independent absolute keys and deletion retains their identity
    Dadas dos entradas para una canción en un repertorio
    Cuando se guardan tonos distintos y se borra la canción
    Entonces las entradas conservan su identidad y sus tonos independientes

  @QA-REP-007 @P1 @integración @automatizada
  Escenario: Historial conserva el estado de la interpretación
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/schema.test.mjs :: recorded history retains song version, key, musician and part after later edits
    Dada una interpretación con versión, tono, músico y parte
    Cuando se editan los datos de referencia después de registrar
    Entonces el historial conserva los valores anteriores

  @QA-REP-008 @P1 @integración @automatizada
  Escenario: Repertorio repetido con tonos independientes tras reinicio
    # Entorno: UI Ensayo en Chromium; IPC Tauri simulado, bridge Rust/SQLite real; no dispositivo Android
    # Prueba: apps/ensayo/tests/smoke.mjs :: Repertorios: repeticiones por UUID, tonos independientes, reinicio real de SQLite y borrado
    Dado un repertorio con apariciones identificadas por UUID
    Cuando se asignan tonos, se ordenan entradas, se reinicia SQLite y se borra una aparición
    Entonces persisten orden y tonos y se conserva el resto de apariciones

  @QA-REP-009 @P1 @integración_de_sistemas @automatizada
  Escenario: Publicar con orden, repeticiones y revisiones fijadas
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd collaboration: member versioned publishing fixes order/repetitions/revisions; pending proposals and key escalation denied
    Dado un miembro con dos apariciones de una canción oficial
    Cuando publica en paralelo, edita luego la canción e intenta publicar una propuesta pendiente o imponer un tono
    Entonces solo queda una publicación ganadora que conserva orden y revisión y se rechazan las escaladas

  @QA-REP-010 @P1 @integración_de_sistemas @automatizada
  Escenario: Historial de interpretaciones sellado y corregible
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd history: event participants, interpretation UUID idempotency, legitimate repetitions, immutable sealing and corrections
    Dado un evento con participantes y canción oficial
    Cuando se repite una confirmación, se confirma otra UUID y se anula la primera
    Entonces hay dos interpretaciones, una corrección separada y se conservan los datos originales del evento
