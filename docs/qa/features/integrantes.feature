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
