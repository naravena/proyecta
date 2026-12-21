# language: es
Característica: Accesibilidad operativa sin alterar el directo

  @QA-ACC-001 @P0 @sistema @automatizada
  Escenario: Espacio y Escape en edición no cambian el directo
    # Entorno: WebView2 en Windows con proyector sintético
    # Prueba: apps/desktop/tests/e2e.mjs :: Proyectar al directo, navegar con teclado y apagar/restaurar pantalla negra sin perder posición
    Dada una diapositiva en directo y el botón Datos del servicio enfocado
    Cuando se abre con Espacio, se escribe en el diálogo y se cancela con Escape
    Entonces el foco vuelve al botón y la proyección no cambia

  @QA-ACC-002 @P1 @sistema @automatizada
  Escenario: Ensayar con texto ampliado en móvil y tablet
    # Entorno: CSS al 100, 150 y 200 por ciento en Playwright; no equivale a lector de pantalla
    # Prueba: apps/ensayo/tests/web.mjs :: chromium: lector adapta la barra de transposición a móvil y tablet
    # Prueba: apps/ensayo/tests/web.mjs :: webkit: lector adapta la barra de transposición a móvil y tablet
    Dado el lector en móvil estrecho, móvil horizontal o tablet
    Cuando el texto se amplía al 150 o 200 por ciento
    Entonces transponer sigue disponible con controles nombrados y sin reducir su tamaño táctil

  @QA-ACC-003 @P0 @aceptación @manual
  Escenario: Operar los flujos críticos con tecnologías de asistencia reales
    # Entorno: Narrador o NVDA en Windows, TalkBack en Android y VoiceOver en Safari iOS
    Dadas aplicaciones aisladas con una iglesia, un repertorio, una copia y una salida de proyección sintéticos
    Cuando se recorren los flujos críticos solo con teclado o lector de pantalla, con texto ampliado y orientación variada
    Entonces se puede acceder a todos los controles, reconocer su estado y recuperar el foco sin cambiar el directo por accidente
