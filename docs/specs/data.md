# SPEC-DATA — Persistencia, intercambio y migraciones

Estado: línea base observada con invariantes ratificadas donde se indica.

**Alcance:** SQLite nativo, IndexedDB y migración central; formatos de canción y servicio.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-DATA-001 | observado | Reabrir formatos compatibles preserva datos; un guardado fallido, obsoleto o malformado no reemplaza silenciosamente un estado válido. | QA-PST-001, QA-PST-003, QA-PST-004, QA-PST-005, QA-PST-006 |
| REQ-DATA-002 | observado | Migrar conserva identificadores, respalda el origen y permite recuperar o reintentar sin importar parcialmente ni sobrescribir datos previos. | QA-PST-007, QA-PST-008, QA-PST-009, QA-PST-010, QA-PST-011, QA-PST-012, QA-PST-013, QA-PST-014, QA-PST-015, QA-PST-016, QA-PST-017, QA-PST-018, QA-PST-019, QA-PST-020, QA-OFF-007 |
| REQ-DATA-003 | observado | Importación y exportación conservan música y recursos compatibles; un origen ambiguo, inválido o repetido no causa duplicados ni cambios parciales. | QA-IMP-001, QA-IMP-002, QA-IMP-004, QA-IMP-006, QA-IMP-007, QA-IMP-008, QA-IMP-009 |

## Evidencia y límites

[Persistencia Desktop](../../apps/desktop/src-tauri/src/persistence.rs), [migrador central](../../tools/turso/migrations.mjs) y [migraciones](../../database/migrations/).

No asumir que el respaldo de canciones contiene repertorios. La restauración sintética no prueba actualización de APK firmada ni restauración remota.
