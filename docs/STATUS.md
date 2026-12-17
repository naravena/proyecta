# Estado de integración

Estado actual H6: F0–F6 validadas; F7 preparación técnica y regresión automatizada verificadas; aceptación externa pendiente. Sin producción validada. Aceptación física, firma original y staging real pendientes. Evidencia y siguiente acción en los registros H6 al final.


## Estabilización Desktop (fase 1 integrada)

- Proyección: seleccionar una diapositiva del servicio solo cambia la vista previa. Biblia: proyectar con doble clic o Enter inicia la lectura en directo; flechas y botones cambian el versículo sin avanzar sus fragmentos.
- Escape respeta el diálogo activo del operador; un segundo Escape cierra las salidas públicas sin cambiar escena ni posición. Validado en el operador y la salida pública, con una topología física de dos monitores.
- Tipografía: Windows enumera familias con GDI, el selector muestra la familia elegida y el tema distingue tamaño manual de reducción por viewport. Las fuentes ausentes conservan la preferencia y usan alternativa local.
- Multimedia: la política de contenido permitía imágenes pero bloqueaba audio/vídeo del protocolo local. WebView2 ya reproduce el MP4 sintético y la vista previa se abre silenciada. Se conserva el reproductor existente: libVLC o una integración directa con Media Foundation introducirían otro backend sin resolver la causa de este fallo. Transporte local con controles de reproducción, pausa, detener, progreso, búsqueda, volumen y encuadre. Dos salidas WebView2 reales siguieron la misma búsqueda y solo una habilitó audio. Pendientes escucha física, deriva prolongada y más códecs.
- El selector bíblico incluye libro, capítulo y versículo; la búsqueda Gn 1:1-17 reutiliza el parser Rust. Los versículos largos se ajustan al ancho de su fila.
- Proyección abre salidas públicas inequívocas con la preferencia activa; no abre salidas ocultas, privadas o sin identidad estable. Verificado en Windows con 175 % en operador y 100 % en salida de 1920×1080 en (329, −1080), sin borde horizontal en el viewport. Pendiente comprobar otros DPI de salida, reconexión y más de dos salidas públicas físicas.
- Regresión en WebView2 con datos sintéticos: selección frente a directo y recorrido Génesis 1:1–17 (QA-PRO-007, QA-BIB-008). Integración en main: c49df94. Queda pendiente la aceptación física completa. Sin candidato ni despliegue.

## Estabilización Desktop (fase 2, parcial)

- Windows puede proteger la clave de la bóveda con DPAPI de usuario, al crear un almacén o al desbloquear uno existente. Es optativo, no vincula dispositivos ni cambia contraseñas de administrador. Una clave migrada sigue funcionando y no se reescribe la bóveda. Si se pierde la cuenta de Windows y no existe otra clave, se conserva el archivo sin prometer que se pueda descifrar; lo sincronizado se puede recuperar mediante una nueva vinculación autorizada.
- La biblioteca local conserva su acceso sin iniciar sesión. Se verifican el bloqueo voluntario, el desbloqueo tras reiniciar y el rechazo de alteraciones en el blob DPAPI.

- Biblioteca compartida en Desktop: secciones separadas, acciones en cabecera, controles administrativos sujetos al rol consultado al servidor y avance indeterminado durante la carga al vincularse o iniciar sesión. El estado nativo distingue verificación, descarga, aplicación, finalización, trabajo local y error; conserva la última sincronización completada y no calcula porcentajes sin un total.
- Recuperación administrativa: se reutilizan el cambio de contraseña y los códigos de un solo uso, sin ampliar permisos de plataforma. Se mantiene el mínimo de 15 caracteres del servidor. La ceremonia de passkey exige el origen HTTPS y el RP configurados en el servidor; no se cambia esa validación para WebView2 y la gestión de passkeys no se incorpora en esta entrega.
- Referencias de interfaz: [guías Windows](https://learn.microsoft.com/en-us/windows/apps/design/guidelines-overview), [navegación](https://learn.microsoft.com/en-us/windows/apps/design/controls/navigationview), [barras de acciones](https://learn.microsoft.com/en-us/windows/apps/design/controls/command-bar) y [progreso](https://learn.microsoft.com/en-us/windows/apps/design/controls/progress-controls). Se aplican sobre HTML/Tauri, sin incorporar WinUI.

## Estabilización Desktop (fase 3)

- Pantallas separa topología, perfiles, controles, captura y radar. La calidad se elige por monitor; la captura local muestra FPS y resolución efectivos. Se conserva GDI, se evitan las consultas EDID por fotograma y se descartan resultados al dejar captura.
- Sondeo Windows de cinco segundos: antes 6/6 FPS a objetivo 8, después 8/8; automático 9,2/9,4 con dos fuentes y 17,8 con una. Durante el directo el presupuesto prioriza la salida. Método, CPU, memoria y límites en [Desktop: salidas, radar y Biblia](DESKTOP-DISPLAYS.md#captura-y-presupuesto).

## Estabilización Desktop (fase 4)

- Barras de acciones y navegación con altura limitada al viewport; se desplazan las regiones de contenido y se mantiene la posición de la lista al seleccionar. El separador del panel de proyección admite puntero y teclado, sin modificar el directo. Control LAN queda en la navegación. WebView2 comprueba viewports de 640, 860 y 1280 px; quedan gestos de touchpad y otros DPI para aceptación física.
- Se usaron [layout adaptable](https://learn.microsoft.com/en-us/windows/apps/design/layout/layouts-with-xaml), [interacción de teclado](https://learn.microsoft.com/en-us/windows/apps/design/input/keyboard-interactions), [tipografía](https://learn.microsoft.com/en-us/windows/apps/design/signature-experiences/typography), [geometría](https://learn.microsoft.com/en-us/windows/apps/design/signature-experiences/geometry) y el [ejemplo de navegación de WinUI Gallery](https://github.com/microsoft/WinUI-Gallery/blob/main/WinUIGallery/Samples/NavigationView/NavigationViewPage.xaml) como referencias, sin migrar de Tauri.

## Website oficial

- Landing responsive y portal Pages independiente en [apps/website](../apps/website/README.md). Fuentes de GitHub fijadas por commit para documentación; JUnit original e historial de snapshots sin repetir suites.
- Verificación de TypeScript, Bun, Chromium en tres tamaños, compilación local de Pages Functions, catálogo QA y selección CI. Producción sin modificar: siguiente acción, configurar el entorno aislado de Pages y validar las fuentes reales con credenciales de solo lectura antes de publicar.

- Rediseño privado: navegación por siete secciones, árbol documental, búsqueda global, tablas interactivas y preferencias visuales. Validación con GitHub sintético en Bun y Chromium (escritorio, tablet y móvil). Sin cambio de despliegue. La descarga JUnit de producción que devolvía 502 queda fuera del cambio visual; siguiente acción, diagnosticarla por separado.

## Registros históricos (no representan el estado actual)

F0 validada (Windows, dominio/UI y Android sin firma). F0.1 validada en `4b35087`. F1 validada en consumidores nativos, con evaluación WASM bloqueada documentada. Hilo 2: arquitectura 1.1 ratificada; F2 validada localmente y en CI; F3 implementada y validada localmente y en CI Linux/Windows/workerd. No desplegado. Firma original APK pendiente exclusivamente para distribución, no bloquea compilación Android sin firma. No se toca Turso.

Base auditada: Desktop 4034f00, Ensayo fbdd2c7, core de Ensayo 77ca5dd.
Hallazgos: falta rehearsal.rs en main Desktop; Desktop JSON, Ensayo SQLite; sync solo canciones, token Turso local y actor dispositivo, repertorios solo locales aunque tablas existen; web depende de Tauri; LAN HTTP y QR existentes.
Puertas externas de despliegue/distribución: esquema real Turso, firma APK, compatibilidad WASM, mediciones cloud Workers/Turso y Safari físico. Reglas de autoaprobación/arreglos/permisos/purga ratificadas en arquitectura 1.1. No secretos en documentación.
F4 cerrada en desarrollo por confirmación del usuario: Core 48428624898, Ensayo/Android 48428624960 y API 48429017357 PASS. H4: F5.1 y F5.2 implementadas secuencialmente; regresión integral local PASS, cierre CI pendiente (registro final H4). Sin cutover ni despliegue. Recuperación de clave APK y validación WASM siguen como pendientes de distribución/web del hilo 1; los registros de ese hilo se conservan debajo.
Al cerrar fase: fecha/fase, archivos, pruebas y resultados reales, bloqueos, commit, siguiente acción.

## 2026-12-10 — H4: cierre documental F4 e inicio F5.1

- Rama exclusiva `feat/ecosystem-h4`; `167e91d` ancestro de HEAD comprobado. Dos esquemas generados Desktop preexistentes preservados y excluidos.
- Cierre F4 confirmado por el usuario: [Core 48428624898](https://github.com/naravena/proyecta/actions/runs/48428624898), [Ensayo/Android 48428624960](https://github.com/naravena/proyecta/actions/runs/48428624960) y [API 48429017357](https://github.com/naravena/proyecta/actions/runs/48429017357) PASS. No se repiten sus pruebas. Los registros H3 posteriores son históricos.
- F5.1 en curso, NO completa. Preparada conversión Rust desacoplada `PublishedSetlist::service_file`: música incrustada, orden/repeticiones, revisión/identidad coherentes, transposición reutilizada, sin notas privadas ni mutación del snapshot activo. Archivos: `crates/core-engine/src/{publication,rehearsal,lib}.rs`. Todavía no conectada a Desktop ni a su UI; conservar publicación como procedencia es obligación pendiente del adaptador.
- Validación dirigida de esta pieza: 2 pruebas PASS, Clippy core all-targets estricto PASS, fmt PASS y cargo check Desktop/Ensayo Windows PASS. Primera aserción ChordPro corregida para comprobar acordes por diapositiva. No es regresión integral F5 ni prueba Android física.
- Pendiente F5.1: perfiles/vinculación/sesiones y almacén seguro, ApiSync/lifecycle, selector banda/repertorio, persistencia de publicación, UI/operaciones y conflictos, validación cruzada. F5.2 no iniciada por secuencia obligatoria. No hay bloqueo técnico demostrado; es trabajo pendiente, no cierre.
- Sin cutover, credenciales nuevas, cambios de producción, firma ni publicación. Firma APK original sigue pendiente de disponibilidad para validación de actualización real. Siguiente paso: integrar perfiles seguros y ApiSync en Desktop antes de iniciar Android. No usar mensajes de commit de subfase completa para esta preparación parcial.
## 2026-12-10 — Resultado final local del código 2646c24; CI pendiente

- Código publicado exclusivamente en feat/ecosystem-h3: 4097e69 (eficiencia/CI/retry Maven), a305d2c (HTTPS/contratos/cola/cursor/snapshot), 6078573 (cancionero), 632e05c (repertorios/eventos/historial), 0200048 (lifecycle), 2646c24 (recuperación manual). Ningún merge/force push/producción ni revocación.
- Regresión exacta 2646c24 PASS: fmt workspace, Clippy workspace all-targets estricto, 49 tests workspace y doc-tests, builds Desktop/Ensayo Windows; libSQL separado 8, bridge y smoke UI Rust/SQLite real. Store incluye 19 tests. API/contratos/tools/bun.lock no cambiaron desde 632e05c (diff Git vacío): 16 escenarios workerd y 19 datos/OpenAPI PASS, TS/build/dry-run PASS y CI API 48427039936 PASS corresponden a ese mismo árbol backend, no a otra implementación.
- Última consulta única de CI del código final: [Core 48428624898](https://github.com/naravena/proyecta/actions/runs/48428624898) y [Ensayo/UI/Android unsigned 48428624960](https://github.com/naravena/proyecta/actions/runs/48428624960) en curso, con `[full-ci]`. No se espera por polling ni se declara éxito anticipado. Este cierre documental no cambia código ejecutable ni exige recompilar por sí mismo.
- F4 NO declarada completa: falta comprobar CI integral del código final. Implementación del motor opt-in F4.1–F4.3 disponible; activación de perfiles/UI/productos queda en F5, sin implementarla aquí. No se declaran staging, autenticadores físicos ni producción validados. Snapshot puede reiniciarse con escrituras continuas; documentos fuera de límite se rechazan conservando borrador; páginas acotan 256 KiB de contenido y cliente 512 KiB de respuesta total.
- Cambios locales generados Desktop originales siguen intactos y excluidos; rama/base/ascendencia 2f54116 verificadas. Siguiente paso: revisar los dos runs anteriores (logs solo si fallan), corregir fallos reales y cerrar F4 únicamente cuando todos los controles obligatorios pasen. No iniciar F5/F6 ni alterar clientes antiguos sin el hilo autorizado.

## 2026-12-10 — Recuperación manual sin bloquear descarga

- Evidencia nueva en revisión del cliente: el retorno temprano tras push 409 impedía pull del estado necesario para resolver. Corregido: conserva operación/borrador, descarga páginas autorizadas y comunica conflicto manual. No se convierte en LWW ni se descarta la cola.
- `resolve_api_pending` sustituye explícitamente un pendiente con nuevo UUID o elige remoto, siempre transaccional y manteniendo drafts originales; lectura cache acotada para adaptadores. Test de fallo SQL/rebase/reintento/selección remota conserva originales: store 19 PASS, Clippy estricto PASS. Un error de lifetime del iterador SQLite se corrigió haciendo explícita la vida del cursor; sin relajar controles.
- Regresión exacta 0200048: workspace 48 PASS, Clippy/fmt/build ambos Windows PASS, libSQL 8 y bridge/smoke UI Rust/SQLite PASS. API/contratos idénticos a 632e05c (`git diff` vacío en apps/api, contracts, tools/turso y bun.lock); CI API 48427039936 PASS. Core 632e05c 48427040131 PASS, Ensayo 48427039826 cancelada por run obsoleto. Última consulta 0200048: Core 48427875275 y Ensayo 48427875168 en curso. No se atribuyen al nuevo arreglo las pruebas de código anterior.
- Nuevo commit `[full-ci]`; repetir regresión nativa pertinente y consultar CI final una sola vez al terminar, sin polling. F4 NO cerrada hasta comprobar CI integral del código final. Transporte/clientes antiguos y schemas Desktop preexistentes preservados, sin producción ni F5/F6.

## 2026-12-10 — Lifecycle ejecutable y regresión final

- ApiSync.spawn usa Tokio ya presente en los productos: conexión SQLite propia, Open inicial, timer foreground 30 s, señales Save/Reconnect/Foreground, gate/backoff compartidos, cierre por canal/abort y estado observable sin logs sensibles. Esperar HTTPS no retiene el mutex del editor. Nueva prueba background/cierre sin tráfico PASS; store 18 PASS y Clippy estricto PASS. La conexión de señales con pantallas/perfiles se mantiene deliberadamente fuera de F4 (F5).
- Regresión del candidato 632e05c: fmt/Clippy workspace, tests workspace y build Desktop/Ensayo Windows PASS; libSQL separado 8 PASS; bridge y smoke UI con Rust/SQLite real PASS usando Edge instalado (sin instalaciones globales); Bun frozen, TS, build Worker y Wrangler dry-run PASS; tests Android config 2 PASS. El nuevo lifecycle nativo se valida en su commit posterior y exige repetir checks nativos/CI integral; no atribuirle sin comprobación la regresión del candidato anterior.
- F4 NO cerrada aún: verificar CI integral del commit final, incluidos Android unsigned/Windows/UI/API. No staging, producción, revocación ni F5/F6 implementadas. Cambios generados Desktop originales siguen fuera de commits.

## 2026-12-10 — F4.3: repertorios/eventos/historial; candidato a regresión integral

- `sync/collaboration.ts` implementa setlist.write/publish, event.write y performance.confirm/void. Miembros publican borradores versionados de su banda; tonos explícitos y cambios de tono heredado exigen director/admin. Borradores admiten propuestas, publicaciones no. Cada revisión publicada fija entradas UUID, orden, repeticiones, tonos, fecha/evento y contenido/revisión musical; revisiones anteriores permanecen inmutables aunque cambie el oficial.
- Migración incremental 0005 añade drafts de repertorio, ámbito banda/evento, confirmaciones por interpretación y metadata inmutable de publicación sin alterar tablas/formatos de clientes previos. Eventos vinculan participantes activos de banda; perfiles/personas existentes se reutilizan y se crean solo cuando falta vínculo. Historial se sella después de participantes, por confirmación explícita, nunca por clic. Mismo UUID de interpretación/mismo contenido no duplica ni con otra operación/actor autorizado; UUID distinto permite repetición legítima. Anulación inmutable permite corregir mediante otra interpretación.
- Feed/snapshot incluyen drafts/publicaciones/eventos/historial/anulaciones por banda. Cache local conserva revisiones publicadas por clave independiente y borradores después de ACK; rechaza cambiar una operación de ámbito. La prueba exacta de orden detectó agregación SQL no ordenada: corregida ordenación explícita por posición al reconstruir snapshot. Se mantiene copia activa local independiente.
- Local PASS de este código: TS, 19 datos/migraciones/OpenAPI, 16 escenarios workerd (publicaciones simultáneas, tonos, propuestas pendientes, revisión oficial posterior, referencias fijas, aislamiento, participantes, rollback, repetición real, sellado/anulación y snapshot), store 17 + Clippy estricto. Regresión completa nativa/UI/runtime y CI integral se registran después de terminar; NO declarar F4 cerrada antes.
- CI anteriores verificados sin polling: 4097e69 Core 48422947340/Ensayo 48422947415 PASS; a305d2c API 48424544674/Core 48424544512/Ensayo 48424544556 PASS; 6078573 API 48424969264 PASS. No se atribuyen esas pruebas al código F4.3.
- Este commit lleva `[full-ci]`: exige Core Windows/ambos builds, UI/SQL/libSQL y Android unsigned aunque sea H3. Manual workflow_dispatch también sigue disponible. Caches, herramientas/frozen y gates de publicación intactos. Sin deploy/producción ni revocación de clientes; activación UI/perfiles/conexiones es F5 y no se implementa aquí.

## 2026-12-09 — F4.2: cancionero colaborativo del motor opt-in

- Acciones explícitas proposal.decide y song.trash/restore/purge reutilizan authorizeMusic y transacción/replay/feed F4.1. Autoaprobación exige bandera explícita y auditoría diferenciada; decisión única inmutable; propuestas obsoletas no se aprueban. Rechazo/devolución conservan el contenido original; revisión nueva exige otra propuesta. Oficial solo cambia al aprobar.
- Migración incremental 0004_restricted_song_purge: mantiene revisiones inmutables salvo purga transaccional de canción en papelera, propietario reforzado y sin referencias. Guard efímero transaccional, FK y auditoría; sin alterar migraciones aplicadas. Papelera indefinida, restauración versionada. Repertorios/revisiones publicadas/interpretaciones/propuestas basadas en revisión bloquean purga; no reutilizar UUID purgado. Feed/auditoría/propuestas inmutables se conservan: purga no promete borrado de copias históricas ni caches offline.
- Local PASS: TS estricto, 19 datos/migración/OpenAPI y 14 escenarios workerd. Nuevo escenario prueba aprobación propia explícita/auditada, carrera con propuesta obsoleta, devolución, miembro sin permiso, trash/restore, purga con referencias denegada, rollback de purga por fallo auditoría, replay y no resurrección UUID. Generador corrige representación OpenAPI 3.0 de required vacío (sin debilitar esquema).
- Commit/push de subfase, CI pendiente; no cierre F4 ni staging. Siguiente F4.3: repertorios/eventos/publicaciones/confirmaciones sobre el mismo transporte. UI/activación de perfiles permanece F5; clientes anteriores intactos.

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

## H4 — F5.1 Desktop integrado (validación local)

- Rama `feat/ecosystem-h4`, base `3cfe1f3`. Workflows core/Ensayo/API: branches `feat/ecosystem-*`, filtros transitivos y gates preservados; 3 pruebas de scripts PASS.
- `songbook-store::{profiles,collaboration}`: almacén local Argon2id/XChaCha20-Poly1305, sesiones cifradas, vínculo por invitación/dispositivo, selección de perfil/banda, SQLite HTTPS separado por servidor/perfil y scope iglesia/usuario/banda. Clave de desbloqueo solo local; sin sesión en UI/localStorage/logs. Primer vínculo conserva sesión antes de consultas posteriores; actualizar bandas desde UI.
- `desktop`: ApiSync real Open/Save/Reconnect/Foreground y cierre, UI de biblioteca compartida, propuestas/decisiones, papelera/restauración, repertorios con orden/repeticiones/tonos, cola/conflicto manual/borradores, sesiones/refuerzo/revocación. Abrir publicación exige acción explícita y rechaza directo activo; copia musical y procedencia incrustada sobreviven reinicio. Aviso de nueva revisión sin aplicar al directo. Biblioteca/proyección local y LAN no dependen de HTTPS. No cutover ni transporte heredado activado en estos almacenes.
- API: GET `/bands` consulta membresía vigente/iglesia; contrato OpenAPI actualizado. Cola respeta lotes individuales de publicación/confirmación exigidos por F4.
- Local PASS: store 22 pruebas; persistencia Desktop dirigida 1; UI Chromium (desbloqueo, borrador/propuesta por scope, DOM seguro y sin localStorage); Clippy estricto Desktop/store; API TS y 16 escenarios workerd; datos/contratos 19. Un test de persistencia ajustó comparación serializada de Cursor (no PartialEq); metadato conceptual de GET bands corregido a F3, sin rebajar validaciones. Conversión PublishedSetlist sin cambios ni repetición de sus pruebas.
- Riesgos/pendientes de validación: CI del push pendiente; escenarios físicos/staging no probados. APK original no disponible aún, sin firma nueva. F5 no cerrada: siguiente F5.2 Android, después regresión integral y `[full-ci]`. No F6/producción/publicación.

## H4 — F5.2 Ensayo integrado; pendiente regresión integral F5

- Desktop `477b988`: CI [Core 48439714523](https://github.com/naravena/proyecta/actions/runs/48439714523), [API 48439714595](https://github.com/naravena/proyecta/actions/runs/48439714595) y [Ensayo 48439714689](https://github.com/naravena/proyecta/actions/runs/48439714689) PASS.
- Ensayo conserva biblioteca/SQLite, identificador Tauri y pantallas anteriores. Conectar incorpora acceso a perfiles HTTPS; estado nativo reutiliza el adaptador F5.1. Activación y envíos antiguos usan el mismo gate: no activación con Turso write-enabled, no push heredado con HTTPS activo. Configuración/tokens antiguos no revocados ni migrados automáticamente; nuevos perfiles no reciben token Turso.
- `apps/shared-web/collaboration.js` es fuente común, inyecta transporte sin importar Tauri. Copias versionadas reproducibles mediante `tools/sync-client-assets.mjs` y comprobadas por CI. No se implementa PWA. UI: propuestas/autorización/autoaprobación explícita, repertorios borrador con propuestas y publicaciones fijadas, lectura/tono personal sin cambiar el global, papelera/restauración, historial/participantes/confirmaciones/anulaciones, invitaciones/dispositivo y sesiones.
- Recuperación: cola y borradores por selección de servidor/perfil/iglesia/usuario/banda; borradores paginados, autosave serial de propuestas y recuperación de copias de repertorios. Re-vincular misma identidad mantiene UUID local/caché/cola y reemplaza sesión cifrada; no reutiliza la sesión anterior. Respuestas antiguas/formularios no escriben bajo otra selección. Una carrera de UI detectada por prueba real se corrige bloqueando controles durante operaciones/refresco; etiquetas select explícitas accesibles.
- Pruebas dirigidas PASS: store 22 y caso ampliado de aislamiento/re-vinculación; Ensayo Rust 1; Clippy mobile/store all-targets estricto; 2 guards Android; 16 escenarios workerd y TS; smoke Ensayo UI con Rust/SQLite real; UI compartida con bridge Rust/SQLite sintético, tono personal sin cola global, propuesta/borrador por scope, participante/interpretación, DOM seguro y sin localStorage. La prueba UI no usa red: el bridge fuerza foreground false y solo bases/sesiones sintéticas. Conversión inicial intacta.
- F5 aún no cerrada: falta regresión integral/candidato `[full-ci]` y revisar CI. Firma APK original no localizada en el árbol; actualización APK firmada/dispositivo físico bloqueada para distribución, sin crear clave. No se afirma staging, dos equipos físicos ni Android físico validados. Siguiente paso: regresión local integral y push `[full-ci]`; revisar resultados obligatorios antes de cerrar desarrollo.

## H4 — Candidato de cierre F5, regresión integral local PASS

- Implementación secuencial enviada en `477b988` (F5.1) y `30faaf0` (F5.2), exclusivamente `feat/ecosystem-h4`; `167e91d` sigue siendo ancestro. Sin merges/force push/cutover/producción ni F6.
- Regresión del árbol ejecutable `30faaf0`: fmt workspace, Clippy workspace all-targets estricto, 55 tests workspace + doc-tests, builds de ambos consumidores Windows PASS; libSQL separado 8 PASS. UI anterior Ensayo y UI compartida con Rust/SQLite real PASS; Bun frozen, 19 datos/contratos, TS API, build y Wrangler dry-run PASS. Los 16 escenarios workerd PASS corresponden al mismo código API. No se repitió la conversión aislada; sus pruebas solo entraron en la regresión integral obligatoria.
- Cierre añade únicamente cobertura de selección transitiva UI compartida (4 pruebas de scripts PASS), roster mínimo autorizado (caso workerd dirigido PASS) y passthrough de argumentos del runner para filtrar pruebas localmente sin cambiar el default completo de CI. Sin nueva dependencia de producto ni cambios de firma.
- Commit `[full-ci]` para activar una única validación integral obligatoria en los tres workflows; concurrencia existente cancela runs obsoletos. CI de este candidato pendiente de consulta. F5 no declarada cerrada hasta comprobar estos resultados.
- Bloqueos externos: firma APK original/actualización real y Android físico no disponibles; no se genera clave. No hay staging ni prueba en dos PC físicos. Validación de desarrollo usa API/bases/dispositivos simulados y procesos locales independientes; no extrapolarla a distribución/producción.
- Siguiente acción: revisar resumen CI del candidato (logs solo ante fallo), corregir fallos reales y cerrar desarrollo F5; mantener bloqueadas distribución y activación de producción. Esquemas Desktop generados preexistentes siguen fuera de commits.

## H4 — Corrección final de integridad musical; candidato nativo actualizado

- Revisión final detectó que preparar una propuesta de edición reconstruía la canción y podía perder autor/artista/BPM/compás/notas/procedencia. Corregido en `collaboration::PrepareSong`: conserva metadatos/UUID originales, cambia únicamente contenido/título/tono y valida identidad. Lector/editor compartido conserva también el chart legacy global. Conversión PublishedSetlist intacta.
- Prueba nueva dirigida de preservación de metadatos/source/chart/UUID PASS; Clippy store all-targets estricto, bridge y UI real Rust/SQLite PASS; check de ambos consumidores Windows PASS. Base de regresión integral anterior: 55 workspace + 8 libSQL, ambos builds y UI/API PASS; el caso añadido se validó dirigido, sin repetir suites equivalentes.
- API integral [48443322499](https://github.com/naravena/proyecta/actions/runs/48443322499) PASS en `c3992cd`. Diff vacío desde ese commit en apps/api, contracts, tools/turso y bun.lock: corresponde al mismo árbol backend final. No se repite API por un arreglo nativo/UI. Core/Ensayo anteriores en curso al consultar; push `[full-ci]` nativo los sustituye mediante concurrency/cancel-in-progress existente.
- CI nativa/Android del nuevo candidato pendiente. F5 no declarada cerrada hasta comprobar estos controles. Bloqueo de distribución firmado/físico permanece; sin cutover, producción, firma nueva ni F6.

## H4 — Estado CI del candidato final `8c1feaf`

- Última consulta única: [Core 48443723771](https://github.com/naravena/proyecta/actions/runs/48443723771) y [Ensayo/Android 48443723763](https://github.com/naravena/proyecta/actions/runs/48443723763) en curso con `[full-ci]`. No se atribuye PASS anticipado. API [48443322499](https://github.com/naravena/proyecta/actions/runs/48443322499) PASS: diff vacío de todo el backend/contratos/datos/Bun lock respecto a ese candidato.
- F5.1/F5.2 implementadas y enviadas; cierre formal F5 pendiente exclusivamente de revisar estos controles, más puertas externas de distribución ya documentadas. No se repiten suites ni se hace polling. Este commit documental no cambia el árbol ejecutable ni exige otra compilación.
- Cambios Desktop generados preexistentes excluidos de todos los commits. Próxima acción: consultar resultados de esos runs, examinar solo logs fallidos y corregir si corresponde; no iniciar F6 ni activar producción.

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

## H5 — Robustez final web

- Revisión dirigida: commit de página sync rechaza cursores avanzados por otra pestaña; vault cifra con revisión optimista para no sobrescribir perfiles de otra pestaña. Preferencias visuales opcionales toleran localStorage bloqueado, sin almacenar credenciales.
- Chromium/WebKit PASS tras cambios: preferencias bloqueadas, abort transaccional simulado conserva cola, reapertura/offline/update, fixtures de sync y vault. UI nativa/shared Rust-SQLite PASS sobre candidato anterior; cambio posterior de preferencias mantiene comportamiento y se comprueba por la suite nativa correspondiente en CI. Workspace 56 PASS; no repetición del backend F5 intacto.
- Candidato anterior a51aad2: Ensayo 48515534784 PASS; Core 48515534342 y Web 48515534895 en curso en consulta única. El push de corrección mantiene pendiente comprobar el nuevo candidato final; no se atribuye PASS anticipado.

## H5 — F6 cierre de desarrollo

- Implementación: b6e286b (documentación F5/continuidad), 990a698 (WASM), bf74a59 (persistencia/sync), a51aad2 (PWA/CI), 81086df (concurrencia/preferencias), 3d68370 (aislamiento de usuario/iglesia). Todos publicados en feat/ecosystem-h5, sin merges/force push ni cambios de backend/producción/F7. Commit funcional previsto realizado: feat(pwa): enable cross-platform ensayo web application.
- CI del código funcional 81086df: Web 48515925089, Ensayo/UI 48515925286 y Core selectivo 48515925296 PASS. El core musical/adaptador Rust productivo es idéntico a bf74a59 (Core Windows 48514341438 PASS); el único añadido posterior Rust es el bridge de paridad, compilado y probado por Web. El código backend/contratos/datos no cambia respecto a F5 validada: sin repetir sus suites.
- 3d68370 solo amplía la prueba de aislamiento entre usuarios e iglesias. Web 48516306880 PASS (incluye Chromium/WebKit, WASM y paridad nativa); Core selectivo 48516306897 PASS. Ensayo/UI 48516306969 PASS; Android omitido por selección (sin empaquetado web). Todos los controles pertinentes revisados: cierre de desarrollo F6 confirmado.
- Validación local final: 56 tests Rust + doc-tests, fmt/Clippy workspace estrictos, UI nativa/shared con Rust/SQLite real y web Chromium/WebKit PASS. Actualización SW conserva estado de cola/borrador/cursor; ACK perdido conserva UUID y borrador; cuota simulada aborta sin perder cola; localStorage bloqueado no impide arranque. No se afirma instalación Safari física ni una prueba multidispositivo real: el transporte automatizado usa fixtures HTTPS y los contratos F4 existentes.
- Guía de build/instalación y límites: docs/ENSAYO_WEB.md. F6 implementada en desarrollo; pendientes exclusivamente de distribución: iPhone/iPad/Safari y LAN físicos, instalación real, staging HTTPS con origen CORS autorizado/API y varios dispositivos reales, firma/upgrade APK original. Sin autorización para desplegar producción ni iniciar F7.
- Generados Desktop preexistentes siguen intactos y fuera de commits. Build web generado localmente e ignorado, reproducible en CI. Siguiente acción: distribución solo tras las validaciones anteriores y autorización; no repetir fases F0–F6 cerradas.
## H6 — F7.1 y F7.2 en curso

- Base 8af4b3b y ascendencia 3d43a2e verificadas. Consulta CI del merge por SHA completo: cero runs devueltos; no se afirma integración validada. Commit 18a784c publicado: backup sintético cerrado/restauración separada/upgrade/FK/integridad/origen intacto; 20 pruebas datos/contratos PASS y Bun frozen PASS.
- F7.2: candidatos manuales sin publicación Windows/PWA/Android; Android exige secreto de clave original y certificado conocido, nunca genera sustituto. Firma ausente en ruta local esperada. Regresión integral pendiente de concluir. Generados Desktop excluidos.

## H6 — F7.2 candidatos preparados / F7.3 plan preparado

- Workflows manuales Windows EXE/MSI, Android ARM64 con certificado original obligatorio y PWA tar.gz: artefactos Actions/checksums por SHA, sin release/deploy. Eliminada publicación automática por tags Windows. Android usa entorno release-candidate y secreto original, no nueva clave. No se afirma APK firmado generado.
- Guías DISTRIBUTION/STAGING: versiones independientes, instalación/upgrade, firma/recuperación, backup/rollback, comparación SQL real solo lectura pendiente, CORS/secretos/hosting y aceptación física.
- Regresión local hasta aquí: 20 datos/contratos y 16 Worker workerd PASS, TS check PASS, cargo test workspace/doc-tests PASS, 4 tests selección/retry y 2 guards Android PASS. Diagnósticos Maven de esa prueba son fixtures esperados, no descargas fallidas reales.
- Bloqueos externos: firma local ausente, dispositivos físicos no conectados, base/conector Turso y dominios/cuenta staging no disponibles. No producción, despliegue ni revocación. Más regresión/CI pendiente antes de cierre técnico.

## H6 — contraste CI y corrección de workflow

- El conector devolvía listas vacías; fallback API pública confirma integración 8af4b3b: Core 48530921046, Ensayo/Android 48530921030 y Web 48530920885 PASS. No hay bloqueo CI de base.
- F7 datos/API 18a784c: 48532519492 PASS. a31391a: Core 48533092670 y Ensayo 48533092637 PASS; Web en curso al consultar. Workflow candidato Android rechazado por estructura YAML copiada incorrectamente: corregida selección del job, sin ejecutar firma/publicación.
- Local PASS: 56 tests Rust + doc-tests, fmt/Clippy workspace estricto, 20 datos/contratos, 16 escenarios workerd y TS, build API/dry-run (972,57 KiB, gzip 184,86 KiB), WASM paridad 25 transposiciones y Chromium/WebKit. Build WASM release 52,29 s en esta muestra; no benchmark comparable por compilaciones concurrentes. Sin optimización justificada.

- Web 48533092738 falló por ausencia de rustfmt al fijar toolchain explícito (no fallo producto). Añadidos componentes rustfmt/clippy, conservando checks. UI nativa y compartida Rust/SQLite PASS local.

## H6 — candidato de cierre técnico F7 (aceptación externa pendiente)

- Commits publicados por subfase: 18a784c backup; a31391a candidatos/guías; d75d25f estructura Android; e9e40a2 componentes CI. Commit final previsto test(release): validate cross-platform ecosystem and deployment; regresión integral CI solicitada con [full-ci]. Verificar resultados antes de considerar cierre validado.
- Local PASS: frozen, 56 Rust/doc-tests, fmt/Clippy estrictos, 8 transporte local-tests, 20 datos/contratos, 16 workerd, TS/build/dry-run, paridad WASM, Chromium/WebKit, UI nativa/shared y guards Android/CI. No fallos funcionales reproducidos que requieran rediseño.
- PWA local target/release-candidates/ensayo-web.tar.gz: 193669 bytes más SHA256SUMS. No alojada. Build Windows EXE/MSI en curso; no se afirma artefacto hasta resultado. Android firmado no producido; CI unsigned no sirve como distribución.
- F7.1: regresión automatizada realizada; interoperabilidad multidispositivo física, multimedia/monitores/LAN prolongados, upgrades físicos y backup completo PWA pendientes. F7.2: workflows manuales preparados, candidatos no publicados. F7.3: procedimiento preparado, staging/esquema real no ejecutados por falta de acceso objetivo. No declarar F7 completa en aceptación ni producción validada.
- Propietario: recuperar firma original/certificado, configurar entorno protegido release-candidate y secreto, facilitar acceso solo lectura Turso y recursos/dominios staging, completar dos PC/cuatro Android/iPhone-iPad, aprobar despliegue/corte/publicación por separado. DISTRIBUTION/STAGING contienen instalación, backup, recuperación y rollback. Sin cambios productivos.

## H6 — corrección real de empaquetado Windows

- Build real encontró MSI bloqueado: faltaba declarar icono ICO existente. apps/desktop/src-tauri/tauri.conf.json ahora referencia icons/icon.ico; consumidores NSIS/WiX, bundle y ejecutable revisados; sin modificar identificador/versiones/formatos. Validación editor sin errores y build Tauri NSIS+MSI PASS tras corrección.
- Artefactos locales target/release/bundle: EXE NSIS 4,18 MiB, MSI 6,04 MiB, SHA256SUMS calculados. No instalados, firmados Authenticode ni publicados. PWA tar.gz y checksum en target/release-candidates. Ningún APK firmado generado.
- Pruebas posteriores de CI requeridas por cambio de destino; marcador integral conserva gates nativos/Android. No repetir backend idéntico ya PASS en 18a784c. Web con componentes corregidos se verifica por su run independiente.

## H6 — cierre técnico verificado (2026-12-10)

- HEAD funcional 83d1437, rama exclusiva feat/ecosystem-h6, ascendencia 3d43a2e preservada. Core Windows [48534183861](https://github.com/naravena/proyecta/actions/runs/48534183861) PASS y Ensayo/UI/Android ARM64 unsigned [48534183983](https://github.com/naravena/proyecta/actions/runs/48534183983) PASS, integral tras arreglo MSI. Web [48533794918](https://github.com/naravena/proyecta/actions/runs/48533794918) PASS (su código no cambia después). Datos/API [48532519492](https://github.com/naravena/proyecta/actions/runs/48532519492) PASS; backend sin cambios posteriores. Resultados revisados, no CI pendiente para estos cambios.
- Candidatos locales construidos: NSIS Proyecta_0.1.0_x64-setup.exe 4383296 bytes, MSI Proyecta_0.1.0_x64_en-US.msi 6332416 bytes, PWA ensayo-web.tar.gz 193669 bytes. SHA256SUMS junto a cada grupo bajo target/release/bundle y target/release-candidates. Son candidatos técnicos locales, sin instalación física, Authenticode, hosting ni publicación.
- Correcciones reales: MSI ahora reutiliza ICO existente; Windows no publica automáticamente por tags; estructura del workflow Android y componentes de toolchain Web corregidos y CI pertinente revisada. Formatos/datos/IDs/firma original preservados, sin migraciones SQL nuevas ni cambios productivos.
- Documentación actualizada: STATUS, REPO_MAP, TESTING, README, ENSAYO_WEB, DISTRIBUTION y STAGING. Ruta concreta de recuperación de firma original desde caché del repositorio Ensayo documentada, sin acceder/exportar claves ni crear sustitutos.
- Desarrollo previo F0–F6 no reabierto. Preparación técnica F7 realizada hasta el acceso disponible; NO aceptación completa F7 ni producción validada. Próxima acción del propietario: recuperar firma, habilitar entorno protegido y acceso staging/Turso solo lectura, completar matriz física y autorizar explícitamente cada despliegue/corte/publicación. Plan de rollback y conservación de pendientes en DISTRIBUTION/STAGING; no revocaciones ni migraciones productivas ejecutadas.

## 2026-12-10 — puesta en marcha: inspección Turso parcial

- Rama feat/ecosystem-deployment, HEAD inicial 8edf541 (PR #7), ascendencia verificada. CI real de ese SHA: Datos/API 48537550860, Web 48537550865, Core 48537550942 y Ensayo 48537550943 PASS; no se repiten fases ni suites cerradas.
- WSL/CLI v1.0.34 y autenticación de control comprobadas; ocho bases listadas. proyecta-dev coincide con la URL documentada de Ensayo, no se verificó configuración privada de dispositivos. Sin staging identificada.
- Bloqueo de inspección SQL, no de desarrollo: no hay token de base en caché ni variables de conexión en WSL. db shell generaría token al faltar caché (fuente oficial contrastada); NO ejecutado por restricción expresa. Esquema/índices/FK/historial/recuentos y compatibilidad real 0001–0005 siguen pendientes, no se infieren del fixture ni del recuento histórico de 87 canciones.
- Archivos: STAGING actualizado con informe, SHA256 locales, riesgos y plan condicionado a evidencia real; STATUS registra continuidad. Comprobaciones: lectura de CLI/inventario/configuración sin valores secretos, contraste del migrador y migraciones, git diff --check. Sin cambios ejecutables ni nuevos pipelines solicitados; sin tokens, SQL remoto, bases nuevas, migraciones, deploy, producción ni Cloudflare.
- Generados Desktop preexistentes preservados y excluidos. Siguiente paso: disponer por canal seguro de una credencial SQL existente para proyecta-dev; completar metadatos y agregados solo lectura antes de autorizar recursos/copias staging. No enviar secretos al chat. Inspección inicial NO completa.

## 2026-12-10 — despliegue D1–D6

- **D1 verificada.** Rama deployment contiene origin/main (8edf541; cuatro CI PASS, registro anterior). Turso confirmó identidad y cero objetos en proyecta-ecosystem. Bun 1.4.5 frozen PASS; migrador aplicó 0001–0005; segunda ejecución no-op; cinco checksums exactos, 40 tablas (incluido registro), 9 índices explícitos, 38 triggers, 1 vista, 117 columnas de FK, cero infracciones FK e integrity_check ok. Protección de eliminación activada y confirmada. Tokens exclusivos de un día para preflight (primer intento falló localmente al resolver import) y ejecución; no se guardaron ni imprimieron. Sin datos importados ni acceso de escritura a proyecta-dev.
- **D2 parcial.** Wrangler 4.172.1, dry-run PASS (972,57 KiB, gzip 184,86 KiB). whoami sin autenticación: cuenta, plan, zonas y recursos aún no verificados. Plan de aislamiento, HTTPS, CORS y secretos en STAGING; sin contratación ni deploy.
- **D3 parcial.** Build Ensayo Web Bun/Rust WASM/wasm-bindgen 0.2.130 PASS. Paquete local target/release-candidates/ensayo-web.tar.gz (193700 B) y SHA256SUMS.txt. Instalación, API real, HTTPS y offline físico pendientes.
- **D4 parcial.** EXE/MSI de H6 reutilizables: diff frente al candidato solo documental y ambos SHA256 coinciden. No firmados Authenticode. Keystore local esperado ausente; API GitHub lista caché exacta en main original, no acredita su contenido ni certificado. No se descargó ni transfirió material privado; recuperación protegida y entorno release-candidate pendientes (DISTRIBUTION). No APK firmada ni release publicada.
- **D5–D6 parciales.** El cancionero versionado contiene JSON canónico dentro del SQL: lectura local 87 UUID distintos / 689 bloques. Sin sembrar datos ni usar el loader apuntado a la base antigua. Plan de bootstrap/API, importación, aceptación física, backup y transición en STAGING. Evidencia sintética anterior no sustituye pruebas cloud; sin costes reales, métricas o validación física nuevos.
- Solo documentación en Git; sin dispatch de CI. Siguiente: autenticar Wrangler, identificar recursos/coste, recuperar y verificar firma original por canal seguro; después staging sintético previo a datos reales y aceptación física. No fusionar, revocar ni cortar la base antigua.

## 2026-12-10 — D2–D6 tras login de Cloudflare

- OAuth Wrangler 4.172.1 comprobado. Inventario de solo lectura: Free, cero Workers/Pages y subdominio workers.dev existente; única zona activa ajena al despliegue. Paid desde USD 5/mes más excesos; autorización de contratación y staging solicitada. Sin activar recursos, subir secretos ni modificar Turso.
- Configuración Wrangler separa staging y production; dry-run de ambos PASS. STAGING refleja inventario y paso operativo. Prueba workerd dirigida nueva PASS: bootstrap → dos importaciones de cancionero → snapshot con los 87 UUID y JSON intactos. Las otras 16 pruebas no se repitieron localmente.
- Artefactos Windows/PWA anteriores siguen disponibles. Recuperación APK sigue pendiente del original verificable en el equipo/backup o traslado seguro desde repositorio original con acceso autorizado. Sin APK nueva, pruebas físicas, métricas cloud o publicación. Siguiente: autorización de pago/despliegue staging y acceso seguro a firma; sin modificar proyecta-dev ni activar producción.

## 2026-12-10 — decisión 0 € (sustituye el plan Paid)

- Workers Free no aprobado por CPU del KDF. Siguiente candidato Supabase Edge
  Free, pendiente de staging real; Render solo si falla. ADR-003 registra
  evidencia y compatibilidad pendiente. No se contrató ni desplegó nada.
- KDF intacto; comparación nativa constante en workerd y Deno. Deno 2.9.9
  local: tres hashes y tres verificaciones, 235–313 ms CPU de proceso y
  261–332 ms de pared, /v1/health PASS. No son mediciones alojadas.
- Bun frozen, TS, dry-run Free y 17 pruebas workerd PASS (incluidas seguridad,
  sync, transacciones y bootstrap/importación/snapshot). Pages: cabeceras
  preparadas, sin hosting creado; distribución sin cambios de firma.
- STAGING registra escenarios 5/10/20 y pausa offline antes de cuota. Pendiente:
  acceso Supabase Free, confirmar Turso/consumo compartido sin overages, staging
  sintético, firma original y equipos físicos. No se tocó proyecta-dev.

## 2026-12-10 — proveedor ratificado: Supabase Edge Free

- CLI oficial Supabase 3.6.0 autenticada, lista una organización y un proyecto
  activo ajeno en eu-west-1. Billing/Usage no confirmado desde CLI; no se creó
  proyecto ni se cambió recurso ajeno. Staging europeo preparado en repo.
- Adaptador Deno mínimo conserva API v1 y Bearer propio; se desactiva solo
  gateway JWT de esta función. Rate limit global no controlable por headers
  del cliente, sin aumentar límites. Rust y PWA admiten mount Supabase exacto
  además de /v1; no se cambia formato de perfiles ni intervalo de sync.
- TS y bundle Deno PASS, rutas/CORS y salud concurrente 1/5/10 PASS local,
  workerd 17 PASS (incluido bootstrap/importación/snapshot) y Rust transporte
  7 PASS. No son pruebas de concurrencia autenticada ni de Turso real alojado.
- PWA reempaquetada para Pages Free; no está alojada. Instaladores anteriores
  no admiten el mount nuevo y deben regenerarse antes de entrega; firma original
  no recuperada. Se preservan IDs y workflows; sin sustituto, CI manual ni
  publicación. Ninguna escritura remota ni repetición de D1.
- Pendiente: confirmar Free/cuotas/overages de Supabase y Turso, activar staging
  aislado, validar recursos reales con 1/5/10, recuperar firma y aceptación física.
  Sin producción y sin cobros.
- PWA local Chromium y WebKit PASS: WASM/UI, reapertura IndexedDB, arranque offline por Service Worker y vault cifrado. No equivale a Safari físico.

## 2026-12-10 — staging gratis activo, integración sintética

- Supabase eu-west-1 proyecta-staging, Turso proyecta-staging aislada y Pages Free
  proyecta-ensayo-staging creados. Turso Starter, overages off, cuota disponible y
  protección activa; Supabase sin tamaño de pago ni HA. Sin modificación de
  facturación, tarjetas, producción o proyectos previos. Confirmación manual de
  métricas/plan Supabase en Billing/Usage pendiente (CLI no las ofrece).
- Correcciones de entorno alojado: esbuild browser evita dependencias Node de
  WebSocket al cargar la función; Deno.serve al iniciar y HTTPS normalizado
  tras terminación TLS; SW reconstruye respuesta navegable para el redirect
  same-origin de Pages. Bun frozen, bundle y prueba offline Chromium/WebKit PASS.
- Bootstrap, auth, permisos, KDF, replay de transacción, passkey virtual y
  revocación PASS en staging; 1/5/10 usuarios reales distintos (identidades
  sintéticas) en snapshot + cambios, 0 errores. Medidas de pared y cuotas en
  STAGING; sin inferir CPU, pruebas físicas ni datos productivos.
- Candidatos EXE/MSI Windows regenerados en worktree desprendido a92378b
  (incluye mount Supabase), SHA256SUMS verificado por generación; no instalados
  físicamente ni publicados. PWA empaquetada y disponible en Pages. Firma Android
  original sigue pendiente; no se generó sustituta. Aceptación/rollback físico,
  prueba de backup alojado y carga canónica real pendientes.
- Próximo: validar plan/uso Supabase desde dashboard, renovar token staging de
  7 días si se sigue probando, recuperar firma por canal protegido y completar
  dispositivos. No se repitió D1 ni se ejecutaron CI manuales.

## 2026-12-10 — D4–D6: margen, restauración y entrega física

- b416d39: cuatro pipelines PASS confirmados por propietario; sin repetir suites.
  Supabase Free, spend cap activo y Vercel Marketplace según Billing del
  propietario; Usage All projects 25 nov–25 dic leído: 0/500.000 invocaciones
  y 0,00/5 GB egress, sobreuso 0 (panel con retraso). Máximo 10 simultáneos,
  coste adicional 0 €; sin cambios de plan.
- Restauración alojada proyecta-staging-restore-check desde staging, protegida:
  88 objetos, 40 recuentos idénticos y cinco checksums exactos; integridad OK,
  cero FK inválidas, escritura revertida solo en el clon y fuente intacta.
  El clon no recibe tráfico; no equivale a un failover de clientes.
- EXE/MSI a92378b siguen vigentes: sin cambios Desktop/Rust respecto de
  b416d39; SHA256 recalculados y coincidentes. Firma original no disponible
  en equipo ni WSL; inventario cache original presente, falta recuperación
  protegida. Sin APK nueva ni dispositivo Android listo.
- STAGING contiene enlace y secuencia de vinculación segura, aceptación
  física, rollback y carga de 87 tras autorización. Staging conserva 0
  canciones reales. Sin producción, sin tocar proyecta-dev ni publicar
  instaladores. Siguiente: iniciar vínculo propietario al tener equipo,
  conseguir firma original y completar pruebas físicas antes de cargar.

## 2026-12-10 — D4: recuperación Android preparada para aprobación

- Caché original exacta visible en main (11668699194). Repo original:
  ops/recover-android-signature 69ffe2b, PR borrador #2, solo workflow manual
  con entorno protegido, fallo en cache miss, huella esperada y transferencia
  cifrada vía gh secret set a release-candidate. Sin restore, secrets, merge ni
  dispatch ejecutados; el propietario debe proteger los entornos y registrar
  el workflow según DISTRIBUTION.
- Artefacto previo del run 48043208513 comprobado: es.proyecta.ensayo.preview,
  ARM64, versionCode 2000 y huella de certificado inscrito exacta. Workflow
  candidato usa máximo instalado + 1, apksigner y aapt, ABI y SHA256. Actionlint
  PASS en ambos workflows; cinco casos de versionCode PASS. No se generó APK.
- EXE/MSI existentes y staging siguen válidos. D5–D6 sin cambios: pruebas
  físicas y aprobación antes de carga real de 87 canciones. No producción,
  proyecta-dev, costes ni suites repetidas.

## 2026-12-10 — D4: firma original recuperada y APK ARM64 lista

- PR #2 del repo original ya fusionada (f20370a); se revisó el diff.
  Entornos protegidos por revisor y rama exclusiva. Variante bba19b6
  recuperó la caché exacta, verificó certificado y selló la clave con la
  clave pública de release-candidate (run 48568484349 PASS). Sin PAT de
  traslado ni descifrado local; se retiraron el artefacto cifrado y el
  secreto fuente temporal. Solo queda el secreto final de firma protegida.
- Candidato 293b460, run 48568655164 PASS: es.proyecta.ensayo.preview,
  versionCode 2001, arm64-v8a, firma original verificada por apksigner.
  APK y checksums descargados a target/release-candidates/android-2001;
  verificación local de SHA256, manifest, ABI y certificado PASS.
  EXE/MSI existentes con SHA256 coincidentes; no se recompilaron.
- D5–D6: entrega para aceptación física, no instalada; comprobar versionCode
  del dispositivo antes de adb install -r y seguir el plan de STAGING.
  Sin nuevas suites, release, datos reales, producción, cambios en
  proyecta-dev o servicios de pago.

## 2026-12-10 — D5–D6: Android actualizado, vinculación pendiente

- ADB autorizado: es.proyecta.ensayo.preview 2000 → 2001 con adb install -r
  PASS, sin desinstalar ni borrar datos; MainActivity abierta. No se
  comprobó aún persistencia funcional ni vinculación en el teléfono.
- Windows: copia de directorios de datos con Desktop cerrado, EXE/MSI
  existentes listos; no se instaló todavía. Auxiliar local de vínculos
  PowerShell parseado sin errores, DPAPI, portapapeles y sesión temporal.
- Preparada canción sintética Prueba física Proyecta; snapshot de iglesia
  PASS. PWA consumió invitación de prueba y revocó sesión; el ámbito banda
  no incluye el cancionero. Reintento del flujo completo bloqueado por
  429 de refuerzo; no se cambió ni eludió el límite. Falta sincronización
  entre las tres apps cuando estén vinculadas.
- Sin compilaciones, pipelines manuales, carga real, producción ni
  proyecta-dev. Plan de 87 canciones ya preparado y sujeto a aceptación.

## 2026-12-10 — D5–D6: Desktop instalado y PWA autenticada

- Desktop 0.1.0 instalado por NSIS tras respaldo previo, abre y ve 87 canciones
  locales. Control LAN arrancó; puerto en escucha y acceso local sin clave
  rechazado con HTTP 403. No se comprobó escenario desde otro equipo ni
  proyección física sin Internet.
- Staging: login/refuerzo reanudados respetando rate limit. PWA Chromium real
  vinculó, sincronizó ámbitos banda/iglesia y conservó perfil y canción tras
  recargar offline; sesión temporal revocada. Android 2001 ya instalado,
  ADB exige autorización física al reconectar. Falta vincular Desktop/Android
  y probar flujo entre los tres clientes y Safari físico.
- Plan D7 en STAGING: importar las 87 tras aceptación y confirmación de
  destino/roles. Sin datos reales, cambios en proyecta-dev, despliegue de
  producción, compilaciones ni pipelines.

## 2026-12-10 — Android físico vinculado a staging

- Android autorizado por ADB; APK preview reinstalado con adb install -r,
  versionCode 2001 confirmado. Usuario desbloqueó su almacén local.
- Vínculo temporal de un uso emitido para Banda sintética y consumido por
  Nico-Android mediante USB sin mostrar el token; sesión operadora revocada.
- Android abrió Biblioteca de la iglesia y Actualizar vista mostró Prueba
  física Proyecta r1 (misma revisión observada en PWA). PASS lectura real
  Android/PWA desde staging. No se desconectó el teléfono de la red ni se
  reinició el almacén; pendiente persistencia offline Android, vínculo
  Desktop y sincronización integral de cambios entre los tres.
- Sin cambios ejecutables, producción, proyecta-dev ni costes.

## 2026-12-10 — D7 consolidación

- Base: origin/main en 837043e y feat/ecosystem-integration en 8edf541, ambos ancestros
  de deployment. PR #1: seis commits divergentes. Ensayo monorepo conserva
  funciones de la app trasladada (incluidos hook Node y corrección //); se
  recuperó la ruta LAN del Desktop que faltaba, probada contra importador
  Android y sanitización. Merge de ascendencia conserva seis commits sin
  restaurar la estructura ni los workflows obsoletos. Ramas H2–H6, integration
  y arquitectura ya integradas; las dos v0 divergen, se conservan tal cual.
- Scripts raíz de dev/build/test, candidatos manuales por producto, series
  independientes, requisitos y preparación de release/archivo documentados.
  Bun frozen, bundle API, actionlint, fmt y prueba dirigida LAN PASS. Sin
  builds completos ni publicación. D7 pendiente de revisión/merge a main.
- D5–D6 siguen parciales (véase STAGING). NTV.json original inspeccionado
  aparte: 66 libros, 1040 capítulos, 28760 versículos, Ps.2–150 ausentes
  conforme a IDs; se conserva Ps.1 sin reinterpretarlo. No redistribuir.

## 2026-12-10 — D8 Biblia local (rama apilada sobre D7)

- OSIS JSON tipado en el dominio Rust; SQLite/FTS5 independiente en Desktop.
  Importación transaccional e idempotente por contenido, IDs/textos intactos,
  detección de duplicados e informe de cobertura. Ediciones, filtros, alias,
  rangos, comparación, selección múltiple y historial local.
- Biblia usa preview, servicio, temas, directo y LAN existentes. Dividir
  versículos largos sin eliminar caracteres; no se modifican servicios al
  borrar una traducción. Módulos Proyecta antiguos conservados.
- NTV.json original: 66 libros, 1040 capítulos, 28760 versículos, sin
  duplicados; faltan Ps.2–150 y hay 17 capítulos con huecos de versículos.
  Importación real aislada SQLite en memoria y repetición PASS; archivo no
  en Git, distribución o nube.
- Validación: 18 Core y 11 Desktop PASS, 1 prueba local NTV PASS por separado,
  repetición dirigida Biblia tras ajuste de digest PASS, fmt/Clippy PASS.
  UI Chromium con IPC simulado pasó selección/rango/comparación/proyección.
  Sin instalar candidato D8 ni verificar monitor/LAN físico; requiere
  aceptación antes de distribución. CI selectiva de la rama pendiente.
- D5–D6 parciales y producción intacta. D7 pendiente de aprobación de merge;
  D8 se revisa separado sobre feat/ecosystem-deployment, no sobre main antiguo.

## 2026-12-11 — D9 Atelier: correcciones verificadas; activación pendiente

- Base D9: main bc34b58. Destino confirmado: Turso proyecta-ecosystem,
  iglesia Atelier fa7d7a28-2a92-4973-aae2-5294996a0c8f; 91 canciones,
  un usuario administrador/propietario, cero bandas antes de la activación.
  FK sin incidencias. No se modificaron las otras bases.
- La interfaz compartida de Desktop, Android y PWA ya no ofrece acciones de
  perfil cuando no hay uno seleccionado. Vinculación por código de un uso
  (servidor y token en un solo valor, pegado en la app, no navegar a él);
  sigue disponible el formulario avanzado. Crear grupos y consultar/retirar
  integrantes reutiliza los endpoints y las autorizaciones existentes;
  incorporar integrantes por invitación. El modo local sigue separado.
- La API entrega el mismo cancionero oficial a una banda autorizada junto a
  sus repertorios; las propuestas y decisiones permanecen en ámbito iglesia.
  Los cursores antiguos de banda solicitan un snapshot nuevo. Sin duplicar
  canciones en Turso ni modificar migraciones o permisos.
- PASS: Bun frozen, comprobación TS y bundle Supabase; workerd 17 escenarios,
  incluidas visibilidad/paginación de banda, repertorio publicado y permisos;
  fmt, Clippy estricto y 30 pruebas Rust de store/sync; Desktop Playwright con
  Rust/SQLite (incluye perfil vacío y código); PWA Chromium/WebKit, WASM,
  IndexedDB, dato sincronizado offline e idempotencia de creación de grupo.
- API D9 ejecutada localmente contra Atelier real: login propietario,
  lectura exacta de 91 documentos en tres páginas y sesión revocada (401
  posterior). No acredita publicación HTTPS ni validación de dispositivos.
- Bloqueo: las dos plazas gratuitas de Supabase están ocupadas por
  antoniogaudi y proyecta-staging. No se pausó ni reutilizó staging ni se
  autorizó gasto. Android no estaba conectado a ADB. Falta liberar una plaza
  autorizada, desplegar Supabase separado y Pages, emitir el vínculo inicial
  por un canal privado, y probar 91 canciones/cola/repertorio/offline en
  Desktop, Android firmado y PWA. La creación de iglesias sigue bajo
  bootstrap administrativo; no se habilitó registro abierto ni se borraron
  rutas o bibliotecas antiguas.

## 2026-12-11 — D10: integración D9, Trunk-Based Development y consolidación multi-tenant

- Integrado `feat/ecosystem-atelier-d9` (`a5bb437`) en `main` (fast-forward) y
  eliminada la rama temporal. Adoptado Trunk-Based Development en `AGENTS.md`,
  `docs/ARCHITECTURE.md` y `docs/ECOSYSTEM_ROADMAP.md`.
- Implementación D10 en `main`:
  - API (`apps/api/src/{index,accounts,resources}.ts`): `POST /workspaces`
    (autorizado por `BOOTSTRAP_TOKEN`), vinculación multi-iglesia
    (`linkExisting` en `/invitations/accept`), `workspaceName` en
    `/profile`/auth y listado `GET /members` (iglesia y roles de banda).
  - Clientes Rust/JS (`crates/core-engine`, `turso-sync`, `songbook-store`,
    `apps/desktop`, `apps/ensayo`, `apps/shared-web`): integración del
    cancionero oficial activo en bibliotecas locales y LAN `/api/songbook`
    sin mezclar iglesias ni mutar el directo; tolerancia a UUID vacíos en
    `shared_action`; `403`/errores de push no bloquean `pull` ni detienen
    permanentemente la sincronización PWA; gestión de miembros/roles de
    banda, códigos QR y creación autorizada de iglesias en UI.
  - Pruebas añadidas: escenario multi-iglesia sintético en
    `apps/api/tests/runtime.test.mjs`, pruebas Rust de caché/fusión
    multi-iglesia y UUID vacío en `crates/songbook-store/src/collaboration.rs`,
    y comprobaciones de `workspaceName`, biblioteca oficial y `403`+`reconnect`
    en `apps/desktop/tests/collaboration.mjs` y `apps/ensayo/tests/web.mjs`.
- Validado en local tras simplificar acceso sin UUID y alinear versiones
  (`0.2.0` Desktop, `0.2.1` Ensayo):
  - `cargo fmt --all -- --check`: PASS.
  - `cargo test --workspace --locked`: PASS (60 pruebas pasadas, 0 fallidas,
    1 ignorada `bible_audit_owner_ntv`; incluye `lumenstage-core` 18,
    `proyecta-desktop` 11, `proyecta-mobile` 1, `proyecta-songbook-store` 23,
    `proyecta-turso-sync` 7).
  - `cargo clippy --workspace --all-targets -- -D warnings`: PASS.
  - `bun run --cwd apps/api check` y `bun run --cwd apps/api test`: PASS
    (19 pruebas pasadas, 0 fallidas, incluyendo login admin por nombre sin
    UUID y aislamiento multi-iglesia).
  - `bun run test:clients` (`sync-client-assets --check` + Playwright
    `collaboration.mjs`): PASS.
  - `bun apps/ensayo/tests/web.mjs` (`chromium` y `webkit`): PASS.
- Despliegue y activación D10 autorizados:
  - Backups permanentes guardados con checksum SHA-256 en
    `%LOCALAPPDATA%\Proyecta-Atelier\backups\proyecta-ecosystem-20261212.db`
    (`integrity_check: ok`, `fk: []`, 91 canciones activas, 1 propietario,
    `bootstrap_state` consumido, 0 grupos) y `proyecta-staging-20261212.db`.
  - PWA Ensayo compilada (`bun run build:web`) y publicada en Cloudflare Pages
    (`proyecta-ensayo`): `https://proyecta-ensayo.pages.dev` (`GET /` → `200`,
    `HEAD /wasm/proyecta_ensayo_web_bg.wasm` → `200 application/wasm`).
  - API Supabase Edge `proyecta` (`lntxdblvftapkmxpckly`, `proyecta-staging`)
    desplegada hacia `proyecta-ecosystem` con acceso sin UUID (`POST /admin/login`
    por `workspaceName`), `ALLOWED_ORIGIN=https://proyecta-ensayo.pages.dev` y
    `RP_ID=proyecta-ensayo.pages.dev`:
    `https://lntxdblvftapkmxpckly.supabase.co/functions/v1/proyecta/v1`.
  - Verificación en vivo sin mutar datos reales: login propietario `Atelier` por
    nombre sin UUID (`200`), `GET /v1/profile` (`Atelier`, `admin`),
    `GET /v1/sync/snapshot` y `DELETE /v1/sessions/current` (`200`).
  - Instaladores Windows Desktop `0.2.0` generados localmente
    (`bun run build:desktop`):
    `C:\Users\Nico\Documents\Codex\2026-12-04\new-chat-2\work\lumenstage\target\release\bundle\nsis\Proyecta_0.2.0_x64-setup.exe`
    y
    `C:\Users\Nico\Documents\Codex\2026-12-04\new-chat-2\work\lumenstage\target\release\bundle\msi\Proyecta_0.2.0_x64_en-US.msi`.
  - Workflow Android firmado (`candidate-android.yml`, `versionCode 2002`)
    despachado en GitHub Actions sobre `main` (`release-candidate`). La
    aceptación final queda condicionada a las pruebas físicas en los tres clientes.


## 2026-12-13 — Desktop: multipantalla, radar y navegación bíblica

- Base actualizada: `f585f0f` en `main`. Salidas nativas por pantalla, perfiles persistidos, mapa sobre coordenadas físicas, rescate y estados de salida independientes. Los estados de público y escenario se derivan del mismo cursor Rust; público no recibe notas ni avisos privados.
- Captura y radar locales con Win32/Tauri. La utilidad externa se localizó sin licencia de reutilización: no se incorporó su código. Se verificó un BMP válido y decodificado por WebView2 a tres resoluciones en una sesión de un solo monitor, sin guardar imágenes.
- Lectura bíblica espontánea y navegación offline sobre SQLite, con separación de preview, directo y fragmentos. Se conservaron las entradas bíblicas preparadas y el flujo de LAN.
- Validación: 38 pruebas Cargo de núcleo y Desktop correctas (una auditoría OSIS del propietario ignorada por diseño), cinco casos nativos WebView2 correctos, Bun `test:quick`, Clippy estricto y formato del workspace, y catálogo Gherkin correctos.
- Falta aceptación física de topologías múltiples, duplicación, DPI mixto, HDMI y suspensión; falta medir CPU, memoria y cadencia del directo en esas topologías. El procedimiento está en [Desktop: salidas, radar y Biblia](DESKTOP-DISPLAYS.md). No se generaron instaladores ni se modificó producción.


## 2026-12-13 — QA: CDP en CI alojado y concurrencia acotada

- Desktop: [primer intento alojado](https://github.com/naravena/proyecta/actions/runs/49047216181) bloqueado por la resolución del ejecutable de gsudo tras instalarlo, antes de CDP. [Siguiente ejecución alojada](https://github.com/naravena/proyecta/actions/runs/49047727144/job/150869163350): SID Medium confirmado, smoke CDP y los cinco casos Playwright correctos. No se cambió WebView2, la política del navegador ni las ACL del checkout. No hizo falta `additional_browser_args`.
- Regresión al repetir Desktop: los listeners Tauri sin filtro también recibían eventos dirigidos a otras ventanas. Las notificaciones ya no contienen estado; cada ventana obtiene su snapshot por IPC autorizado. El caso de privacidad verifica también una escucha global desde Proyección. La suite Desktop sigue serial: los controles nativos comparten foco y escritorio, aunque datos, puertos y perfiles se aíslen.
- PWA local, misma suite y fixture: mediana de 4,49 s con un worker (3 pasadas) frente a 2,77 s con dos (8 pasadas), −38 %. Una repetición inicial detectó un fallo intermitente de preflight de WebKit; se hizo cacheable el preflight del servidor sintético, sin omitir errores ni cambiar el código PWA.
- workerd local: 22,88 s serial y 12,47 s con dos casos simultáneos (19/19 en ambos). En Linux CI se detectó una suposición del fixture sobre quién ganaba una carrera de escritura; la corrección comprueba el historial y anula la repetición cuyo autor es conocido, sin alterar la autorización del producto.
- Referencia de CI `f585f0f`: 547 s de runner agregados (9,12 min, suma de duración de jobs ejecutados, no minutos facturados); Core Windows 219 s y web 78 s. En Core, caché de Rust, compilación del binario y tests Cargo fueron 41, 54 y 49 s respectivamente. En web, instalación de navegadores/dependencias 38 s y los cuatro casos PWA 9 s. No se fuerzan trabajos Cargo simultáneos sobre el mismo target ni se duplican builds para paralelizar los navegadores.
- CI del código `0b77ee0`: [Core](https://github.com/naravena/proyecta/actions/runs/49048335527), [PWA](https://github.com/naravena/proyecta/actions/runs/49048335578), [API](https://github.com/naravena/proyecta/actions/runs/49048335521) y [Ensayo](https://github.com/naravena/proyecta/actions/runs/49048335505) correctos. PWA 9→4 s; workerd Linux 19→15 s y Windows 54→38 s. Los jobs salvo Core Windows sumaron 328→301 s. Total observado: 547→aprox. 742 s (9,12→12,37 min de runner), no comparable como ahorro global: se añadieron gsudo, smoke y cinco E2E, y el cache Rust de Core no tuvo coincidencia exacta y tardó unos 106 s en guardarse. Smoke 4,15 s y suite nativa 25,09 s (medidas internas de Playwright). La siguiente medición útil es un Core con cache exacto; no se atribuye el coste frío a la concurrencia. No se generaron instaladores ni se desplegó producción.

## Biblioteca compartida: visibilidad de errores

- Los errores se anuncian como alertas visibles; los fallos de acciones explícitas reciben el foco. La prueba Chromium verifica el fallo de login simulado, el foco y la limpieza del aviso al reintentar; pasaron los dos escenarios de colaboración y TypeScript. Sin cambios en credenciales ni datos de Atelier.

## Espacio local de compilación

- Desarrollo y pruebas conservan la compilación incremental y usan información de depuración de líneas; release no cambia. El comando informativo de disco no borra artefactos ni impone una cuota. Ver [Estrategia QA](TESTING.md#espacio-de-compilación-local).
- Validación ligera: Cargo aceptó la configuración con metadata offline, Bun midió el target local y se comprobó el tratamiento de la ausencia de target y de una junction en una carpeta temporal. Sin compilación ni empaquetado. El checkout local no contiene metadatos Git y no se inicializó.

## 2026-12-14 — Desktop Windows 11: captura DXGI/GPU/WIC, correcciones funcionales, rediseño Fluent 2 y candidato validado

- **Fase 1 (Captura multipantalla real):** Sustitución en `apps/desktop/src-tauri/src/{capture,displays,display_identity,lib}.rs` y `apps/desktop/web/displays.js` de GDI secuencial + bloqueo global `AtomicBool` + BMP sin comprimir + Blob URLs por trabajadores dedicados (`MonitorWorker`), captura DXGI Desktop Duplication + escalado GPU D3D11 + codificación JPEG WIC SIMD (`PCAP` 36 B + JPEG), reserva automática `GdiSession` persistente y render en `<canvas>` mediante `createImageBitmap` con FPS automático/personalizado, calidad por monitor, modo exclusivo, ampliación y telemetría desglosada (`Cap`, `Esc`, `Enc`, `IPC`, `Dec`, `Pint`). Con dos monitores de 60 Hz a `1280 px` y objetivo `240 FPS`, el rendimiento pasó de `1,3 FPS/monitor` (BMP 4,1 MB, `384,21 ms`) a `57,42 FPS` en benchmark aislado (44×, JPEG 129,1 KB) y `60,0 FPS` (`Limitado por refresco (60 Hz)`) en monitor activo + `37 FPS` simultáneo en pantalla secundaria dentro del panel real de Pantallas.
- **Fase 2 (Funcionalidad):** Eliminación de `-webkit-line-clamp` y truncado en diapositivas de servicio; modos persistentes `Lista` (texto completo por defecto), `Cuadrícula` y `Compacto` (expandible); edición rápida contextual (`Solo en este servicio` vs `También actualizar la canción en la biblioteca local`); vista previa y directo proporcionales con selector independiente por perfil; referencia bíblica única en `crates/core-engine/src/bible.rs` (`verse_slides`) y adaptador Desktop separando cuerpo, referencia y traducción para servicios actuales, heredados y módulos anteriores.
- **Fases 3–5 (Sistema de diseño Windows 11 y espacios de trabajo):** Tokens Fluent 2 Claro/Oscuro en `apps/desktop/web/styles.css`, divisores redimensionables y barra lateral plegable, espacio integrado de siete secciones para Biblioteca compartida (`apps/desktop/web/collaboration-workspace.js`, manteniendo intacto `apps/shared-web/collaboration.js`), espacio de tres paneles en `displays.js` y vista bíblica en dos columnas sin scroll global en `1280×720`, `1366×768`, `1920×1080` y `2560×1440`.
- **Fase 6 (Validación y candidato Windows sin publicación sobre base `36bbbdd`):**
  - `python .github/scripts/check_qa.py`: PASS (`automatizada: 133, parcial: 2, manual: 5, pendiente: 2, bloqueada: 1`, incluyendo `QA-MON-004`, `QA-PRO-018`, `QA-PRO-019` y `QA-IGL-005`).
  - `cargo fmt --all -- --check` y `cargo clippy --workspace --all-targets --locked -- -D warnings`: PASS.
  - `cargo test --workspace --locked`: PASS (`lumenstage-core` 21, `proyecta-desktop` 22 + 1 ignorada `bible_audit_owner_ntv`, `proyecta-mobile` 1, `proyecta-songbook-store` 23, `proyecta-turso-sync` 7; total 74 pasadas, 0 fallidas).
  - `cargo test -p proyecta-turso-sync --features local-tests --lib --locked`: PASS (8 pasadas, 0 fallidas).
  - `node tools/sync-client-assets.mjs --check`, `bun run check:tests`, `bun run test:quick` (4 + 2 + 8 PASS), `bun run test:clients` (3/3 PASS), `PROYECTA_CDP_REQUIRE_MEDIUM=1 bun apps/desktop/tests/e2e.mjs --cdp-smoke` (1/1 PASS) y `bun run test:desktop` (11/11 PASS en 17,96 s): PASS.
  - Candidato release local generado sin publicar release (`bun run build:desktop`): `target/release/proyecta-desktop.exe`, `target/release/bundle/nsis/Proyecta_0.2.0_x64-setup.exe` (4,57 MiB) y `target/release/bundle/msi/Proyecta_0.2.0_x64_en-US.msi` (6,60 MiB).
- **Limitaciones y siguientes pasos:** Los commits quedaron listos en la rama `main` local (`6` commits sobre `36bbbdd`); no se ha ejecutado `git push` sin autorización ni se ha publicado release. Queda pendiente la aceptación física en pantallas de >60 Hz, topologías de 3+ monitores, DPI mixto, clones HDMI/DP, suspensión de Windows y salida física multimonitor descritas en [Desktop: salidas, radar y Biblia](DESKTOP-DISPLAYS.md).

## 2026-12-14 — Estabilidad Desktop E2E y ciclo de vida de ventanas WebView2 (Core tests)
- **Causas raíz corregidas:**
  - En [apps/desktop/tests/e2e.mjs](../apps/desktop/tests/e2e.mjs), al estrecharse `.service-card` en el runner CI (`1024×768`), sus botones internos (`Fondo`, `✎`) envolvían hacia el centro geométrico de la tarjeta y los clics sobre `.service-card` abrían el diálogo nativo `IFileOpenDialog` (`set_service_background`) —bloqueando la entrada de `go-live`/`toggle-projector` y la aparición de `projector`— o el modal de notas privadas en `Multimedia` (`.service-title` evita esos botones). Además, `Perfiles` lanzaba una segunda instancia contra el mismo `PROYECTA_DATA_DIR` sin detener antes la primera, `stop()` mataba solo el proceso raíz con `child.kill()` dejando procesos `msedgewebview2.exe` con bloqueos `EBUSY` sobre el directorio temporal, y `waitForView` usaba `isVisible()` sin límite por sondeo ni diagnósticos en fallos de arranque.
  - En [apps/desktop/web/app.js](../apps/desktop/web/app.js), los comandos que devuelven snapshot y el evento `engine-state` (así como el refresco inicial de paneles de pantalla) provocaban re-renderizados redundantes (`app.innerHTML = ...`) capaces de despegar controles durante el clic sobre `toggle-projector`, y el atajo global de teclado podía dispararse desde `[data-resize]` sin aislar `ArrowLeft`/`ArrowRight`.
  - En [apps/desktop/src-tauri/src/lib.rs](../apps/desktop/src-tauri/src/lib.rs) y [apps/desktop/src-tauri/src/displays.rs](../apps/desktop/src-tauri/src/displays.rs), el cierre de la ventana heredada `"projector"` en `toggle_projector` se homogeneizó a `hide()` + `destroy()`, y la guarda de reposicionamiento de salidas dedicadas se acotó a etiquetas con sufijo de pantalla (`projector-*` / `stage-*`).
- **Validación local tras los cambios:**
  - `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets --locked -- -D warnings`, `cargo test --workspace --locked` y `cargo build -p proyecta-desktop --locked`: PASS.
  - `python .github/scripts/check_qa.py`, `bun run test:quick` (4 + 2 + 8 PASS + `check:tests`), `bun run test:clients` (3/3 PASS), `PROYECTA_CDP_REQUIRE_MEDIUM=1 bun apps/desktop/tests/e2e.mjs --cdp-smoke` (1/1 PASS) y `bun run test:desktop` (11/11 PASS en 63,93 s sin errores `EBUSY`): PASS.
- **Siguiente paso:** Integrar en `main` y verificar la ejecución real de `Core tests` en GitHub Actions (`windows-latest`).

## 2026-12-17 — Migración de pruebas y scripts Python de CI/QA a Rust (`feat/migrate-python-tests-to-rust`)
- **Cambios:** Migrados `.github/scripts/{scope,retry_maven,check_qa,test_validation}.py`, `apps/ensayo/scripts/configure-android.py` y `apps/ensayo/tests/test_android_config.py` al nuevo crate del workspace [crates/ci-tools/](../crates/ci-tools/Cargo.toml) (`proyecta-ci-tools`, subcomandos `scope`, `retry-maven`, `check-qa` y `configure-android`, y 7 pruebas unitarias equivalentes conservando los IDs `QA-TEC-012`..`017` y `QA-TEC-030` en [docs/qa/TECHNICAL.md](qa/TECHNICAL.md)). Actualizados `package.json` (`test:quick`), `tools/build-android-local.mjs`, `.github/workflows/{validation-scope,ensayo-android,candidate-android}.yml`, `docs/TESTING.md`, `docs/qa/README.md` y `apps/ensayo/README.md`.
- **Alcance no migrado:** Se mantienen los dos fragmentos inline `python - <<'PY...'` de inspección/empaquetado de APK en `.github/workflows/{ensayo-android,candidate-android}.yml` y los workflows históricos archivados en `apps/ensayo/.github/workflows/`.
- **Siguiente paso:** Revisar la comparativa de tiempos frente a `main` y decidir integración en `main`.
