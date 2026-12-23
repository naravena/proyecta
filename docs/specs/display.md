# SPEC-DISPLAY — Pantallas y monitorización

Estado: bloque 7 de S6 ratificado; aceptación física pendiente.

**Alcance:** Desktop Windows, asignación de salidas, radar y captura.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-DISPLAY-001 | observado | El operador recupera asignaciones inequívocas sin abrir salidas al iniciar ni enviar contenido al destino ambiguo. | QA-PRO-008, QA-PRO-010, QA-PRO-011, QA-PRO-012, QA-PRO-014, QA-PRO-015 |
| REQ-DISPLAY-002 | observado | El radar no solicita captura; la captura real es explícita, acotada y libera sus recursos al abandonarla o fallar. | QA-MON-001, QA-MON-002, QA-MON-003, QA-MON-004, QA-MON-005 |
| REQ-DISPLAY-003 | confirmado | Solo se recupera automáticamente una salida que estaba habilitada y reaparece con identidad inequívoca. En otros casos requiere intervención del operador y no se traslada a otra pantalla. | QA-PRO-008, QA-PRO-010, QA-PRO-012, QA-PRO-014 |
| REQ-DISPLAY-004 | confirmado | El radar funciona sin captura. La captura real se activa explícitamente, se limita al operador local, se detiene al salir y no se conserva ni se entrega por LAN o nube. | QA-MON-002, QA-MON-003, QA-MON-004 |
| REQ-DISPLAY-005 | confirmado | Los temas generales, por entrada y guardados son independientes; el escenario permite configurar acordes, notas y siguiente sin alterar el público. Cerrar el operador termina las salidas. | QA-PRO-026 |

## Evidencia y límites

[Adaptador de pantallas](../../apps/desktop/src-tauri/src/displays.rs), [captura](../../apps/desktop/src-tauri/src/capture.rs) y [protocolo físico](../DESKTOP-DISPLAYS.md).

P0: verificar reconexión, topologías, DPI, suspensión y apertura en pantalla física. Captura automatizada y píxeles sintéticos no prueban todas las topologías ni su coste.

## Ratificación S6 — bloque 7

Decisiones 3A y 4A. Las referencias comprueban partes del alcance; faltan la aceptación física en varias topologías y la comprobación directa de los límites de persistencia y exposición de captura.
