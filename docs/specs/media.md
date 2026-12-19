# SPEC-MEDIA — Biblia, medios y servicios

Estado: línea base observada con invariantes ratificadas donde se indica.

**Alcance:** Desktop, módulos locales y transporte multimedia de proyección.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-MEDIA-001 | observado | Importar y buscar una edición bíblica no depende de la nube; duplicados inválidos no alteran lo guardado y se puede navegar por ediciones incompletas. | QA-BIB-003, QA-BIB-004, QA-BIB-005, QA-BIB-006 |
| REQ-MEDIA-002 | observado | Seleccionar o proyectar un pasaje espontáneo conserva el servicio y el negro; la división en diapositivas conserva referencia y posición. | QA-BIB-001, QA-BIB-002, QA-BIB-007, QA-BIB-008 |
| REQ-MEDIA-003 | observado | El archivo multimedia local se reproduce sin sustituir el servicio y los avisos obsoletos del transporte no cambian su estado actual. | QA-PRO-009, QA-PRO-013, QA-PRO-016 |

## Evidencia y límites

[Biblia local](../../apps/desktop/src-tauri/src/bible_store.rs), [medios](../../apps/desktop/src-tauri/src/media.rs) y [formato bíblico](../BIBLE-MODULE.md).

OSIS autorizado sigue bloqueado por su fixture externo. Multimedia en monitor físico sigue pendiente.
