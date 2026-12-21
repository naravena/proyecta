# SPEC-ID — Identidad, iglesias y permisos

Estado: bloque 1 de S6 ratificado parcialmente; se distingue el objetivo aprobado del comportamiento observado.

**Alcance:** Desktop, Ensayo y API; no incluye registro público.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-ID-001 | confirmado | El servidor autoriza cada operación según identidad, iglesia y grupo; no se filtran datos ni se elevan permisos al cambiar de contexto. | QA-IGL-001, QA-IGL-003, QA-IGL-004, QA-GRU-001, QA-GRU-002, QA-PER-002, QA-PER-006, QA-AUT-023 |
| REQ-ID-002 | observado | Una invitación caduca, no se reutiliza y permite vincular un perfil autorizado; revocar sesión o dispositivo detiene acceso y permite reautenticar. | QA-INT-001, QA-INT-002, QA-AUT-024, QA-AUT-025, QA-AUT-026, QA-AUT-028, QA-AUT-029, QA-IGL-002 |
| REQ-ID-003 | observado | El acceso administrativo protege el alta inicial y permite recuperación autorizada sin exponer altas públicas ni sustituir claves ya emitidas al reintentar. | QA-AUT-002, QA-AUT-003, QA-AUT-004, QA-AUT-005, QA-AUT-006, QA-AUT-007, QA-AUT-010, QA-AUT-011, QA-AUT-012, QA-AUT-013, QA-AUT-014 |
| REQ-ID-004 | observado | La gestión de integrantes respeta versiones y protege propietario, último administrador y cambios fuera de alcance. | QA-PER-001, QA-PER-003, QA-PER-004, QA-INT-003 |
| REQ-ID-005 | observado | Los perfiles legados se conservan; el desbloqueo y la persistencia de sesión dependen del cliente. Bloquear un perfil no desactiva la biblioteca local. | QA-AUT-001, QA-AUT-008, QA-AUT-009, QA-AUT-015, QA-AUT-016, QA-AUT-017, QA-AUT-018, QA-AUT-019, QA-AUT-020, QA-AUT-021, QA-AUT-022, QA-AUT-027 |
| REQ-ID-006 | confirmado | El administrador de la iglesia crea perfiles y envía a cada persona una invitación individual revocable, con caducidad y de un solo uso, ligada a su perfil. En Desktop, Android y PWA, la incorporación individual no pide un nombre de perfil, no permite elegir otra identidad ni enumera integrantes; el cliente conserva el nombre autorizado devuelto por la API. | QA-INT-004, QA-INT-005, QA-INT-006 |
| REQ-ID-007 | confirmado | Cambiar roles, promover o retirar directores y dar de baja integrantes requiere una confirmación expresa adicional en una ventana que identifique la acción y su destinatario. No se vuelve a pedir la contraseña; cancelar no aplica cambios. Un cambio exclusivamente de nombre no exige esta confirmación. | QA-PER-005 |
| REQ-ID-008 | confirmado | Cada iglesia nueva tiene un único administrador, que ejerce como director de todos sus grupos sin asignación explícita. Los directores adicionales tienen alcance solo en los grupos donde están asignados y el administrador puede promoverlos y retirarles la dirección. | QA-GRU-003 |
| REQ-ID-009 | confirmado | Cada iglesia mantiene aislado su cancionero y sus permisos. En iglesias nuevas, los integrantes, administradores e identidades visibles son exclusivos de esa iglesia; la única autoridad común es el superadministrador de plataforma. Las iglesias existentes conservan su modelo de identidad y administración conforme a REQ-DATA-007. | QA-PST-033 |
| REQ-ID-010 | confirmado | Se elimina la opción de bloquear perfil. El acceso solo local permite usar la aplicación con el cancionero propio, sin acceso a los recursos de la iglesia. | QA-OFF-013 |
| REQ-ID-011 | confirmado | El superadministrador de plataforma puede gestionar integrantes de todas las iglesias —alta, consulta, edición y baja— y restablecer contraseñas de cuentas que ya tienen una. No adquiere autoridad ilimitada; el administrador de iglesia no adquiere autoridad transversal. | QA-WEB-110 |
| REQ-ID-012 | confirmado | Un integrante puede mantener sesiones simultáneas en varios dispositivos con la misma identidad y credenciales de sesión independientes. Vincular otro dispositivo no duplica el perfil ni sus recursos, no cierra sesiones anteriores, no cambia permisos ni altera un servicio activo. La vinculación adicional es distinta de la incorporación inicial. En la lista de dispositivos de la cuenta se distingue el dispositivo de la sesión consultada. | QA-AUT-030, QA-AUT-031 |
| REQ-ID-013 | confirmado | En una iglesia con administrador único, el titular puede transferir la administración a un sucesor. Si el titular no puede hacerlo, el superadministrador puede designar su reemplazo. El titular conserva el cargo hasta que el sucesor acepta y configura su propia contraseña. El relevo es atómico; el saliente conserva su perfil de integrante sin administración ni dirección, salvo nueva asignación expresa. No concede autoridad sobre otras iglesias ni convierte el modelo legado. | QA-PER-007 |

## Evidencia y límites

**Ratificación S7.1-F:** cada integrante puede optar por el modo solo local. Volver a conectar no restablece permisos: el servidor verifica el acceso vigente.

**Ratificación S7.1-A/B:** no se emiten nuevas invitaciones generales; se respetan las ya emitidas hasta su caducidad. La invitación individual se comparte manualmente en privado y solo se registra su aceptación. El integrante genera desde una sesión activa un QR/enlace temporal de un uso para cada dispositivo adicional, sin segunda aprobación ni límite fijo; la nueva sesión conserva las restricciones de la original y no hereda su refuerzo. En caso de pérdida, el administrador de iglesia contacta al superadministrador, que puede consultar los dispositivos del perfil y revocar las sesiones correspondientes en esa iglesia. Esto no autoriza emitir credenciales de recuperación ni reactivar accesos automáticamente.

[ADR de identidad](../adr/ADR-004.md), [OpenAPI](../../contracts/openapi.yaml), [cuentas](../../apps/api/src/accounts.ts), [autorización](../../apps/api/src/permissions.ts) y [recursos](../../apps/api/src/resources.ts).

La bóveda manual es compatibilidad, no requisito universal. La prueba de App Links cubre generación y UI simulada; la asociación HTTPS, APK firmada y apertura por el SO requieren evidencia independiente.


## Ratificación S6 — bloque 1

Fuente: decisiones explícitas del usuario en la revisión de identidad. Las filas
REQ-ID-002 a REQ-ID-005 siguen describiendo la línea base; sus pruebas no acreditan
por sí solas el objetivo ratificado. Discrepancias para S7:

- **REQ-ID-006:** la API permite incorporar perfiles individuales no privilegiados sin dispositivo. El selector solo sigue disponible para invitaciones generales ya emitidas y vigentes. La activación individual no exige una segunda prueba de identidad: un enlace vigente reenviado antes de su consumo incorpora al perfil destinatario, no identifica a quien lo presenta. El enlace se comparte en privado y solo se registra el consumo.
- **REQ-ID-007:** el doble «sí» evita errores de operación, pero no verifica identidad ni protege una sesión administrativa abandonada. No sustituye autorización en servidor ni cambia el refuerzo de otras operaciones.
- **REQ-ID-008, REQ-ID-009 y REQ-ID-013:** hoy coexisten múltiples administradores y membresías multi-iglesia; el nombre visible se escribe globalmente. S7.1-D ratifica la transferencia a un sucesor por el titular, la designación excepcional por el superadministrador si el titular no puede y el alcance de dirección sobre todos los grupos de su iglesia. Las iglesias existentes no se convierten automáticamente, según la decisión del bloque 8. No mezclar ni borrar datos.
- **REQ-ID-010:** el modo solo local es una elección del integrante; la autorización de iglesia permanece en el servidor. La revocación oculta la caché sin borrar copias ni borradores y bloquea la cola. No introduce una regla nueva para un directo ya activo.
- **REQ-ID-011:** el soporte de plataforma usa credenciales separadas y operaciones auditadas. El restablecimiento requiere verificación humana y sustituye una contraseña existente; no permite leer la anterior ni crea credenciales para perfiles sin contraseña.
