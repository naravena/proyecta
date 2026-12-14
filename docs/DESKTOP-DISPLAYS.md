# Desktop: salidas, radar y Biblia en directo

## Operación

En **Pantallas → Asignar salidas**, usa **Identificar** para cotejar la numeración con Windows. Selecciona una pantalla y un rol, o arrastra el rol al mapa. «Sin asignar» quita el vínculo. El mapa usa coordenadas físicas, admite posiciones negativas e indica resolución, rotación y DPI. El operador tiene una única asignación; los demás monitores pueden tener salidas públicas, de escenario o ninguna. Las salidas asignadas se controlan por monitor o por tipo. Al iniciar se cargan las preferencias, pero no se abren salidas. Si no existen asignaciones para un tipo, los controles de servicio conservan una ventana manual en el monitor del operador, cuando Windows lo presenta como independiente.

Los perfiles se crean o duplican a partir de los presets. Puedes ordenar y activar componentes, configurar fuente, tamaño, color, fondo y márgenes, y asignar el perfil a varios monitores. El negro global solo oculta las salidas públicas; cada salida puede quedar negra, oculta o cerrada por separado. El negro no cambia el cursor ni la selección. Público nunca recibe notas, avisos de escenario, tono ni acordes a través del estado de proyección nativo.

DisplayConfig distingue las rutas activas de origen y destino, incluidas las duplicadas que Windows expone por un mismo origen. Una salida con EDID y serie únicos puede recuperarse tras reconexión si estaba habilitada. Si Windows solo identifica el conector, se permite la activación explícita, pero una desaparición observada desarma la salida. Los destinos con identidad repetida, clonada o desconocida no son válidos para colocación gestionada; no se usan el orden ni el nombre visible como identidad. Las preferencias se guardan en el directorio de datos local, separadas del servicio. Los monitores deshabilitados en Windows no tienen un escritorio que se pueda asignar; reaparecen en el mapa al extender la pantalla. No se presupone que una serie EDID suministrada por un adaptador o un conmutador físico sea fiable.

**Radar (sin vídeo)** muestra el monitor bajo el cursor sin adquirir imágenes. En ambos modos de monitorización, pulsa la miniatura para saltar a ese monitor; en asignación, pulsarla solo cambia la selección. **Captura real** muestra el escritorio de Windows, no una composición de Proyecta. **Flotante** abre un panel local redimensionable y siempre visible. **Rescatar cursor** y **Ctrl + Shift + Espacio** recuperan el operador. Puedes cambiar la tercera tecla o desactivar el atajo; el panel avisa si Windows no pudo registrarlo.

El adaptador Windows actual de Proyecta usa **DXGI Desktop Duplication** (`IDXGIOutputDuplication`), escalado GPU en **D3D11 VideoProcessor** y codificación JPEG en memoria mediante **WIC SIMD** (`IWICImagingFactory`), con reserva automática en sesión **GDI persistente** (`GdiSession`) sin crear ni destruir objetos GDI por fotograma. Cada monitor activo se atiende en un trabajador dedicado (`MonitorWorker`) con presupuesto adaptable de FPS, tamaño de envío y calidad por pantalla, transferencia binaria por paquete `PCAP` (telemetría de 36 bytes + JPEG) y presentación directa en `<canvas>` con `createImageBitmap` en WebView2 sin URLs Blob temporales ni colas acumuladas. Cuando una captura queda pendiente, la UI aplica contrapresión (`backpressure`) y al volver a radar, ocultar o cerrar se detienen los trabajadores de inmediato (`capture_stop` / `capture::shutdown`). No se persisten imágenes ni se ofrecen rutas hacia LAN, PWA o nube. DXGI/GDI pueden entregar negro sin indicar que el contenido está protegido; el panel informa de errores observables y no intenta eludir esa protección.

En **Biblia**, clic prepara la vista previa, doble clic o **Enter** proyectan, **Shift + clic** elige un rango visible y **Ctrl + clic** modifica la multiselección. El botón **Añadir al servicio** sigue disponible. **Iniciar lectura en directo** fija la traducción y, si seleccionaste más de un versículo, el conjunto inicial. Las flechas izquierda/derecha y los botones de versículo avanzan en la lectura; sin lectura solo cambian la vista previa. Los botones de fragmento recorren las partes del pasaje largo sin cambiar de versículo en modo lectura. La búsqueda y el cambio de traducción siguen siendo independientes. Los pasos entre capítulos y libros consultan solo los versículos indexados; no completan ni renumeran huecos.

## Captura y presupuesto

El panel separa asignación, perfil, controles de salida, captura y radar. En captura, el objetivo Automático y los objetivos manuales se ajustan a la frecuencia activa que comunica Windows y al coste real por fotograma. La cifra de Windows es el refresco del monitor, no una garantía. Cada miniatura muestra su resolución y cadencia efectiva. La calidad se cambia para el monitor elegido; se puede enfocar solo ese monitor o ampliarlo. La ampliación reutiliza el mismo fotograma de la miniatura. En captura, usa **Saltar al seleccionado** para mover el cursor; en radar, el clic sigue saltando directamente.

La adquisición sigue usando GDI en un trabajador, con un solo fotograma pendiente. Se comprueba el rectángulo con Win32 sin volver a consultar EDID ni toda la topología por fotograma. Tras cambiar de sección, cerrar u ocultar el panel se descartan resultados obsoletos. El presupuesto deja más margen cuando la proyección está activa. No se justifica sustituir el backend antes de medir otras cargas.

Sondeo local de 5 s por modalidad, 320 px, Windows con dos monitores (2560×1600 al 175 % y 1920×1080 al 100 %). Se contaron cambios de imagen en WebView2 sin guardar fotogramas. CPU es el incremento agregado en segundos de proceso de Desktop y su sesión WebView2; memoria es memoria privada al final, no el pico.

| Modalidad | FPS por fuente | CPU (s de proceso) | Memoria privada (MiB) |
| --- | ---: | ---: | ---: |
| Antes, objetivo 8, dos fuentes | 6 / 6 | 4,23 | 569 |
| Nuevo, mismo objetivo y dos fuentes | 8 / 8 | 3,34 | 557 |
| Nuevo, automático, dos fuentes | 9,2 / 9,4 | 4,17 | 635 |
| Nuevo, automático, solo seleccionado | 17,8 | 3,92 | 596 |
| Nuevo, automático, dos fuentes con proyección | 6,2 / 6,2 | 3,81 | 641 |

Una ejecución por modalidad; no extrapolar FPS ni coste a otras topologías. Quedan pendientes repetición, latencia p95 del directo, cuatro o más monitores y medidas prolongadas.

## Evidencia local y aceptación física pendiente

Con dos monitores conectados en Windows 11 (`\\.\DISPLAY1` 2560×1600 @ 60 Hz y `PHL 273V7` 1920×1080 @ 60 Hz) a 1280 px y objetivo de 240 FPS antes y después de la optimización:

- **Ruta anterior (GDI secuencial + BMP sin comprimir + Blob URLs):** `1,3 FPS/monitor` a `1280 px` (4,1 MB BMP; `384,21 ms` totales por ciclo), `3,6–3,93 FPS/monitor` a `640 px` (1,0 MB BMP; `132,68 ms`) y `10,9 FPS/monitor` a `320 px` (`45,84 ms`).
- **Ruta actual (DXGI + D3D11 GPU + WIC JPEG + `createImageBitmap` / `<canvas>`):** en benchmark aislado con contenido animado en el monitor 0, `57,42 FPS` a `1280 px` (129,1 KB JPEG; captura `2,29 ms`, escalado `7,12 ms`, WIC `2,35 ms`, IPC `0,02 ms`, decodificación `3,80 ms`, pintado `0,02 ms`) — mejora de **44×** respecto al valor base a 1280 px — y `57,97 FPS` a `640 px` (34,43 KB JPEG). En el panel real de Pantallas (`240 FPS @ 1280 px`), el monitor activo alcanzó `60,0 FPS` efectivos (con indicador `Limitado por refresco (60 Hz)`) y el secundario `37 FPS` simultáneamente.

Falta verificar en hardware real tasas superiores a 60 Hz (p. ej. 120/144/240 Hz), topologías de 3 o más monitores físicos, clones HDMI/DP, DPI mixto y transiciones tras suspensión de Windows. Ejecutar siempre con datos sintéticos, sesión interactiva de Windows 11 y monitores reales, sin grabar ni adjuntar escritorios privados. La numeración del mapa y el resultado del software no sustituyen la observación física de las pantallas.

| Topología | Verificaciones |
| --- | --- |
| 1 monitor | Ventanas manuales, rescate, activación explícita y estado tras reinicio. Captura apagada, radar y miniatura. |
| 4 extendidos con DPI mixto y coordenadas negativas | Operador, dos públicos y un escenario; repetir con dos escenarios. Identificación, arrastre, posiciones y cursor; perfil por salida, negro global e individual, ocultación y cierre. |
| Más de 4, rotación y duplicación | Confirmar identificación de destinos múltiples, rechazo de clon/identidad ambigua y que el límite de ventanas depende del entorno, no de una lista fija. |
| Desconexión/reconexión HDMI, cambio de DPI/resolución, suspensión | Cambiar uno cada vez con aviso privado de prueba; observar el monitor público durante toda la transición. Comprobar que no sale una superficie privada trasladada, que las otras salidas siguen y que no se rearma una salida cerrada o de identidad dudosa. |

En cada topología, medir con el mismo servicio y duración: directo sin panel, radar, miniaturas y ampliación. Registrar CPU del proceso y WebView2, memoria privada, cadencia de cambios de diapositiva (mediana y p95), latencia de captura, FPS efectivos y recuperación ante un monitor que falle. Repetir con distintos tamaños y tasas seleccionables. Los valores actuales de programación son presupuestos iniciales de trabajo, no límites operativos certificados. La aceptación de rendimiento y la ausencia de destellos privados durante cambios físicos no se deducen de las pruebas sintéticas.
