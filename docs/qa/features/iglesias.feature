# language: es
Característica: Iglesias

  @QA-IGL-001 @P0 @integración @automatizada
  Escenario: Cambiar de perfil aísla borradores y rechaza guardados obsoletos
    # Entorno: Windows y Android; Rust/SQLite local, sin servicios externos
    # Prueba: crates/songbook-store/src/collaboration.rs :: switching_profiles_rejects_stale_saves_and_preserves_isolated_pending_drafts_after_restart
    Dados varios perfiles con operaciones pendientes
    Cuando se cambia de perfil, se intenta guardar desde la vista anterior y se reinicia
    Entonces se rechaza el guardado obsoleto y cada perfil conserva su cola

  @QA-IGL-002 @P0 @integración @automatizada
  Escenario: Primer arranque y lectura de una invitación en UI compartida
    # Entorno: UI compartida Windows/Android en Chromium; solo IPC simulado
    # Prueba: apps/desktop/tests/collaboration.mjs :: Primer arranque sin iglesias y parseo de código de invitación
    Dada una UI sin iglesias con el IPC simulado
    Cuando se abre colaboración, falla el inicio de sesión y luego se proporciona una invitación
    Entonces se muestra que no hay iglesias ni acciones de banda
    Y el error aparece como alerta y recibe el foco
    Y al intentar vincular se limpia el error y el IPC recibe la URL y el código separados

  @QA-IGL-003 @P0 @integración_de_sistemas @automatizada
  Escenario: Una escritura en otra iglesia no cambia la propia
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd multi-tenant: authorized additional churches, multi-church user with independent roles, and strict cross-tenant isolation
    Dadas dos iglesias con grupos y una identidad con roles distintos
    Cuando la identidad publica en una iglesia, consulta la otra e intenta accesos cruzados
    Entonces su snapshot en la otra iglesia no cambia y no ve ni referencia datos ajenos

  @QA-IGL-004 @P0 @aceptación @parcial
  Escenario: Aceptación cruzada entre Desktop, Android y PWA
    # Entorno: Windows, Android y navegador reales en staging autorizado (aceptación pendiente)
    # Entorno de prueba: workerd y libSQL locales; verifica aislamiento de la API
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd multi-tenant: authorized additional churches, multi-church user with independent roles, and strict cross-tenant isolation
    Dado tres clientes y dos iglesias sintéticas en staging autorizado
    Cuando se crean grupo e invitación, se sincroniza un repertorio y se revisa el alcance tras reconectar
    Entonces los clientes autorizados convergen sin dar acceso a la segunda iglesia

  @QA-IGL-005 @P1 @sistema @automatizada
  Escenario: Abrir el espacio integrado de biblioteca compartida en siete secciones sin guardar implícito
    # Entorno: Windows interactivo o CI con integridad Medium; CDP y WebView2
    # Prueba: apps/desktop/tests/e2e.mjs :: Biblioteca compartida: espacio integrado en siete secciones y cierre limpio
    Dada la ventana de operador sin sesión remota desbloqueada
    Cuando se abre el espacio integrado de Biblioteca compartida y se navega por su panel lateral
    Entonces se muestran sus siete secciones contextuales sin botón de guardado activo y se cierra limpiamente al volver al servicio
