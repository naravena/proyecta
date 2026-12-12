# language: es
Característica: Biblia

  @QA-BIB-001 @P1 @componente @automatizada
  Escenario: Añadir un rango bíblico local al servicio
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/lib.rs :: offline_bible_module_adds_verse_range_as_separate_slides
    Dado un rango de versículos disponible sin Internet
    Cuando se añade el rango
    Entonces se obtienen las diapositivas del rango

  @QA-BIB-002 @P1 @componente @automatizada
  Escenario: Dividir una proyección bíblica larga sin truncar ni cambiar el directo
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/bible.rs :: bible_projection_splits_without_truncating_or_replacing_live
    Dado un rango largo y una diapositiva previa en directo
    Cuando se prepara el rango para proyectar
    Entonces se divide el texto completo y el directo sigue intacto

  @QA-BIB-003 @P1 @integración @automatizada
  Escenario: Importar y buscar una edición bíblica tras reabrir
    # Entorno: Windows; Rust/SQLite local, sin interfaz física
    # Prueba: apps/desktop/src-tauri/src/bible_store.rs :: bible_import_and_search_survive_reopen
    Dada una edición sintética y SQLite temporal
    Cuando se importa y se abre de nuevo la base para buscar
    Entonces la edición y los resultados siguen disponibles

  @QA-BIB-004 @P1 @integración @automatizada
  Escenario: Rechazar versículos duplicados sin cambios
    # Entorno: Windows; Rust/SQLite local, sin interfaz física
    # Prueba: apps/desktop/src-tauri/src/bible_store.rs :: bible_bad_input_does_not_change_storage
    Dado un archivo de edición sintética con un versículo repetido
    Cuando se intenta importar
    Entonces se informa del error y no se guarda ninguna edición

  @QA-BIB-005 @P1 @integración @bloqueada
  Escenario: Auditar la integridad del OSIS del propietario
    # Entorno: Windows; Rust/SQLite local, sin interfaz física; prueba ignorada por defecto, requiere OSIS autorizado
    # Prueba: apps/desktop/src-tauri/src/bible_store.rs :: bible_audit_owner_ntv
    Dado un archivo local autorizado que no se incluye en el repositorio
    Cuando se importa dos veces el mismo archivo y se consultan Salmos 1 y 2
    Entonces la importación es idempotente, se detectan las ausencias esperadas y la búsqueda distingue el capítulo indexado del ausente
