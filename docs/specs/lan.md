# SPEC-LAN — Control remoto y escenario

Estado: línea base observada con invariantes ratificadas donde se indica.

**Alcance:** Desktop servidor, clientes de mando/visor y traspaso de cancionero por LAN.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-LAN-001 | confirmado | Notas y avisos privados nunca aparecen en proyección ni en el mando público; escenario no recibe avisos exclusivos de proyección y sigue operativo durante el negro público. | QA-ESC-001, QA-ESC-002, QA-ESC-003, QA-ESC-004, QA-ESC-005, QA-ESC-007 |
| REQ-LAN-002 | confirmado | Mando y escenario funcionan en la red local sin Internet; los enlaces de escenario se limitan a destinos LAN admitidos. | QA-ESC-006, QA-IMP-005, QA-OFF-011, QA-OFF-012 |
| REQ-LAN-003 | observado | El traspaso LAN del cancionero no entrega estado de producción, historial ni rutas privadas. | QA-IMP-003 |

## Evidencia y límites

[Adaptador LAN](../../apps/desktop/src-tauri/src/lan.rs), [modelo](../../crates/core-engine/src/lib.rs) y [aceptación](../STAGING.md).

Pendiente: ejecutar LAN aislada con segundo dispositivo y comprobar privacidad extremo a extremo. Entorno simulado no valida configuración de red, escáner ni permisos del SO.
