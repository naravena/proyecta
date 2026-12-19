# language: es
Característica: Integrantes

  @QA-INT-001 @P0 @integración_de_sistemas @automatizada
  Escenario: Invitación de uso único, caducidad y revocación
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: invitation races, expiration, revocation and transactional rollback preserve recoverability
    Dadas invitaciones sintéticas emitidas por un administrador
    Cuando se intenta aceptar en paralelo, fuera de plazo, tras revocación o con fallo transaccional
    Entonces solo una aceptación válida se confirma y el fallo transaccional permite recuperar el intento

  @QA-INT-002 @P0 @integración_de_sistemas @automatizada
  Escenario: Vincular y revocar un dispositivo de la misma identidad
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: members link devices without duplicate identities or PIN, revocation is immediate
    Dado un miembro con una sesión activa
    Cuando vincula un segundo dispositivo y después lo revoca
    Entonces no se duplica la identidad ni se pide PIN y la revocación es inmediata

  @QA-INT-003 @P0 @integración_de_sistemas @automatizada
  Escenario: Administrador añade, modifica nombre o rol y borra integrantes sin afectar al propietario ni a otras iglesias
    # Entorno: API workerd/libSQL, cliente Rust (songbook-store) y UI integrada Desktop
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: church admin adds, renames, updates roles and deletes members while protecting owner and other churches
    # Prueba: crates/songbook-store/src/collaboration.rs :: selected_profile_commands_require_uuid_and_idempotency
    # Prueba: apps/desktop/tests/collaboration.mjs :: Desktop: crear integrante y seleccionar perfil existente
    # Prueba: apps/ensayo/tests/local-api.test.mjs :: Móvil y API local: alta de dos usuarios, carga y cambio de perfil en móvil y eliminación
    Dado un administrador autorizado de una iglesia con integrantes y grupos
    Cuando crea un integrante, modifica su nombre visible o rol y elimina un integrante no propietario
    Entonces los cambios se reflejan en la lista, grupos e invitaciones, y al eliminar se revocan sus sesiones activas sin permitir borrar al propietario ni cruzar datos de otra iglesia
