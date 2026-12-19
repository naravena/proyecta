# SPEC-ID — Identidad, iglesias y permisos

Estado: línea base observada con invariantes ratificadas donde se indica.

**Alcance:** Desktop, Ensayo y API; no incluye registro público.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-ID-001 | confirmado | El servidor autoriza cada operación según identidad, iglesia y grupo; no se filtran datos ni se elevan permisos al cambiar de contexto. | QA-IGL-001, QA-IGL-003, QA-IGL-004, QA-GRU-001, QA-GRU-002, QA-PER-002, QA-AUT-023 |
| REQ-ID-002 | observado | Una invitación caduca, no se reutiliza y permite vincular un perfil autorizado; revocar sesión o dispositivo detiene acceso y permite reautenticar. | QA-INT-001, QA-INT-002, QA-AUT-024, QA-AUT-025, QA-AUT-026, QA-AUT-028, QA-AUT-029, QA-IGL-002 |
| REQ-ID-003 | observado | El acceso administrativo protege el alta inicial y permite recuperación autorizada sin exponer altas públicas ni sustituir claves ya emitidas al reintentar. | QA-AUT-002, QA-AUT-003, QA-AUT-004, QA-AUT-005, QA-AUT-006, QA-AUT-007, QA-AUT-010, QA-AUT-011, QA-AUT-012, QA-AUT-013, QA-AUT-014 |
| REQ-ID-004 | observado | La gestión de integrantes respeta versiones y protege propietario, último administrador y cambios fuera de alcance. | QA-PER-001, QA-PER-003, QA-PER-004, QA-INT-003 |
| REQ-ID-005 | observado | Los perfiles legados se conservan; el desbloqueo y la persistencia de sesión dependen del cliente. Bloquear un perfil no desactiva la biblioteca local. | QA-AUT-001, QA-AUT-008, QA-AUT-009, QA-AUT-015, QA-AUT-016, QA-AUT-017, QA-AUT-018, QA-AUT-019, QA-AUT-020, QA-AUT-021, QA-AUT-022, QA-AUT-027 |

## Evidencia y límites

[ADR de identidad](../adr/ADR-004.md), [OpenAPI](../../contracts/openapi.yaml), [cuentas](../../apps/api/src/accounts.ts), [autorización](../../apps/api/src/permissions.ts) y [recursos](../../apps/api/src/resources.ts).

La bóveda manual es compatibilidad, no requisito universal. La prueba de App Links cubre generación y UI simulada; la asociación HTTPS, APK firmada y apertura por el SO requieren evidencia independiente.
