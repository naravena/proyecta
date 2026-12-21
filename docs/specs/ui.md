# SPEC-UI — Interfaz y accesibilidad

Estado: bloque 9 de S6 ratificado para el alcance indicado.

**Alcance:** Desktop y UI compartida Android/PWA; no declara conformidad WCAG.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-UI-001 | observado | Los mandos principales permanecen utilizables con espacio reducido; el tema elegido se conserva. | QA-PST-022, QA-PRO-017, QA-OFF-009 |
| REQ-UI-002 | observado | El espacio colaborativo permite navegar por sus secciones sin guardar incidentalmente. | QA-IGL-005 |
| REQ-UI-003 | confirmado | Los flujos críticos de Desktop son utilizables con teclado y foco visible. En Ensayo y PWA, los controles de acceso, selección y lectura tienen nombres accesibles y son utilizables con texto ampliado y lector de pantalla. | QA-ACC-001, QA-ACC-002, QA-ACC-003 |

## Evidencia y límites

[Construcción PWA](../ENSAYO_WEB.md), [UI Ensayo](../../apps/ensayo/web/) y [fuente colaborativa](../../apps/shared-web/collaboration.js).

Pendiente de QA: concretar combinaciones asistivas representativas y criterios medibles por cliente.

## Ratificación S6 — bloque 9

Decisión 3A. Priorizar acceso, selección de canción, navegación del lector y operación del directo según el cliente. No implica certificación ni el cumplimiento de todas las combinaciones asistivas.
