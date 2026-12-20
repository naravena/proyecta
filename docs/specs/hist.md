# SPEC-HIST — Historial e interpretaciones

Estado: bloque 6 de S6 ratificado; cobertura directa pendiente donde se indica.

**Alcance:** Historial local Desktop e interpretaciones confirmadas en API y UI colaborativa.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-HIST-001 | observado | El historial local distingue apariciones y no contabiliza cada diapositiva como una nueva canción. | QA-REP-001, QA-REP-007 |
| REQ-HIST-002 | confirmado | Una interpretación requiere confirmación explícita independiente de proyectar. | — |
| REQ-HIST-003 | observado | Una confirmación sella datos del evento y participantes, admite repeticiones legítimas y se anula sin borrar el registro original. | QA-REP-010 |
| REQ-HIST-004 | confirmado | Las interpretaciones se registran manualmente, una por aparición real. Proyectar o publicar la lista no genera registros confirmados ni precarga una confirmación desde el historial de proyección. | — |
| REQ-HIST-005 | confirmado | Cada interpretación registra quién cantó y el tono realmente usado; si el tono no se conoce, se muestra como desconocido. Repeticiones reales se registran por separado y cambios posteriores de preferencias no reescriben el historial. | QA-CAN-017 |
| REQ-HIST-006 | confirmado | Un integrante autorizado puede confirmar interpretaciones del grupo. Puede anular quien las registró o un director o administrador autorizado; la anulación conserva el registro original. | QA-REP-010 |
| REQ-HIST-007 | confirmado | El historial confirmado se consulta dentro de la iglesia con los permisos de ámbito, separado del historial de proyección; se puede consultar por canción o cantante. Por ahora no se añade exportación ni caducidad automática. | — |

## Evidencia y límites

[Modelo Desktop](../../crates/core-engine/src/lib.rs), [UI compartida](../../apps/shared-web/collaboration.js) y [contrato](../../contracts/README.md).

## Ratificación S6 — bloque 6

Fuente: el usuario eligió 1A, 2A, 3A y 4A. La API ya registra el tono y
participantes; queda por comprobar la identificación explícita de quién cantó,
la consulta por cantante y la separación de proyección y confirmación de
extremo a extremo. La prueba vinculada verifica confirmación por miembro y
anulación por autor; no cubre toda la matriz de permisos. La idempotencia por
identificador evita duplicar reintentos, pero no identifica dos registros
manuales de la misma actuación. No se aprobó deduplicar automáticamente,
porque podría borrar repeticiones legítimas.
