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
    Dadas actuaciones confirmadas y anuladas con fechas en cambio horario DST, varios participantes y canciones sin interpretar
    Cuando el módulo WASM ejecuta normalización de partes, filtrado y estadísticas musicales
    Entonces produce resultados deterministas idénticos al motor Rust agrupados por fecha local real

  @QA-HIST-006 @P0 @integración_de_sistemas @automatizada
  Escenario: Cola offline, cuarentena tras revocación, aislamiento entre bandas e independencia de copias S7.5
    # Entorno: Store SQLite nativo (songbook-store) + adaptador HTTP (turso-sync)
    # Prueba: crates/songbook-store/src/api.rs :: offline_confirmations_and_voids_respect_quarantine_scope_isolation_and_backup_exclusion
    # Prueba: crates/turso-sync/src/api.rs :: history_query_builder_enforces_whitelist_and_encodes_values
    Dadas interpretaciones y anulaciones encoladas sin conexión, múltiples bandas e iglesias y una copia de seguridad local S7.5
    Cuando se bloquea una operación rechazada, se revoca el acceso o se genera un respaldo local
    Entonces la cola visible conserva las operaciones pendientes sin enviar tras revocación, aísla cada banda/iglesia y excluye el historial compartido del respaldo local
