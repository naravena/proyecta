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
  Escenario: Bootstrap de un solo uso y refuerzo de sesión
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: one-time bootstrap, explicit step-up, profile, secret-free errors and session revocation
    Dada una instalación nueva con bootstrap sintético
    Cuando se repite el alta, se refuerza el acceso y luego se revoca la sesión
    Entonces el alta no se repite, la sesión revocada no sirve y el error no expone secretos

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
