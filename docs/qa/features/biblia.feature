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
  Escenario: Dividir una proyección bíblica larga sin duplicar la referencia ni cambiar el directo
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/bible.rs :: bible_projection_splits_without_truncating_or_replacing_live
    Dado un rango largo y una diapositiva previa en directo
    Cuando se prepara el rango para proyectar
    Entonces se divide el texto completo conservando la referencia únicamente en la etiqueta y manteniendo el directo intacto

  @QA-BIB-003 @P1 @integración @automatizada
  Escenario: Importar y buscar una edición bíblica tras reabrir
    # Entorno: Windows; Rust/SQLite local, sin interfaz física
    # Prueba: apps/desktop/src-tauri/src/bible_store.rs :: bible_import_and_search_survive_reopen
    Dada una edición sintética y SQLite temporal
    Cuando se importa y se abre de nuevo la base para buscar
    Entonces la edición y los resultados siguen disponibles

  @QA-BIB-004 @P1 @integración @automatizada
  Escenario: Rechazar duplicados, capítulos vacíos o JSON malformado sin cambiar las ediciones
    # Entorno: Windows; Rust/SQLite local, sin interfaz física
    # Prueba: apps/desktop/src-tauri/src/bible_store.rs :: bible_bad_input_does_not_change_storage
    Dada una edición instalada y un archivo sintético con versículo repetido, capítulo vacío o JSON malformado
    Cuando se intenta importar
    Entonces se informa del error, no se guarda ninguna edición nueva y la anterior sigue disponible

  @QA-BIB-005 @P1 @integración @bloqueada
  Escenario: Auditar la integridad del OSIS del propietario
    # Entorno: Windows; Rust/SQLite local, sin interfaz física; prueba ignorada por defecto, requiere OSIS autorizado
    # Prueba: apps/desktop/src-tauri/src/bible_store.rs :: bible_audit_owner_ntv
    Dado un archivo local autorizado que no se incluye en el repositorio
    Cuando se importa dos veces el mismo archivo y se consultan Salmos 1 y 2
    Entonces la importación es idempotente, se detectan las ausencias esperadas y la búsqueda distingue el capítulo indexado del ausente

  @QA-BIB-006 @P0 @integración @automatizada
  Escenario: Avanzar por los versículos existentes de una edición incompleta
    # Entorno: Windows; SQLite local en memoria con una edición sintética
    # Prueba: apps/desktop/src-tauri/src/bible_store.rs :: bible_order_crosses_gaps_chapters_and_books_without_renumbering
    Dada una edición con versículos, capítulos y libros ausentes
    Cuando se navega en ambos sentidos por el orden de la edición
    Entonces solo se devuelven identificadores existentes y se respetan los límites sin renumerar

  @QA-BIB-007 @P0 @componente @automatizada
  Escenario: Proyectar un pasaje espontáneo sin modificar el servicio ni la pantalla negra
    # Entorno: núcleo Rust; sin ventanas ni base externa
    # Prueba: crates/core-engine/src/bible.rs :: spontaneous_bible_live_preserves_preview_and_black_and_bounds_fragments
    Dado un servicio con vista previa y pantalla pública negra
    Cuando se proyecta un versículo largo y se recorren sus fragmentos
    Entonces se conserva la vista previa y el negro y no se avanza a otra entrada del servicio

  @QA-BIB-008 @P0 @sistema @automatizada
  Escenario: Operar selección y lectura bíblica en una ventana nativa
    # Entorno: Windows interactivo o CI con integridad Medium; CDP, WebView2 y base local sintética aislada
    # Prueba: apps/desktop/tests/e2e.mjs :: Biblia: vista previa, doble clic, rangos, fragmentos y lectura aislada en WebView2
    Dadas dos traducciones sintéticas con un versículo largo, huecos y 17 versículos consecutivos de Génesis 1
    Cuando se selecciona con clic y modificadores, se proyecta con doble clic o Enter y se navega con flechas y botones
    Entonces se distinguen selección, fragmentos y versículos, y el texto en edición o la otra traducción no alteran el directo
    Y la lectura avanza de Génesis 1:1 a 1:17 y retrocede sin volver a proyectar
    Y la búsqueda Gn 1:1-17 muestra el rango, el selector cambia la vista previa y los versículos largos se ajustan a su fila

  @QA-BIB-009 @P0 @integración @automatizada
  Escenario: Revertir la edición e índice ante un fallo durante la importación
    # Entorno: SQLite sintético con fallo inyectado al insertar el segundo versículo
    # Prueba: apps/desktop/src-tauri/src/bible_store.rs :: bible_interrupted_import_rolls_back_edition_and_search_index
    Dada una edición instalada y otra edición sintética válida
    Cuando se interrumpe la escritura de un versículo de la nueva edición y se reintenta
    Entonces el intento fallido no deja libros ni entradas de búsqueda parciales y el reintento instala una sola edición
