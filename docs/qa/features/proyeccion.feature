# language: es
Característica: Proyección

  @QA-PRO-001 @P0 @componente @automatizada
  Escenario: Separar letra en diapositivas
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/lib.rs :: blank_paragraphs_split_lyrics_and_ignore_empty_edges
    Dada una letra con párrafos y líneas vacías en los extremos
    Cuando se divide la letra
    Entonces cada párrafo no vacío produce una diapositiva

  @QA-PRO-002 @P0 @componente @automatizada
  Escenario: Repetir una canción en el servicio
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/lib.rs :: same_song_can_be_added_twice_as_distinct_service_entries
    Dada una canción en la biblioteca
    Cuando se añade dos veces al servicio
    Entonces se obtienen dos entradas con identificadores distintos

  @QA-PRO-003 @P0 @componente @automatizada
  Escenario: Cambiar la vista previa sin alterar el directo
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/lib.rs :: preview_does_not_change_live_until_go_live
    Dado un servicio con varias diapositivas
    Cuando se cambia la vista previa y después se envía al directo
    Entonces el directo solo cambia al confirmar el envío

  @QA-PRO-004 @P0 @componente @automatizada
  Escenario: Navegación en los límites del servicio
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/lib.rs :: live_navigation_crosses_entries_and_stops_at_service_edges
    Dadas varias entradas con diapositivas
    Cuando se avanza y retrocede cruzando entradas
    Entonces se respeta el orden y nunca se sale de los extremos

  @QA-PRO-005 @P0 @componente @automatizada
  Escenario: Pantalla negra conserva la posición del directo
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/lib.rs :: black_screen_preserves_live_position_and_can_be_restored
    Dada una diapositiva en directo
    Cuando se activa negro y se restaura
    Entonces vuelve la misma diapositiva

  @QA-PRO-006 @P0 @componente @automatizada
  Escenario: Rechazar temas de proyección fuera de rango
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/lib.rs :: presentation_theme_rejects_unsafe_colors_and_sizes
    Dado un tema con colores o tamaños inválidos según la validación
    Cuando se intenta aplicar el tema
    Entonces se rechazan colores inseguros y tamaños fuera de rango
    Y un tema anterior sin modo de tamaño se sigue leyendo y admite familias válidas

  @QA-PRO-007 @P0 @sistema @automatizada
  Escenario: Navegación en directo y pantalla negra en la ventana real
    # Entorno: Windows interactivo; Tauri y WebView2 reales por CDP, local o CI con integridad Medium
    # Prueba: apps/desktop/tests/e2e.mjs :: Proyectar al directo, navegar con teclado y apagar/restaurar pantalla negra sin perder posición
    Dada una canción de dos diapositivas en un servicio aislado
    Cuando se proyecta, se selecciona otra diapositiva, se navega con el teclado, se alterna negro y se pulsa Escape
    Entonces la nueva selección cambia solo la vista previa hasta que el operador actúa sobre el directo
    Y WebView2 muestra las diapositivas correctas, recupera la posición tras negro y cierra Proyección
    Y el tema manual cambia el tamaño en pantalla y en vista previa, mientras que el modo automático lo limita al viewport
    Y desde el operador Escape cierra primero el diálogo y después la proyección sin perder la posición
    Y un doble clic sobre una diapositiva no seleccionada la envía al directo aunque el primer clic actualice la vista previa

  @QA-PRO-008 @P0 @aceptación @manual
  Escenario: Segundo monitor y regreso tras desconexión
    # Entorno: Windows, dos monitores
    Dado dos monitores físicos en Windows y un servicio sintético
    Cuando se abre proyección, se desconecta y reconecta el monitor y se cierra con botón y Escape
    Entonces la proyección vuelve a controlarse y Operador sigue respondiendo

  @QA-PRO-009 @P0 @aceptación @pendiente
  Escenario: Comprobar multimedia en el monitor físico
    # Entorno: Windows físico
    Dado un servicio sintético con recursos de audio y vídeo y un monitor de proyección
    Cuando se reproducen los recursos desde Operador
    Entonces la reproducción se ve y se oye en el destino previsto sin bloquear Operador

  @QA-PRO-010 @P0 @componente @automatizada
  Escenario: Resolver topologías extensibles y recuperar solo identidades únicas
    # Entorno: Rust Windows; topologías sintéticas de uno, cuatro y 48 monitores, sin ventanas reales
    # Prueba: apps/desktop/src-tauri/src/displays.rs :: topology_plans_many_outputs_and_recovers_only_unique_targets
    # Prueba: apps/desktop/src-tauri/src/displays.rs :: simulated_topology_transitions_preserve_identity_and_never_promote_stage_to_public
    Dadas coordenadas negativas, DPI distintos y salidas públicas y de escenario
    Cuando cambia el orden de enumeración y una pantalla desaparece y vuelve con identidad ambigua o única
    Entonces solo se reponen coincidencias únicas, sin armar salidas nuevas ni perder la ocultación o el negro individual

  @QA-PRO-011 @P1 @integración @automatizada
  Escenario: Restaurar asignaciones y perfiles sin abrir salidas al iniciar
    # Entorno: adaptador Desktop Windows; preferencias JSON temporales
    # Prueba: apps/desktop/src-tauri/src/displays.rs :: assignments_and_independent_profiles_survive_reopen_without_arming
    Dados un perfil duplicado y una pantalla asignada
    Cuando se abre de nuevo el almacén
    Entonces la asignación y el perfil son independientes y ninguna salida queda armada

  @QA-PRO-012 @P0 @aceptación @manual
  Escenario: Mantener las salidas en su destino físico y proteger el escenario durante cambios de Windows
    # Entorno: Windows 11 físico; HDMI, extensiones y clones, DPI mixto y suspensión
    Dados varios monitores reales y avisos privados sintéticos en escenario
    Cuando se desconecta o reubica una salida, cambia el DPI o se suspende Windows
    Entonces no se ve contenido privado en ningún monitor público y las salidas recuperadas respetan su estado anterior

  @QA-PRO-013 @P0 @sistema @automatizada
  Escenario: Reproducir un archivo local en WebView2 sin sustituir el servicio
    # Entorno: Windows interactivo o CI con integridad Medium; CDP, WebView2 y MP4 sintético (H.264/AAC)
    # Prueba: apps/desktop/tests/e2e.mjs :: Multimedia: cargar un MP4 sintético en WebView2 sin sustituir el servicio
    Dado un vídeo local de 64 por 48 píxeles en un servicio aislado
    Cuando se carga en vista previa, se proyecta, se pausa, se detiene, se ajustan volumen y encuadre, se busca y se deja terminar
    Entonces la vista previa empieza silenciada, WebView2 decodifica el archivo y se conserva la posición del servicio
    Y los medios incompatibles o ausentes tienen un mensaje sin modificar el directo

  @QA-PRO-014 @P0 @componente @automatizada
  Escenario: Armar solo salidas públicas habilitadas e inequívocas
    # Entorno: plan de salida Desktop; topología sintética con origen negativo
    # Prueba: apps/desktop/src-tauri/src/displays.rs :: automatically_arms_only_public_identifiable_enabled_visible_outputs
    Dadas asignaciones públicas, ambiguas, ocultas, desconectadas, de escenario y del operador
    Cuando se proyecta una selección
    Entonces solo se arma la salida pública habilitada e identificable y se conserva su negro

  @QA-PRO-015 @P0 @aceptación @manual
  Escenario: Abrir y cubrir el monitor público al proyectar una selección
    # Entorno: Windows interactivo con dos monitores independientes; ejecutar e2e.mjs --physical-output
    # Prueba: apps/desktop/tests/e2e.mjs :: Pantallas: abrir una salida asignada, respetar negro y cubrir su viewport
    Dado un monitor secundario inequívoco asignado como salida pública
    Cuando se proyecta con apertura automática desactivada y luego activada, mientras el negro está activo
    Entonces solo se abre cuando la preferencia lo permite, respeta negro, cubre su viewport y Escape cierra la salida
    Y un doble clic vuelve a abrir la salida pública asignada sin habilitar las que tienen apertura automática desactivada
    Y dos salidas públicas siguen la misma búsqueda temporal y solo la principal habilita audio

  @QA-PRO-016 @P0 @componente @automatizada
  Escenario: Ignorar eventos anteriores a cambios de transporte multimedia
    # Entorno: Rust del adaptador Desktop; transporte en memoria, sin reproductor externo
    # Prueba: apps/desktop/src-tauri/src/media.rs :: stopped_and_seeked_transport_ignores_stale_player_reports
    Dado un vídeo con duración conocida en reproducción
    Cuando se busca otra posición y llega un evento atrasado antes de pausar y detener
    Entonces el evento no sustituye la posición nueva y detener vuelve al origen sin perder la duración

  @QA-PRO-017 @P0 @sistema @automatizada
  Escenario: Mantener los mandos visibles en un viewport compacto
    # Entorno: Windows interactivo o CI con integridad Medium; WebView2 y viewport de prueba por CDP
    # Prueba: apps/desktop/tests/e2e.mjs :: Operador: mantener barras visibles y redimensionar paneles sin scroll global
    Dado un servicio sintético que desborda su lista en una ventana compacta
    Cuando se desplaza la lista, se selecciona una entrada y se redimensiona el panel en una ventana amplia
    Entonces la lista conserva su desplazamiento, la ventana no se desplaza globalmente y los mandos siguen visibles
    Y la barra lateral conserva el único acceso LAN y las teclas del separador no modifican el directo

  @QA-PRO-018 @P0 @componente @automatizada
  Escenario: Distinguir la corrección local de una diapositiva de la edición en biblioteca local
    # Entorno: núcleo Rust puro; memoria temporal, sin biblioteca compartida remota
    # Prueba: crates/core-engine/src/lib.rs :: contextual_slide_edit_distinguishes_local_fix_from_official_library_song
    Dada una canción añadida dos veces al servicio
    Cuando se corrige una diapositiva solo en el servicio y otra actualizando también la biblioteca local
    Entonces la corrección local no altera la biblioteca ni repeticiones previas y la actualización de canción oficial conserva orden y estado local

  @QA-PRO-019 @P0 @sistema @automatizada
  Escenario: Operar diapositivas completas, modos persistentes, edición contextual y preview proporcional
    # Entorno: Windows interactivo o CI con integridad Medium; CDP y WebView2
    # Prueba: apps/desktop/tests/e2e.mjs :: Servicio: texto completo, modos persistentes, edición contextual y preview proporcional
    Dada una canción larga añadida al servicio
    Cuando se recorren los modos Lista, Compacto expandible y Cuadrícula, se corrige una diapositiva en el servicio y se inspecciona la vista previa proporcional
    Entonces el modo Lista muestra todas las líneas sin recorte, la corrección no muta la biblioteca y el modo de diapositivas persiste al recargar
  @QA-PRO-020 @P0 @integración_de_sistemas @parcial
  Escenario: El director repite o salta sin confirmación y sin confundir consulta con navegación
    # Entorno: Desktop, Ensayo y cliente musical por LAN aislada con una canción repetida
    # Entorno de prueba: WebView2 real y petición LAN en loopback; núcleo Rust comprueba independencia de preview. Falta Ensayo instalado y escenario físico.
    # Prueba: apps/desktop/tests/e2e.mjs :: Dirección LAN: salto en directo, carrera de revisión, negro y reconexión
    # Prueba: crates/core-engine/src/direction.rs :: navigation_arbitrates_by_revision_and_respects_blackout_and_reconnection
    Dado un directo con dos apariciones de una misma canción y una sesión de dirección autorizada
    Cuando el director navega explícitamente a la segunda aparición, repite su sección y después abre una variante personal mientras el operador prepara preview
    Entonces las cuatro vistas reflejan los saltos aceptados y ni la consulta ni el preview cambian la posición

  @QA-PRO-021 @P0 @integración_de_sistemas @parcial
  Escenario: Los cambios musicales y el orden futuro conservan la diapositiva pública activa
    # Entorno: Desktop, escenario y Ensayo en una sesión LAN con datos sintéticos
    # Entorno de prueba: WebView2/loopback comprueba privacidad y acordes; núcleo Rust verifica el orden futuro, la letra y la posición. Falta un dispositivo musical físico.
    # Prueba: apps/desktop/tests/e2e.mjs :: Dirección LAN: salto en directo, carrera de revisión, negro y reconexión
    # Prueba: crates/core-engine/src/direction.rs :: music_and_future_order_leave_the_current_lyric_and_position_intact
    Dada una diapositiva activa y varias secciones futuras
    Cuando se modifican los acordes y el tono y se reordenan secciones futuras
    Entonces las vistas musicales autorizadas muestran el arreglo actualizado, la diapositiva pública no cambia y ninguna vista pública recibe campos privados

  @QA-PRO-022 @P0 @integración_de_sistemas @parcial
  Escenario: Órdenes simultáneas y controles de seguridad del operador
    # Entorno: Desktop y Ensayo con barrera de sincronización
    # Entorno de prueba: WebView2 y cliente HTTP local con misma revisión; pendiente validación con dispositivos físicos.
    # Prueba: apps/desktop/tests/e2e.mjs :: Dirección LAN: salto en directo, carrera de revisión, negro y reconexión
    Dadas dos órdenes de navegación sobre la misma revisión y un operador con controles de seguridad
    Cuando ambas compiten y el operador activa negro o parada de emergencia
    Entonces Desktop acepta la primera orden válida y rechaza la segunda sin reintento, muestra el último actor aceptado y mantiene el negro; tras una parada solo el operador puede reanudar el mando remoto

  @QA-PRO-023 @P0 @sistema @automatizada
  Escenario: Gestionar un medio ausente o movido sin perder servicio ni filtrar avisos al público
    # Entorno: Windows interactivo o CI con integridad Medium; WebView2, transporte Rust y MP4 sintético
    # Prueba: apps/desktop/src-tauri/src/lib.rs :: missing_media_state_recovers_via_retry_relocate_omit_without_leaking_to_public
    # Prueba: apps/desktop/src-tauri/src/media.rs :: missing_media_recovery_and_late_events_preserve_transport_state
    # Prueba: apps/desktop/tests/e2e.mjs :: Multimedia: medio ausente o movido permite reintentar, localizar, cancelar y omitir sin filtrar al público
    Dado un servicio activo con un elemento multimedia cuyo archivo fue movido o no es accesible y pantalla negra activa
    Cuando el operador reintenta, cancela o vuelve a localizar el medio y finalmente lo omite
    Entonces solo el operador ve el aviso y las opciones de recuperación, se conservan el servicio, la posición y el negro, los eventos tardíos se ignoran y el público no recibe rutas ni avisos técnicos

  @QA-PRO-024 @P0 @integración_de_sistemas @parcial
  Escenario: Integración completa de servicio sintético con director LAN, salidas separadas, corte de red y medio ausente
    # Entorno: Desktop Windows con segundo monitor, dispositivo físico Android/PWA en Wi-Fi real y medio local ausente
    # Entorno de prueba: WebView2 real (operador, proyección y escenario), navegadores Chromium contra servidor LAN local y corte simulado por rutas; falta hardware físico externo
    # Prueba: apps/desktop/tests/e2e.mjs :: Integración S7.4: servicio sintético completo con director LAN, pantalla pública, escenario, corte de red y medio ausente
    Dado un servicio sintético con una canción repetida, notas privadas y un vídeo ausente
    Cuando el director salta a la segunda aparición y cambia acordes, el operador activa negro, cae y vuelve la red, se omite el medio ausente y se sustituye el servicio
    Entonces cada salida y cliente recibe solo los campos permitidos, el negro y el servicio sobreviven y los enlaces anteriores quedan invalidados

  @QA-PRO-025 @P0 @integración @automatizada
  Escenario: Guardar una corrección en la diapositiva activa sin emitirla
    # Entorno: adaptador Desktop, dominio Rust y WebView2 real, sin pantalla física
    # Prueba: apps/desktop/src-tauri/src/lib.rs :: saving_live_lyrics_keeps_public_text_until_explicit_projection
    # Prueba: crates/core-engine/src/lib.rs :: contextual_slide_edit_distinguishes_local_fix_from_official_library_song
    # Prueba: apps/desktop/tests/e2e.mjs :: Servicio: texto completo, modos persistentes, edición contextual y preview proporcional
    Dada una diapositiva en directo
    Cuando el operador corrige su letra en el servicio y guarda sin volver a proyectarla
    Entonces la salida pública conserva el texto anterior incluso tras alternar negro
    Y la publicación explícita muestra el texto corregido sin alterar acordes, tono ni biblioteca

  @QA-PRO-026 @P1 @sistema @automatizada
  Escenario: Reutilizar un tema por entrada y configurar el escenario independientemente
    # Entorno: Desktop Windows y WebView2 real con servicio sintético
    # Prueba: apps/desktop/tests/e2e.mjs :: Temas reutilizables, escenario sin duplicación y cierre completo del operador
    # Prueba: crates/core-engine/src/lib.rs :: theme_presets_are_independent_and_invalid_updates_are_atomic
    # Prueba: crates/core-engine/src/lib.rs :: stage_settings_validate_without_changing_public_theme
    Dadas dos entradas del servicio y una salida pública abierta
    Cuando se guarda un tema y se adapta su copia para la otra entrada
    Entonces el tema original y el directo conservan sus ajustes
    Y la configuración de escenario persiste sin duplicar la letra ni dejar salidas abiertas al cerrar el operador
