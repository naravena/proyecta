# SPEC-HIST — Historial e interpretaciones

Estado: línea base observada con invariantes ratificadas donde se indica.

**Alcance:** Historial local Desktop e interpretaciones confirmadas en API y UI colaborativa.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-HIST-001 | observado | El historial local distingue apariciones y no contabiliza cada diapositiva como una nueva canción. | QA-REP-001, QA-REP-007 |
| REQ-HIST-002 | confirmado | Una interpretación requiere confirmación explícita independiente de proyectar. | — |
| REQ-HIST-003 | observado | Una confirmación sella datos del evento y participantes, admite repeticiones legítimas y se anula sin borrar el registro original. | QA-REP-010 |

## Evidencia y límites

[Modelo Desktop](../../crates/core-engine/src/lib.rs), [UI compartida](../../apps/shared-web/collaboration.js) y [contrato](../../contracts/README.md).

Pendiente: política de retención y exportación del historial local, y si debe existir una propuesta explícita de confirmación a partir del historial. No se sincronizan envíos al directo como interpretaciones confirmadas.
