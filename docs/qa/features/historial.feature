# language: es
Característica: Historial musical compartido, interpretaciones reales y estadísticas

  @QA-HIST-001 @P0 @componente @automatizada
  Escenario: Agregación determinista de interpretaciones reales, zonas horarias DST, tono desconocido y múltiples participantes
    # Entorno: Rust puro; dominio compartido Desktop, Android y WASM
    # Prueba: crates/core-engine/src/history.rs :: domain_statistics_preserve_snapshots_dst_dates_unknown_keys_and_participant_dedup
    Dadas interpretaciones confirmadas en cambio de horario de verano, con repeticiones, tono desconocido, anulación, pendiente offline y repertorio previsto
    Cuando se calculan las estadísticas históricas y comparación previsto vs real
    Entonces agrupa por fecha local real, excluye anulados y pendientes, no multiplica actuaciones por participantes y distingue tonos desconocidos y canciones nunca interpretadas

  @QA-HIST-002 @P0 @integración_de_sistemas @automatizada
  Escenario: Confirmación manual independiente de proyección y publicación, repeticiones, modulaciones e inmutabilidad de instantáneas
    # Entorno: Miniflare Workerd + SQLite migrado 0001..0017
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd history S7.6: confirmation independence, improvised vs setlist entries, modulations, unknown key, retries and snapshot immutability
    Dada una canción oficial en un evento de tipo reunión y un repertorio publicado sin confirmaciones previas
    Cuando se confirman interpretaciones improvisadas, previstas y repetidas con reintento idempotente y se edita o retira la canción o participantes
    Entonces las interpretaciones conservan título, evento, cantantes, tono desconocido y modulaciones intactos sin duplicados ni confirmación automática al publicar

  @QA-HIST-003 @P0 @integración_de_sistemas @automatizada
  Escenario: Matriz de autorización para anular y correcciones enlazadas inmutables
    # Entorno: Miniflare Workerd + SQLite migrado 0001..0017
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd history S7.6: void authorization matrix, immutable void preservation and linked corrections
    Dadas interpretaciones confirmadas por distintos miembros de la banda e intentos de anulación por autor, integrante ajeno, director, administrador, usuario revocado e iglesia externa
    Cuando se anulan registros y se emite una corrección enlazada atómica mediante supersedesPerformanceId
    Entonces solo autor, director o administrador autorizado pueden anular, el registro previo se preserva con motivo y la corrección exige anulación previa o conjunta

  @QA-HIST-004 @P1 @integración_de_sistemas @automatizada
  Escenario: Consulta compartida paginada por filtros combinados y aislamiento por banda e iglesia
    # Entorno: Miniflare Workerd + SQLite migrado 0001..0017
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd history S7.6: paginated /sync/history filters, key matching, church-wide admin scope and multi-tenant isolation
    Dadas interpretaciones distribuidas en varias bandas, fechas, tonos, modulaciones, instrumentos, cantantes e iglesias distintas
    Cuando se consulta /sync/history combinando filtros, cursores de paginación y alcance por banda o iglesia
    Entonces el servidor aplica filtros combinados, orden descendente paginado sin solapes y restringe el alcance global de iglesia estrictamente a administradores del mismo tenant

  @QA-HIST-005 @P0 @componente @automatizada
  Escenario: Paridad WASM/Rust en estadísticas musicales, normalización y zona horaria DST
    # Entorno: WebAssembly (proyecta_ensayo_web) en Bun + core-engine Rust
    # Prueba: apps/ensayo/tests/wasm.mjs :: Historial y estadísticas S7.6 en WASM: zonas DST, desconocidos y agregación determinista
    # Prueba: crates/core-engine/src/history.rs :: unsealed_history_uses_the_civil_date_of_the_event_zone
    Dadas actuaciones confirmadas y anuladas con fechas en cambio horario DST, varios participantes y canciones sin interpretar
    Cuando el módulo WASM ejecuta normalización de partes, filtrado y estadísticas musicales
    Entonces WASM y Rust agrupan por la fecha civil esperada, incluso sin fecha sellada en Katmandú y Santiago

  @QA-HIST-006 @P0 @integración_de_sistemas @automatizada
  Escenario: Cola offline, cuarentena tras revocación, aislamiento entre bandas e independencia de copias S7.5
    # Entorno: Store SQLite nativo (songbook-store) + adaptador HTTP (turso-sync)
    # Prueba: crates/songbook-store/src/api.rs :: offline_confirmations_and_voids_respect_quarantine_scope_isolation_and_backup_exclusion
    # Prueba: crates/turso-sync/src/api.rs :: history_query_builder_enforces_whitelist_and_encodes_values
    Dadas interpretaciones y anulaciones encoladas sin conexión, múltiples bandas e iglesias y una copia de seguridad local S7.5
    Cuando se bloquea una operación rechazada, se revoca el acceso o se genera un respaldo local
    Entonces la cola visible conserva las operaciones pendientes sin enviar tras revocación, aísla cada banda/iglesia y excluye el historial compartido del respaldo local

  @QA-HIST-007 @P1 @componente @automatizada
  Escenario: Escalado determinista sobre volumen sintético multianual (5 años, 1400 registros)
    # Entorno: Rust puro (lumenstage-core::history)
    # Prueba: crates/core-engine/src/history.rs :: multi_year_synthetic_history_volume_scales_deterministically
    Dadas 1300 interpretaciones vigentes y 100 anuladas repartidas a lo largo de 5 años sintéticos con 52 canciones y 3 instrumentos
    Cuando se ejecutan consulta paginada y estadísticas históricas completas
    Entonces devuelve totales exactos y tiempos medidos reproducibles sin duplicar conteos ni omitir paginación

  @QA-HIST-008 @P0 @integración_de_sistemas @automatizada
  Escenario: Confirmaciones simultáneas desde dos dispositivos del mismo usuario y consulta paginada de volumen
    # Entorno: Miniflare Workerd + SQLite migrado 0001..0017
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd history S7.6: multi-device same-user confirmations and multi-page query scale
    Dadas dos sesiones activas de dispositivos distintos vinculados al mismo miembro
    Cuando ambos confirman actuaciones en paralelo, reintentan una operación entre dispositivos y consultan 62 registros paginados
    Entonces ambas confirmaciones sellan sin colisión, el reintento es idempotente y la paginación por cursor recorre exactamente 62 registros únicos

  @QA-HIST-009 @P0 @sistema @automatizada
  Escenario: Interfaz Fluent 2 Desktop de historial confirmado, confirmación guiada/improvisada y estadísticas separadas de Informes
    # Entorno: Playwright Chromium + bridge Rust real (collaboration_bridge) y WebView2 Desktop Windows 11
    # Prueba: apps/desktop/tests/collaboration.mjs :: Desktop Fluent 2 S7.6: historial musical confirmado, confirmación guiada/improvisada, filtros y estadísticas
    # Prueba: apps/desktop/tests/e2e.mjs :: WebView2 S7.6: proyectar en directo no genera interpretaciones y Historial musical respeta separación local/compartida
    Dado un usuario autenticado con banda y canción oficial en Desktop Fluent 2
    Cuando confirma una canción improvisada con tono desconocido y modulaciones, crea un evento de tipo reunión y abre Estadísticas
    Entonces distingue explícitamente pendientes de servidor frente a confirmadas y mantiene el historial musical separado de la proyección local

  @QA-HIST-010 @P0 @integración_de_sistemas @automatizada
  Escenario: Flujo PWA IndexedDB + API local offline a reconexión y consulta remota /sync/history
    # Entorno: Playwright Chromium + Service Worker PWA + Miniflare API
    # Prueba: apps/ensayo/tests/local-api.test.mjs :: PWA y API local S7.6: confirmar offline sin proyectar, reconectar, filtrar dual y consultar /sync/history
    Dado un integrante conectado en Ensayo PWA que pasa a modo sin conexión y confirma una interpretación no proyectada
    Cuando reconecta al recuperar red y consulta /sync/history y estadísticas WASM
    Entonces la confirmación pendiente pasa a sellada en el servidor conservando modulaciones, tono desconocido y estado sincronizado

  @QA-HIST-011 @P1 @componente @automatizada
  Escenario: Límites de paginación local con orden estable
    # Entorno: Rust puro y renderizadores Desktop/Ensayo PWA con Rust/WASM y datos sintéticos sin conexión
    # Prueba: crates/core-engine/src/history.rs :: local_page_boundaries_preserve_order_filters_and_totals
    # Prueba: apps/desktop/tests/collaboration.mjs :: Desktop Fluent 2 S7.6: historial musical confirmado, confirmación guiada/improvisada, filtros y estadísticas
    # Prueba: apps/ensayo/tests/local-api.test.mjs :: PWA y API local S7.6: confirmar offline sin proyectar, reconectar, filtrar dual y consultar /sync/history
    Dada una caché sintética de 99, 100, 101 o 1400 interpretaciones
    Cuando se recorren las páginas locales de 100 registros y se filtra por canción
    Entonces cada resultado aparece una vez en orden descendente y los totales no dependen de la página

  @QA-HIST-012 @P1 @componente @automatizada
  Escenario: Fecha civil del dispositivo como referencia de las estadísticas
    # Entorno: Bun con zona horaria Europe/Madrid
    # Prueba: apps/ensayo/tests/history-model.test.ts :: fecha civil de Madrid cerca de medianoche y del cambio de hora
    Dada una consulta con zona local Europe/Madrid
    Cuando se consulta cerca de medianoche, un cambio de mes, año u horario de verano
    Entonces la referencia es el día civil local, no la fecha UTC
