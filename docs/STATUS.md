# Estado de integración

Arquitectura 1.0 documentada; F0 iniciada y bloqueada por continuidad de firma APK, F1–F7 pendientes. Línea base ejecutada abajo; sin cambios de código ni consultas a Turso real.
Base auditada: Desktop 4034f00, Ensayo fbdd2c7, core de Ensayo 77ca5dd.
Hallazgos: falta rehearsal.rs en main Desktop; Desktop JSON, Ensayo SQLite; sync solo canciones, token Turso local y actor dispositivo, repertorios solo locales aunque tablas existen; web depende de Tauri; LAN HTTP y QR existentes.
Bloqueos/validaciones: esquema real Turso, firma APK, compatibilidad WASM, límites Workers, Safari físico, reglas de autoaprobación/arreglos y purga histórica. No secretos en documentación.
Siguiente acción: resolver el bloqueo de firma APK indicado abajo y reanudar F0. F1 no iniciada. No tocar producción.
Al cerrar fase: fecha/fase, archivos, pruebas y resultados reales, bloqueos, commit, siguiente acción.

## 2026-12-09 — F0 iniciada, bloqueada antes de importar

- Objetivo: F0 y después F1, secuencialmente; F2+ fuera de alcance. Ninguna fase declarada completa.
- HEAD local y remoto Desktop: `837043e60c2cd5f6a1ff5027c9846136977cfc0a`; Ensayo: `fbdd2c79224fbdbd1d7cd3690887f66c05ecb166`. Árboles limpios al iniciar. Core de Ensayo sigue fijado a `77ca5dd212d72dc4c33cf0adb72dea6ec0e10348`.
- Rama creada: `feat/ecosystem-integration`, en worktree aislado. Respaldos Git locales: `backup/ecosystem-desktop-20261209` y `backup/ecosystem-ensayo-20261209`. Historia de Ensayo descargada en `refs/remotes/ensayo/main`, sin reescribir commits; todavía NO incorporada como ancestro de la rama de integración.
- Ensayo se comprobó en un worktree separado y detached, sin modificar su código ni su repositorio remoto.
- Archivos modificados en esta subfase: `docs/STATUS.md`, `docs/REPO_MAP.md`. Sin cambios de código, identidades, formatos, rutas de datos, migraciones ni workflows. No acceso a Turso de producción.

### Línea base ejecutada (Windows, Rust/Cargo 1.100.1)

| Comprobación | Resultado |
| --- | --- |
| Desktop `cargo test --workspace --locked` | PASS: 10 core + 4 adaptador/LAN; privacidad, preview/directo, servicios y medios incluidos |
| Desktop `cargo build --workspace --locked` | PASS |
| Desktop `cargo fmt --all -- --check` | FAIL preexistente: formato en core y adaptadores Desktop; sin modificar archivos |
| Desktop `cargo clippy --workspace --locked --all-targets -- -D warnings` | FAIL preexistente: tres `field_reassign_with_default` en tests del core (líneas originales 917, 955, 959); no se relajaron controles |
| Ensayo `cargo test -p proyecta-songbook-store --locked` | PASS: 8 pruebas y doc-tests |
| Ensayo `cargo test -p proyecta-turso-sync --features local-tests --lib --locked` | PASS: 2 pruebas, separadas del store para no unificar motores SQLite |
| Ensayo `cargo build -p proyecta-mobile --locked` | PASS en Windows (no sustituye la APK Android) |
| Bun / smoke / APK local | No ejecutados en esta subfase; Bun no disponible en PATH. No generar una firma nueva |

CI original verificada por API: [Desktop 48299907083](https://github.com/naravena/proyecta/actions/runs/48299907083) PASS en `837043e`; [Ensayo 48043208513](https://github.com/naravena/Proyecta-Ensayo/actions/runs/48043208513) PASS en `fbdd2c7`, incluidos dominio, smoke y APK ARM64. No equivale a validar el monorepo aún no integrado.

### Bloqueo crítico: continuidad de la firma APK

El workflow original restaura `~/.android/proyecta-ensayo-preview.jks` desde la caché `proyecta-ensayo-preview-explicit-key-v1-Linux` del repositorio Ensayo. El job APK `147397588829` confirma cache hit y certificado SHA-256 `ec7beffe8f363dd048d0ae2a8d2980d35663d844d16884cf8107e143044e1128`. Este identificador de certificado es público, no la clave privada.

La caché está acotada al repositorio original: conservar su nombre en otro repositorio no traslada la clave. El script original `scripts/configure-android.py` genera otra clave si falta. Ejecutarlo así en el monorepo incumpliría la preservación de firma y rompería la actualización sobre APK existentes. La clave específica de Ensayo no está en el directorio Android local comprobado; `debug.keystore` no demuestra ser la misma y no se usó como sustituto. No se afirma que la clave original esté perdida ni que no exista una copia externa.

Los conectores disponibles no permiten recuperar la clave privada de esa caché ni leer/configurar secretos de Actions. No se exportaron secretos, no se cambió la firma y no se publicó APK. Se detiene F0 conforme a su criterio crítico; F1 no se puede iniciar hasta validar F0.

### Siguiente acción concreta

Recuperar mediante un canal seguro la clave original (o su backup duradero), provisionarla como secreto/almacenamiento protegido accesible por Actions de `naravena/proyecta` y verificar su certificado contra la huella anterior. No adjuntar ni versionar la clave. Reanudar importación Git sin squash, workspaces y CI con fallo explícito ante ausencia/discrepancia de la firma, nunca generación silenciosa; subsanar fmt/clippy, validar ambos productos, commit/push y CI antes de F1. No hace falta rediseñar la arquitectura.

Commit de esta subfase: identificable por `docs(f0): record baseline and APK signing blocker`; no es el commit de cierre de F0.
