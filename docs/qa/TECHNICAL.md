# Inventario técnico de QA

Comprobaciones automatizadas de infraestructura, contratos y adaptadores que no se expresan como flujos de usuario.

| ID | Comprobación | Referencia exacta | Nivel / entorno |
| --- | --- | --- | --- |
| QA-TEC-001 | Aislamiento de ruta Desktop debug | `apps/desktop/src-tauri/src/lib.rs :: data_dir_override_ignores_empty_values_and_keeps_custom_path` | componente · Rust del adaptador Windows |
| QA-TEC-002 | Ciclo de vida del worker local sin red ni activar credenciales | `crates/songbook-store/src/api.rs :: background_lifecycle_stops_cleanly_without_network_or_credentials_activation` | integración · Windows y Android; Rust/SQLite local, sin servicios externos |
| QA-TEC-003 | Validación del transporte: URL segura y sin inyección de query | `crates/turso-sync/src/api.rs :: transport_rejects_insecure_urls_credentials_and_query_injection` | componente · Rust local; transporte y reconciliación para clientes nativos |
| QA-TEC-004 | Contrato de límites de canción compartido Rust/TS | `crates/turso-sync/src/api.rs :: shared_song_fixtures_match_typescript` | contrato · Rust local; transporte y reconciliación para clientes nativos |
| QA-TEC-005 | Validación de URL de Turso sin credenciales ni consulta | `crates/turso-sync/src/lib.rs :: accepts_only_turso_urls_without_credentials_or_query_strings` | componente · Rust local; transporte y reconciliación para clientes nativos |
| QA-TEC-006 | Exclusión de disparadores y liberación al cancelar | `crates/turso-sync/src/reconciliation.rs :: overlapping_triggers_are_excluded_and_cancellation_releases_gate` | componente · Rust local; transporte y reconciliación para clientes nativos |
| QA-TEC-007 | Diagnóstico SQL conserva la causa sin token | `tools/turso/test/initial-import.test.mjs :: SQL diagnostics retain the cause without exposing the database token` | integración · Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto |
| QA-TEC-008 | Adaptador cloud usa parámetros y un batch sin objetos TEMP | `tools/turso/test/initial-import.test.mjs :: cloud adapter uses parameter binding and one batch, never executeMultiple or TEMP objects` | integración · Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto |
| QA-TEC-009 | Validación OpenAPI y reserva del transporte colaborativo | `tools/turso/test/contracts.test.mjs :: OpenAPI validates and reserves collaborative transport for F4` | contrato · Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto |
| QA-TEC-010 | Paridad de respuestas WASM y Rust nativo | `apps/ensayo/tests/wasm.mjs :: Adaptadores WASM y Rust nativo: todos los tonos soportados y valores fuera de rango` | contrato · PWA; WASM real y puente Rust local según el caso |
| QA-TEC-011 | Fixtures de límites de canción en workerd | `apps/api/tests/runtime.test.mjs :: workerd: shared Rust/TS song boundary fixtures` | contrato · API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado |
| QA-TEC-012 | Guards de selección Git o reintentos Maven | `crates/ci-tools/src/scope.rs :: test_real_push_and_pr_diffs_select_transitive_consumers` | componente · verificación de tooling local |
| QA-TEC-013 | Guards de selección Git o reintentos Maven | `crates/ci-tools/src/scope.rs :: test_fallback_and_regression_do_not_imply_packaging` | componente · verificación de tooling local |
| QA-TEC-014 | Guards de selección Git o reintentos Maven | `crates/ci-tools/src/retry_maven.rs :: test_only_maven_downloads_retry` | componente · verificación de tooling local |
| QA-TEC-015 | Guards de selección Git o reintentos Maven | `crates/ci-tools/src/retry_maven.rs :: test_bounded_retries_preserve_exit` | componente · verificación de tooling local |
| QA-TEC-016 | Reglas de configuración y firma Android | `crates/ci-tools/src/configure_android.rs :: test_validation_is_unsigned_and_idempotent` | componente · verificación de tooling local |
| QA-TEC-017 | Reglas de configuración y firma Android | `crates/ci-tools/src/configure_android.rs :: test_distribution_without_original_key_fails_closed` | componente · verificación de tooling local |
| QA-TEC-018 | Resultado, ciclo de vida y diagnósticos del runner | `apps/ensayo/tests/runner.test.mjs :: cleanup continues in reverse order and preserves both failures` | componente · verificación de tooling local |
| QA-TEC-019 | Resultado, ciclo de vida y diagnósticos del runner | `apps/ensayo/tests/runner.test.mjs :: artifact write failure preserves the original error and stops tracing` | componente · verificación de tooling local |
| QA-TEC-020 | Resultado, ciclo de vida y diagnósticos del runner | `apps/ensayo/tests/runner.test.mjs :: runner exit and JUnit: empty` | componente · verificación de tooling local |
| QA-TEC-021 | Resultado, ciclo de vida y diagnósticos del runner | `apps/ensayo/tests/runner.test.mjs :: runner exit and JUnit: all skipped` | componente · verificación de tooling local |
| QA-TEC-022 | Resultado, ciclo de vida y diagnósticos del runner | `apps/ensayo/tests/runner.test.mjs :: runner exit and JUnit: pass` | componente · verificación de tooling local |
| QA-TEC-023 | Resultado, ciclo de vida y diagnósticos del runner | `apps/ensayo/tests/runner.test.mjs :: runner exit and JUnit: mixed` | componente · verificación de tooling local |
| QA-TEC-024 | Resultado, ciclo de vida y diagnósticos del runner | `apps/ensayo/tests/runner.test.mjs :: runner exit and JUnit: hooks` | componente · verificación de tooling local |
| QA-TEC-025 | Servidor de pruebas responde 404 a rutas y parámetros no autorizados | `apps/ensayo/tests/smoke.mjs :: Servidor estático, tema persistente y diseño responsive (200% texto / 48px)` | integración · Playwright contra servidor estático local; comprobación dentro de un caso funcional |
| QA-TEC-026 | La recuperación por hardware exige EDID válido con material de serie | `apps/desktop/src-tauri/src/display_identity.rs :: edid_requires_valid_unique_serial_material` | componente · Windows; EDID sintético |
| QA-TEC-027 | CDP abre la ventana del operador en un perfil temporal antes de ejecutar la suite Desktop | `apps/desktop/tests/e2e.mjs :: Desktop: el operador responde por CDP con WebView2` | sistema · Windows WebView2 |
| QA-TEC-028 | Trabajadores concurrentes, fallo original y orden de JUnit | `apps/ensayo/tests/runner.test.mjs :: runner exit and JUnit: parallel` | componente · Bun local |
| QA-TEC-029 | Socket LAN aceptado espera petición diferida | `apps/desktop/src-tauri/src/lan.rs :: accepted_socket_waits_for_delayed_request` | componente · Windows; TCP local, sin aceptación física |
| QA-TEC-030 | Despliegue web condicionado a validación | `crates/ci-tools/src/lib.rs :: test_web_production_deploy_requires_validated_main_push` | componente · verificación de tooling local |
| QA-TEC-031 | Análisis estricto de límites UIAutomator ADB | `crates/android-scripts/src/adb.rs :: parses_bounds_strictly` | componente · verificación de tooling ADB |
| QA-TEC-032 | Redacción de URLs, tokens y secretos en logs ADB | `crates/android-scripts/src/adb.rs :: redacts_urls_hex_and_secrets` | componente · verificación de tooling ADB |
| QA-TEC-033 | Análisis de nodos UIAutomator y entidades XML | `crates/android-scripts/src/xml.rs :: parses_uiautomator_nodes_and_entities` | componente · verificación de tooling ADB |
| QA-TEC-034 | Validación estricta de XML para AndroidManifest | `crates/android-scripts/src/xml.rs :: validates_well_formed_and_rejects_broken_manifest` | componente · verificación de tooling ADB |
| QA-TEC-035 | Interpretar vínculos de aceptación y huecos SDD | `crates/ci-tools/src/check_qa.rs :: sdd_parses_multiple_scenarios_and_explicit_gap` | componente · Rust local |
| QA-TEC-036 | Rechazar requisitos duplicados, inválidos o de otro dominio | `crates/ci-tools/src/check_qa.rs :: sdd_rejects_duplicate_wrong_domain_and_malformed_rows` | componente · Rust local |
| QA-TEC-037 | Rechazar escenarios inexistentes y excepciones inconsistentes | `crates/ci-tools/src/check_qa.rs :: sdd_rejects_unknown_scenarios_and_contradictory_exemptions` | componente · Rust local |
| QA-TEC-038 | La migración preserva invitaciones generales y vínculos de dispositivo emitidos | `tools/turso/test/ecosystem.test.mjs :: individual onboarding migration preserves general invitations and existing device links` | integración · libSQL local, datos sintéticos |
| QA-TEC-039 | Medición optativa del coste de consulta, estadísticas y JSON a cuatro volúmenes | `crates/core-engine/src/history.rs :: history_scale_benchmark` | componente · release local, ejecución explícita, sin umbrales de CI |
