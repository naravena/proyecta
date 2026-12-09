# Estado de integración

F0 validada (Windows, dominio/UI y Android sin firma). F0.1 validada en `4b35087`. F1 validada en consumidores nativos, con evaluación WASM bloqueada documentada. Hilo 2: arquitectura 1.1 ratificada; F2 validada localmente y en CI; F3 implementada y validada localmente y en CI Linux/Windows/workerd. No desplegado. Firma original APK pendiente exclusivamente para distribución, no bloquea compilación Android sin firma. No se toca Turso.

Base auditada: Desktop 4034f00, Ensayo fbdd2c7, core de Ensayo 77ca5dd.
Hallazgos: falta rehearsal.rs en main Desktop; Desktop JSON, Ensayo SQLite; sync solo canciones, token Turso local y actor dispositivo, repertorios solo locales aunque tablas existen; web depende de Tauri; LAN HTTP y QR existentes.
Puertas externas de despliegue/distribución: esquema real Turso, firma APK, compatibilidad WASM, mediciones cloud Workers/Turso y Safari físico. Reglas de autoaprobación/arreglos/permisos/purga ratificadas en arquitectura 1.1. No secretos en documentación.
Siguiente acción H3: continuar F4.1 sobre la base F2/F3 integrada; puertas externas de despliegue pendientes. Recuperación de clave APK y validación WASM siguen como pendientes de distribución/web del hilo 1; los registros de ese hilo se conservan debajo.
Al cerrar fase: fecha/fase, archivos, pruebas y resultados reales, bloqueos, commit, siguiente acción.

## 2026-12-09 — F4.1: motor HTTPS y recuperación opt-in

- API `/sync/operations`, `/sync/snapshot`, `/sync/changes`: sobre seguridad/transacciones F3, acciones específicas (inicialmente song.propose), actor derivado, autorización antes de replay, hash canónico y resultado/auditoría/feed atómicos. Máximo 20 operaciones/16 KiB, páginas 100/256 KiB. No upsert oficial genérico.
- Cursores MAC ligados a sujeto/iglesia/banda y fingerprint actual de membresías/roles/versiones. Snapshot keyset coherente con watermark fijo; cambio entre páginas devuelve CURSOR_RESET, nunca mezcla revisiones. Incluye datos heredados anteriores al feed. Acceso nuevo exige snapshot, revocado bloquea lectura/replay. El snapshot puede reiniciarse bajo escritura continua: política conservadora deliberada, no snapshot retenido ilimitado.
- Cliente Rust HTTPS con WebPKI existente, sin redirects ni errores con secretos; timeout y respuesta acotados, sin interpretar tokens Turso como sesiones API. Store añade cola/borrador atómicos, cache por ámbito, staging/cursor persistidos y swap transaccional al completar snapshot. Reinicio conserva pendientes/borradores. ApiSync reutiliza gate/backoff y define triggers Open/Save/Reconnect/ForegroundTick a 30 s; solo foreground. Motor opt-in: integración de UI/perfiles y activación en productos siguen en F5, transporte antiguo intacto.
- Contrato entidad/acción versionado, generador OpenAPI reproducible y 11 fixtures compartidas Rust/TS; invariantes musicales extraídas del core sin cambiar comportamiento ni duplicar transposición/ChordPro. CI incorpora dependencia transitiva fixtures→Rust.
- Local PASS: Bun frozen; 19 datos/OpenAPI; 13 escenarios workerd (concurrencia/replay/rollback/revocación/aislamiento/visibilidad/paginación interrumpida/paridad); core 15, turso-sync 7, store 17; fmt; Clippy estricto de sync/store; bundle y Wrangler dry-run sin deploy. OpenAPI inicialmente rechazó nullable JSON Schema en 3.0.3: corregido con conversión reproducible y validación estricta, sin relajar pruebas.
- CI pendiente tras push; no se cierra F4. Staging/mediciones remotas siguen sin ejecutar. Siguiente F4.2: decisiones explícitas, oficialización, papelera/restauración/purga segura sobre este motor.

## 2026-12-09 — H3: eficiencia y CI selectiva

- Reglas permanentes concisas en AGENTS/DEV_ENVIRONMENT; sin instalar herramientas ni activar proxies/subagentes.
- CI nativa selecciona componentes mediante `.github/scripts/scope.py`: empaquetado completo en main/integración/workflow_dispatch o cambios de destino; backend/documentación H3 no genera APK/EXE completos. Conserva pruebas nativas/transitivas, caches, Bun frozen, versiones y gates de release. Eliminada duplicación de tests store/tools en domain-ui; store continúa en Windows y tools en workflow API. Runs Core obsoletos se cancelan.
- `.github/scripts/retry_maven.py`: máximo tres intentos totales, esperas 30/60 s solo para descargas de Maven Central con HTTP 429/502/503/504 identificados. Sin cambios Gradle/Kotlin; los demás errores conservan exit sin retry. Tres tests sintéticos PASS para clasificación y límites/rechazo.
- CI real de be6a9d6 consultada una vez: Core 48418992708, API 48418992860 y Ensayo 48418992620 PASS. El 429 comunicado por el usuario se trata como incidencia transitoria de otra ejecución; no se atribuye fallo a estos runs exitosos. CI de este cambio pendiente después del push; no cierre F4.
- Siguiente: pendientes HTTPS/contratos/cursores/snapshot de F4.1; conservar fusión/cola existentes. No producción ni cambios generados Desktop incluidos.

## 2026-12-09 — H3: base recuperada y comienzo de F4.1 (NO completada)

- Rama exclusiva `feat/ecosystem-h3`, fast-forward e7958d1 → 9814c255cc2291478b82374316ea8e9a61319e90 desde origin/feat/ecosystem-integration. `git merge-base --is-ancestor 2f54116 HEAD` PASS (exit 0). Existen apps/api, contracts, 0002_ecosystem.sql y 0003_passkey_metadata.sql. Ninguna otra rama/worktree alterada ni historial reescrito. Los dos schemas generados Desktop preexistentes se conservan y excluyen del commit.
- CI de la base 9814c25: [datos/API Linux/Windows/workerd 48417220725](https://github.com/naravena/proyecta/actions/runs/48417220725), [Core Windows 48417221097](https://github.com/naravena/proyecta/actions/runs/48417221097) y [Ensayo/UI/Android unsigned 48417221011](https://github.com/naravena/proyecta/actions/runs/48417221011) PASS. Checkout sin fallos; tag oficial v7 verificado con ls-remote (3d3c42e5aac5ba805825da76410c181273ba90b1); no se cambia checkout. No se repiten F0–F3.
- ARCHITECTURE, ADR-004/005/006 y roadmap consolidan decisiones 1.2. Corregidas contradicciones cookies/Bearer F3 y configuraciones musicales por banda; canón común. Filtros de tres workflows de validación admiten H3; release sin cambios, sin habilitar despliegues.
- F4.1 parcial: `crates/turso-sync/src/reconciliation.rs` añade fusión de tres versiones conservadora (contenido musical como grupo indivisible), gate RAII single-flight y backoff exponencial con jitter acotado. Intervalo foreground 30 s definido, todavía sin conectar a disparadores de aplicaciones. `songbook-store/src/cloud.rs` reutiliza esa fusión y rebasa biblioteca/base/versión/UUID de operación pendiente dentro de la transacción existente. Incompatibilidades y edición/borrado siguen manuales. Transporte antiguo y credenciales preservados.
- Pruebas locales: turso-sync 5 PASS; songbook-store 16 PASS y doc-tests PASS; fmt check PASS. Nuevos casos: convergencia/simetría, mismo campo, música acoplada, creación concurrente, borrado/edición, replay, exclusión de triggers y rebase SQLite con fallo SQL/rollback/reintento. Clippy estricto all-targets de turso-sync y songbook-store PASS. CI del commit pendiente al publicar; no equivale a cierre de F4.1.
- No se declara F4.1 validada ni F4.2/F4.3 iniciadas. Faltan HTTPS, contratos entidad/acción y fixtures Rust/TS compartidas, autorización transaccional/replay remoto, feed/cursores con cambios de visibilidad, snapshot y recuperación; conectar gate/backoff/disparadores al adaptador. No hay staging ni acceso Turso real. Siguiente paso: implementar ese transporte reutilizando seguridad/transacciones F3 antes de cerrar F4.1.

## 2026-12-09 — Corrección CI: runtime de checkout

- Evidencia nueva: avisos Node.js 20 de checkout v4 en los tres jobs de API de la ejecución 48361327367. No es un fallo de Bun/workerd ni de las pruebas.
- Actualizadas las seis referencias de checkout de los cuatro workflows activos a v6.1.0, fijada por SHA `d23441a48e516b6c34aea4fa41551a30e30af803`. Tag contrastado en repositorio oficial y `action.yml` de ese SHA declara `using: node24`; runners hospedados actuales compatibles. Workflows históricos inactivos bajo Ensayo sin modificar.
- Solo cambio de versión de checkout; triggers, permisos, secretos, gates, firma y publicación intactos. Sin tag/release/deploy, sin cambios de producto/contratos/datos ni worktrees anteriores. Cambios generados Desktop ajenos excluidos.
- Verificación local: diff de las seis referencias y `git diff --check`. Validación funcional y post-checkout Node24 mediante CI tras push; no se atribuye todavía ausencia de avisos a esa nueva ejecución.
- Commit previsto: `fix(ci): migrate checkout actions to Node 24`; push exclusivo a H2. Siguiente: comprobar jobs y logs finales/post de checkout, registrar resultado. Puertas externas de despliegue F3 sin cambios.

## 2026-12-09 — F3: Worker y seguridad, validación local y CI

- F2 publicada: `0dafa1d`, corrección de whitespace `c874435` antes de cualquier despliegue de la migración (solo bases temporales). CI `0dafa1d`: [Windows 48355956979](https://github.com/naravena/proyecta/actions/runs/48355956979), [Ensayo/UI/Android unsigned 48355956927](https://github.com/naravena/proyecta/actions/runs/48355956927) y [datos/contratos 48355957436](https://github.com/naravena/proyecta/actions/runs/48355957436), todas PASS. Datos/contratos final `c874435`: [48356046460](https://github.com/naravena/proyecta/actions/runs/48356046460) PASS. No se repiten auditorías F0/F1.
- `apps/api/src/{index,security,database,accounts,resources,recovery,permissions}.ts`: Worker con libSQL web backend, entradas acotadas, CORS exacto sin cookies, sesiones/permisos vigentes por iglesia/banda, revalidación dentro de transacción y auditoría atómica. No logs sensibles ni secretos de producto en bundle. Sin UI, transporte sync, aprobaciones/publicaciones/purga de documentos F4 ni migración de clientes actuales.
- Bootstrap protegido de un uso/base vacía; invitaciones 24 h, vínculo de dispositivo cinco minutos sin duplicar usuario, sesiones 30 días y revocación inmediata. Contraseña >=15 caracteres, scrypt Noble N=32768/r8/p3, comparación nativa workerd, límites distribuidos y una KDF/isolate; refuerzo cinco minutos. Enrolamiento inicial de contraseña solo administrador ya autorizado sin credencial previa; siguientes cambios reforzados. Login no concede refuerzo; cambio/recuperación revoca todas las sesiones.
- Passkeys SimpleWebAuthn: UV/RP/origen/challenge/caducidad, sesión reforzada al registrar, contador/backup/revocación comprobados transaccionalmente. Recuperación exclusiva propietario con passkey registrada o código de un uso; invalida sesiones/códigos/desafíos, sin emitir refuerzo. Último admin y propietario protegidos SQL+servidor. Política musical reutilizable ratificada, sin endpoints F4.
- Migración incremental `0003_passkey_metadata.sql`: metadata de backup de autenticador y destino de vínculo de dispositivo; sin modificar `0001`/`0002` en F3. OpenAPI añade login/link y respuestas compartidas para evitar duplicación; contrato sync no se implementa. Datos sintéticos únicamente; ningún cambio Turso remoto.
- Pruebas locales finales de código: Bun 1.4.5 frozen PASS; 19 datos/contratos PASS con las tres migraciones; TS estricto/no-unused PASS; Bun build PASS (367 módulos, ~0,86 MB); nueve escenarios integrados Miniflare/workerd PASS (~13,34 s). Verificados positivo/negativo de passkey ES256 real sintética, carreras/rollback/roles/aislamiento/último admin/abuso/revocación/recuperación. Wrangler dry-run final PASS (933,02 KiB/gzip 176,70 KiB). `git diff --check` se verifica antes del commit.
- Incidencias runtime resueltas: API de Miniflare 5 usa adaptador oficial v4; loader por ruta fallaba en Windows incluso con fixture mínimo, se carga el mismo bundle en texto. Origin se reconstruye únicamente en fixture workerd para evitar filtro RPC de Miniflare; sonda de permisos tampoco está en entrypoint de producto. Tras dos fallos se aisló el loader, no se rebajó criptografía ni se sustituyó workerd por Bun.
- CI `api.yml`: jobs independientes datos/contratos y Worker Linux/Windows, versiones fijadas/frozen, tipos, Bun bundle, tests workerd y Wrangler dry-run sin deploy/secretos. Filtros nativos distinguen apps Desktop/Ensayo de API; locks compartidos conservan validaciones transitivas.
- Límites reales/operación en `docs/API_SECURITY.md`: 758 ms pared bootstrap+step-up en muestra local, no CPU facturada; scrypt 32 MiB principal/maxmem 40 MiB y una KDF/isolate. Cloudflare 128 MB/isolate y Free 10 ms CPU: no se promete Free, no se baja coste del hash; config Paid 30 s. CPU/coste cloud, p95/timeout transacciones Turso, esquema real, backup y staging NO ejecutados. Son puertas antes de despliegue, no decisiones de seguridad pendientes ni resultados inventados.
- Commit F3: `288b450` (`feat(api): implement secure authentication and authorization`), publicado exclusivamente en H2. CI completa PASS: [API/datos y workerd Linux/Windows 48361327367](https://github.com/naravena/proyecta/actions/runs/48361327367), [Core Windows 48361327069](https://github.com/naravena/proyecta/actions/runs/48361327069), [Ensayo/UI/Android unsigned 48361327191](https://github.com/naravena/proyecta/actions/runs/48361327191). Cambios generados Desktop ajenos permanecen intactos/excluidos. No merges, force push, despliegues ni otros worktrees modificados.
- Comprobación adicional del bundle de producto: sin sonda `__policy`, header de fixture ni hostname Turso sintético. Cierre posterior solo documental; no requiere repetir compilaciones por filtros de rutas. Rama remota de integración permanece en `e7958d1`; H2 sincronizada tras cada push.
- Siguiente: revisión del arquitecto. Desarrollo F2/F3 validado con bases sintéticas y CI; aceptación externa de staging/despliegue sigue pendiente y no se declara realizada. F4 no iniciada.

## 2026-12-09 — F2: datos y contratos, arquitectura 1.1

- Bloqueo de `e5f740a` resuelto por ratificación explícita del usuario. ARCHITECTURE, ADR-003/004/005 y roadmap actualizados sin reglas provisionales: canón único, autoaprobación explícita auditada, miembros gestionan repertorios/membresías ordinarias de su banda; tono global director/admin; contraseña/refuerzo cinco minutos y recuperación por passkeys/códigos; purga propietario reforzado sin romper historial.
- `0002_ecosystem.sql` incremental, `0001` intacta: propietario protegido/último admin, bandas, membresías, dispositivos, sesiones, credenciales, passkeys/códigos/desafíos, bootstrap único, límites de intentos, invitaciones, propuestas/decisiones inmutables, repertorios publicados fijados y auditoría append-only. Perfil reutiliza users/workspace_members/people. Feed existente ampliado preservando secuencias/UUID/revisiones y tombstones. Sin ejecutar Turso ni asignar propietarios a datos heredados.
- Contratos: OpenAPI v1 validado con swagger-parser 13.1.0 solo para pruebas, esquema operación sync y protocolo de idempotencia/cursor/errores/recuperación. Endpoints colaborativos reservados F4, sin implementarlos. Sin modificar UI ni adaptadores actuales.
- CI `api.yml`: datos/contratos con filtros transitivos y sin secretos/deploy. CI nativa existente incluye rama H2; PR conservados. Bun 1.4.5 portable temporal, sin PATH/hook global; instalación frozen PASS. 19 pruebas Bun/libSQL/contratos PASS: vacío/anterior con datos, rollback de feed/registro y retry, compatibilidad importador, FK/aislamiento, historial/pinning/orden/repeticiones, último admin y auditoría.
- Incidencia local: cierre libSQL dejó handles Windows hasta terminar proceso. Dos intentos de cleanup (directo, GC/retry) fallaron EBUSY, no las aserciones SQL. Solución: runner Bun hijo ejecuta todas las aserciones y propaga exit original; padre borra solo scratch resuelto dentro de TEMP después de salir. No se suprimen errores ni rebajan pruebas. Suite final 19/19 PASS; `git diff --check` PASS.
- Commit F2: `feat(data): extend shared schema and integration contracts`; push a H2 y comprobación CI a continuación. Sin Cargo (no cambios Rust), sin Graphify, sin staging inventado. Cambios generados Desktop ajenos preservados/excluidos.
- Riesgos antes de despliegue: comparar esquema Turso real en acceso autorizado solo lectura, backup/restauración y probar transacciones remotas. No bloquea desarrollo sintético por decisión 1.1. F3 aún no implementada ni validada.

## Histórico resuelto — Hilo 2: bloqueo previo a contratos F2

- Objetivo autorizado: F2 y F3 secuenciales, exclusivamente en `feat/ecosystem-h2`, desde `e7958d11bfaf2e2aed66db3bdf8f31f40ae4b551`. Rama local y ambas ramas remotas H2/integración comprobadas en esa base al iniciar. No se reabren F0/F0.1/F1 ni se avanza a F4.
- Lecturas: `AGENTS.md`, STATUS, REPO_MAP, DEV_ENVIRONMENT, F2/F3 del roadmap, ARCHITECTURE, ADR-003/004/005/008; esquema inicial, migrador, pruebas y filtros CI existentes. `rg` fue suficiente; no se ejecutó Graphify ni Cargo/RTK, al no haber cambios Rust.
- Puerta explícita: F2 exige «Ratificar reglas pendientes de ARCHITECTURE antes de cerrar contrato». ARCHITECTURE, sección Identidad y permisos, conserva provisionales los permisos de repertorios/bandas y pendientes de ratificar autoaprobación y arreglos. No se encontró una ratificación posterior en la documentación consultada. No se interpreta la aprobación general de F0/F1 como ratificación de estas reglas.
- Decisiones que debe ratificar arquitectura: (1) si el autor administrador puede aprobar su propia propuesta o necesita otro aprobador; (2) si los arreglos son revisiones oficiales o variantes por banda y quién puede modificarlos/publicarlos; (3) confirmar los permisos provisionales de director/admin para repertorios oficiales y gestión de banda. Afectan modelo, permisos y contratos; no se fija una política unilateralmente.
- Antes de implementar F3 también debe concretarse el mecanismo de autenticación reforzada administrativa, bootstrap y recuperación del propietario (identidad/verificador confiable, caducidad y revocación del refuerzo). ADR-004 exige refuerzo pero no especifica ese mecanismo. Esta es una dependencia de diseño de seguridad identificada, no una prohibición explícita del ADR contra elegir una biblioteca. PIN permanece exclusivamente local; no se propone usarlo como credencial remota.
- Esquema real Turso: no comprobado. No hay herramienta Turso/libSQL conectada disponible, ni URL/token configurados en el entorno del proceso. Solo se comprobaron indicadores de presencia, sin imprimir valores ni leer archivos de secretos. No se solicitaron credenciales por chat ni se intentó acceso remoto. Esta limitación condicional no es por sí sola el motivo de detenerse.
- Cambios: únicamente `docs/STATUS.md` y `docs/REPO_MAP.md`. Se preservan los cambios preexistentes en `apps/desktop/src-tauri/gen/schemas/{desktop-schema,windows-schema}.json`, sin incluirlos en el commit. Ningún otro worktree modificado, ninguna migración aplicada alterada, ninguna interfaz cambiada ni despliegue.
- Validación de este registro: comprobaciones Git de rama/base/remoto, `git diff --check` y revisión del diff documental. No se ejecutan pruebas de migraciones nuevas, Bun frozen, workerd, staging ni seguridad: no existe implementación nueva que validar. Bun/RTK no disponibles en PATH en esta sesión; no se atribuyen resultados de CI anteriores a H2.
- CI: los workflows actuales filtran pushes a `main`/`feat/ecosystem-integration` y rutas de código, no este push documental H2. No se modifica CI para ejecutar compilaciones sin cambios funcionales. No se declara CI nueva aprobada.
- Commit de bloqueo (no cierre de fase): identificable por `docs(h2): record contract and security decision blockers`; push solo a `feat/ecosystem-h2`, sin merge, amend ni force push.
- Siguiente paso: revisión del arquitecto y ratificación explícita de las reglas anteriores en ARCHITECTURE/ADR pertinentes; después reanudar F2 reutilizando `tools/turso/migrations.mjs`, crear migraciones incrementales y contratos, validar vacío/anterior sintético y recuperación. Cerrar F2 con pruebas/CI/commit/push antes de iniciar F3. F2 y F3 NO completas.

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

## 2026-12-09 — F0.1: evaluación local del entorno

- Archivos: una regla incremental en `AGENTS.md`, `.graphifyignore`, `docs/DEV_ENVIRONMENT.md`, este estado y `docs/REPO_MAP.md`. Sin cambios de aplicaciones, dependencias de producto, workflows, hooks, perfiles, PATH global o Turso.
- Fuentes oficiales: Ponytail `ebd8654`, Graphify `0.9.129` y RTK **OSS** `1.3.0`; revisiones, licencias, digest, telemetría y límites en [DEV_ENVIRONMENT](./DEV_ENVIRONMENT.md).
- Pruebas: Git corto sin ahorro útil; Cargo core 10 PASS con/sin RTK, 1.167→40 caracteres. Fixture fallida mantiene exit 101, diagnóstico y recuperación recall. Log público de Actions 64.932→957 caracteres, pero falsos errores: no recomendarlo como veredicto CI.
- Graphify: 13 exclusiones PASS, 343 nodos/826 relaciones en 1,745 s; cero conexiones observadas bajo instrumentación, `pip check` PASS. Consulta ambigua exit 3, cualificada exit 0 con truncamiento explícito. Venv temporal ~171 MiB, sin instalar integración del agente.
- Medición: antes/después del benchmark RTK 14:43:18.882/14:43:45.222 UTC; estimaciones por caracteres, no factura ni cuota real. No se exponen tokens disponibles ni presupuesto de tiempo restante. Sin afirmar ahorro global de sesión.
- Recomendación: RTK por prefijo manual solo donde aporta (Cargo); Graphify opcional; Git acotado y conector Actions por defecto. Conservar salida original, errores, tests y recuperación. Caveman Proxy y Headroom no instalados.
- Limitación: el árbol disponible aún no representa el monorepo cuya F0 declara completada el usuario. No extrapolar medidas a otra revisión. F1 no ejecutada.
- Validación documental: `git diff --check`; commit de subfase identificable por `chore(dev): evaluate local structural indexing and output filters`. Próxima acción: revisar la propuesta, no instalar globalmente ni activar hooks.

## Continuación — F0: consolidación estructural

- Historia original `fbdd2c79224fbdbd1d7cd3690887f66c05ecb166` incorporada como segundo padre de un merge sin squash; todos sus commits se conservan. El repositorio original no se modifica ni archiva.
- Rutas: `apps/ensayo/{src-tauri,web,tests,scripts,docs}`, `crates/{songbook-store,turso-sync}`, `database`, `tools/turso`. Workflows operacionales originales preservados bajo `apps/ensayo/.github/workflows`, deliberadamente inactivos; ninguna migración aplicada se reescribe.
- Cargo Workspace: cinco miembros; versiones independientes Desktop 0.1.0/Ensayo 0.2.0. F0 mantiene el core Git original de Ensayo; F1 lo sustituirá tras reconciliarlo. Bun Workspace: Desktop, Ensayo y herramientas; dependencias y checksums de los locks originales reutilizados. Bun 1.4.5 en CI con instalación frozen.
- Identificadores y configuraciones Tauri idénticos a los originales (`org.lumenstage.desktop`, `es.proyecta.ensayo`, preview Android `es.proyecta.ensayo.preview`); sin cambios de rutas internas de datos ni formatos. La migración SQL inicial se verificó byte a byte contra Ensayo.
- `PROYECTA_ANDROID_VALIDATION=1`: release Android sin firma, sin generar/copiar claves y sin upload/release de APK. Fuera de ese modo, exigir clave original y verificar SHA-256 conocido antes de configurar firma. La recuperación de la clave sigue bloqueando únicamente distribución. Pruebas sintéticas: modo validación idempotente y ausencia de clave falla cerrada, ambas PASS en Windows.
- fmt aplicado a código existente; Clippy corregido mediante inicializadores de tests, import condicionado a local-tests, `is_none_or` y referencias a slices en tests. Sin supresiones ni modificación del comportamiento de producto.
- CI: checks Rust/ambos productos en Windows; tests separados libSQL local/store + Playwright/Bun + pruebas SQL locales; Android ARM64 sin firma. Filtros transitivos para apps/crates/locks/workflows. La entrega Windows mantiene sus tags históricos, añade desktop-v* y requiere fmt/Clippy/tests antes de publicar.
- Validación local: Cargo Metadata (cinco miembros), fmt y Clippy workspace all-targets PASS; tests workspace 24 PASS, tests libSQL local separados 2 PASS, ambos productos compilan en Windows. Warning preexistente de colisión PDB entre bin/lib mobile; no se renombraron identidades para ocultarlo. Bun no está instalado en este ejecutor: no se instala herramienta nueva; frozen/smoke y Android se validan en CI.
- Commit previsto: `chore(monorepo): consolidate desktop and ensayo workspaces`. Siguiente acción: CI de la integración y después F1. Riesgo pendiente de distribución: clave APK original.

## F0 — Cierre verificado

- Commits: merge `4404e01` (segundo padre Ensayo `fbdd2c7`) y corrección de orden de argumentos Bun `aa3c6f6`. `git merge-base --is-ancestor fbdd2c7 HEAD` PASS.
- CI en `aa3c6f6`: [Windows 48333360909](https://github.com/naravena/proyecta/actions/runs/48333360909) PASS; [Ensayo 48333360946](https://github.com/naravena/proyecta/actions/runs/48333360946) PASS (dominio, UI/Playwright, SQL local, Android ARM64 unsigned verificada). Ninguna APK publicada; original key pendiente solo para distribución.
- Herramientas locales adicionales no instaladas. Bun frozen y scripts de los tres workspaces verificados en CI. Historial original, identificadores y datos preservados.

## F1 — Núcleo local y persistencia musical

- `rehearsal.rs` recuperado del SHA aprobado, con sus cinco pruebas musicales. Core actual de Desktop conservado; validación musical canónica reutilizada sin depender de un agregado de proyección. `Song`/`Slide` mantienen su serialización y añaden igualdad para evitar escrituras musicales durante navegación.
- Core Git sustituido por dependencia local del workspace en ambos consumidores. Cargo Metadata: un único `lumenstage-core` local y dominio transitivamente libre de Tauri/SQLite/Turso.
- Reutilizado `songbook-store`: importación JSON con backup inmutable, validación de IDs/repertorios y marcador atómico junto a datos/cola. No se cambia ninguna migración cloud aplicada. Preservación de UUID, metadatos, repertorios, orden/repeticiones y transposición.
- Desktop conserva ruta `library.json`/`media`; música en `songbook.sqlite3`, producción en JSON sin biblioteca musical. Nuevos módulos: `crates/songbook-store/src/legacy.rs`, `apps/desktop/src-tauri/src/persistence.rs`. Diagnósticos sin resets silenciosos; pending JSON recuperable y reemplazo atómico, servicio activo estable al editar música.
- Recuperación, rollback y límites en [SQLITE_MIGRATION](./SQLITE_MIGRATION.md). Backup previo no incluye ediciones posteriores; una SQLite corrupta no se recrea vacía. Datos privados de producción no entran en la biblioteca musical ni se proyectan por nuevos canales.
- Pruebas locales: core 15 PASS; workspace 39 PASS, libSQL local separado 2 PASS, fmt y Clippy all-targets estricto PASS. Tests nuevos: migración/rollback/reintento/corrupción/backup/conflicto/instalación nueva y regresión de directo/preview/blank/servicio completo; fallo de confirmación con pendiente y retry; otra conexión no es sobrescrita al navegar y una edición obsoleta falla sin perder cambios guardados. Ambos productos compilan en Windows; warning PDB preexistente documentado en F0. CI final al cierre.
- WASM: prueba real bloqueada por target ausente (E0463), sin instalar componentes nuevos. Core Android `cargo check` PASS. No se declara paridad/ejecución WASM; falta validar target y bindings UUID/entorno browser en la fase correspondiente. No se duplica lógica JS.
- Firma APK original sigue pendiente solo para distribución; Turso sin consultar/modificar. F2 no ejecutada. Commit previsto: `refactor(core): unify music domain and local persistence`.

## F1 — Cierre verificado

- Código: `cb9e8f4` (`refactor(core): unify music domain and local persistence`). CI: [Windows 48338122740](https://github.com/naravena/proyecta/actions/runs/48338122740) PASS; [Ensayo 48338122784](https://github.com/naravena/proyecta/actions/runs/48338122784) PASS, dominio/UI/SQL/Bun frozen y Android ARM64 unsigned. Sin publicación de APK.
- Resultado final local: 39 tests workspace PASS, 2 tests libSQL local separados PASS, fmt/Clippy estrictos PASS, build Desktop/Ensayo Windows PASS y core Android check PASS. Historia Ensayo sigue siendo ancestro; árbol de dominio sin Tauri/SQLite/Turso y un único core local.
- No se declara WASM compilado ni ejecutado: E0463 por target ausente. No se instaló un nuevo target ni se creó alternativa JS. Firma original pendiente solo para distribución. Warning PDB mobile preexistente no bloquea compilación; no se cambiaron nombres/identidad para ocultarlo.
- Validación del editor no devolvió resultados en este ejecutor; Cargo/fmt/Clippy y CI son la evidencia registrada. No se rebajaron pruebas ni controles.
- Documentación de cierre: `docs/STATUS.md`, `docs/REPO_MAP.md`, `docs/SQLITE_MIGRATION.md`. No cambios de código tras el CI de `cb9e8f4`; el commit de cierre es solo documental y los filtros de CI no requieren repetir compilaciones por ese cambio.
- Pendientes de distribución/web: clave APK y validación WASM. No se consultó/modificó Turso, no se archivó Ensayo, no se hizo force push ni merge a main. F2 no ejecutada.
