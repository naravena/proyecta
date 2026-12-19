# SPEC-SONG — Cancionero, acordes y transposición

Estado: línea base observada con invariantes ratificadas donde se indica.

**Alcance:** Desktop, Ensayo y API.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-SONG-001 | observado | La transposición conserva letra, formato compatible y acordes con bajos o extensiones; cambiar el tono de lectura no reescribe el original. | QA-CAN-001, QA-CAN-002, QA-CAN-003, QA-CAN-009, QA-CAN-010, QA-OFF-010 |
| REQ-SONG-002 | observado | El cancionero local permite crear, buscar y leer sin duplicar envíos ni mostrar resultados obsoletos. | QA-CAN-007, QA-CAN-008 |
| REQ-SONG-003 | observado | La propuesta conserva el original hasta su decisión; las revisiones publicadas y referencias históricas se protegen frente a papelera y purga. | QA-CAN-004, QA-CAN-005, QA-CAN-006, QA-CAN-011 |

## Evidencia y límites

[Núcleo musical](../../crates/core-engine/src/rehearsal.rs), [acciones de API](../../apps/api/src/sync/songbook.ts) y [contrato](../../contracts/README.md).

Pendiente: ratificar cuándo corresponde edición oficial directa por un miembro frente a propuesta y aprobación. La existencia de ambos caminos no resuelve esa política.
