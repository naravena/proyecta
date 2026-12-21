# SPEC-LIVE — Proyección y sesiones activas

Estado: S7.3 implementada y comprobada localmente; aceptación física pendiente.

**Alcance:** Desktop y salida pública. Privacidad LAN en LAN.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-LIVE-001 | confirmado | Seleccionar o preparar contenido en preview no cambia el directo; la sincronización en nube y la consulta de contenido remoto no cambian automáticamente el servicio activo. La navegación explícita LAN autorizada se rige por REQ-LIVE-007. | QA-PRO-003, QA-PST-002, QA-SIN-027, QA-REP-002, QA-PRO-020 |
| REQ-LIVE-002 | observado | El operador navega por diapositivas y apariciones sin salirse del servicio; el negro público conserva la posición. | QA-PRO-001, QA-PRO-002, QA-PRO-004, QA-PRO-005, QA-PRO-006, QA-PRO-007 |
| REQ-LIVE-003 | observado | Una corrección contextual de diapositiva no equivale a editar la canción de biblioteca. | QA-PRO-018, QA-PRO-019 |
| REQ-LIVE-004 | confirmado | El proyeccionista puede guardar una corrección de letra solo en el servicio activo y mostrarla al público mediante una acción explícita. Guardarla no cambia por sí sola la salida pública ni el catálogo de la iglesia; tampoco altera acordes ni tono. | QA-PRO-025 |
| REQ-LIVE-005 | confirmado | Navegar no reordena el servicio. Una reordenación explícita de secciones futuras conserva la diapositiva activa. Una publicación posterior no sustituye automáticamente lo que está en directo. | QA-PRO-021 |
| REQ-LIVE-006 | confirmado | Para canciones, la salida pública muestra letra sin acordes ni tono; escenario sigue el arreglo activo del servicio, no la variante personal que alguien consulta. El estado público y el mando público no reciben acordes, tono, notas ni avisos privados. | QA-PRO-021 |
| REQ-LIVE-007 | confirmado | Repetir, saltar o cambiar de sección mediante una orden explícita del director autorizado en Ensayo actualiza automáticamente proyección pública, escenario, dispositivos musicales y operador Desktop, sin confirmación del proyeccionista. Desktop conserva la autoridad y el operador puede intervenir manualmente. Consultar una canción o preparar preview no envía órdenes. | QA-PRO-020, QA-PRO-022, QA-PRO-024 |
| REQ-LIVE-008 | confirmado | Editar acordes o tono del servicio activo actualiza solo las salidas musicales autorizadas, sin mover la diapositiva ni cambiar la salida pública. La navegación del director no puede levantar el negro ni anular la parada de emergencia. | QA-PRO-021, QA-PRO-022 |

## Evidencia y límites

S7.3 sustituye cualquier exigencia anterior de confirmación del proyeccionista para una orden explícita de navegación del director. No elimina la acción pública explícita de REQ-LIVE-004 para publicar una corrección de letra. Según el [contrato LAN S7.3](../../contracts/live-director-lan-v1.md), sobre la misma revisión gana la primera orden válida. La segunda se rechaza sin reintento automático y el operador puede actuar sobre la revisión vigente. Negro y parada conservan la prioridad.

[ADR de producción](../adr/ADR-006.md), [dominio](../../crates/core-engine/src/lib.rs) y [adaptador](../../apps/desktop/src-tauri/src/lib.rs).

## Ratificación S6 — bloque 5

Fuente: el usuario eligió 1A, 2A y 3A. Editar para futuros servicios es una
acción distinta. Las pruebas actuales de edición contextual, conversión y
privacidad cubren partes, no el flujo completo de edición y aplicación
explícita ni el escenario con variantes de miembro. No se aprobó reemplazar
una sesión activa cargando otra publicación. La aceptación física no se
infiere de CDP.
