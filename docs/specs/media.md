# SPEC-MEDIA — Biblia, medios y servicios

Estado: bloque 9 de S6 ratificado para el alcance indicado.

**Alcance:** Desktop, módulos locales y transporte multimedia de proyección.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-MEDIA-001 | observado | Importar y buscar una edición bíblica no depende de la nube; duplicados inválidos no alteran lo guardado y se puede navegar por ediciones incompletas. | QA-BIB-003, QA-BIB-004, QA-BIB-005, QA-BIB-006 |
| REQ-MEDIA-002 | observado | Seleccionar o proyectar un pasaje espontáneo conserva el servicio y el negro; la división en diapositivas conserva referencia y posición. | QA-BIB-001, QA-BIB-002, QA-BIB-007, QA-BIB-008 |
| REQ-MEDIA-003 | observado | El archivo multimedia local se reproduce sin sustituir el servicio y los avisos obsoletos del transporte no cambian su estado actual. | QA-PRO-009, QA-PRO-013, QA-PRO-016 |
| REQ-MEDIA-004 | confirmado | Desktop importa y consulta módulos bíblicos locales sin Internet. Proyectar un pasaje espontáneo no sustituye el servicio ni quita el negro público. No se añade un catálogo bíblico de iglesia. | QA-BIB-002, QA-BIB-003, QA-BIB-004, QA-BIB-005, QA-BIB-006, QA-BIB-007, QA-BIB-008, QA-BIB-009 |
| REQ-MEDIA-005 | confirmado | Si un medio no está disponible, se identifica al operador, que puede omitirlo o volver a localizarlo sin perder el servicio. Los avisos técnicos no se muestran al público. | QA-PRO-023, QA-PRO-024 |

## Evidencia y límites

[Biblia local](../../apps/desktop/src-tauri/src/bible_store.rs), [medios](../../apps/desktop/src-tauri/src/media.rs) y [formato bíblico](../BIBLE-MODULE.md).

OSIS autorizado sigue bloqueado por su fixture externo. Multimedia en monitor físico sigue pendiente.

## Ratificación S6 — bloque 9

Decisiones 1A y 2A. Falta cobertura del flujo completo de medio ausente y aceptación multimedia física. El OSIS autorizado sigue dependiendo de su archivo de prueba.
