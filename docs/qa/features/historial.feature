# language: es
Característica: Historial musical compartido, interpretaciones reales y estadísticas

  @QA-HIST-001 @P0 @componente @automatizada
  Escenario: Agregación determinista de interpretaciones reales, zonas horarias DST, tono desconocido y múltiples participantes
    # Entorno: Rust puro; dominio compartido Desktop, Android y WASM
    # Prueba: crates/core-engine/src/history.rs :: domain_statistics_preserve_snapshots_dst_dates_unknown_keys_and_participant_dedup
    Dadas interpretaciones confirmadas en cambio de horario de verano, con repeticiones, tono desconocido, anulación, pendiente offline y repertorio previsto
    Cuando se calculan las estadísticas históricas y comparación previsto vs real
    Entonces agrupa por fecha local real, excluye anulados y pendientes, no multiplica actuaciones por participantes y distingue tonos desconocidos y canciones nunca interpretadas
