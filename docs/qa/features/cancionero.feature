# language: es
Característica: Cancionero

  @QA-CAN-001 @P1 @componente @automatizada
  Escenario: Transponer acordes extendidos, bajos y solfeo
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/rehearsal.rs :: transposes_extended_chords_slash_bass_and_solfege_without_touching_prose
    Dada una carta con acordes extendidos, inversiones y prosa
    Cuando se transpone en distintas notaciones
    Entonces D/F# sube a E/G#, Bbmaj7/D baja a Abmaj7/C y la prosa no cambia

  @QA-CAN-002 @P1 @componente @automatizada
  Esquema del escenario: Composición e inversa de una transposición normalizada
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/rehearsal.rs :: transpose_composition_and_inverse_preserve_normalized_chord_charts
    Dadas cartas normalizadas en sostenidos y bemoles
    Cuando se aplican sucesivamente <primero> y <segundo> semitonos y se prueba el inverso del primer desplazamiento
    Entonces la composición coincide con el desplazamiento suma y el inverso reconstruye la carta de partida

    Ejemplos:
      | primero | segundo |
      | -12 | 12 |
      | -7 | 3 |
      | 0 | 0 |
      | 5 | 7 |

  @QA-CAN-003 @P1 @componente @automatizada
  Escenario: Transponer líneas de acordes del formato legado
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/rehearsal.rs :: transposes_legacy_comment_chord_rows_without_touching_lyrics
    Dada una carta con filas de acordes marcadas con doble barra y líneas de letra
    Cuando se sube un semitono, se aplica el inverso y se prueba cero
    Entonces cambian solo los acordes previstos y se recupera el formato sin cambiar la letra

  @QA-CAN-004 @P1 @integración @automatizada
  Escenario: Editar una propuesta sin cambiar el original
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/collaboration.rs :: proposal_edits_preserve_existing_metadata_and_legacy_chart_without_mutating_source
    Dada una canción con metadatos y acordes legados
    Cuando se edita una propuesta de la canción
    Entonces se preservan metadatos y formato y no se muta el original

  @QA-CAN-005 @P1 @integración @automatizada
  Escenario: Una propuesta tiene una decisión inmutable y acotada
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/ecosystem.test.mjs :: proposals and decisions are immutable, single-decision, workspace scoped; audit append-only
    Dadas propuestas de una iglesia en la base de prueba
    Cuando se intenta cambiar o duplicar una decisión o cruzar iglesias
    Entonces se rechazan las mutaciones y la auditoría solo admite anexos

  @QA-CAN-006 @P1 @integración @automatizada
  Escenario: Bóveda, tono personal y propuestas en la UI compartida
    # Entorno: UI compartida Windows/Android en Chromium; IPC simulado y bridge Rust/SQLite real
    # Prueba: apps/desktop/tests/collaboration.mjs :: Bóveda Rust/SQLite real, tono personal aislado, propuestas XSS, confirmaciones y móvil/tablet
    Dado perfiles y canciones sintéticos en un bridge Rust SQLite
    Cuando se cambia tono personal, se revisan propuestas y se bloquean perfiles
    Entonces el tono personal queda aislado y los textos de propuestas no ejecutan contenido activo

  @QA-CAN-007 @P1 @integración @automatizada
  Escenario: Catálogo inicial e historial sin respuestas tardías
    # Entorno: UI Ensayo en Chromium; IPC Tauri simulado, bridge Rust/SQLite real; no dispositivo Android
    # Prueba: apps/ensayo/tests/smoke.mjs :: Catálogo inicial: canción de ejemplo, historial atrás/adelante y descarte de respuesta tardía
    Dado un catálogo con canción de ejemplo
    Cuando se navega atrás y adelante y llega una respuesta anterior fuera de orden
    Entonces la vista conserva el estado más reciente

  @QA-CAN-008 @P1 @integración @automatizada
  Escenario: Crear y buscar canciones sin duplicar envíos
    # Entorno: UI Ensayo en Chromium; IPC Tauri simulado, bridge Rust/SQLite real; no dispositivo Android
    # Prueba: apps/ensayo/tests/smoke.mjs :: Catálogo: creación, bloqueo de doble envío, XSS, búsqueda y validación de formulario
    Dado el formulario de creación sobre SQLite temporal
    Cuando se guarda, se prueba un doble envío, se busca y se introduce contenido inválido o activo
    Entonces no se duplica la creación, se valida el formulario y el texto activo no se ejecuta

  @QA-CAN-009 @P1 @integración @automatizada
  Escenario: Lector conserva la última transposición y el formato legado
    # Entorno: UI Ensayo en Chromium; IPC Tauri simulado, bridge Rust/SQLite real; no dispositivo Android
    # Prueba: apps/ensayo/tests/smoke.mjs :: Lector: transposición fuera de orden, formato legado //, sin inferencia de tono, fuente y notas
    Dadas canciones con y sin tono y filas de acordes heredadas
    Cuando se cambia transposición, tamaño y visualización de notas
    Entonces se ignoran resultados tardíos y se conserva la lectura del formato sin inferir un tono ausente

  @QA-CAN-010 @P1 @contrato @automatizada
  Escenario: Límites musicales del adaptador WASM
    # Entorno: PWA; WASM real y puente Rust local según el caso
    # Prueba: apps/ensayo/tests/wasm.mjs :: Contrato musical: acordes y límites de transposición y repertorio
    Dada una canción ChordPro sintética en WASM real
    Cuando se transpone dos semitonos y se prueban −13, 13 y 30 y un repertorio sin nombre
    Entonces resulta D con bajo C sostenido en el acorde final y se rechazan los valores y repertorio inválidos

  @QA-CAN-011 @P1 @integración_de_sistemas @automatizada
  Escenario: Propuestas, revisiones y papelera con historial protegido
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd songbook: explicit audited self-approval, stale proposals, decisions, trash/restore and restricted purge
    Dado un cancionero compartido con propuestas y canciones
    Cuando se prueban autoaprobación explícita, carrera de revisiones, devolución, papelera, restauración y purga
    Entonces se audita la autoaprobación, no se acepta una revisión obsoleta y no se purga historial protegido

  @QA-CAN-012 @P0 @integración_de_sistemas @pendiente
  Escenario: Las variantes de dos autores no modifican la letra ni el arreglo fijado
    # Entorno: dos integrantes y servicio activo con canción sintética, API y clientes locales
    Dada una canción compartida con una revisión fijada en el servicio activo
    Cuando dos integrantes guardan arreglos distintos para la misma canción
    Entonces cada integrante conserva su arreglo y no cambian la letra, el original, el escenario fijado ni la salida pública

  @QA-CAN-013 @P0 @integración_de_sistemas @pendiente
  Escenario: Las preferencias de dos cantantes no se convierten en interpretaciones
    # Entorno: API y clientes locales con dos cantantes sintéticos
    Dada una canción con tono original y una aparición con tono fijado
    Cuando cada cantante guarda una preferencia distinta para la canción
    Entonces se conservan ambos tonos, el original y la aparición no cambian, y no se añade una interpretación al historial

  @QA-CAN-014 @P0 @componente @automatizada
  Escenario: Los acordes no se desplazan a líneas distintas tras editar la letra
    # Entorno: núcleo Rust; revisión de anclajes sin interfaz ni API
    # Prueba: crates/core-engine/src/catalog.rs :: arrangement_tracks_unchanged_lines_not_positions_or_duplicate_text
    Dada una letra con líneas repetidas y arreglos con inversiones y extensiones
    Cuando se reordena una línea intacta, se reescribe otra y se reemplaza una tercera por un texto idéntico con otro identificador
    Entonces solo la línea intacta conserva su fila de acordes y las demás quedan para revisión sin perder contenido

  @QA-CAN-015 @P0 @integración_de_sistemas @automatizada
  Escenario: El detalle de catálogo no expone revisiones entre iglesias
    # Entorno: API workerd/libSQL local con dos iglesias sintéticas
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd catalog exposes compatibility revisions only to members of the song church
    Dada una canción guardada por el administrador de una iglesia
    Cuando se consulta desde esa iglesia, otra iglesia y sin sesión
    Entonces solo la primera recibe la canción y su autor de catálogo

  @QA-CAN-016 @P0 @integración_de_sistemas @automatizada
  Escenario: Variantes privadas con control concurrente, copia y adopción
    # Entorno: workerd/libSQL locales; dos dispositivos y grupos sintéticos
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd private variants preserve authors, concurrent revisions, copy provenance and group scope
    Dada una canción con arreglos de dos autores y dos sesiones de uno de ellos
    Cuando se reintenta una escritura, compiten dos ediciones, se copia una revisión y el administrador la adopta con permiso
    Entonces solo gana una edición concurrente, no hay fuga por el feed, la copia queda independiente y la adopción no altera la letra ni las variantes

  @QA-CAN-017 @P0 @integración_de_sistemas @automatizada
  Escenario: Tonos de cantante independientes y atribuidos en la API
    # Entorno: workerd/libSQL locales; no lector ni repertorio activo
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd singer preferences are independent, attributed and not performances
    Dados dos cantantes del mismo grupo
    Cuando guardan sus tonos y el administrador cambia uno explícitamente
    Entonces se preserva el otro, se atribuye el cambio delegado y no cambian la canción ni el historial
