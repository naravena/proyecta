# Mapa de repositorio

## Estado auditado (no es estructura ya migrada)
Desktop main 4034f00007a7e0f379e82c5f9dc25384804fff51: apps/desktop/src-tauri/src/lib.rs (library.json, comandos), lan.rs (HTTP/QR), apps/desktop/web/ (UI, projector, stage, remote), crates/core-engine/src/lib.rs (Song, AppSnapshot, ServiceEntry).
Ensayo main fbdd2c79224fbdbd1d7cd3690887f66c05ecb166: src-tauri/src/lib.rs (comandos, sync_cloud solo canciones); crates/songbook-store/src/{lib.rs,cloud.rs} (SQLite, metadatos/cola/conflictos); crates/turso-sync/src/lib.rs (libSQL directo, versiones/idempotencia); database/migrations/0001_initial.sql; tools/turso/; web/{commands,controller,connections,setlists,reader,charts,catalog,song-form}.js; tests/smoke.mjs; .github/workflows/android.yml (Bun y jobs paralelos).
Core fijado por Ensayo: 77ca5dd212d72dc4c33cf0adb72dea6ec0e10348, crates/core-engine/src/rehearsal.rs (transposición, ChordPro, Setlist, RehearsalLibrary). Falta en main Desktop auditado. No actualizar SHA a ciegas.

## Objetivo tras F0
- apps/desktop/ permanece.
- apps/ensayo/{src-tauri,web,package.json}: importar Ensayo con historial.
- apps/api/{src,tests,wrangler.jsonc,package.json}: Worker (F3).
- crates/{core-engine,songbook-store,turso-sync}: compartir mediante workspace local.
- database/{migrations,imports}, tools/turso: conservar esquema/herramientas.
- contracts/{openapi.yaml,schemas}: F2.
- tests/{fixtures,integration,e2e}: pruebas cruzadas; conservar smoke actual.
- docs/adr, ARCHITECTURE, ECOSYSTEM_ROADMAP, STATUS, TESTING, CODEX_THREADS.
- Cargo.toml/Cargo.lock y package.json/bun.lock raíz; workflows CI/release.
Rutas nuevas son objetivos, no afirmar que existen antes de su fase. Actualizar este mapa tras mover archivos.
