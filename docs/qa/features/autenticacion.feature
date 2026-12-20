# language: es
Característica: Autenticación

  @QA-AUT-001 @P0 @integración @automatizada
  Escenario: Bóveda protege la sesión ante frase incorrecta o manipulación
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/profiles.rs :: vault_reopens_and_rejects_wrong_phrase_and_tampering_without_exposing_session
    Dada una bóveda SQLite local con una sesión sintética
    Cuando se reabre con la frase correcta e incorrecta y se manipula el archivo
    Entonces solo la reapertura válida funciona y no se exponen datos de sesión

  @QA-AUT-002 @P0 @integración_de_sistemas @automatizada
  Escenario: Alta inicial antes de cargar el cancionero
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: owner bootstraps before the initial songbook reaches the snapshot
    Dada una base preparada sin propietario
    Cuando el propietario completa el alta y se incorpora el cancionero inicial
    Entonces el propietario puede paginar las 87 canciones del fixture y cada ID aparece una sola vez tras repetir la carga

  @QA-AUT-003 @P0 @integración_de_sistemas @automatizada
  Escenario: Bootstrap de un solo uso, refuerzo de seguridad y revocación de sesión
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: one-time bootstrap, explicit step-up, profile, secret-free errors and session revocation
    Dada una instalación nueva con bootstrap sintético
    Cuando se repite el alta, se ejecutan operaciones habituales tras login, se exige refuerzo en acciones de seguridad y se revoca la sesión
    Entonces el alta no se repite, las operaciones habituales no piden refuerzo, las acciones sensibles exigen refuerzo y la sesión revocada no sirve

  @QA-AUT-004 @P0 @integración_de_sistemas @automatizada
  Escenario: Límites de contraseña y protección de administradores
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: password abuse limits, expired step-up, credential enrollment/change and protected administrator
    Dadas sesiones y contraseñas de prueba
    Cuando se inscriben o cambian credenciales y se prueba fuerza bruta y refuerzo caducado
    Entonces los intentos están limitados y las operaciones protegidas requieren autorización vigente

  @QA-AUT-005 @P0 @integración_de_sistemas @automatizada
  Escenario: Recuperación con códigos de un solo uso
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: owner recovery codes are single-use, atomic, revoke sessions and require step-up to rotate
    Dado un propietario con códigos de recuperación
    Cuando se usa un código, se repite y se intenta rotar sin refuerzo
    Entonces no hay doble uso, se revocan las sesiones y la rotación exige refuerzo

  @QA-AUT-006 @P0 @integración_de_sistemas @automatizada
  Escenario: Registro y recuperación por passkey
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: real passkey registration/recovery rejects wrong origin, RP, UV, replay, counter and revoked credential
    Dado un autenticador WebAuthn de prueba y una cuenta
    Cuando se validan origen, RP, verificación de usuario, replay, contador y revocación
    Entonces se aceptan solo las ceremonias válidas y se rechazan sus variantes inseguras

  @QA-AUT-007 @P0 @integración_de_sistemas @automatizada
  Escenario: Acceso administrativo por nombre de iglesia
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: name-based admin login avoids manual UUIDs and enforces disambiguation
    Dada una iglesia y administradores sintéticos con contraseña
    Cuando se accede por nombre único y después se prueba ambigüedad, nombre visible e iglesia inexistente
    Entonces se obtiene la sesión correcta solo si se desambigua y los demás intentos reciben 401

  @QA-AUT-008 @P0 @integración @automatizada
  Escenario: Recordar una clave con DPAPI sin sustituir el almacén portátil
    # Entorno: Windows; cuenta local de prueba y bóveda sintética temporal
    # Prueba: apps/desktop/src-tauri/src/windows_vault.rs :: windows_remembering_preserves_the_original_portable_vault
    # Prueba: apps/desktop/src-tauri/src/windows_vault.rs :: windows_protection_does_not_store_plaintext_and_rejects_tampering
    Dada una bóveda local existente protegida con una clave
    Cuando se protege la clave con la cuenta actual de Windows, se vuelve a abrir y se altera una copia del blob
    Entonces los perfiles y el archivo original permanecen intactos y no se acepta el blob alterado

  @QA-AUT-009 @P0 @sistema @automatizada
  Escenario: Bloquear un perfil y desbloquearlo con Windows tras reiniciar
    # Entorno: Windows interactivo o CI con integridad Medium; WebView2 y datos sintéticos aislados
    # Prueba: apps/desktop/tests/e2e.mjs :: Perfiles: proteger una bóveda con Windows, bloquear y volver a abrir
    Dado un directorio de datos sin bóveda
    Cuando se protege el almacén con Windows, se bloquea, se abre la biblioteca local y se reinicia la aplicación
    Entonces la biblioteca local no requiere clave y Windows vuelve a desbloquear el almacén voluntariamente

  @QA-AUT-010 @P0 @sistema @automatizada
  Escenario: Recuperar contraseña sin mostrar creación de iglesias
    # Entorno: Chromium y transporte de cliente sintético; la autorización real se prueba en QA-AUT-005
    # Prueba: apps/desktop/tests/collaboration.mjs :: Desktop: secciones, progreso real y recuperación separada de plataforma
    Dado el panel de biblioteca con navegación Desktop y una identidad sintética
    Cuando se abre la biblioteca al autenticarse y se recupera una contraseña con el código y el identificador de recuperación
    Entonces se muestra el progreso real del cancionero, se solicita recuperar la cuenta y la operación de plataforma no se muestra en esa sección

  @QA-AUT-011 @P0 @integración_de_sistemas @automatizada
  Escenario: Recuperación administrativa de plataforma con cambio obligatorio
    # Entorno: workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd backoffice: only the configured platform administrator lists churches and resets a church administrator
    Dado el administrador de plataforma y cuentas de iglesia sintéticas
    Cuando se genera una contraseña temporal de quince dígitos y se establece otra definitiva
    Entonces se rechazan cuentas sin autorización, se revocan sesiones y la temporal no permite una sesión normal ni reutilización

  @QA-AUT-012 @P0 @integración_de_sistemas @automatizada
  Escenario: Caducidad, intentos y auditoría de la recuperación
    # Entorno: workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd backoffice: temporary credentials expire, limit attempts and reset is transactional
    Dado un restablecimiento administrativo
    Cuando falla la auditoría, caduca la clave o se supera el límite de intentos
    Entonces no queda un reset parcial y no se autoriza el cambio de contraseña

  @QA-AUT-013 @P0 @integración @automatizada
  Escenario: Introducir la contraseña temporal en Desktop integrado
    # Entorno: Chromium y transporte sintético; autorización y caducidad verificadas en la API
    # Prueba: apps/desktop/tests/collaboration.mjs :: Desktop integrado: recuperación con contraseña temporal de soporte
    Dado el panel integrado de colaboración
    Cuando se introducen ambos identificadores, la clave temporal y una contraseña definitiva
    Entonces se envía la solicitud de recuperación y se muestra el resultado

  @QA-AUT-014 @P0 @integración_de_sistemas @automatizada
  Escenario: Reintento de reset no sustituye la clave emitida
    # Entorno: workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd backoffice: reset retry never silently rotates an issued temporary credential
    Dado un reset ya emitido
    Cuando se reintenta con el mismo identificador
    Entonces se rechaza el replay sin alterar el hash ni incrementar la versión nuevamente

  @QA-AUT-015 @P0 @sistema @automatizada
  Escenario: Perfiles nuevos de PWA sin clave local ni sesión persistida
    # Entorno: Chromium y WebKit; IndexedDB real y API sintética, sin Service Worker en este caso
    # Prueba: apps/ensayo/tests/web.mjs :: chromium: perfiles nuevos sin contraseña local y sin secretos persistidos
    # Prueba: apps/ensayo/tests/web.mjs :: webkit: perfiles nuevos sin contraseña local y sin secretos persistidos
    Dado un dispositivo sin perfiles anteriores
    Cuando se abre el almacén, se inicia sesión y se recarga
    Entonces no se exige clave local, la sesión no se guarda y el perfil pide autenticación

  @QA-AUT-016 @P0 @sistema @automatizada
  Escenario: Migrar perfiles PWA sin destruir la bóveda anterior
    # Entorno: Chromium y WebKit; IndexedDB real y API sintética, sin Service Worker en este caso
    # Prueba: apps/ensayo/tests/web.mjs :: chromium: migrar perfiles conserva la bóveda anterior y no guarda la sesión
    # Prueba: apps/ensayo/tests/web.mjs :: webkit: migrar perfiles conserva la bóveda anterior y no guarda la sesión
    Dada una bóveda anterior desbloqueada con perfiles
    Cuando se migran los perfiles al almacenamiento local sin credenciales
    Entonces se conservan los identificadores y la bóveda original y la nueva copia no contiene la sesión

  @QA-AUT-017 @P0 @integración @automatizada
  Escenario: Nuevo Desktop utiliza protección de Windows sin pedir clave local
    # Entorno: Chromium y almacenamiento Windows simulado
    # Prueba: apps/desktop/tests/collaboration.mjs :: Desktop integrado: nuevo dispositivo abre perfiles con protección de Windows sin clave local
    Dado un dispositivo sin bóveda anterior
    Cuando se abre la colaboración
    Entonces se inicializa la protección de Windows sin pedir contraseña local

  @QA-AUT-018 @P0 @integración @automatizada
  Escenario: Recuperar cuenta en Desktop con almacén anterior bloqueado
    # Entorno: Chromium y transporte sintético
    # Prueba: apps/desktop/tests/collaboration.mjs :: Desktop integrado: recuperación de cuenta disponible con bóveda anterior bloqueada
    Dado un almacén anterior bloqueado
    Cuando se aporta la contraseña temporal de soporte
    Entonces se solicita el cambio de contraseña sin desbloquear ni borrar el almacén

  @QA-AUT-019 @P0 @sistema @automatizada
  Escenario: Recuperar cuenta PWA sin desbloquear bóveda anterior
    # Entorno: Chromium y WebKit, API sintética y Service Worker bloqueado
    # Prueba: apps/ensayo/tests/web.mjs :: chromium: recuperar cuenta sin desbloquear la bóveda anterior
    # Prueba: apps/ensayo/tests/web.mjs :: webkit: recuperar cuenta sin desbloquear la bóveda anterior
    Dada una bóveda anterior bloqueada
    Cuando se utiliza una contraseña temporal de soporte
    Entonces se puede solicitar el cambio de cuenta sin abrir la bóveda

  @QA-AUT-020 @P0 @sistema @automatizada
  Escenario: Migración de perfiles PWA detecta cambios concurrentes
    # Entorno: Chromium y WebKit, IndexedDB y dos pestañas locales
    # Prueba: apps/ensayo/tests/web.mjs :: chromium: migración rechaza cambios concurrentes sin perder perfiles
    # Prueba: apps/ensayo/tests/web.mjs :: webkit: migración rechaza cambios concurrentes sin perder perfiles
    Dada una bóveda desbloqueada en una pestaña
    Cuando otra pestaña cambia la revisión antes de migrar
    Entonces se rechaza la migración sin reemplazar perfiles ni borrar la bóveda anterior

  @QA-AUT-021 @P0 @integración @automatizada
  Escenario: Perfiles de dispositivo sin clave manual y migración conservadora
    # Entorno: Rust y directorios temporales aislados; no demuestra seguridad de un dispositivo físico
    # Prueba: crates/songbook-store/src/collaboration.rs :: device_profiles_open_without_phrase_and_preserve_existing_vaults
    # Prueba: crates/songbook-store/src/collaboration.rs :: migrating_device_profiles_keeps_original_vault_and_reopens_without_old_phrase
    Dado un dispositivo nuevo o un almacén anterior con clave conocida
    Cuando se abre o migra el perfil al almacenamiento privado de la aplicación
    Entonces se evita pedir una clave nueva y el almacén anterior permanece intacto

  @QA-AUT-022 @P1 @integración @automatizada
  Escenario: Android abre perfiles nuevos sin clave manual
    # Entorno: Chromium y transporte móvil simulado; la seguridad del sandbox físico no se verifica aquí
    # Prueba: apps/desktop/tests/collaboration.mjs :: Android: perfiles nuevos se abren sin clave manual
    Dado un dispositivo móvil sin perfiles anteriores
    Cuando se abre la colaboración
    Entonces se inicializa el perfil del dispositivo sin solicitar una clave local

  @QA-AUT-023 @P0 @integración_de_sistemas @automatizada
  Escenario: El token de bootstrap no concede administración global
    # Entorno: workerd y libSQL locales, credenciales sintéticas
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd backoffice: bootstrap credential cannot be reused as platform administrator
    Dado un despliegue configurado por error con el mismo token para bootstrap y administración
    Cuando se consulta el listado global
    Entonces el servidor rechaza la petición en vez de aceptar el token de bootstrap

  @QA-AUT-024 @P0 @integración_de_sistemas @automatizada
  Escenario: Crear y seleccionar perfiles sin dispositivo y sin elevar privilegios
    # Entorno: workerd y libSQL locales, identidades sintéticas
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: perfiles creados sin dispositivo se seleccionan por invitación de iglesia sin elevar privilegios
    # Prueba: crates/songbook-store/src/collaboration.rs :: selected_profile_commands_require_uuid_and_idempotency
    Dado un administrador de iglesia y un grupo
    Cuando crea un perfil sin dispositivo y lo asigna al grupo
    Y un dispositivo selecciona ese perfil mediante el acceso autorizado a la iglesia
    Entonces conserva su identidad y membresía sin crear duplicados
    Y se rechazan perfiles administrativos, de otra iglesia o invitaciones caducadas

  @QA-AUT-030 @P0 @integración_de_sistemas @parcial
  Escenario: Distinguir y revocar un dispositivo sin cerrar la otra sesión
    # Entorno: workerd/libSQL locales; vinculación legada, integración del nuevo flujo y aceptación física pendientes
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: members link devices without duplicate identities or PIN, revocation is immediate
    # Prueba: apps/desktop/tests/collaboration.mjs :: Desktop: crear integrante y seleccionar perfil existente
    Dada una identidad con dos dispositivos y sesiones independientes
    Cuando cada dispositivo consulta la lista y se revoca uno de ellos
    Entonces cada consulta distingue su dispositivo actual sin devolver credenciales
    Y la revocación no cierra la sesión del otro dispositivo

  @QA-AUT-031 @P0 @integración_de_sistemas @parcial
  Escenario: Asociar dispositivos sucesivos y revocar sesiones de un dispositivo perdido
    # Entorno: workerd/libSQL locales; dos contextos Chromium PWA y QR WASM; backoffice con API simulada; escaneo físico pendiente
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: individual profiles link successive devices without losing session restrictions
    # Prueba: apps/ensayo/tests/local-api.test.mjs :: PWA y API local: vínculo secundario por QR conserva identidad y nombre
    # Prueba: apps/website/tests/website.test.ts :: Soporte de dispositivos exige una sesión separada y una revocación confirmada
    Dada una sesión vigente de un integrante incorporado con invitación individual
    Cuando emite un QR temporal y lo utiliza en otro dispositivo sin segunda aprobación
    Entonces obtiene una sesión propia con la misma identidad y restricciones
    Y un vínculo no usado deja de funcionar al revocar la sesión que lo emitió
    Y solo el superadministrador puede consultar y revocar las sesiones del dispositivo perdido en la iglesia indicada

  @QA-AUT-025 @P1 @integración @automatizada
  Escenario: Desktop permite crear integrante y seleccionar un perfil existente
    # Entorno: Chromium y transporte sintético
    # Prueba: apps/desktop/tests/collaboration.mjs :: Desktop: crear integrante y seleccionar perfil existente
    Dada la administración de una iglesia
    Cuando se crea un integrante y se consulta un acceso de iglesia
    Entonces se puede seleccionar el perfil existente al vincular el dispositivo

  @QA-AUT-026 @P0 @integración @automatizada
  Escenario: Sesión revocada detiene la sincronización, informa al usuario y permite reautenticar
    # Entorno: Rust local (collaboration.rs) y Chromium integrado; API workerd verificada en QA-AUT-003 y QA-PER-004
    # Prueba: crates/songbook-store/src/collaboration.rs :: revoked_session_stops_sync_and_requires_relogin_preserving_local_data
    # Prueba: apps/desktop/tests/collaboration.mjs :: Desktop integrado: sesión revocada informa al usuario y permite volver a iniciar sesión
    Dada una sesión administrativa activa en Windows con copia y borradores locales
    Cuando el servidor revoca o invalida la sesión
    Entonces se informa al usuario, no se simula autenticación vigente, se rechazan nuevas operaciones y se permite volver a iniciar sesión conservando los datos locales

  @QA-AUT-027 @P0 @integración @automatizada
  Escenario: Instalación nueva en Windows oculta el desbloqueo manual y mantiene biblioteca y proyección offline
    # Entorno: Chromium y transporte Windows simulado; WebView2 offline en QA-AUT-009 y QA-PRO-007
    # Prueba: apps/desktop/tests/collaboration.mjs :: Desktop integrado: instalación nueva oculta clave local incluso tras bloquear
    Dado un equipo Windows nuevo sin almacén previo
    Cuando se abre la biblioteca compartida y aunque luego se bloquee el perfil
    Entonces no se muestra el formulario manual de clave local y la biblioteca y proyección offline siguen funcionando

  @QA-AUT-028 @P0 @integración @automatizada
  Escenario: Ensayo permite añadir y activar un perfil precreado de iglesia directamente
    # Entorno: Chromium y transporte móvil/UI simulado; autorización real verificada en QA-AUT-024
    # Prueba: apps/desktop/tests/collaboration.mjs :: Ensayo: añadir perfil precreado de iglesia lo activa automáticamente y actualiza biblioteca
    # Prueba: apps/ensayo/tests/smoke.mjs :: Perfiles de iglesia: acceso directo en Conectar y actualización de canciones
    Dado Proyecta Ensayo en modo dispositivo móvil o web
    Cuando el usuario abre el acceso directo para añadir un perfil de su iglesia, consulta la invitación y elige un perfil precreado
    Entonces se vincula sin pedir clave local manual, activa automáticamente el perfil vinculado y refresca el cancionero al completar la sincronización

  @QA-AUT-029 @P0 @aceptación @parcial
  Escenario: QR o enlace de invitación abre directamente la aplicación móvil y consulta los perfiles de la iglesia
    # Entorno: Android con APK y asociación HTTPS verificadas (aceptación pendiente)
    # Entorno de prueba: configuración Android generada y UI Ensayo en Chromium con transporte simulado
    # Prueba: crates/ci-tools/src/configure_android.rs :: test_validation_is_unsigned_and_idempotent
    # Prueba: apps/ensayo/tests/smoke.mjs :: Perfiles de iglesia: acceso directo en Conectar y actualización de canciones
    Dado Proyecta Ensayo Android instalado con App Links y soporte de enlaces entrantes
    Cuando se recibe un enlace o QR de invitación de iglesia desde el sistema Android o desde el escáner interno
    Entonces no lo rechaza como enlace LAN, abre automáticamente el panel de vinculación con la invitación precargada y consulta los perfiles disponibles de la iglesia
