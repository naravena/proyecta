# Roadmap histórico de integración F0–F7

Nota vigente: la consolidación F0–F7 quedó integrada; el flujo activo sigue Trunk-Based Development sobre `main` según `AGENTS.md`.

Complementa docs/ROADMAP.md histórico de Desktop; no elimina sus funcionalidades ni pendientes. Ejecutar por orden. Cada fase: scope cerrado, pruebas pertinentes, STATUS/REPO_MAP actualizados, commit y push rama autorizada, CI validada. Detener ante criterio crítico fallido; no producción sin autorización.

## F0 — Monorepo (hilo 1)
Rutas: Cargo.toml/lock, package.json/bun.lock, apps/desktop, importar Ensayo a apps/ensayo, crates, database, tools, tests, workflows, docs.
Verificar HEAD y línea base compilación/tests/CI; crear rama y referencias respaldo. Incorporar historial Git de Ensayo (no squash que lo pierda); resolver rutas/lockfiles y configurar Cargo/Bun workspaces; mantener SHA remoto temporal si necesario. Adaptar workflows y preservar identificadores Tauri, rutas de datos, firma Android, scripts y docs existentes. No archivar Ensayo ni tocar Turso.
Aceptación: ambos productos compilan y pruebas existentes pasan, historial preservado, configuración y formatos intactos, CI operativa, baseline registrado. Commit: chore(monorepo): consolidate desktop and ensayo workspaces.

## F1 — Core/persistencia (hilo 1)
Rutas: crates/core-engine, songbook-store, turso-sync, apps/{desktop,ensayo}/src-tauri, Cargo.
Comparar core actual y SHA 77ca5dd212d72dc4c33cf0adb72dea6ec0e10348; recuperar rehearsal.rs y capacidades sin revertir Desktop. Separar música/proyección, dependencia local, reutilizar transposición/ChordPro. Integrar almacenamiento musical SQLite; diseñar migración library.json con backup y reintento, mantener estado/medios de producción separados. Probar WASM en dominio puro.
Aceptación: modelos Song compatibles, UUID y repertorios conservados, transposición/ChordPro, migración JSON y recuperación corrupción/rollback/reintento, regresión proyección, ambos consumidores compilan. Documentar WASM o bloqueo; no duplicar lógica sin ADR. Commit: refactor(core): unify music domain and local persistence.

## F2 — Datos/contratos (hilo 2)
Rutas: database/migrations/0001_initial.sql y nuevas, tools/turso, contracts, core-engine, ADR.
Desarrollar con bases sintéticas; verificar esquema real solo lectura autorizada antes de desplegar. No editar migraciones aplicadas. Ampliar bandas, membresías, identidad, sesiones, dispositivos, invitaciones, propuestas, versiones repertorio, auditoría y feed; reutilizar workspaces, revisiones, historial, operaciones. Definir OpenAPI, errores/versionado y formatos de sync. Fixtures sintéticas. Aplicar arquitectura 1.1 ratificada: autoaprobación administrativa explícita auditada, canón musical único y repertorios/membresías ordinarias gestionados por miembros de su banda; tono global reservado a director/admin.
Aceptación: migración desde vacío/anterior, integridad FK y datos, revisión fijada, historial y borrado, operación/feed, compatibilidad transición, rollback/recuperación. Solo base de pruebas. Commit: feat(data): extend shared schema and integration contracts.

## F3 — API/seguridad (hilo 2)
Rutas: apps/api/src, tests, wrangler.jsonc, package.json, contracts, workflows/api.yml.
Worker TS (workerd, Bun tooling), cliente libSQL compatible, secretos por entorno. Bootstrap seguro propietario; invitaciones de un uso, perfil, dispositivos y sesiones revocables; PIN local, auth reforzada admin. Autorizar por operación/iglesia/banda. Protección abuso/CSRF, caducidad, último admin y auditoría. Contraseña administrativa mínimo 15 caracteres, hash seguro y refuerzo cinco minutos; recuperación del propietario mediante passkeys registradas y códigos de un uso, bootstrap protegido no reutilizable. Purga solo propietario reforzado sin romper historial. API base y transacciones; medir CPU/coste/límites reales. No inventar criptografía.
Aceptación: tests runtime Worker y staging, invitación válida/caducada/repetida, revocación, roles negativos, manipulación actor, aislamiento, último admin, abuso y ausencia secretos. No publicar producción ni revocar tokens aún. Commit: feat(api): implement secure authentication and authorization.

## F4 — Sync colaborativa (hilo 3, arquitectura 1.2)
Reglas ratificadas: [ARCHITECTURE](./ARCHITECTURE.md) y ADR-004/005/006. Tres versiones compatibles automáticas, resto manual, nunca LWW; sync 30 s foreground y abrir/guardar/reconectar, single-flight, páginas/lotes acotados y backoff con jitter. Cola atómica, reautorización y cursores sensibles a cambios de acceso; snapshot consistente. Propuestas de iglesia utilizables en borrador/ensayo, no publicables sin aprobar. Autoaprobación explícita auditada; canón/arreglo común. Miembros publican en su banda con versión, tono global director/admin. Publicación fija revisiones/orden/repeticiones/tonos. Miembros confirman interpretaciones con idempotencia por interpretación y repeticiones legítimas; historial inmutable con anulaciones/correcciones. Papelera indefinida, purga propietario reforzado sin romper historial. Mantener clientes/transporte antiguos hasta F5 validada; sin revocación ni producción.

F4.1 Rutas: songbook-store/src/cloud.rs, turso-sync/src/lib.rs, apps/api/src/sync, contracts, tests/integration. Adaptar transporte directo a HTTPS, conservar UUID/versiones/cola, operaciones transaccionales e idempotencia, cursor incremental/recuperación, reintentos, fusión segura/manual, rechazo con borradores recuperables. Commit: refactor(sync): migrate synchronization to secure API.
F4.2 Cancionero: propuestas de altas/ediciones, versión oficial intacta hasta aprobar; rechazo/devolución, comparación, propuesta obsoleta, auditoría, papelera/restauración/purga restringida compatible con historial. Commit: feat(songbook): add proposals approvals and trash.
F4.3 Repertorios/eventos/historial: sincronizar orden, repeticiones, tono por entrada, permisos por banda, participantes, publicación de revisión fijada, interpretaciones confirmadas no duplicadas. Commit: feat(setlists): synchronize published repertoires and history.
Aceptación por subfase: dos clientes, cambios independientes/mismo campo, editar vs borrar, reenvío/respuesta perdida, permisos revocados, días offline, propuesta desactualizada, orden y tono concurrentes, papelera, historial, cursor interrumpido y convergencia. Pruebas antes de cada commit.

## F5 — Desktop/Android (hilo 4)
F5.1 Rutas: apps/desktop/src-tauri/src/{lib,lan}.rs, web, store. Biblioteca compartida y perfiles, selector banda/repertorio, revisión publicada → ServiceEntry/copia estable; avisar de nueva versión sin aplicarla al directo. Mantener multimedia, Biblia, temas, monitores, LAN HTTP/QR y privacidad. Commit: feat(desktop): integrate shared songbook and stable live sessions.
F5.2 Rutas: apps/ensayo/src-tauri/src/lib.rs, web/{commands,connections,controller,setlists,reader,song-form}.js. Vinculación reemplaza token directo, perfiles/bandas, propuestas/aprobación, repertorio/tono personal vs global, conflictos y papelera/historial; conservar interfaz y preparar adaptadores. Commit: feat(ensayo): integrate profiles collaboration and shared repertoires.
Aceptación: mismos datos/repertorios/tonos, cambios remotos no alteran directo, LAN offline, dos PC independientes, reapertura, migración Desktop, actualización APK sin pérdida y regresión multimedia.

## F6 — PWA (hilo 5)
Rutas: apps/ensayo/web/commands.js, controller.js, adapters/, manifest.webmanifest, sw.js, package.json, tests/e2e, workflows/web.yml.
Misma UI, adaptadores Tauri/web; HTTPS + IndexedDB y cola transaccional, lógica Rust/WASM si viable (alternativa solo con ADR y paridad), caché versionada, actualización segura y recuperación. Validar acceso LAN mediante página HTTP independiente/QR; no desactivar protección navegador. Staging.
Aceptación: paridad musical, instalación iPhone/iPad, offline/edición/reconexión/conflictos, actualización SW y recuperación caché, vinculación, responsive/accesibilidad, Safari LAN. Playwright no reemplaza iPhone físico; registrar pendientes como bloqueo de release. Commit: feat(pwa): enable cross-platform ensayo web application.

## F7 — Estabilización/distribución (hilo 6)
Rutas: tests, workflows, docs/TESTING.md, STATUS, README.
Regresión cruzada; medir CI, arranque, memoria, APK, sync, render; optimizar solo cuellos medidos. Validar actualizaciones, backup/restauración, ensayo migración con copia, plan de corte/rollback, preparar releases. Tras autorización explícita: migrar producción y revocar credenciales directas antiguas sin ventana de acceso indebido.
Aceptación: dos PC, cuatro Android, iPhone, propuestas/roles/bandas, conflictos offline, permisos revocados, proyección estable sin Internet y LAN, papelera, backup restaurado, upgrades preservan datos, CI selectiva y artefactos correctos. No activar producción con pruebas críticas pendientes. Commit: test(release): validate cross-platform ecosystem and deployment.
