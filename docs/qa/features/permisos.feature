# language: es
Característica: Permisos

  @QA-PER-007 @P0 @integración_de_sistemas @parcial
  Escenario: El sucesor acepta antes de que cambie el administrador único
    # Entorno: workerd/libSQL locales; consumidores y aceptación física pendientes
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: administrator succession is atomic and leaves legacy owners untouched
    # Prueba: apps/ensayo/tests/local-api.test.mjs :: PWA y API local: vínculo secundario por QR conserva identidad y nombre
    Dada una iglesia nueva con un administrador y un integrante sucesor designado
    Cuando el sucesor acepta y configura su contraseña
    Entonces el relevo conserva exactamente un administrador y revoca las sesiones anteriores del sucesor
    Y el titular saliente conserva su perfil sin administración ni dirección
    Y las iglesias legadas no pueden usar este relevo

  @QA-PER-005 @P0 @integración @parcial
  Escenario: Confirmar expresamente los cambios de rol y la baja de un integrante
    # Entorno: Chromium con IPC Desktop simulado; autoridad real y aceptación física se verifican por separado
    # Prueba: apps/desktop/tests/collaboration.mjs :: Desktop: crear integrante y seleccionar perfil existente
    Dado un administrador que cambia el rol de un integrante
    Cuando cancela la confirmación que identifica al integrante y el nuevo rol
    Entonces no sale una orden de modificación
    Y al confirmar una sola vez sale exactamente una orden versionada sin solicitar contraseña

  @QA-PER-001 @P0 @integración @automatizada
  Escenario: Conservar propietario y último administrador
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/ecosystem.test.mjs :: owner and last admin survive demotion, removal and soft deletion
    Dada una iglesia con propietario y último administrador
    Cuando se intenta degradar, borrar o desactivar las cuentas protegidas
    Entonces siguen existiendo propietario y último administrador

  @QA-PER-002 @P0 @integración_de_sistemas @automatizada
  Escenario: Un miembro no hereda privilegios del director
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: band member collaboration does not grant director, global key, administration or foreign church access
    Dado un miembro de un grupo y recursos propios y ajenos
    Cuando el miembro colabora e intenta acciones de dirección, administración y otra iglesia
    Entonces solo se permiten las acciones de su alcance y se deniegan el tono global y la escalada

  @QA-PER-003 @P0 @integración_de_sistemas @automatizada
  Escenario: Último administrador, versión obsoleta y baja de permisos
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: last legacy administrator, stale versions, membership revocation and strict bounded input
    Dada una iglesia con administración heredada y miembros
    Cuando se intenta eliminar al último administrador, modificar con versión obsoleta y operar tras revocación
    Entonces se conserva el administrador y se rechazan versiones, permisos y entradas inválidos

  @QA-PER-004 @P0 @integración_de_sistemas @automatizada
  Escenario: Administrador crea integrantes sin refuerzo repetido; miembro sin permisos o de otra iglesia es rechazado
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: admin creates members without repeated step-up while non-admins, foreign churches and revoked sessions are rejected
    Dadas dos iglesias con administradores tras login y un miembro sin permisos administrativos
    Cuando el administrador crea integrantes sin refuerzo adicional y luego intentan hacerlo un miembro, un administrador de otra iglesia y una sesión revocada
    Entonces solo el administrador vigente crea integrantes en su propia iglesia y los demás intentos reciben rechazo del servidor

  @QA-PER-006 @P0 @integración_de_sistemas @parcial
  Escenario: Los cambios de membresía y roles alcanzan dos dispositivos antes de sincronizar
    # Entorno: workerd y libSQL locales, sesiones obtenidas mediante incorporación individual y vínculo por dispositivo; aceptación cruzada pendiente
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: membership updates and revocation apply to both device sessions before sync replay
    Dada una identidad con dos sesiones de dispositivo en la iglesia
    Cuando cambia su rol y se retira su membresía de un grupo
    Entonces ambos dispositivos reciben los permisos vigentes y dejan de ver el grupo
    Y al dar de baja al integrante se rechazan descargas y reintentos de ambos dispositivos sin duplicar la revisión
