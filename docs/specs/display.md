# SPEC-DISPLAY — Pantallas y monitorización

Estado: línea base observada con invariantes ratificadas donde se indica.

**Alcance:** Desktop Windows, asignación de salidas, radar y captura.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-DISPLAY-001 | observado | El operador recupera asignaciones inequívocas sin abrir salidas al iniciar ni enviar contenido al destino ambiguo. | QA-PRO-008, QA-PRO-010, QA-PRO-011, QA-PRO-012, QA-PRO-014, QA-PRO-015 |
| REQ-DISPLAY-002 | observado | El radar no solicita captura; la captura real es explícita, acotada y libera sus recursos al abandonarla o fallar. | QA-MON-001, QA-MON-002, QA-MON-003, QA-MON-004, QA-MON-005 |

## Evidencia y límites

[Adaptador de pantallas](../../apps/desktop/src-tauri/src/displays.rs), [captura](../../apps/desktop/src-tauri/src/capture.rs) y [protocolo físico](../DESKTOP-DISPLAYS.md).

P0: verificar reconexión, topologías, DPI, suspensión y apertura en pantalla física. Captura automatizada y píxeles sintéticos no prueban todas las topologías ni su coste.
