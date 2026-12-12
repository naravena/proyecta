# language: es
Característica: Importación

  @QA-IMP-001 @P1 @componente @automatizada
  Escenario: Importar ChordPro y conservar la tonalidad original
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/rehearsal.rs :: imports_chordpro_and_preserves_original_when_rehearsing
    Dada una partitura sintética en Do
    Cuando se importa, se lee dos semitonos arriba y se intenta reimportar
    Entonces la vista queda en Re sin cambiar el original, 13 semitonos se rechazan y no se duplica

  @QA-IMP-002 @P1 @componente @automatizada
  Escenario: Importación nativa atómica sin rutas privadas
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/rehearsal.rs :: native_import_is_atomic_preserves_ids_and_removes_device_paths
    Dado un archivo con canciones con UUID y una entrada inválida
    Cuando se intenta importar el archivo y luego se importa una canción válida con ruta local
    Entonces el lote inválido no guarda nada y la válida conserva su UUID sin la ruta

  @QA-IMP-003 @P1 @componente @automatizada
  Escenario: Exportar el cancionero LAN sin estado de proyección ni rutas
    # Entorno: Rust del adaptador Windows
    # Prueba: apps/desktop/src-tauri/src/lan.rs :: portable_songbook_excludes_paths_and_projection_state
    Dada una biblioteca con archivos locales y un servicio activo
    Cuando se genera el cancionero portátil
    Entonces se excluyen rutas locales y estado de proyección

  @QA-IMP-004 @P1 @componente @automatizada
  Escenario: Exportar y reabrir un servicio con imágenes
    # Entorno: Rust del adaptador Windows
    # Prueba: apps/desktop/src-tauri/src/lib.rs :: service_images_are_embedded_on_export_and_materialized_on_open
    Dado un servicio con imágenes locales sintéticas
    Cuando se exporta y vuelve a abrir en un almacenamiento temporal
    Entonces las imágenes se incluyen y se materializan al abrir

  @QA-IMP-005 @P1 @componente @automatizada
  Escenario: Aceptar solo enlaces LAN de Escenario locales
    # Entorno: Rust del adaptador Android, ejecutado en host
    # Prueba: apps/ensayo/src-tauri/src/lib.rs :: lan_download_only_accepts_local_stage_links
    Dados enlaces candidatos de Escenario y destinos no permitidos
    Cuando se valida el enlace de descarga
    Entonces solo se admiten los destinos locales previstos

  @QA-IMP-006 @P1 @integración @automatizada
  Escenario: Importar el cancionero histórico sin duplicarlo
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/initial-import.test.mjs :: real initial songbook imports 87 songs and 689 slides, then repeats without duplication
    Dado el fixture versionado y una base local vacía
    Cuando se importa el fixture y se vuelve a importar
    Entonces la primera carga contiene 87 canciones y 689 diapositivas y la segunda no duplica

  @QA-IMP-007 @P1 @integración @automatizada
  Escenario: Reimportar sin resucitar borrados ni pisar ediciones
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/initial-import.test.mjs :: reimport preserves later edits and deleted songs
    Dado un catálogo ya importado con una edición y un borrado posteriores
    Cuando se reimporta el mismo fixture
    Entonces se conservan la edición reciente y el borrado

  @QA-IMP-008 @P1 @integración @automatizada
  Escenario: Abortar una importación ambigua o interrumpida
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/initial-import.test.mjs :: ambiguous groups and a mid-import failure leave no partial song load
    Dado datos de importación con grupos ambiguos o fallo intermedio inducido
    Cuando se intenta cargar el catálogo
    Entonces no queda un cancionero parcial

  @QA-IMP-009 @P1 @integración @automatizada
  Escenario: Exportar e importar canciones sin pérdida ni duplicados
    # Entorno: UI Ensayo en Chromium; IPC Tauri simulado, bridge Rust/SQLite real; no dispositivo Android
    # Prueba: apps/ensayo/tests/smoke.mjs :: Importación y exportación: JSON (cancelar/error/éxito), duplicados, JSON roto, sourceMetadata y ChordPro
    Dado un catálogo sintético y una segunda base limpia
    Cuando se cancela o ejecuta la exportación y después se importan JSON roto, JSON exportado y ChordPro
    Entonces se rechaza JSON roto, la restauración conserva canciones, excluye credenciales y repertorios y el reintento no duplica
