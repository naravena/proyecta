# language: es
Característica: Monitorización local de pantallas

  @QA-MON-001 @P1 @componente @automatizada
  Escenario: Acotar el tamaño de captura y liberar el turno después de un fallo
    # Entorno: Rust local; dimensiones y fallo sintéticos, sin escritorio capturado
    # Prueba: apps/desktop/src-tauri/src/capture.rs :: capture_limits_resolution_and_frees_worker_slot_on_stop
    Dado un turno de captura y monitores de tamaños y orientaciones distintos
    Cuando falla una captura y se solicita otra
    Entonces se conserva la relación de aspecto y el fallo no retiene el turno global

  @QA-MON-002 @P0 @aceptación @manual
  Escenario: Comprobar radar, captura y coste de recursos en varias topologías
    # Entorno: Windows 11 físico, pantallas extendidas y duplicadas, DPI mixto y aplicaciones sintéticas
    Dados un servicio en directo y varias pantallas con contenido de prueba
    Cuando se alternan el radar sin vídeo, la captura y la ampliación usando distintas tasas y tamaños
    Entonces el cursor llega a la pantalla correcta, la captura no sale del equipo y se mide el coste frente al directo sin captura
    Y se muestran resolución y FPS efectivos por monitor sin confundirlos con el refresco de Windows

  @QA-MON-003 @P1 @sistema @automatizada
  Escenario: Separar controles y abrir el radar integrado y flotante sin capturar el escritorio
    # Entorno: Windows interactivo o CI con integridad Medium; CDP y WebView2, sin solicitar imágenes reales
    # Prueba: apps/desktop/tests/e2e.mjs :: Pantallas: configuración y radar flotante nativos sin iniciar captura
    Dadas la ventana de operador y la topología real anunciada por Windows
    Cuando se selecciona una pantalla y se abre el radar integrado y flotante
    Entonces no se cargan imágenes y el flotante no puede consultar el estado privado de producción
    Y las secciones de pantallas y selección de FPS Automático/Personalizado están disponibles

  @QA-MON-004 @P0 @sistema @automatizada
  Escenario: Iniciar captura DXGI con canvas, leer telemetría FPS y liberar al volver a radar
    # Entorno: Windows interactivo o CI con integridad Medium; CDP, WebView2, DXGI/D3D11/WIC y GDI local
    # Prueba: apps/desktop/tests/e2e.mjs :: Pantallas: captura real DXGI con canvas, telemetría FPS y liberación al volver a radar
    Dadas la ventana de operador y la topología anunciada por Windows
    Cuando se activa el modo de captura con FPS personalizado y después se vuelve al radar
    Entonces los monitores se dibujan en canvas con telemetría de FPS solicitado y efectivo y al volver a radar se destruyen los canvas e imágenes

  @QA-MON-005 @P1 @componente @automatizada
  Escenario: Codificar BGRA como JPEG sin mezclar canales ni filas
    # Entorno: Windows local; WIC real y píxeles sintéticos, sin capturar el escritorio
    # Prueba: apps/desktop/src-tauri/src/capture.rs :: jpeg_preserves_bgra_colors_and_padded_rows
    # Prueba: apps/desktop/src-tauri/src/capture.rs :: jpeg_encodes_scaled_synthetic_patterns_without_persisting_files
    Dada una imagen BGRA de ancho impar con cuatro bloques de color y relleno entre filas
    Cuando se codifica como JPEG y se decodifica con WIC
    Entonces conserva las dimensiones y los colores interiores con tolerancia a la compresión
