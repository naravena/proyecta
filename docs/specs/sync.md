# SPEC-SYNC — Sincronización y recuperación offline

Estado: línea base observada con invariantes ratificadas donde se indica.

**Alcance:** Desktop, Ensayo y API; compatibilidad directa Android separada.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-SYNC-001 | confirmado | Guardar sin red conserva cambios; el ACK tardío, conflicto o borrado remoto no descarta trabajo local. Los conflictos incompatibles se resuelven explícitamente. | QA-OFF-001, QA-OFF-002, QA-OFF-003, QA-OFF-004, QA-OFF-005, QA-SIN-002, QA-SIN-003, QA-SIN-006, QA-SIN-007, QA-SIN-008, QA-SIN-009, QA-SIN-011, QA-SIN-012, QA-SIN-022 |
| REQ-SYNC-002 | confirmado | Un reintento autorizado de la misma escritura no duplica efectos; un lote fallido no aplica parcialmente sus operaciones. | QA-SIN-001, QA-SIN-005, QA-SIN-010, QA-SIN-013, QA-SIN-014, QA-SIN-018 |
| REQ-SYNC-003 | confirmado | Descarga y recuperación se limitan al ámbito autorizado y nunca sustituyen la copia local por un snapshot incompleto. | QA-SIN-004, QA-SIN-015, QA-SIN-016, QA-SIN-024, QA-SIN-025, QA-SIN-027 |
| REQ-SYNC-004 | observado | El envío explícito usa la revisión observada y conserva procedencia sin duplicar canciones ni reenviar copias obsoletas. | QA-SIN-017, QA-SIN-019, QA-SIN-020, QA-SIN-021, QA-SIN-023 |
| REQ-SYNC-005 | observado | La descarga informa del progreso sin bloquear; Ensayo mantiene canciones disponibles offline y restaura el último perfil activo cuando procede. | QA-SIN-026, QA-SIN-028, QA-OFF-006, QA-OFF-007, QA-OFF-008 |

## Evidencia y límites

[ADR offline](../adr/ADR-005.md), [contrato](../../contracts/README.md), [cliente nativo](../../crates/songbook-store/src/api.rs) y [adaptador PWA](../../apps/ensayo/web/adapters/collaboration.js).

Pendiente de decisión: cuándo retirar Turso directo y cómo migrar conexiones y borradores heredados. Safari instalado y la interoperabilidad física no se extrapolan de WebKit o workerd.
