# SPEC-REP — Repertorios, publicaciones y eventos

Estado: bloque 4 de S6; lista del servicio y publicación fija ratificadas.

**Alcance:** Ensayo, Desktop y API; distingue repertorio local, borrador colaborativo y publicación.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-REP-001 | observado | Cada aparición local conserva orden, identidad y tonalidad propia, incluso si se repite la canción o se reabre el repertorio. | QA-REP-004, QA-REP-006, QA-REP-008, QA-PST-021 |
| REQ-REP-002 | confirmado | La publicación fija orden, repeticiones, tonos y revisiones de las canciones; convertirla a un servicio conserva procedencia y rechaza incoherencias. | QA-REP-002, QA-REP-003, QA-REP-005, QA-REP-009 |
| REQ-REP-003 | observado | Los eventos compartidos se limitan al grupo; participantes y repertorios no pueden referenciar elementos ajenos a ese ámbito. | QA-GRU-001, QA-GRU-002, QA-REP-009, QA-REP-010 |
| REQ-REP-004 | confirmado | El director o encargado del servicio prepara una lista para ese día y elige qué letra, estructura, acordes y tono se usarán en cada aparición. Las variantes personales no cambian por sí solas la lista del equipo. | QA-CAN-016 |
| REQ-REP-005 | confirmado | Al publicar la lista quedan fijados la letra, el orden interno de la canción, los acordes y el tono elegidos, además del orden y las repeticiones del repertorio. El proyeccionista puede avanzar diapositiva a diapositiva siguiendo ese orden. | QA-REP-002, QA-REP-009, QA-PRO-004 |
| REQ-REP-006 | confirmado | Las alternativas musicales se manejan como versiones de miembro que coexisten, no como borradores que compiten por un arreglo oficial. La lista del servicio selecciona el material que usará el equipo. | QA-CAN-012, QA-CAN-016 |

## Evidencia y límites

[Modelo musical](../../crates/core-engine/src/rehearsal.rs), [conversión](../../crates/core-engine/src/publication.rs) y [API colaborativa](../../apps/api/src/sync/collaboration.ts).

La conversión de dominio no implica disponibilidad en todas las interfaces.

## Ratificación S6 — bloque 4

La API actual fija una revisión musical oficial y distingue borradores
colaborativos. El objetivo ratificado separa versiones de miembro y lista
del servicio. Falta precisar cómo incorporar listas locales, quién asigna al
encargado y qué alcance tienen la edición y la publicación desde cada cliente.
La decisión sobre versiones de miembro no implica borrar borradores existentes
ni convertir automáticamente repertorios locales. La corrección urgente en una
sesión activa se trata en proyección.
