# language: es
Característica: Escenario

  @QA-ESC-001 @P0 @componente @automatizada
  Escenario: Servicio guardado conserva las notas privadas
    # Entorno: Rust puro; dominio compartido por Windows, Android y WASM
    # Prueba: crates/core-engine/src/lib.rs :: saved_service_round_trips_with_private_notes
    Dado un servicio con notas de escenario
    Cuando se serializa y vuelve a abrir
    Entonces las notas se recuperan sin perder su contenido

  @QA-ESC-002 @P0 @componente @automatizada
  Escenario: El mando LAN no recibe notas ni avisos privados
    # Entorno: Rust del adaptador Windows
    # Prueba: apps/desktop/src-tauri/src/lan.rs :: remote_state_does_not_contain_stage_notes_or_stage_only_alerts
    Dado un servicio con notas y aviso de escenario
    Cuando se obtiene el snapshot del mando
    Entonces las notas y el aviso privado no están incluidos

  @QA-ESC-003 @P0 @componente @automatizada
  Escenario: El estado de escenario excluye avisos solo de proyección
    # Entorno: Rust del adaptador Windows
    # Prueba: apps/desktop/src-tauri/src/lan.rs :: stage_state_keeps_private_notes_but_drops_projector_only_alerts
    Dado un servicio con notas privadas y aviso dirigido a proyección
    Cuando se genera el estado para Escenario
    Entonces conserva las notas y no incluye el aviso de proyección

  @QA-ESC-004 @P0 @componente @automatizada
  Escenario: Snapshot LAN mínimo sin biblioteca ni imágenes grandes
    # Entorno: Rust del adaptador Windows
    # Prueba: apps/desktop/src-tauri/src/lan.rs :: lan_snapshots_exclude_library_history_and_large_local_images
    Dado un servicio con historial, biblioteca e imágenes locales
    Cuando se crea el snapshot para LAN
    Entonces no se envían biblioteca, historial ni imágenes grandes

  @QA-ESC-005 @P0 @sistema @automatizada
  Escenario: Notas y avisos de escenario no aparecen en proyección
    # Entorno: Windows interactivo; Tauri y WebView2 reales por CDP, local o CI con integridad Medium
    # Prueba: apps/desktop/tests/e2e.mjs :: Notas privadas e indicación privada aparecen en Escenario y nunca en Proyección
    Dado un servicio aislado con nota privada
    Cuando se abre Escenario, se proyecta y se envía un aviso privado
    Entonces Escenario muestra nota y aviso y Proyección solo el contenido público, incluso si escucha notificaciones sin filtro

  @QA-ESC-006 @P0 @aceptación @parcial
  Escenario: LAN en un segundo dispositivo sin Internet
    # Entorno: Windows y segundo dispositivo físico (aceptación pendiente)
    # Entorno de prueba: componente Rust Desktop; valida filtrado del payload LAN
    # Prueba: apps/desktop/src-tauri/src/lan.rs :: remote_state_does_not_contain_stage_notes_or_stage_only_alerts
    Dado un Desktop y otro dispositivo conectados a una LAN aislada
    Cuando se enlazan mando y escenario, se proyecta y se envía un aviso privado
    Entonces se mantiene el directo offline y el mando público no recibe la nota ni el aviso privado

  @QA-ESC-007 @P0 @componente @automatizada
  Escenario: Emitir estados públicos sin campos privados y conservar escenario durante el negro global
    # Entorno: serialización de payload del adaptador Desktop; Rust local
    # Prueba: apps/desktop/src-tauri/src/lib.rs :: public_snapshot_never_serializes_stage_fields_and_stage_ignores_global_black
    Dado el mismo directo con notas, tono, acordes y un aviso privado
    Cuando se enciende la pantalla negra pública
    Entonces público y escenario comparten el cursor, solo público queda negro y su payload no contiene campos privados
  @QA-ESC-008 @P0 @integración_de_sistemas @parcial
  Escenario: Reconexión del director sin reproducir órdenes pendientes
    # Entorno: LAN aislada y sin Internet, con corte de red, director autorizado y visor de solo lectura
    # Entorno de prueba: sesión HTTP local, rotación de conexión y denegación de credencial ajena; falta pérdida de Wi-Fi real.
    # Prueba: apps/desktop/tests/e2e.mjs :: Dirección LAN: salto en directo, carrera de revisión, negro y reconexión
    # Prueba: apps/ensayo/src-tauri/src/lan.rs :: director_uses_distinct_route_and_sends_the_observed_revision
    Dada una navegación confirmada por Desktop cuya respuesta se pierde y un cliente que solo tiene permiso de visor
    Cuando se interrumpe la red, el operador navega y el director vuelve a conectar
    Entonces el director recupera la posición vigente sin reenviar la orden, se rechazan comandos de la conexión anterior y el visor no puede navegar ni recibe datos musicales
