# SPEC-DATA — Persistencia, intercambio y migraciones

Estado: bloque 8 de S6 ratificado; respaldo y restauración nuevos pendientes.

**Alcance:** SQLite nativo, IndexedDB y migración central; formatos de canción y servicio.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-DATA-001 | observado | Reabrir formatos compatibles preserva datos; un guardado fallido, obsoleto o malformado no reemplaza silenciosamente un estado válido. | QA-PST-001, QA-PST-003, QA-PST-004, QA-PST-005, QA-PST-006 |
| REQ-DATA-002 | observado | Migrar conserva identificadores, respalda el origen y permite recuperar o reintentar sin importar parcialmente ni sobrescribir datos previos. | QA-PST-007, QA-PST-008, QA-PST-009, QA-PST-010, QA-PST-011, QA-PST-012, QA-PST-013, QA-PST-014, QA-PST-015, QA-PST-016, QA-PST-017, QA-PST-018, QA-PST-019, QA-PST-020, QA-PST-023, QA-OFF-007 |
| REQ-DATA-003 | observado | Importación y exportación conservan música y recursos compatibles; un origen ambiguo, inválido o repetido no causa duplicados ni cambios parciales. | QA-IMP-001, QA-IMP-002, QA-IMP-004, QA-IMP-006, QA-IMP-007, QA-IMP-008, QA-IMP-009 |
| REQ-DATA-004 | confirmado | Además de exportar canciones, se puede respaldar el espacio local: canciones propias, repertorios, variantes propias y recursos asociados recuperables. El respaldo excluye credenciales, sesiones, caché de iglesia e historial compartido. | — |
| REQ-DATA-005 | confirmado | Restaurar incorpora lo nuevo, omite lo idéntico y pide decisión ante contenidos en conflicto; un archivo inválido no aplica cambios parciales. Restaurar no envía datos a la iglesia. | — |
| REQ-DATA-006 | confirmado | Si la base local no se puede abrir, se conserva el original. Se ofrece restaurar una copia verificada o iniciar un espacio local separado, indicando los límites de recuperación y sin reemplazar el original en silencio. | — |
| REQ-DATA-007 | confirmado | El modelo de administrador único y de integrantes exclusivos por iglesia se aplica a iglesias nuevas. Las iglesias ya existentes conservan su modelo de identidad y administración; no se reasignan identidades ni administradores automáticamente. | — |

## Evidencia y límites

[Persistencia Desktop](../../apps/desktop/src-tauri/src/persistence.rs), [migrador central](../../tools/turso/migrations.mjs) y [migraciones](../../database/migrations/).

No asumir que el respaldo de canciones contiene repertorios. La restauración sintética no prueba actualización de APK firmada ni restauración remota.


## Ratificación S6 — bloque 8

Fuente: decisiones 1B, 2A, 3A y 4C. La coexistencia de modelos administrativos
no concede acceso a datos de otra iglesia. S7 debe probar el límite entre
iglesias nuevas y existentes, incluida una identidad legada que intente entrar
en una iglesia nueva. Aún no se definió una conversión voluntaria de iglesias
existentes. El respaldo nuevo no está cubierto por exportar canciones ni por
la recuperación manual de una base legada.
