# SPEC-REP — Repertorios, publicaciones y eventos

Estado: línea base observada con invariantes ratificadas donde se indica.

**Alcance:** Ensayo, Desktop y API; distingue repertorio local, borrador colaborativo y publicación.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-REP-001 | observado | Cada aparición local conserva orden, identidad y tonalidad propia, incluso si se repite la canción o se reabre el repertorio. | QA-REP-004, QA-REP-006, QA-REP-008, QA-PST-021 |
| REQ-REP-002 | confirmado | La publicación fija orden, repeticiones, tonos y revisiones oficiales; convertirla a un servicio conserva procedencia y rechaza incoherencias. | QA-REP-002, QA-REP-003, QA-REP-005, QA-REP-009 |
| REQ-REP-003 | observado | Los eventos compartidos se limitan al grupo; participantes y repertorios no pueden referenciar elementos ajenos a ese ámbito. | QA-GRU-001, QA-GRU-002, QA-REP-009, QA-REP-010 |

## Evidencia y límites

[Modelo musical](../../crates/core-engine/src/rehearsal.rs), [conversión](../../crates/core-engine/src/publication.rs) y [API colaborativa](../../apps/api/src/sync/collaboration.ts).

Pendiente: definir promoción de repertorio local a borrador compartido, y alcance de edición/importación desde cada cliente. La conversión de dominio no implica disponibilidad en todas las interfaces.
