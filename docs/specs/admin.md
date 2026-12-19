# SPEC-ADMIN — Administración y website

Estado: línea base observada con invariantes ratificadas donde se indica.

**Alcance:** Portal privado, contenido público y backoffice de plataforma en Ensayo.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-ADMIN-001 | observado | El portal privado solo consulta y exporta evidencias autorizadas, sin ejecutar contenido activo de los informes. | QA-WEB-101, QA-WEB-102, QA-WEB-104, QA-WEB-106, QA-WEB-107 |
| REQ-ADMIN-002 | observado | El backoffice de iglesias y claves temporales requiere autorización de plataforma y sus rutas no se almacenan en la caché offline. | QA-WEB-108, QA-WEB-109 |

## Evidencia y límites

[Website](../../apps/website/README.md), [API](../../contracts/openapi.yaml) y [Service Worker](../../apps/ensayo/web/sw.js).

La actualización de snapshots desde CI es soporte técnico del portal, no requisito de usuario independiente.
