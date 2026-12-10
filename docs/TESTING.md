# Estrategia QA

Ejecutar pruebas durante cada fase; no esperar F7. Registrar comandos, resultados, entorno y pruebas manuales pendientes en STATUS. No declarar éxito por existencia de tests.
- Dominio: cargo fmt --all -- --check; cargo clippy --workspace --all-targets (features/targets compatibles); cargo test --workspace --locked o paquetes afectados. Transposición extendida, ChordPro, UUID, serialización, preview/live y privacidad escenario.
- SQLite: transacción, rollback, migración JSON, corrupción y reintento sin duplicados. Conservar pruebas cloud.rs y songbook-store.
- Turso: esquema vacío/anterior, migraciones incrementales, FK, inmutabilidad, integridad de historial, datos sintéticos; pruebas contra base no productiva.
- API: Bun Test y runtime local/real Workers, contrato OpenAPI, permisos negativos, invitaciones caducadas/reutilizadas, sesiones revocadas, roles por banda, aislamiento iglesia, último admin, abuso/CSRF, ausencia de secretos.
- Sync: dos o más clientes, operaciones duplicadas, respuesta perdida, cambios simultáneos independientes y conflictivos, edición vs borrado, cursor obsoleto, permisos revocados offline, recuperación y convergencia.
- UI: Bun Test para funciones puras; Playwright Chromium/WebKit, conservar browser_bridge/smoke. No confundir WebKit CI con Safari físico.
- Nativo: Windows segundo monitor, multimedia, LAN sin Internet y notas privadas; Android instalación sobre APK firmada anterior, datos y sesión; dos PC, cuatro Android y un iPhone en aceptación.
- PWA: instalación Safari, offline, paridad musical, actualización SW sin perder cola, recuperación de almacenamiento, LAN por QR.
- Release: backup/restauración ensayada, migración copia controlada, compatibilidad clientes, rollback, credenciales antiguas revocadas en cutover autorizado.
- Medir baseline F0 y F7: CI frío/caliente, arranque, memoria, APK, sincronización, renderizado y estabilidad. No optimizar sin evidencia.

CI selectiva por dependencias transitivas; contratos afectan todos; core afecta consumidores; release firmada por hitos. Publicación solo con checks obligatorios correctos.

## F7

Ensayo sintético cerrado de backup/restauración/upgrade añadido a `bun run test:tools`. Matriz física y staging pendiente en [STAGING](STAGING.md); resultados reales en [STATUS](STATUS.md). No confundir suites de adaptadores/fixtures con interoperabilidad física o Turso remoto.

Cierre H6: 56 Rust + doc-tests, 8 transporte local, 20 datos/contratos, 16 escenarios workerd, fmt/Clippy/TS, WASM y Chromium/WebKit, UI nativa/shared y guards CI/Android PASS. Empaquetado real NSIS/MSI PASS tras declarar ICO existente. CI Core 48534183861, Ensayo/Android 48534183983, Web 48533794918 y datos/API 48532519492 PASS. Pruebas físicas y remotas siguen pendientes; tamaños/alcance en STATUS.
