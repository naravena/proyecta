# SPEC-LIVE — Proyección y sesiones activas

Estado: bloque 5 de S6 ratificado; cambios pendientes de implementación y cobertura.

**Alcance:** Desktop y salida pública. Privacidad LAN en LAN.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-LIVE-001 | confirmado | Seleccionar o preparar contenido en preview no cambia el directo; una actualización remota no cambia automáticamente el servicio activo. | QA-PRO-003, QA-PST-002, QA-SIN-027, QA-REP-002 |
| REQ-LIVE-002 | observado | El operador navega por diapositivas y apariciones sin salirse del servicio; el negro público conserva la posición. | QA-PRO-001, QA-PRO-002, QA-PRO-004, QA-PRO-005, QA-PRO-006, QA-PRO-007 |
| REQ-LIVE-003 | observado | Una corrección contextual de diapositiva no equivale a editar la canción de biblioteca. | QA-PRO-018, QA-PRO-019 |
| REQ-LIVE-004 | confirmado | El proyeccionista puede guardar una corrección de letra solo en el servicio activo y mostrarla al público mediante una acción explícita. Guardarla no cambia por sí sola la salida pública ni el catálogo de la iglesia; tampoco altera acordes ni tono. | — |
| REQ-LIVE-005 | confirmado | El orden del servicio activo se conserva. El operador puede saltar a una diapositiva existente y volver a la secuencia sin reordenarla. Una publicación posterior no sustituye automáticamente lo que está en directo. | — |
| REQ-LIVE-006 | confirmado | Para canciones, la salida pública muestra letra sin acordes ni tono; escenario sigue el arreglo fijado para el servicio. Consultar una variante personal no cambia el escenario compartido. El estado público y el mando público no reciben acordes, tono, notas ni avisos privados. | — |

## Evidencia y límites

[ADR de producción](../adr/ADR-006.md), [dominio](../../crates/core-engine/src/lib.rs) y [adaptador](../../apps/desktop/src-tauri/src/lib.rs).

## Ratificación S6 — bloque 5

Fuente: el usuario eligió 1A, 2A y 3A. Editar para futuros servicios es una
acción distinta. Las pruebas actuales de edición contextual, conversión y
privacidad cubren partes, no el flujo completo de edición y aplicación
explícita ni el escenario con variantes de miembro. No se aprobó reemplazar
una sesión activa cargando otra publicación. La aceptación física no se
infiere de CDP.
