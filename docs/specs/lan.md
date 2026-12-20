# SPEC-LAN — Control remoto y escenario

Estado: bloque 7 de S6 ratificado; aceptación física pendiente.

**Alcance:** Desktop servidor, clientes de mando/visor y traspaso de cancionero por LAN.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-LAN-001 | confirmado | Notas y avisos privados nunca aparecen en proyección ni en el mando público; escenario no recibe avisos exclusivos de proyección y sigue operativo durante el negro público. | QA-ESC-001, QA-ESC-002, QA-ESC-003, QA-ESC-004, QA-ESC-005, QA-ESC-007 |
| REQ-LAN-002 | confirmado | Mando y escenario funcionan en la red local sin Internet; los enlaces de escenario se limitan a destinos LAN admitidos. | QA-ESC-006, QA-IMP-005, QA-OFF-011, QA-OFF-012 |
| REQ-LAN-003 | observado | El traspaso LAN del cancionero no entrega estado de producción, historial ni rutas privadas. | QA-IMP-003 |
| REQ-LAN-004 | confirmado | Mando y visor usan enlaces distintos, limitados a su función y válidos solo mientras el operador mantiene abierta esa sesión LAN. No requieren una cuenta de iglesia ni Internet. | QA-ESC-009 |
| REQ-LAN-005 | confirmado | Al desconectarse se indica la pérdida de conexión y se desactiva el mando. Al volver a la misma sesión, el cliente recupera su estado actual sin reenviar acciones atrasadas. | QA-ESC-010 |
| REQ-LAN-006 | confirmado | Desktop valida la sesión LAN activa y el rol para cada orden del director musical. El mando público y el visor no heredan ese permiso; no se necesita Internet ni sincronización en nube. | QA-ESC-008 |
| REQ-LAN-007 | confirmado | Las órdenes tienen identidad y revisión base; Desktop aplica cada intención como máximo una vez, rechaza órdenes obsoletas y registra el actor del último cambio aceptado. Al reconectar se recupera el estado autoritativo, sin reenviar órdenes pendientes. | QA-PRO-022, QA-ESC-008, QA-PRO-024 |

## Evidencia y límites

[Adaptador LAN](../../apps/desktop/src-tauri/src/lan.rs), [modelo](../../crates/core-engine/src/lib.rs) y [aceptación](../STAGING.md).

Pendiente: ejecutar LAN aislada con segundo dispositivo y comprobar privacidad extremo a extremo. Entorno simulado no valida configuración de red, escáner ni permisos del SO.

## Ratificación S6 — bloque 7

Decisiones 1A y 2A. Queda por comprobar cierre e invalidación efectiva de enlaces, reconexión entre dispositivos físicos y ausencia de órdenes atrasadas; la evidencia simulada anterior no cubre el flujo completo.
