# Mapa de repositorio

> Mapa vigente: Desktop en `apps/desktop`; Android y PWA comparten `apps/ensayo/web` con adaptadores Tauri/Web; la API comparte código entre runtime de pruebas y Supabase Edge. `apps/shared-web/collaboration.js` es fuente de sus copias Desktop y Ensayo (generador `tools/sync-client-assets.mjs`). Migraciones en `database/migrations` (0001–0007). Los registros por fase siguientes son históricos; consulta [STATUS.md raíz](../STATUS.md) para continuidad.

D7: staging y firma Android establecidos; D5–D6 con aceptación física parcial. Producción sin activar. Ver STATUS y el bloque D7.


## H4 — preparación F5.1 (parcial)

- `crates/core-engine/src/publication.rs`: publicación incrustada a ServiceFile independiente; conserva repeticiones y rechaza propuestas/incoherencias. No modifica AppSnapshot ni activa UI/transporte. Adaptador y persistencia de procedencia pendientes.
- `crates/core-engine/src/rehearsal.rs`: transposición a tonalidad publicada reutiliza el parser y transpose_chart existentes.

## H3 — recuperación manual del motor

- `crates/songbook-store/src/api.rs`: un 409 de escritura no impide pull; resolución manual transaccional conserva drafts y genera otro UUID. Lectura cache acotada para adaptadores.

## H3 — lifecycle del motor

- `crates/songbook-store/src/api.rs`: ApiSync.spawn con conexión dedicada, timer/signales/estado observable; UI/perfiles se conectarán en F5.

## H3 — F4.3 candidato a validación integral

- `apps/api/src/sync/collaboration.ts`: drafts/publicaciones con música fijada, eventos/participantes y confirmación/anulación inmutable por interpretación.
- `database/migrations/0005_collaboration_documents.sql`: ámbitos banda/evento, drafts, metadata publicada y hash por interpretación; formatos previos preservados.
- `apps/api/src/sync/read.ts`: snapshot/feed por iglesia/banda, publicaciones históricas y orden explícito; `songbook-store/src/api.rs` conserva caches de cada revisión y drafts tras ACK.
- CI completa por workflow_dispatch o marcador `[full-ci]`; estado y límites de activación en STATUS. F4 no declarada cerrada todavía.

## H3 — F4.2

- `apps/api/src/sync/songbook.ts`: decisiones/aprobación/revisiones oficiales/papelera/restauración/purga restringida.
- `database/migrations/0004_restricted_song_purge.sql`: guard transaccional para purga sin referencias; protección ordinaria de revisiones intacta.

## H3 — motor F4.1 opt-in

- `apps/api/src/sync/{operations,read}.ts`: acciones transaccionales/replay y feed/snapshot con autorización vigente, cursores MAC y límites.
- `crates/turso-sync/src/api.rs`: HTTPS WebPKI/timeout/bounds sin redirects; validación y fixtures compartidas. `crates/songbook-store/src/api.rs`: borradores/cola/caches/cursor/staging atómicos y lifecycle Open/Save/Reconnect/ForegroundTick. UI y activación de perfiles quedan para F5.
- `contracts/fixtures/songs.json`, esquema sync y `tools/turso/generate-sync-contract.mjs`: paridad Rust/workerd y OpenAPI 3.0 generado reproduciblemente.
- `.github/scripts/{scope,retry_maven,test_validation}.py`: selección por dependencias y retries Maven restringidos.

## Histórico — comienzo F4.1, base F2/F3 integrada en 9814c25

- `crates/turso-sync/src/reconciliation.rs`: merge de tres versiones conservador, gate single-flight y cálculo de jitter; pruebas nativas. No contiene lógica musical duplicada ni transporte HTTPS todavía.
- `crates/songbook-store/src/cloud.rs`: rebase compatible atómico con biblioteca/base/versión/cola; prueba rollback/replay. El transporte heredado permanece.
- `docs/ARCHITECTURE.md`, ADR-004/005/006 y roadmap: ratificación 1.2.
- Workflows api/core-tests/ensayo-android: filtros admiten H3 sin modificar despliegues ni checkout. F4.1 no completa; pendientes y evidencia en STATUS.

## F3 — API de seguridad (sin despliegue ni F4)

- `apps/api/src/{index,security,database}.ts`: Worker HTTP, validación/criptografía y libSQL web/transacciones/autorización.
- `apps/api/src/{accounts,resources,recovery}.ts`: bootstrap, invitaciones, sesiones/dispositivos, perfil, roles/bandas, contraseña y recuperación propietario/passkeys/códigos.
- `apps/api/src/permissions.ts`: política musical ratificada para futuro consumidor F4; no mutaciones musicales.
- `apps/api/{package.json,tsconfig.json,wrangler.jsonc}`: dependencias fijadas, TS estricto, Bun build/test y configuración sin routes/deploy.
- `apps/api/tests/{runtime.test,hrana,authenticator,run}.mjs`, `tests/entry.ts`: nueve escenarios en workerd con libSQL sintético y autenticador ES256; wrapper/sonda exclusivamente de pruebas.
- `database/migrations/0003_passkey_metadata.sql`: backup metadata passkeys y vínculo de dispositivo a identidad existente. Migrador anterior reutilizado.
- `docs/API_SECURITY.md`: controles, ejecución, límites medidos y pendientes de despliegue. OpenAPI actualizado login/link; sync F4 reservado.
- `.github/workflows/api.yml`: datos/contratos y Worker Linux/Windows independientes, frozen y dry-run; sin secretos/deploy. F2/F3 CI PASS, incluida regresión Core Windows y Ensayo/UI/Android unsigned en `288b450` (enlaces en STATUS).

## F2 — Datos y contratos (arquitectura 1.1)

- `database/migrations/0002_ecosystem.sql`: ampliación incremental de identidad, bandas, seguridad, propuestas, repertorios publicados, auditoría y feed; `0001` intacta.
- `contracts/{openapi.yaml,schemas/sync-operation-v1.json,README.md}`: API v1, contrato sync F4 reservado y recuperación de migración.
- `tools/turso/test/{ecosystem,contracts}.test.mjs`: upgrade sintético/rollback/FK/inmutabilidad y validación OpenAPI; `test/run.mjs` aísla handles nativos Windows y conserva fallos. Migrador/importador existentes reutilizados.
- `.github/workflows/api.yml`: CI selectiva datos/contratos, Bun 1.4.5 frozen sin deploy. Workflows nativos admiten H2.
- `docs/ARCHITECTURE.md`, ADR-003/004/005 y roadmap: reglas ratificadas 1.1; bloqueo anterior resuelto. F3 añadida en sección anterior, F4 sin implementar.

## Histórico resuelto — Puerta F2 bloqueada (2026-12-09)

- Base y rama: `e7958d1`, `feat/ecosystem-h2`; no se modifica integración ni otros worktrees.
- `docs/STATUS.md`: evidencia y decisiones pendientes de ratificación de F2 y seguridad F3; ninguna fase nueva implementada ni validada.
- `docs/ARCHITECTURE.md` (Identidad y permisos), `docs/ECOSYSTEM_ROADMAP.md` (F2), `docs/adr/ADR-004.md`: fuentes de la puerta de ratificación y autenticación reforzada aún por concretar; no modificadas.
- `database/migrations/0001_initial.sql` y `tools/turso/{migrations,migrate}.mjs`: esquema y migrador existentes reutilizables; sin modificaciones ni ejecución remota. Contratos y API siguen siendo objetivos futuros, no entregables de esta revisión.
- `.github/workflows/{core-tests,ensayo-android}.yml`: filtros existentes no ejecutan este push documental en H2. Sin cambios de workflows ni nueva evidencia CI.
- Cambios generados Desktop preexistentes en este worktree se dejan intactos y fuera del commit documental. Detalles de pruebas no ejecutadas y reanudación en STATUS.

## F1 — Núcleo/persistencia actuales (CI validada en cb9e8f4)

- `crates/core-engine/src/rehearsal.rs`: transposición, ChordPro, biblioteca y repertorios recuperados de `77ca5dd`; reglas de canción reutilizadas por Desktop/Ensayo sin agregado de proyección en música.
- `Cargo.toml`/`Cargo.lock`: core único local para todos los consumidores; sin dependencia Git del core.
- `crates/songbook-store/src/legacy.rs`: migración local Desktop, backup inmutable y marcador transaccional; `src/lib.rs` reutiliza lectura SQLite común. Formatos Ensayo preservados.
- `apps/desktop/src-tauri/src/persistence.rs`: puente SQLite musical/JSON producción; rutas existentes conservadas, pendientes recuperables, sin aplicar ediciones de biblioteca al servicio activo.
- `docs/SQLITE_MIGRATION.md`: invariantes, pruebas, recuperación/rollback y evaluación WASM bloqueada por target ausente.
- F0 verificada con CI en `aa3c6f6`; F1 con CI Windows/UI/Android sin firma en `cb9e8f4`. Solo firma de distribución y validación WASM pendientes. Los apartados siguientes son registros de fases anteriores: el core Git temporal ya fue sustituido.


## Estructura integrada F0

- `apps/desktop/{src-tauri,web,package.json}`: Desktop, identidad y datos preservados.
- `apps/ensayo/{src-tauri,web,package.json,scripts,tests,docs}`: Ensayo importado con historia; configurador Android y smoke adaptados a raíz compartida.
- `crates/core-engine`: core local de Desktop; `crates/songbook-store` y `crates/turso-sync`: importados de Ensayo. F0 conserva temporalmente la referencia Git del core de Ensayo.
- `database/{migrations,imports}`, `tools/turso`: esquema/operaciones existentes sin ejecutar en producción.
- `Cargo.toml`/`Cargo.lock`, `package.json`/`bun.lock`: workspaces raíz. El package-lock operacional original se conserva como evidencia de resolución.
- `.github/workflows/core-tests.yml`, `ensayo-android.yml`: CI nativa/UI/Android sin distribución. Workflows Turso originales bajo `apps/ensayo/.github/workflows` son referencia, no activos.
- `apps/ensayo/tests/test_android_config.py`: guards de firma y validación unsigned. El bridge Rust usa `target/debug/examples` raíz.
- Firma original pendiente solo para distribución. Los apartados siguientes son el mapa histórico previo, no ausencia actual de estos archivos.


## F0.1 — Herramientas de desarrollo, sin cambios de producto

- `AGENTS.md`: una regla incremental de consumidores y preferencia por plataforma/biblioteca estándar, contrastada con Ponytail.
- `.graphifyignore`: exclusiones para un eventual índice estructural local; no activa Graphify ni instala hooks.
- `docs/DEV_ENVIRONMENT.md`: versiones/procedencia, configuración manual reversible, pruebas y límites de medición de Graphify/RTK.
- Venv, binario RTK, grafos, fixtures, logs y bases de evaluación permanecen fuera del repositorio en almacenamiento temporal. No añadirlos a apps ni a los workspaces.
- F0 se declara completada por el usuario; el árbol consultado todavía refleja la revisión anterior. El mapa histórico siguiente no acredita una integración nueva. F1 no iniciada.

## Estado auditado (no es estructura ya migrada)
Verificación F0 del 2026-12-09: Desktop local/remoto `837043e60c2cd5f6a1ff5027c9846136977cfc0a` (incluye la documentación de arquitectura); Ensayo local descargado/remoto `fbdd2c79224fbdbd1d7cd3690887f66c05ecb166`. Rama `feat/ecosystem-integration`; sin importación ni reorganización todavía por bloqueo crítico de continuidad de firma APK. Véase [STATUS](./STATUS.md) para pruebas y reanudación. Los SHA siguientes describen la auditoría histórica, no sustituyen estos HEAD verificados.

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

## Puntos relevantes confirmados en F0

- `Cargo.toml` raíz ya agrupa Desktop y core; aún no incluye crates ni adaptador de Ensayo. No existe todavía Bun Workspace raíz.
- `.github/workflows/core-tests.yml`: test del workspace actual en Windows; no verifica fmt/clippy.
- `.github/workflows/release-windows.yml`: entrega Desktop por tags `v*`; sin cambios en esta subfase.
- En el árbol original de Ensayo: `.github/workflows/android.yml` conserva una clave preview en caché del repositorio; `scripts/configure-android.py` la genera si falta. No son archivos ya importados al monorepo.
- Identidades comprobadas y sin modificar: Desktop `org.lumenstage.desktop`; Ensayo `es.proyecta.ensayo`, APK preview `es.proyecta.ensayo.preview`.
- Referencias de respaldo locales: `backup/ecosystem-desktop-20261209`, `backup/ecosystem-ensayo-20261209`; historia original de Ensayo en `refs/remotes/ensayo/main`. No hay todavía merge de esa historia en la rama de integración.

## H4 — F5.1 Desktop

- `crates/songbook-store/src/profiles.rs`: almacén cifrado de perfiles/sesiones y clave local, separado de exportaciones musicales.
- `crates/songbook-store/src/collaboration.rs`: adaptador nativo reusable, vínculo HTTPS, scopes, ApiSync y acciones de producto; sin Tauri ni lógica musical nueva.
- `apps/desktop/src-tauri/src/{lib,persistence}.rs`: comandos restringidos a operador, lifecycle y copia publicada/procedencia estable sin tocar directo por sync.
- `apps/desktop/web/collaboration.js`: diálogo sobre UI existente (perfiles, propuestas, repertorios, pendientes/conflictos y sesiones); `tests/collaboration.mjs` valida flujos/DOM en Chromium.
- `apps/api/src/resources.ts`, `contracts/openapi.yaml`: GET bandas autorizadas; workflows de validación admiten `feat/ecosystem-*`. Gates/release intactos.

## H4 — F5.2 Ensayo y adaptadores compartidos

- `apps/ensayo/src-tauri/src/lib.rs`: adaptador HTTPS separado, lifecycle común y exclusión de escrituras con transporte heredado; biblioteca anterior intacta.
- `apps/shared-web/collaboration.js`: fuente UI reusable con invoke inyectado; copias en `apps/{desktop,ensayo}/web/collaboration.js`. `tools/sync-client-assets.mjs` genera/verifica y CI selecciona sus consumidores transitivos.
- `crates/songbook-store/examples/collaboration_bridge.rs`: bridge sintético offline para prueba UI real de perfiles cifrados/SQLite, tono personal, propuestas y confirmaciones; no tráfico de producción.
- `collaboration.rs` conserva perfil local al re-vincular, separa servidores en selección esperada y reutiliza transposición Rust para lectura personal/publicada. `api.rs` pagina borradores sin ampliar límites de operación remota. GET bandas añade miembros autorizados mínimos para formularios de participantes.

## H5 — F5 cerrada en integración; inicio F6

- HEAD de partida `de0eea0`, rama `feat/ecosystem-h5`; `4c8e916` ancestro verificado.
- CI de integración consultada: Core 48445936368, API 48445936079 y Ensayo/Android 48445935957: todos sus jobs PASS. Sustituye el estado histórico pendiente/cancelado de H4; no se repiten pruebas F5.
- F0–F5 implementadas y validadas en desarrollo. Firma original/actualización APK física, staging, Turso real e iPhone/Safari físico son pendientes de distribución, no bloquean F6 local. No producción ni F7.
- Inicio F6.1: instalar target WASM y Bun 1.4.5 oficial en temporal; reutilizar core y UI. Cambios Desktop generados preexistentes excluidos.
## H5 — F6.1 dominio WASM validado

- Nuevo crates/ensayo-web: adaptador JSON/wasm-bindgen 0.2.130 del core existente; ninguna lógica musical JS. Build WASM release real PASS, ejecución Bun PASS (ChordPro/UUID/transposición/límites); fmt y Clippy estricto del adaptador PASS. Aserción inicial corregida a chordsBody, contrato real de Slide.
- commands.js conserva firma/consumidores nativos y selecciona adaptador web por import dinámico. Persistencia web inicial en IndexedDB, pendiente de validación F6.2; UI todavía no activa arranque web.
- Build reproducible tools/build-ensayo-web.mjs; binarios generados ignorados, CLI oficial temporal. Bun frozen PASS. Falta paridad exhaustiva nativo/browser y CI web al completar integración. F6 no cerrada.


## H5 — F6.2 persistencia/sync web en validación

- adapters/storage.js: IndexedDB transaccional, biblioteca con revisión optimista entre pestañas; perfiles AES-GCM/PBKDF2 WebCrypto (sal/IV aleatorios), sesión nunca en localStorage/SW/logs. Perfiles/iglesias/usuarios/bandas aíslan cola/borradores/cache/cursor/snapshot; conflicto conserva operación y borrador, resolución explícita cambia UUID. HTTPS Bearer sin credenciales ambientales/redirects, autorización al reconectar, revocación/caducidad detiene envío.
- adapters/collaboration.js reutiliza UI shared-web y endpoints F4/F5, sincronización foreground 30s/guardar/reconectar, single-flight y backoff; snapshots persistidos por páginas con intercambio al completar. No promesa de almacenamiento absoluto: cuota/errores no confirman escrituras. No API ni Turso real modificados.
- Local PASS en Chromium y WebKit: UI/WASM real, importar/transponer/repertorio, reapertura IndexedDB y lectura offline, vault cifrado/cierre/reapertura. Pendiente cobertura dirigida del transporte/idempotencia/conflictos/revocación y regresión UI nativa al cierre F6. No declarar F6 completa.
- Próxima acción F6.3: manifest/SW/instalación offline/actualización y ampliar pruebas de sincronización antes de cierre. Dispositivos Safari/iPhone, staging y firma siguen pendientes de distribución.

## H5 — F6.3 candidato funcional; validación final de CI pendiente

- Manifest/icono 512 existente, instalación guiada en Conectar, áreas seguras y misma navegación Ensayo. Exportación JSON por descarga web sin cambiar formato nativo; HTTPS y LAN independientes sin evasiones. No frontend alternativo.
- SW: lista de recursos públicos generada y hash de contenido; arranque offline probado. Actualización espera cierre de pestañas, sin skipWaiting, sin borrado de IndexedDB. Sesiones/API no se cachean. Build Bun/Cargo/wasm-bindgen reproducible, generados ignorados; workflow web específico frozen/WASM/Chromium/WebKit sin empaquetar APK/EXE ni deploy.
- PASS local: build WASM, paridad JSON nativa/WASM en 25 transposiciones y límite, fmt, Clippy workspace all-targets estricto, 56 tests workspace y doc-tests; UI Ensayo anterior y shared-web con Rust/SQLite real. Chromium/WebKit: arranque offline, edición/importación/repertorio/reapertura, vault cifrado, actualización SW conserva registro de cola/borrador/cursor, transporte HTTPS sintético, conflicto 409, aislamiento por banda, recuperación al reiniciar, ACK perdido/reintento del mismo UUID, borrador tras ACK, revocación 401 y ausencia de API en caché.
- Pruebas SW y fixtures de transporte separadas: Playwright no intercepta peticiones controladas por SW; unregister únicamente en test tras verificar offline/update, no en producto. Primera prueba diagnosticó DNS WebKit por esa limitación; corregido harness, sin relajar HTTPS/CORS de producto.
- Sin cambios de backend/contratos/producción ni F7. Firma APK, Safari/iPhone/iPad y LAN físicos, instalación física, staging CORS/API real y multidispositivo físico son puertas pendientes de distribución. No declarar esas pruebas realizadas. Guía: docs/ENSAYO_WEB.md, decisión aplicada en ADR-007.
- Desarrollo implementado; cierre condicionado a comprobar CI final. Siguiente: push de candidato y consulta resumida de runs; logs solo ante fallos. Cambios Desktop generados preexistentes excluidos.

## H5 — F6 cierre de desarrollo

- Implementación: b6e286b (documentación F5/continuidad), 990a698 (WASM), bf74a59 (persistencia/sync), a51aad2 (PWA/CI), 81086df (concurrencia/preferencias), 3d68370 (aislamiento de usuario/iglesia). Todos publicados en feat/ecosystem-h5, sin merges/force push ni cambios de backend/producción/F7. Commit funcional previsto realizado: feat(pwa): enable cross-platform ensayo web application.
- CI del código funcional 81086df: Web 48515925089, Ensayo/UI 48515925286 y Core selectivo 48515925296 PASS. El core musical/adaptador Rust productivo es idéntico a bf74a59 (Core Windows 48514341438 PASS); el único añadido posterior Rust es el bridge de paridad, compilado y probado por Web. El código backend/contratos/datos no cambia respecto a F5 validada: sin repetir sus suites.
- 3d68370 solo amplía la prueba de aislamiento entre usuarios e iglesias. Web 48516306880 PASS (incluye Chromium/WebKit, WASM y paridad nativa); Core selectivo 48516306897 PASS. Ensayo/UI 48516306969 PASS; Android omitido por selección (sin empaquetado web). Todos los controles pertinentes revisados: cierre de desarrollo F6 confirmado.
- Validación local final: 56 tests Rust + doc-tests, fmt/Clippy workspace estrictos, UI nativa/shared con Rust/SQLite real y web Chromium/WebKit PASS. Actualización SW conserva estado de cola/borrador/cursor; ACK perdido conserva UUID y borrador; cuota simulada aborta sin perder cola; localStorage bloqueado no impide arranque. No se afirma instalación Safari física ni una prueba multidispositivo real: el transporte automatizado usa fixtures HTTPS y los contratos F4 existentes.
- Guía de build/instalación y límites: docs/ENSAYO_WEB.md. F6 implementada en desarrollo; pendientes exclusivamente de distribución: iPhone/iPad/Safari y LAN físicos, instalación real, staging HTTPS con origen CORS autorizado/API y varios dispositivos reales, firma/upgrade APK original. Sin autorización para desplegar producción ni iniciar F7.
- Generados Desktop preexistentes siguen intactos y fuera de commits. Build web generado localmente e ignorado, reproducible en CI. Siguiente acción: distribución solo tras las validaciones anteriores y autorización; no repetir fases F0–F6 cerradas.
## H6 — preparación F7

- tools/turso/test/ecosystem.test.mjs: ensayo backup/restauración sintético.
- .github/workflows/release-windows.yml, candidate-android.yml, web.yml: candidatos manuales/checksums, sin publicación.
- docs/DISTRIBUTION.md y STAGING.md: firma, instalación, transición, rollback y aceptación pendiente.

- H6 cierre: icono bundle Desktop declarado en tauri.conf.json para MSI; NSIS/MSI/PWA construidos localmente. Core/Ensayo-Android/Web/API PASS; evidencia en STATUS. Sin despliegue.

## D7 — consolidación operativa

- integration 8edf541 ya es ancestro de deployment; main está en 837043e y no se requiere
  un merge adicional. D7 conserva trazabilidad de la rama feat/android-songbook
  y recupera su endpoint LAN /api/songbook; el consumidor Android ya existe.
- package.json raíz: desarrollo, builds por producto, build:all y pruebas.
  tools/build-android-local.mjs reutiliza Tauri/configuración sin firma;
  tools/build-ensayo-web.mjs sirve desarrollo local.
- .github/workflows/candidates.yml llama los candidatos existentes por
  selección. Los workflows copiados bajo apps/ensayo/.github no los ejecuta
  GitHub en el monorepo: son históricos. No archivar ni borrar aún.
- Estado vigente: firma original y staging confirmados. D5–D6 parciales:
  Android/PWA verificaron lectura en staging; faltan aceptación física,
  enlace Desktop y offline/LAN integral. Sin activación productiva.

## D8 — Biblia local Desktop

- Dominio OSIS, referencias y partición de diapositivas en
  crates/core-engine/src/bible.rs. SQLite/FTS5 independiente en
  apps/desktop/src-tauri/src/bible_store.rs; adaptadores main-only y UI
  Biblia existente, más apps/desktop/web/bible.js.
- Sin dependencia de Turso/Supabase y sin copiar NTV.json. Módulos
  históricos intactos. D5–D6 siguen parciales; no se toca producción.

## D9 — Atelier

- apps/shared-web/collaboration.js: primer arranque, código de vinculación,
  selección de perfil y banda, grupos e integrantes. Sus copias para Desktop
  y Ensayo se generan con tools/sync-client-assets.mjs.
- crates/turso-sync/src/api.rs y crates/songbook-store/src/collaboration.rs:
  transporte nativo de grupos y revisión del estado del snapshot. Ensayo Web
  usa apps/ensayo/web/adapters/collaboration.js.
- apps/api/src/sync/read.ts: el cancionero oficial de iglesia también se
  entrega dentro del ámbito autorizado de banda para preparar repertorios.

## D10 — Multi-tenant, integración local de cancionero y Trunk-Based

- `AGENTS.md`, `docs/ARCHITECTURE.md`: flujo Trunk-Based Development sobre
  `main`, arquitectura vigente Turso `proyecta-ecosystem` + Supabase Edge +
  Cloudflare Pages.
- `apps/api/src/{index,accounts,resources}.ts`: creación autorizada de iglesias
  (`POST /workspaces` con `BOOTSTRAP_TOKEN`), identidad multi-iglesia en
  `/invitations/accept` (`linkExisting`), `workspaceName` en `/profile` y
  listado `GET /members` con roles de iglesia y banda.
- `crates/core-engine/src/lib.rs`, `crates/turso-sync/src/api.rs`,
  `crates/songbook-store/src/{profiles,api,collaboration}.rs`:
  fusión sin fuga entre iglesias (`merge_official_songs`), deserialización
  segura de UUID vacíos, errores de permiso diferenciados (`401`/`403`) sin
  bloquear `pull`, soporte QR en `shared_action` y carga del cancionero
  oficial en bibliotecas Desktop y Ensayo (nativo + PWA).
