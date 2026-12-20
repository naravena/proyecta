# SPEC-SYNC — Sincronización y recuperación offline

Estado: política de conflicto, publicación offline y recuperación heredada ratificada en S7.2; implementación pendiente.

**Alcance:** Desktop, Ensayo y API; compatibilidad directa Android separada.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-SYNC-001 | confirmado | Guardar sin red conserva cambios; el ACK tardío, conflicto o borrado remoto no descarta trabajo local. Los conflictos incompatibles se resuelven explícitamente. | QA-OFF-001, QA-OFF-002, QA-OFF-003, QA-OFF-004, QA-OFF-005, QA-SIN-002, QA-SIN-003, QA-SIN-006, QA-SIN-007, QA-SIN-008, QA-SIN-009, QA-SIN-011, QA-SIN-012, QA-SIN-022, QA-SIN-029 |
| REQ-SYNC-002 | confirmado | Un reintento autorizado de la misma escritura no duplica efectos; un lote fallido no aplica parcialmente sus operaciones. | QA-SIN-001, QA-SIN-005, QA-SIN-010, QA-SIN-013, QA-SIN-014, QA-SIN-018 |
| REQ-SYNC-003 | confirmado | Descarga y recuperación se limitan al ámbito autorizado y nunca sustituyen la copia local por un snapshot incompleto. | QA-SIN-004, QA-SIN-015, QA-SIN-016, QA-SIN-024, QA-SIN-025, QA-SIN-027 |
| REQ-SYNC-004 | observado | El envío explícito usa la revisión observada y conserva procedencia sin duplicar canciones ni reenviar copias obsoletas. | QA-SIN-017, QA-SIN-019, QA-SIN-020, QA-SIN-021, QA-SIN-023 |
| REQ-SYNC-005 | observado | La descarga informa del progreso sin bloquear; Ensayo mantiene canciones disponibles offline y restaura el último perfil activo cuando procede. | QA-SIN-026, QA-SIN-028, QA-OFF-006, QA-OFF-007, QA-OFF-008 |
| REQ-SYNC-006 | confirmado | La sincronización conserva variantes musicales de distintos miembros de una canción sin que una reemplace a otra ni a la letra o estructura compartidas. Copiar una variante es voluntario y modifica solo la variante propia. | QA-CAN-016 |
| REQ-SYNC-007 | confirmado | Al hacerse efectiva la revocación del acceso a la iglesia, no se permiten nuevas descargas, actualizaciones ni envíos a sus recursos. La aplicación conserva las canciones y recursos que ya se copiaron al espacio local del dispositivo. | QA-PER-006, QA-OFF-013 |
| REQ-SYNC-008 | confirmado | Retirar Turso directo como vía de conexión en el cambio a la nueva experiencia; la conexión compartida usa HTTPS. No se requiere un periodo de convivencia. | QA-SIN-011, QA-SIN-030 |
| REQ-SYNC-009 | confirmado | Las sesiones multidispositivo de REQ-ID-012 comparten la identidad y no duplican recursos personales. Recursos compartidos, preferencias locales, estado temporal del lector y estado de proyección no son intercambiables: vincular un dispositivo no transfiere el control del directo ni altera el servicio activo. | — |

## Evidencia y límites

[ADR offline](../adr/ADR-005.md), [contrato](../../contracts/README.md), [cliente nativo](../../crates/songbook-store/src/api.rs) y [adaptador PWA](../../apps/ensayo/web/adapters/collaboration.js).

## Inventario inicial de retirada del transporte directo

- [Persistencia heredada](../../crates/songbook-store/src/cloud.rs): `cloud_binding` identifica conexión y dispositivo, `cloud_config` contiene credencial y estado, y `cloud_songs` guarda revisión base, cambios pendientes, identificador de operación y conflicto. En la recuperación hay que considerar altas, ediciones y borrados pendientes, además de la biblioteca visible; exportar solo las canciones visibles no basta.
- [Adaptador Android](../../apps/ensayo/src-tauri/src/lib.rs) tiene los comandos de conexión, sincronización y conflicto directo; [Ensayo web](../../apps/ensayo/web/connections.js) presenta ese flujo. El crate [turso-sync](../../crates/turso-sync/) también contiene cliente HTTPS y reconciliación usados por el almacén: retirar el transporte directo no equivale a eliminar el crate completo. Turso sigue siendo persistencia de la API.
- Verificar con una base sintética actualizada que se conservan biblioteca, bases, operaciones pendientes y conflictos, también tras interrumpir y reintentar la actualización. Mantener la credencial privada fuera de recuperación/exportación, sin borrar datos reales, enviar colas heredadas a HTTPS ni buscar contenido remoto no disponible localmente.

## Ratificación S7.2

- **Conflicto (3A):** conservar la edición local incompatible y la revisión remota. El autor puede aceptar la remota, reaplicar la local o editar sobre la revisión actual; comprobar de nuevo la revisión base antes de escribir.
- **Publicación offline (5B):** una edición guardada expresamente para compartir se publica al reconectar si la revisión base sigue vigente y la operación continúa autorizada. No equivale a publicar borradores locales ni a reenviar una cola bloqueada al recuperar acceso.
- **Turso directo (11A):** conservar biblioteca y mostrar los cambios y conflictos heredados en una recuperación local visible. No reenviar la cola ni publicar automáticamente; compartir después exige una nueva acción explícita.

## Ratificación S6 — bloque 3

- **REQ-SYNC-006:** el sistema actual sincroniza una revisión musical oficial, no variantes independientes por miembro. La convivencia evita conflictos entre miembros distintos, no dos escrituras sobre la misma variante. Se conserva la regla ratificada de no perder cambios ni resolver conflictos incompatibles por última escritura. No se aprobó cambiar el momento de publicación de letra y estructura.
- **REQ-SYNC-007 (ratificación S7.1-F/G):** al detectar la revocación se preservan las copias propias y los borradores quedan visibles en solo lectura. Se oculta la caché compartida y se conserva la cola bloqueada; recuperar el acceso no la reenvía automáticamente. No se promete detectar la revocación sin red.
- **REQ-SYNC-008:** la conexión directa sigue implementada. «Retirar de inmediato» significa que no habrá transición de transportes en el producto objetivo; S6 no toca credenciales, despliegues ni datos locales. Inventariar y preservar los datos existentes al implementar la retirada.
- Safari instalado y la interoperabilidad física no se extrapolan de WebKit o workerd.
