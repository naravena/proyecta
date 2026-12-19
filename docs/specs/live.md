# SPEC-LIVE — Proyección y sesiones activas

Estado: línea base observada con invariantes ratificadas donde se indica.

**Alcance:** Desktop y salida pública. Privacidad LAN en LAN.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-LIVE-001 | confirmado | Seleccionar o preparar contenido en preview no cambia el directo; una actualización remota no cambia automáticamente el servicio activo. | QA-PRO-003, QA-PST-002, QA-SIN-027, QA-REP-002 |
| REQ-LIVE-002 | observado | El operador navega por diapositivas y apariciones sin salirse del servicio; el negro público conserva la posición. | QA-PRO-001, QA-PRO-002, QA-PRO-004, QA-PRO-005, QA-PRO-006, QA-PRO-007 |
| REQ-LIVE-003 | observado | Una corrección contextual de diapositiva no equivale a editar la canción de biblioteca. | QA-PRO-018, QA-PRO-019 |

## Evidencia y límites

[ADR de producción](../adr/ADR-006.md), [dominio](../../crates/core-engine/src/lib.rs) y [adaptador](../../apps/desktop/src-tauri/src/lib.rs).

Pendiente: definir qué edición explícita, si alguna, puede aplicar una publicación posterior a un servicio ya activo. No inferir aceptación física de CDP.
