# SPEC-ADMIN — Administración y website

Estado: bloque 9 de S6 ratificado para el alcance indicado.

**Alcance:** Portal privado, contenido público y backoffice de plataforma en Ensayo.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-ADMIN-001 | observado | El portal privado solo consulta y exporta evidencias autorizadas, sin ejecutar contenido activo de los informes. | QA-WEB-101, QA-WEB-102, QA-WEB-104, QA-WEB-106, QA-WEB-107 |
| REQ-ADMIN-002 | observado | El backoffice de iglesias y claves temporales requiere autorización de plataforma y sus rutas no se almacenan en la caché offline. | QA-WEB-108, QA-WEB-109 |
| REQ-ADMIN-003 | confirmado | El superadministrador restablece desde el backoffice las contraseñas de las cuentas autorizadas según REQ-ID-011. Entrega la credencial al usuario por el medio que acuerde con el administrador de iglesia solicitante, como correo o teléfono. Proyecta no necesita enviar esos mensajes automáticamente. | QA-WEB-110 |
| REQ-ADMIN-004 | confirmado | El portal técnico y el backoffice de iglesias permanecen separados: acceso a evidencias técnicas no autoriza la gestión de integrantes o credenciales, y administrar una iglesia no concede acceso a evidencias privadas. | QA-WEB-109, QA-WEB-110, QA-WEB-111 |

## Evidencia y límites

[Website](../../apps/website/README.md), [API](../../contracts/openapi.yaml) y [Service Worker](../../apps/ensayo/web/sw.js).

La actualización de snapshots desde CI es soporte técnico del portal, no requisito de usuario independiente.

## Ratificación S6 — bloque 9

**Ampliación ratificada S7.1-H:** el superadministrador puede restablecer las cuentas que ya tienen contraseña con verificación humana, clave temporal, cambio obligatorio, revocación de sesiones y auditoría. Los perfiles vinculados sin contraseña no reciben una nueva.

Decisiones 4 y 5A. El reset actual solo cubre administradores con credencial: usa una clave temporal con caducidad, cambio obligatorio, revocación y auditoría. La entrega humana no requiere guardar correo, teléfono ni clave en registros. Para ampliar el alcance, validar destinatario y canal, y conservar las protecciones existentes; no convertir la entrega en envío automático.
