# Rediseño de Proyecta Ensayo

> Registro histórico del rediseño, no instrucciones activas ni alcance vigente. Consulta [STATUS.md raíz](../../../STATUS.md).

## Alcance y punto de partida

Fase 0 revisada el 2026-12-08 sobre `2e7e6b6`: **solo documentación**.
No se cambian pantallas, comportamiento, esquemas, dependencias, núcleo o firma.
No se genera APK ni se lanzan workflows. El checkout original solo mostraba
`?? crates/docs/`: referencias del usuario conservadas intactas. El plan de
rediseño local estaba vacío y no versionado; se crea este documento en el
worktree aislado. [Inventario de referencias y decisiones](design/README.md).

Leyenda: **V** cambio visual; **R** reorganización de función existente;
**N** comportamiento nuevo con alcance y pruebas propios; **F** función
pendiente fuera del alcance. El plan de fases 1–5 se definió en fase 0; el estado actualizado de fase 1
se registra abajo. Las funciones N no quedan autorizadas por aparecer en el plan.

## Comparación trazable del diseño con el código

Los nombres de funciones permiten localizar la evidencia mediante búsqueda en
los archivos enlazados. Una acción en un PNG no demuestra implementación.

| Área y evidencia actual | Diferencia observada | Clasificación y decisión |
| --- | --- | --- |
| [app.js](../web/app.js): `shell`, `render`, `songList`; [styles.css](../web/styles.css): `.song-card`, `.bottom-nav` | Tarjetas actuales, alta en cabecera; diseño con filas, FAB, chips, compás y menús | V para estilo/metadatos; R para ubicar acciones; N para filtro En repertorios, ausente de `sortedSongs` |
| [app.js](../web/app.js): `tab`, `reader`, `query`, `openSong`, `popstate` | Tres pestañas existentes; lector fuera de shell y editor/repertorio en diálogo frente a editor como pantalla y tablet con rail/doble panel | R; acordar pila Atrás y borradores antes de trasladar vistas |
| [app.js](../web/app.js): `renderReader`, `chartMarkup`, `actions`; [adaptador](../src-tauri/src/lib.rs): `mobile_rehearsal_view` | ±12, restaurar, acordes y tamaño 16–34 ya existen; diseño usa switch y controles compactos | V/R; mantener transposición Rust, nunca convertir cambio temporal en edición original |
| [app.js](../web/app.js): `songEditor`, submit `song-form` | Crear/editar ya existen; diseño añade modos y editor completo; omite acordes generales admitidos por código | R/V; preservar campos y `baseCloudVersion`; tonalidad original solo se modifica al guardar editor |
| [app.js](../web/app.js): `setlistEditor`, `drawSetlistEditor`, `save-key`, `moveSong` | Repertorios locales, entradas repetidas con UUID/tono propio, orden por botones y anterior/siguiente ya existen; diseño los integra en pantalla y tablet | R/V; N si se exige arrastre; mantener alternativa accesible |
| [app.js](../web/app.js): cambio `add-to-set`, `save-key` | Hoy se añade desde repertorio con semitonos 0; luego se guarda tono desde lector. Diseño añade desde canción/lector seleccionando destino y tono actual | R para acceso a capacidad existente; N para flujo compuesto selección/confirmación y guardado de nueva aparición con tono. No deduplicar por songId |
| [app.js](../web/app.js): `importFile`; [adaptador](../src-tauri/src/lib.rs): `import_mobile_songs` | JSON/ChordPro, límite 16 MB, resumen importadas/omitidas; diseño añade panel y promete revisar antes de sobrescribir | R/V para panel; N para previsualización/resolución de duplicados. Conservar importación aditiva actual mientras no se acuerde otro contrato |
| [app.js](../web/app.js): `exportSongs`; [adaptador](../src-tauri/src/lib.rs): `export_mobile_library` | Solo JSON de todas las canciones, con notas y sin repertorios; diseño permite ChordPro y exportar canción individual | R/V para panel JSON; N para serialización ChordPro y selección individual; no habilitar acciones sin implementar |
| [app.js](../web/app.js): `cloudPanel`, `syncCloud`, `mutate`, intervalo | Conexión/descarga, solo lectura, pendientes, última sincronización, desconexión y envío manual existen. Diseño separa guardar ajustes y sincronizar, muestra offline y promete reanudar envío | R/V para estado real; N para guardar ajustes sin red y reenvío fiable por conectividad; intervalo actual hace pull, no push |
| [cloud.rs](../crates/songbook-store/src/cloud.rs): `CloudStatus`, `ConflictSummary`, `resolve_cloud` | Elección local/remota existente; UI muestra título/borrado remoto y confirmación nativa, no versiones completas. Diseño compara tono/BPM/notas/letra y permite posponer | R para elección/posponer sin resolver; N para DTO seguro y cálculo de diferencias. No afirmar «sin diferencias» sin comparar; nunca incluir token |
| [adaptador](../src-tauri/src/lib.rs): `songbook_url`, `download_mobile_songbook` | URL Escenario pegada, IP local HTTP, sin proxies/redirecciones, timeout y tamaño limitado; importa al descargar. Diseño muestra PC encontrado y conteo antes de confirmar | R/V para panel; N para descubrimiento/preconsulta y revisión de duplicados; no es sync bidireccional |
| [TURSO](TURSO.md), [cliente](../crates/turso-sync/src/lib.rs) | Existen revisiones técnicas de canciones, no historial móvil de interpretaciones/participantes ni sync de repertorios | F: historial de ensayo, cuentas por persona, sync repertorios/escritorio, QR integrado, metrónomo, autoscroll, proyección; no incluir por inferencia |

## Responsabilidades, duplicaciones y riesgos concretos

1. **Estado/UI/red mezclados:** [app.js](../web/app.js) concentra HTML, eventos, navegación, preferencias, borradores y planificación de sync. `render` sustituye `innerHTML`; `drawSetlistEditor` reconstruye diálogo y `captureSetlist` recupera nombre/fecha. Extraer presentación por pantalla y controlador de diálogos al tocarlos, no migrar framework ni separar todo preventivamente. Comprobar foco/cursor/scroll tras render.
2. **Atrás y borradores:** `openSong` apila history, mientras `popstate` cierra modal y descarta lector sin restaurar contexto anterior. Cerrar editor no confirma cambios. Son observaciones estáticas, no fallos Android reproducidos. Definir pruebas de Atrás/cancelar/volver al repertorio antes de reorganizar navegación.
3. **Guardado frente a estado remoto:** `mutate` guarda y después espera `refreshCloudStatus`; si esta consulta falla puede aparentar fallo pese al guardado confirmado. Además programa push por `command.includes('song')`, clasificación dependiente del nombre. Separar resultado local de aviso sync al trabajar esa área, con prueba de fallo posterior al guardado.
4. **Offline no medido:** `cloudHint` usa configuración/pendientes/conflictos, no conectividad real. El intervalo de 30 s opera fuera del lector/modal y descarga; incluye Conectar además de biblioteca. Un push ocupado puede omitirse y no existe listener de reconexión que garantice reenvío. Los textos del diseño no son el comportamiento actual.
5. **Tokens parciales y objetivos táctiles:** [styles.css](../web/styles.css) tiene colores claro/oscuro, pero repite `#6154c7` en marca/acentos/primarios y define medidas/radios por selector. `.view-options button` mide 42 px y `.entry-actions button` 44 px frente al objetivo de 48 dp del diseño. Centralizar tokens semánticos/mínimos en fase 1; comprobar escala real del WebView.
6. **Adaptación limitada:** breakpoint 650 px para tarjetas/márgenes, máximo 850, sin rail/doble panel. Safe areas solo arriba/abajo en algunas barras; diálogos con `100dvh`, sin especificación para teclado, laterales o texto 200 %. Requiere comprobación real; no declarar un defecto de dispositivo solo por leer CSS.
7. **Acordes:** `chartMarkup` reconoce unidades entre corchetes, preserva espacios y usa monospace para líneas planas; `.chart` desplaza horizontalmente. No aplicar wrap genérico para eliminar desbordamiento: rompería alineación. Mantener escape de importados y prueba legacy `//` del smoke.
8. **Duplicación de contratos:** JSON `{formatVersion,songs}` y despacho CRUD aparecen en [adaptador Tauri](../src-tauri/src/lib.rs) y [browser_bridge](../crates/songbook-store/examples/browser_bridge.rs). El puente no implementa sync real/LAN/plugins. Si cambia un contrato, comprobar paridad de ambas rutas; no convertir el puente en negocio alternativo.
9. **Persistencia:** [SongbookStore](../crates/songbook-store/src/lib.rs) guarda documento completo en `rehearsal_state` y [cloud.rs](../crates/songbook-store/src/cloud.rs) metadatos cloud transaccionales aparte. No cambiar modelo/migraciones para imitar una tabla visual. Borrar canción elimina referencias locales; las apariciones necesitan conservar UUID, no solo songId.
10. **Comparación de conflictos:** `ConflictSummary` solo devuelve id/título/remoteDeleted. Las versiones completas no están disponibles en web. Ampliar API de lectura deliberadamente si se aprueba comparación; nunca reutilizar `cloud_config` como DTO de UI porque contiene credenciales.

## Fases y puertas de salida

### Fase 0 · Revisión y planificación — completada

- [x] Leer AGENTS y registrar estado previo sin alterar archivos del usuario.
- [x] Inventariar 14 referencias, pantallas/paneles/variantes y faltantes.
- [x] Trazar capacidades, diferencias V/R/N/F y riesgos concretos.
- [x] Comprobar punto de partida y documentar alcance/fallos previos.
- [x] Proponer tareas y criterios verificables de fases 1–5 sin iniciarlas.

### Fase 1 · Base visual y contratos de interacción — completada

Dependencia: fase 0 y resolver procedencia/disponibilidad de referencias y
decisiones pendientes del [inventario](design/README.md).

- [x] Definir tokens M3 de color, tipografía, espaciado, estados, foco, iconos y controles de 48 dp; claro/oscuro desde el inicio.
- [x] Definir componentes reutilizables: cabecera, navegación inferior/rail, botones, campos, banners, diálogos/paneles y feedback. Reglas de música/sync siguen en Rust.
- [x] Especificar pila de navegación, retorno de lector/editor, borradores y cancelación; separar N de simples traslados.
- [x] Posponer los N y no añadir sus acciones; registrar ambigüedad original/transportado como pendiente antes de fase 4.
- [x] Resolver el cierre del smoke en Windows sin sustituir Rust/SQLite por mocks.

Salida: catálogo mínimo de componentes y matriz claro/oscuro × teléfono/tablet,
incluyendo horizontal, teclado, áreas de sistema y texto 200 %. Validar foco,
objetivos táctiles, contraste y Atrás; smoke real verde o limitación previa
reproducida y explícita. No rediseñar todas las pantallas en esta fase.

### Fase 2 · Canciones, editor y archivos — completada

Dependencia: fase 1; decisiones sobre filtro, selección y formatos.

- [x] Adaptar lista, búsqueda, vacíos/sin resultados, alta y menú de acciones.
- [x] Reubicar importación/exportación actuales sin modificar deduplicación ni perder notas/campos.
- [x] Implementar filtro En repertorios y exportación JSON individual; posponer exportación ChordPro y previsualización, sin acciones ficticias.
- [x] Implementar el editor de campos existentes en esta fase por petición expresa, con validación y errores sin perder el borrador.

Salida: CRUD/búsqueda/escape de importados sin regresiones, JSON reimportable,
duplicados conservados y cancelación sin cambios; selección/errores de archivo
en Android real. Claro/oscuro y ambos tamaños, también con lista vacía.

### Fase 3 · Lector e integración con edición — completada

Dependencias: fases 1–2, navegación y preservación de campos.

- [x] Adaptar lector, transposición, restaurar, acordes y tamaño sin duplicar reglas Rust.
- [x] Verificar integración del editor de fase 2 con el lector; conservar contexto, notas y versión base cloud.
- [x] Cubrir ChordPro por sílaba, líneas legacy/monospace, acordes largos y letra grande sin desalinear texto.

Salida: ±12/restaurar no cambian original; edición de original solo al guardar
editor; foco/teclado/Atrás correctos y sin pérdida de campos. Matriz responsive
y temas; smoke real de transporte y edición.

### Fase 4 · Repertorios y uso durante el ensayo — completada

Dependencias: fase 3 y componentes adaptativos de fase 1.

- [x] Adaptar gestión local y completar el uso del panel tablet de fase 3 sin cambiar persistencia.
- [x] Mantener repetidas, UUID de aparición, orden y anterior/siguiente; reordenación mediante botones accesibles, sin arrastre.
- [x] Añadir desde lector eligiendo repertorio y tono actual u original por nueva aparición; disponible también desde acciones de canción.

Salida: dos apariciones conservan tonos independientes tras reinicio; guardar
tono no cambia original ni otra aparición; quitar/ordenar no elimina canción;
teléfono/tablet, temas, horizontal y texto ampliado.

### Fase 5 · Conectar, conflictos y cierre transversal — implementada; Android pendiente

Dependencias: fases 1–4; decisiones N de sincronización/LAN y DTO de comparación.

- [x] Reorganizar Turso/Wi-Fi/archivo, solo lectura, pendientes, error y desconexión con mensajes fieles al resultado local/remoto.
- [x] Preservar elección explícita local/remota y confirmación de descarte; posponer no modifica resolución. Comparación detallada pendiente de API.
- [x] Posponer ajustes offline, reenvío garantizado por reconexión y detección/preconsulta LAN; no anunciarlos como implementados.
- [x] Completar matriz Chromium y regresión local; registrar pruebas Android, accesibilidad y actualización pendientes sin afirmarlas realizadas.

Salida: pruebas Rust separadas, smoke real y pruebas Android de selector/LAN,
token caducado, falta de red, conflicto con edición/borrado, reintento y
desconexión. Token ausente de estado/exportación/logs. Repertorios locales;
sin incorporar F. APK/workflows se dejan al usuario.

## Validación reproducible y línea base

Windows/PowerShell, Node v22.13.0, Cargo 1.100.1, locks sin modificar.
Se instalaron dependencias existentes y Chromium, sin añadir paquetes.
Las suites Cargo se ejecutaron por separado, reutilizando `target` del checkout
original; el puente se compiló en el worktree. Sin conexión a Turso real ni PC.

| Comando | Resultado de fase 0 | Alcance / límite |
| --- | --- | --- |
| `node --check web/app.js` | OK | Sintaxis, no ejecución UI |
| `node --check tests/smoke.mjs` | OK | Sintaxis del harness |
| `cargo test -p proyecta-turso-sync --features local-tests --lib --locked` | OK: 2 pruebas | URLs, versiones/transacciones/reintentos/conflictos con libSQL local; no servicio remoto |
| `cargo test -p proyecta-songbook-store --locked` | OK: 8 pruebas; 0 doc-tests | Reinicio/rollback, datos dañados, reconciliación, cola offline, borrado, acuse tardío, editor antiguo y desconexión sin token |
| `npm.cmd ci` | OK: 4 paquetes, sin vulnerabilidades reportadas | Preparación con lock, no prueba de producto |
| `npx.cmd playwright install chromium` | OK | Preparación de navegador del smoke |
| `cargo build -p proyecta-songbook-store --example browser_bridge --locked` | OK | Adaptador de pruebas nativo, no APK |
| `node tests/smoke.mjs` | Aserciones llegan a PASS; proceso termina con código 1 por EBUSY al borrar SQLite temporal | Fallo previo del cierre del harness en Windows; no declarar comando verde |

Ejecutar siempre las dos suites Cargo en invocaciones distintas: unificar
features de libSQL local y rusqlite reúne motores SQLite nativos incompatibles.

El comando UI existente es `node tests/smoke.mjs`, documentado en
[README](../README.md) y [workflow Android](../.github/workflows/android.yml).
Cubre CRUD, búsqueda sin tildes, XSS, transporte, apariciones repetidas, tonos
independientes, recarga, limpieza al borrar, validación URL y anchos 360/800.
Recargar página no equivale a reiniciar SQLite: esto lo prueba el almacén.
No cubre selector Android, exportación por plugins, red Turso/LAN, conflictos
de UI, oscuro, teclado, horizontal ni retorno nativo Android.

No hay script npm `test` ni tareas VS Code versionadas.
[package.json](../package.json) solo ofrece Tauri e inicialización/compilación
Android: no ejecutarlos para este diagnóstico. Las herramientas de
[tools/turso](../tools/turso/package.json) tienen pruebas de esquema/importación,
ajenas a esta modificación documental. Las pruebas LAN de `songbook_url` están
en el adaptador Tauri y no se ejecutan mediante las dos suites anteriores.

### Fallo previo reproducido y limitaciones

El smoke imprimió `PASS: UI + real Rust/SQLite` tras completar sus aserciones,
pero terminó con `EBUSY: resource busy or locked, unlink .../library.sqlite3`
en la limpieza temporal. En [smoke.mjs](../tests/smoke.mjs), el `finally` hace
`bridge.stdin.end()` e inmediatamente elimina el directorio, sin esperar a la
salida del proceso Rust que mantiene la conexión SQLite abierta. Es una causa
compatible con el error observado en Windows, no una regresión del rediseño.
La fase 1 deberá esperar el cierre del puente antes de borrar el temporal y
comprobar código de salida 0. No se corrige en esta fase documental ni se repite
la suite sin cambios. El mensaje de error Rust para `connect_cloud` con URL
`example.com` es deliberado: el smoke verifica su rechazo, no es otro fallo.

Las capacidades descritas como existentes proceden de lectura del código y,
para los casos incluidos, de las pruebas anteriores. No se ha inspeccionado
una APK instalada ni validado LAN/Turso real, selectores nativos, actualización
de una instalación anterior o accesibilidad en dispositivo. No se presentan
esas comprobaciones como realizadas.

### Cierre documental

Se crean únicamente este plan y el inventario; AGENTS permanece intacto porque
no faltan reglas permanentes aplicables. La discrepancia de rutas y los PNG no
versionados quedan explícitos: las referencias deberán incorporarse de forma
deliberada antes de exigir reproducción visual desde un clon limpio.

La regla existente `/docs/*` de [.gitignore](../.gitignore) oculta documentación
nueva. Se añadieron explícitamente solo los dos Markdown de esta entrega al
índice de Git, sin cambiar esa regla ni incorporar los PNG del usuario.
`git diff --cached --check` y la comprobación de destinos de enlaces relativos
pasaron; no se modificaron código, locks ni AGENTS.


## Entrega de fase 1 · 2026-12-08

Al comenzar existían en el índice los dos documentos de fase 0; se conservaron.
Las referencias siguen en la carpeta no versionada del checkout original:
se releen el inventario y los PNG de navegación móvil/tablet sin moverlos.
No se cambia Rust, SQLite, contratos Tauri, núcleo, locks, AGENTS ni firma.
No se ejecutan APK ni workflows. Fases 2–5 permanecen sin iniciar.

### Base visual y módulos

| Archivo | Responsabilidad / decisión |
| --- | --- |
| [app.js](../web/app.js) | Entrada ES que inicia el controlador, sin plantillas ni estado global implícito |
| [controller.js](../web/controller.js) | Eventos/acciones, arranque, guardado y coordinación sync; mantiene guards de busy/sync y versión base del editor. No contiene HTML de pantallas |
| [state.js](../web/state.js) | Estado explícito de pestaña, lectura/request, edición, sync, preferencias, diálogo, acción/envío en curso. Preferencias conservan las claves localStorage existentes; no guarda tokens |
| [commands.js](../web/commands.js) | Único acceso a `window.__TAURI__.core.invoke`, conserva nombres, argumentos y tercer parámetro de plugins; normaliza errores sin registrar parámetros/credenciales |
| [navigation.js](../web/navigation.js) | Destinos válidos, abrir lector, Atrás/Adelante y restauración de pestaña/contexto. Invalidación de peticiones antiguas |
| [screens.js](../web/screens.js) | Plantillas extraídas de pantallas y formularios actuales: sin invoke, eventos ni escrituras DOM. No se implementan nuevos menús, filtros o paneles funcionales |
| [shell.js](../web/shell.js) | Cabecera y una sola navegación accesible, inferior móvil y rail desde 840 px; también envuelve lector. El panel simultáneo de repertorio del diseño queda en fase 4 |
| [components.js](../web/components.js), [feedback.js](../web/feedback.js) | Botones, iconos, vacíos/carga/error, mensajes, actividad, tema y ciclo de diálogo con nombre accesible, Escape y devolución de foco |
| [format.js](../web/format.js) | Escape HTML y normalización de búsqueda. Texto importado sigue escapado; slots de HTML son exclusivamente plantillas internas |
| [tokens.css](../web/tokens.css) | Colores semánticos M3 claro/oscuro, estados, fuentes, escalas tipográficas, espacios, radios, elevación, foco, mínimos 48 px y safe areas. Roboto solo si está instalada: sin descarga ni dependencia de red |
| [components.css](../web/components.css), [layout.css](../web/layout.css) | Contrato de clases de campos/botones/paneles/diálogos, navegación, superficies, feedback y estructura adaptativa. `theme-color` sigue la superficie del tema |
| [styles.css](../web/styles.css), [screens.css](../web/screens.css) | Entrada CSS y geometría específica conservada para migrar con cada pantalla. Alias semánticos evitan reescribir todo en fase 1; medidas particulares del lector/lista/formularios no se tokenizan por la fuerza |

No se crea un framework, clases, bus de eventos ni sistema de componentes
reactivo. Las plantillas se agrupan por responsabilidad y podrán dividirse por
pantalla en su fase, sin añadir capas vacías. Los campos compartidos son clases
CSS sobre elementos HTML nativos; no se introduce un generador de formularios.

### Contratos de interacción conservados y decisiones

- La navegación inferior cambia a rail con CSS, sin duplicar botones ocultos; destino seleccionado con `aria-current`. Se reserva espacio para navegación y safe areas en los cuatro bordes. No se dibujan barras Android falsas.
- Abrir canción apila una instantánea del contexto de lectura; Atrás vuelve a su pestaña y Adelante puede reabrirla. Cambiar pestaña reemplaza la entrada actual y limpia lector. Recargar vuelve al cancionero, como antes; no persiste borradores.
- Editor/repertorio siguen en diálogo. Cancelar/Escape descarta cambios sin guardar, como antes; no se añade confirmación ni autosave. Escapa primero el diálogo sin salir de la lectura; cierre programático restaura foco si su origen sigue montado. El panel de doble columna y edición como pantalla se posponen.
- Se mantienen request incremental y comparación por identidad del contexto en lector. Una respuesta tardía no puede sustituir otra pantalla. Las acciones asíncronas y envíos tienen guards explícitos además del botón desactivado; busy y syncing permanecen separados.
- El acceso nativo no decide reglas de negocio ni silencia errores. Se conserva la secuencia de guardado y consulta de estado, así como la planificación de push de altas, ediciones, bajas y descarga LAN (lista explícita en lugar de coincidencia de nombres). El riesgo previo de error al consultar estado después de guardar y las mejoras de reenvío quedan para fase 5.
- Los textos offline no prometen detección de conectividad ni reenvío garantizado. ChordPro exportado, selección individual, filtro, comparación detallada, descubrimiento LAN y guardado de ajustes sin red siguen pendientes. Ambigüedad del PNG original/transportado no bloquea esta base: no se implementa todavía ese panel.
- Se eligieron tokens a partir de las referencias M3, no se afirma extracción exacta de sus medidas. Se conserva alineación ChordPro/monospace y scroll horizontal de acordes; no se cambian reglas musicales.

### Validación de fase 1

- `node --check` sobre todos los módulos de web y el smoke: correcto.
- `cargo build -p proyecta-songbook-store --example browser_bridge --locked`: correcto; es un puente de pruebas, no una APK.
- `node tests/smoke.mjs`: **PASS y salida 0** tras los cambios finales de código. Conserva pruebas anteriores con Rust/SQLite reales y añade navegación inferior/rail, pestaña activa, Atrás/Adelante, apertura, tema persistido y cambio desde lector, rechazo de respuesta tardía y cancelación de borrador. También comprueba que dos submits simultáneos solo producen un guardado nativo y que el diálogo cabe en un viewport reducido de 390×400 (no equivale a teclado Android).
- Servidor de pruebas: lista exacta de recursos públicos JS/CSS/HTML; no habilita carpetas arbitrarias. Comprobados 404 de rutas ajenas, traversal normalizado, sufijos y consultas no permitidas.
- Corregido EBUSY de fase 0: el cierre espera el evento `close` del puente antes de borrar SQLite temporal; sin reintentos que oculten el fallo.
- Matriz de chrome comprobada en Chromium: 360×740, 740×360 horizontal y 1200×917, ambos temas y fuente raíz al 200 %, sin desbordamiento global y objetivos de navegación de al menos 48 px.
- Capturas locales de teléfono claro y lector tablet oscuro inspeccionadas. Mantienen contenido de pantallas actual; no se declara equivalencia completa con los diseños de fases posteriores.
- Las dos suites Rust ya estaban verdes en fase 0 (2 + 8 pruebas, invocaciones separadas). No se repiten al no modificar Rust/datos; sí se ejecuta el smoke requerido para cambios UI.

Pendiente de dispositivo real: aplicación de insets/colores por Android/WebView,
barra de gestos, teclado IME, escala de fuente Android y objetivos dp reales.
La simulación de viewport/texto no sustituye esa validación. Tampoco se validan
Turso real, LAN, plugins de selector/exportación o actualización de una APK.
La fase 2 debe consumir esta base y rediseñar lista/archivos sin implementar
funciones N por omisión ni perder campos o datos.


## Entrega de fase 2 · 2026-12-08

Punto de partida limpio tras `7abb1d9` y `23030f8`. Se leyeron AGENTS, este plan,
el inventario y los PNG de canciones, editor, acciones, importación/exportación
del checkout original. Las referencias del usuario no se mueven ni modifican.
Por la instrucción expresa de esta fase, se adelanta aquí el editor previsto
originalmente junto al lector; **no se rediseña el lector ni se inicia fase 3**.
No se cambia Rust, SQLite, núcleo, locks, firma, credenciales o contratos Tauri;
no se compila APK ni se lanzan workflows.

### Implementación y responsabilidades

- [catalog.js](../web/catalog.js) usa la biblioteca actual, sin otra copia: filas de título/artista/tono, BPM/compás disponibles, búsqueda, filtro Todas/En repertorios, conteo, vacíos/sin coincidencias y creación flotante. Conserva búsqueda normalizada por título, artista, autor y letra sin distinguir tildes. El filtro consulta las apariciones locales; no cambia repertorios.
- Cada fila separa apertura y menú accesible. Acciones reales: editar, exportar JSON de esa canción y eliminar con confirmación. «Añadir a repertorio» queda para fase 4; no se muestra como acción disponible. Eliminación usa ID seleccionado, no depende de abrir el lector; solo limpia la lectura si corresponde a la canción borrada.
- [song-form.js](../web/song-form.js) separa plantilla, validación y construcción explícita del draft. Conserva título obligatorio, artista, autor, tono original, BPM, compás, ChordPro, acordes generales y notas. No inventa controles de modos que descarten borradores. El ID de edición y su versión base se capturan al abrir; no se toman de campos manipulables ni de una biblioteca clonada.
- [components.js](../web/components.js) aporta un campo nativo compartido con etiqueta, atributos permitidos, valor escapado y error asociado. La ayuda del frontend no sustituye a Rust: errores definitivos se presentan junto a Guardar, manteniendo el formulario. Los campos obligatorios y límites numéricos se señalan localmente.
- [catalog.css](../web/catalog.css) aplica tokens de fase 1 a filas/chips/FAB, formulario y paneles inferiores. Móvil usa editor de altura disponible; tablet, diálogo centrado. Rejillas autoajustables a tamaño de fuente, scroll de formulario y safe areas; los botones de acción siguen siendo alcanzables en viewport reducido. Un aviso no tapa el botón flotante.
- [song-files.js](../web/song-files.js) coordina paneles y llamadas al transporte centralizado. Importación mediante input de archivo de WebView, exportación mediante `plugin:dialog|save` y `plugin:fs|write_text_file`, tal como los contratos actuales. Errores/cancelación permanecen en el panel para reintentar; el selector no se anuncia como guardado completado.
- [controller.js](../web/controller.js) conserva coordinación y guards. Guardar muestra estado ocupado y evita doble envío. Cierre/Escape se bloquean durante escrituras/selección nativa pendiente para no perder la vista de resultado; tras fallo se puede cancelar o corregir y reintentar.

### Datos, sincronización y diferencias funcionales

- Importar conserva límite de 16 MB y el contrato `import_mobile_songs`:
  JSON de Proyecta/Songbook y ChordPro, alta aditiva y duplicados omitidos.
  No se copia el texto del diseño que promete revisar/sobrescribir títulos.
  El resumen muestra importadas y omitidas; un error no sustituye la biblioteca.
- Exportación completa e individual **solo JSON**. Rust genera el documento
  actual; para la individual se selecciona por UUID sobre ese documento, sin
  modificar ni reconstruir campos de la canción. Nunca incluye repertorios ni
  configuración/token. ChordPro exportado requeriría serializador y decisión
  de formato: no hay botón sin implementar.
- El editor sigue usando `save_mobile_song` y `baseCloudVersion`, con las
  reglas Rust existentes de conservación de ID y metadatos de origen. Se
  mantiene la detección de edición antigua/conflicto; no se añade overwrite
  incondicional ni se recalcula la base justo antes de guardar.
- Mensajes distinguen guardado del dispositivo, envío pendiente y conflicto
  que requiere revisión. La sincronización existente sigue separada; no se
  afirma que un cambio ya fue enviado solo porque se guardó localmente.
- Corregida una regresión potencial señalada en fase 0: si guardar concluye
  pero falla consultar después el estado cloud, se conserva el éxito local y
  se muestra la advertencia. No queda un alta aparentemente fallida que invite
  a duplicarla al reintentar. Esto no cambia las reglas/cola de sincronización.

### Comprobaciones realizadas

- `cargo build -p proyecta-songbook-store --example browser_bridge --locked`:
  correcto; solo compila puente de pruebas.
- `node --check` de todos los módulos web y del smoke: correcto.
- `node tests/smoke.mjs`: PASS y código 0 con Rust/SQLite reales. Los errores
  de URL, canción sin letra y JSON inválido son rechazos deliberados esperados.
- CRUD y búsqueda anteriores siguen pasando. Nuevos casos: acciones desde
  lista, filtro de repertorios, título/artista/letra sin tildes y sin resultados;
  título requerido y error Rust que conserva el borrador; campos completos,
  UUID y metadatos de origen tras editar; doble submit; base capturada aunque
  el estado de presentación cambie mientras está abierto; fallo de consulta
  cloud posterior a guardado sin duplicar; ninguna canción/repertorio ajeno
  cambia. La actualización de versión de presentación se simula; no se prueba
  una red Turso real en el navegador.
- Importación por input real del navegador de JSON y ChordPro; JSON inválido
  sin cambio de datos y reintento; reimportación de exportado omite duplicados
  sin sobrescribir; metadatos de origen conservados. Exportación completa e
  individual coincide con Rust y carece de repertorios; cancelación no escribe,
  fallo de escritura se muestra y permite reintento. Los plugins de selector
  y escritura nativos se simulan en el smoke, escribiendo solo al temporal de
  pruebas; **no son validación del selector Android**.
- Matriz de listado/editor en 390×844, 1200×917 y horizontal 740×360, claro y
  oscuro y texto al 200 %. Se detectó y corrigió un desbordamiento de etiqueta
  en la rejilla de tres campos al ampliar texto. Capturas locales de listado,
  editor y paneles inspeccionadas; pruebas de desbordamiento y cancelación de
  borrador sin cambios en SQLite.
- Servidor de pruebas actualizado solo con nombres exactos de los nuevos
  módulos/CSS. Sigue rechazando rutas ajenas; sin servir carpetas arbitrarias.
- Suites Rust del dominio/almacén sin repetir: no se modificó código Rust y
  estaban verdes en fase 0; el smoke usa el dominio y SQLite reales.

### Pendiente de Android real y límites

- Abrir/cancelar el selector de importación de WebView, archivos de proveedores
  locales/nube y lectura de sus URI; permisos y selección de extensiones.
- Elegir destino JSON en SAF con el plugin de guardar, comprobar escritura y
  cancelación, falta de permisos/espacio y posterior reimportación en Android.
- Teclado IME, insets reales, orientación, fuente Android, scroll/foco y acceso
  a Guardar/Cancelar en teléfono/tablet. Cambiar viewport en Chromium no prueba
  teclado ni barras de sistema del dispositivo.
- Red Turso, token caducado y conflictos concurrentes reales siguen fuera de
  esta prueba de navegador; la cola y resolución Rust no se han modificado.
- ChordPro de salida, previsualización de duplicados y añadir desde acciones a
  repertorio quedan pendientes explícitos; el lector, tablet de doble panel y
  conexión mantienen su alcance de fases 3–5.


## Entrega de fase 3 · 2026-12-08

Se conserva íntegramente el trabajo sin commit de fase 2 observado al comenzar.
Se releen AGENTS, este plan y los lectores móvil/tablet del checkout original.
Solo se adapta el lector y su integración con edición/navegación. No se toca
Rust, dependencia del núcleo, locks, persistencia, importación o contratos
Tauri; tampoco APK ni workflows. La gestión de repertorios continúa en fase 4.

### Presentación y responsabilidades

- [reader.js](../web/reader.js): título, artista/autor, BPM/compás disponibles,
  secciones, letra, acordes generales y notas; controles separados de contenido.
  Muestra tono original y tono de lectura junto al desplazamiento en semitonos.
  Si falta el tono, «Sin tonalidad» y explicación explícita, sin inferir del
  primer acorde; los acordes aún pueden transportarse mediante Rust.
- [charts.js](../web/charts.js): renderizado escapado de unidades ChordPro y
  líneas planas separado de controles/navegación. Las líneas importadas `//`
  conservan sus espacios y monospace, incluidos sus marcadores, para no mover
  columnas respecto a la letra. Las unidades ChordPro no se parten: ante una
  línea larga, scroll horizontal dentro de la sección, accesible con teclado.
- [reader.css](../web/reader.css): tokens compartidos, claro/oscuro, rejillas
  flexibles y controles de al menos 48 px. Herramientas y anterior/siguiente
  permanecen en el flujo, no como paneles superpuestos que tapen la letra,
  especialmente en horizontal o al 200 %. Tamaño del lector ahora expresado
  en rem a partir de la preferencia existente 16–34, respetando además el
  tamaño raíz del sistema; A−/A+ tienen límites visibles.
- Tablet desde 1000 px muestra repertorio y lector en paralelo. El panel
  permite **solo navegar** a una aparición real por UUID, incluidas repetidas;
  indica tonalidad original y desplazamiento guardado, no calcula otro tono
  en JS. Gestionar, ordenar, crear apariciones y añadir desde lector siguen
  en fase 4; no hay controles ficticios para ello.
- El botón existente de guardar tono en repertorio conserva su operación
  real. Se distingue «guardado en esta aparición» del desplazamiento de
  lectura; cambiarlo sin guardar no cambia la aparición ni otra repetida.
  Tras guardar se actualiza el indicador, sin editar el tono original.

### Asincronía y retorno de edición

[controller.js](../web/controller.js) solicita siempre `mobile_rehearsal_view`
con ID y semitonos desde la biblioteca original del almacén. Cada cambio usa
un contexto nuevo y un número de petición; descarta resultados y errores de
peticiones antiguas. No se acumulan transportes ni se añade teoría musical en
JavaScript. Abrir edición invalida lecturas pendientes. Cerrar/cancelar o guardar
vuelve a solicitar la vista del contexto vigente; conserva canción, aparición,
semitonos, ajustes de visualización y posición de scroll disponible, incluyendo
el desplazamiento horizontal de cada sección. La edición mantiene su ID/base
cloud y formulario de fase 2. Borrar la canción sigue saliendo del lector.

### Validación

- `node --check` de módulos web y smoke, sin errores de sintaxis.
- `cargo build -p proyecta-songbook-store --example browser_bridge --locked`
  correcto. Esperó un bloqueo temporal de caché Cargo y terminó correctamente;
  no se alteraron otros procesos ni se construyó una APK.
- `node tests/smoke.mjs`: PASS y salida 0 con núcleo Rust y SQLite reales.
  Se mantiene la cobertura previa de fases 1–2 y se añade:
  - dos subidas con respuestas retrasadas fuera de orden; prevalece la última;
  - subir/bajar/restaurar desde original y desplazamiento visible;
  - acordes ChordPro extendidos, bajo y solfeo y texto HTML importado escapado;
  - líneas `//` existentes, espacios `pre` y tipografía monospace;
  - ocultar acordes deja la letra Rust intacta; A+/A− cambian tamaño y restauran;
  - ausencia de tonalidad no se convierte en el primer acorde al transportar;
  - abrir/cancelar edición conserva lectura y datos; guardar notas conserva
    la transposición temporal, letra original y tonalidad persistida;
  - navegación tablet entre dos apariciones de la misma canción con tonos
    guardados diferentes, y transposición temporal sin escrituras;
  - móvil 360×740, horizontal 740×360 y tablet 1200×917, ambos temas, texto raíz
    al 200 %, sin desbordamiento de página y controles alcanzables.
- Capturas locales de lector móvil claro y tablet oscuro inspeccionadas; los
  recursos nuevos se añaden a la lista exacta del servidor de pruebas, sin
  ampliar el acceso a otras carpetas.
- No se modifican reglas musicales ni Rust, por lo que no se repiten suites
  completas: las comprobaciones anteriores ejercitan el núcleo real fijado.

Pendiente de Android real: insets y barras de sistema/gestos, escala de fuente
Android, navegación táctil y lector de pantalla en WebView, teclado del editor
y retorno tras rotación/recreación de actividad. Chromium con tamaños/tema
simulados no verifica esas condiciones. Sigue pendiente la gestión integral
de repertorios de fase 4 y los flujos de conexión de fase 5.


## Entrega de fase 4 · 2026-12-08

Se conservan los cambios existentes sin commit de fases 2–3. Se releen AGENTS,
este plan y los diseños de repertorios y paneles para añadir canciones, incluidos
los dos PNG de añadir cuyo nombre no correspondía a su estado visual. La
instrucción actual resuelve la interacción: marcado guarda transporte actual;
desmarcado añade con 0 st desde original. No se inventa una tonalidad.

### Preparar y utilizar un repertorio

- [setlists.js](../web/setlists.js) separa listado, formulario y panel de añadir.
  El listado presenta nombre/fecha/conteo, creación y vacío, con aviso de que
  repertorios y tonos son locales y aún no se sincronizan. Edición se mantiene
  en diálogo adaptativo, no mediante autoguardado: es una adaptación deliberada
  del diseño de selección en pantalla para conservar Guardar/Cancelar claros.
- Nombre y fecha se editan en un borrador separado (`editingSetlist`); añadir,
  quitar y ordenar allí no alteran SQLite hasta Guardar. Abrir una aparición
  guarda primero, como indica la ayuda. Formulario vacío permite crear un
  repertorio sin canciones y explica cómo añadirlas; sin cancionero se invita
  a crear/importar canciones. Fallos de guardado mantienen los datos.
- Subir, bajar, quitar, abrir y seleccionar usan UUID de aparición. La posición
  solo sirve para calcular destino o mostrar numeración, no es identidad. Se
  añade un UUID nuevo incluso si la canción ya está presente. No se incorpora
  arrastre: botones de al menos 48 px, nombres accesibles y límites mantienen
  una alternativa operable con teclado y táctil.
- Se distinguen quitar una aparición (no toca la canción), eliminar repertorio
  (no toca canciones ni otros repertorios) y eliminar canción (Rust limpia sus
  referencias en todos los repertorios). Eliminar repertorio requiere confirmar;
  Cancelar la confirmación devuelve al borrador, sin perder nombre/fecha/orden.
- [reader.js](../web/reader.js) conserva su implementación única, anterior/
  siguiente, posición y navegación tablet de fase 3. Añadir a repertorio abre
  un panel con destino y elección explícita original/transportado. El tono
  mostrado procede de una vista Rust solicitada para el contexto capturado,
  incluso si acaba de cambiar la transposición.
- El mismo panel se reutiliza desde el menú de acciones del cancionero, donde
  parte del original (0 st). Sin repertorios explica el estado y permite abrir
  creación; tras guardar se vuelve a abrir Añadir para escoger el nuevo destino.
- Al confirmar, [controller.js](../web/controller.js) busca el destino en la
  biblioteca vigente, clona solo ese repertorio y añade la aparición nueva,
  preservando entradas existentes y sus tonos. Reutiliza `save_mobile_setlist`;
  no cambia contratos Tauri ni introduce otra persistencia. La biblioteca Rust
  valida nombre, referencias existentes, límites de transporte y UUID únicos.
- Guards de acción/envío impiden altas dobles; un error permanece junto a la
  acción con destino/elección conservados para reintentar. No se comunica envío
  cloud de repertorios: todos los mensajes son explícitamente locales.
- [setlists.css](../web/setlists.css) reutiliza tokens y temas para lista,
  formulario y panel. Se usa una etiqueta `for` explícita para los selectores,
  en vez de incluir texto de opciones en el nombre accesible. Se corrigió el
  desbordamiento de la cabecera con texto ampliado y ventana estrecha.

### Comprobaciones de fase 4

- `node --check` de todos los módulos web y smoke, correcto.
- `node tests/smoke.mjs`: PASS y código 0, conserva casos de fases anteriores
  con Rust/SQLite reales y añade:
  - cancelación de borrador sin escrituras, nombre y fecha persistidos;
  - añadir dos apariciones de la misma canción con IDs diferentes;
  - guardar +1 st solo en una, y añadir desde lector a +2 st eligiendo original
    (0) o transportado (+2), sin cambiar la canción ni otras apariciones;
  - envío doble simultáneo produce una única aparición adicional;
  - fallo de transporte simulado conserva destino/opción y permite reintento;
  - menú del cancionero usa el panel común y guarda en el destino elegido sin
    tocar otros repertorios; mensaje sin destinos cuando aún no existen;
  - anterior desactivado en la primera, siguiente en la última, posición y
    navegación real por apariciones, incluidas repetidas;
  - reordenar dos veces por UUID y quitar solo una aparición; nada cambia en
    SQLite hasta guardar, y se conservan IDs/tonos de las restantes;
  - **reinicio real del proceso Rust**: se espera su cierre, se vuelve a abrir
    la misma SQLite y se compara la biblioteca completa; el harness detiene
    antes la página/IPC para no enviar peticiones a un stdin cerrado; después
    se vuelve a abrir la interfaz y se verifican fecha y orden/IDs. No es solo recarga de página;
  - borrar canción elimina únicamente esa canción y todas sus referencias,
    manteniendo las otras apariciones; borrar repertorio conserva canciones
    y otros repertorios; cancelar la confirmación conserva el borrador.
- Lista/formulario: móvil 360×740, horizontal 740×360, tablet 1200×917, ambos
  temas y texto al 200 %, sin desbordamiento del formulario y con Guardar
  alcanzable. Capturas locales de listado, formulario y panel inspeccionadas.
- Servidor de pruebas solo incorpora los nombres exactos de los nuevos
  recursos públicos. No cambia su restricción de rutas.
- No se cambia Rust, SQLite/esquema, núcleo, locks, firma ni credenciales.
  La integridad musical y de repertorios sigue en Rust. No se repiten suites
  completas sin cambios Rust: el smoke ejerce el nuevo flujo y la persistencia
  real, incluido cierre/reapertura del proceso.

Pendiente de Android real: reinicio de la actividad/dispositivo Android y
actualización de APK conservando datos, insets, teclado, escala del sistema y
lector de pantalla en WebView. El reinicio automatizado prueba el proceso Rust
con SQLite, no equivale a instalar/reiniciar Android. No se compila APK ni se
lanzan workflows. Fase 5 (conexión/conflictos) no se inicia.


## Entrega de fase 5 y cierre del rediseño · 2026-12-08

Se conservan los cambios existentes de fases 2–4. Se releen AGENTS, este plan y
los PNG de Conectar, descarga Wi-Fi y conflicto. No se toca el núcleo, la APK,
los workflows, los contratos Tauri de producción, SQLite/esquema ni las reglas
Rust de cola/versiones/conflictos. La única modificación Rust de esta fase es
el adaptador **exclusivo de pruebas** de navegador.

### Conexiones y estados reales

- [connection-view.js](../web/connection-view.js) presenta copia local,
  configuración guardada (no conectividad), modo envío/consulta, última
  actualización histórica, operación en curso, cola pendiente, error y
  conflictos como estados distintos. Nunca deduce conexión actual de una URL
  guardada ni promete reenvío al volver Internet.
- [connections.js](../web/connections.js) coordina conexión/descarga inicial,
  envío, pull sin envío, desconexión y elección de conflicto con los comandos
  existentes. Una única operación de conexión a la vez en UI, además del guard
  nativo ya existente. Solo consulta desactiva enviar, manteniendo actualizar.
  Desconectar mantiene canciones/repertorios y elimina configuración del token.
- El token solo entra por campo password y argumento transitorio al comando:
  no se interpola como atributo HTML, no se guarda en estado de presentación,
  se vacía el campo al enviar y no se devuelve del estado. No se incluyen
  tokens no vacíos en las nuevas fixtures. Se retira el literal ficticio del
  smoke anterior. Errores de conexiones se traducen a mensajes controlados,
  nunca se imprime un error SDK que pudiera contener URL, SQL o credenciales.
- Actualizar los indicadores no reconstruye los campos que está editando el
  usuario. Tras error conserva URL/opción de envío; el token se vuelve a pegar
  deliberadamente si hace falta, no se conserva en otra copia del formulario.
- Una revisión de biblioteca local impide que un reporte de red atrasado
  sustituya un guardado posterior: ante cambios durante la petición, relee
  biblioteca/estado canónicos desde Rust en vez de aplicar la instantánea vieja.
  Los números de operación protegen también los resultados. No hay otra cola
  JS ni una resolución de conflictos musical alternativa.
- Los errores de fondo quedan visibles en Conectar y resumidos junto a la
  copia local, sin inundar de avisos; no se ocultan como si hubiera éxito.
  Guardar localmente y fallar después al consultar estado no convierte el
  guardado en un fracaso que invite a repetir el alta.

### Conflictos y Wi-Fi

- Revisar conflicto abre un panel con el título y el estado de borrado remoto
  reales. «Decidir después» no resuelve nada. Elegir local prepara la operación
  para un futuro envío; elegir compartida exige confirmar que se descartan los
  cambios locales, o que se borrará la canción local y sus apariciones si el
  grupo la eliminó. Se aplica `resolve_cloud_conflict` de Rust y se muestra el
  resultado real. Un fallo mantiene la elección y permite reintentar.
- No se inventan diferencias de letra/notas/BPM: `ConflictSummary` solo trae
  ID/título/borrado. La comparación detallada de Figma requiere un nuevo DTO
  seguro y queda pendiente; no se exponen `CloudConfig` ni credenciales.
- Wi-Fi usa el enlace Escenario y el cliente Rust sin cambios: HTTP a IP local/
  privada, rol stage y clave válida, sin proxies/redirecciones, timeout y
  16 MB. Se explican enlace caducado y PC incompatible. No se hace descubrimiento
  ni se muestra un conteo previo inventado. El resultado sí usa importadas/
  omitidas devuelto por Rust, sin sobrescribir duplicados ni enviar al PC.
- El enlace no se copia al HTML/estado para restaurarlo ni se imprime en error;
  se limpia tras éxito. La importación LAN puede alimentar la cola Turso ya
  existente si el usuario habilitó envío: esa sincronización es independiente
  y no convierte Wi-Fi en envío bidireccional al PC.

### Validación final

- `cargo test -p proyecta-turso-sync --features local-tests --lib --locked`:
  **2 pruebas correctas**.
- En una invocación separada, `cargo test -p proyecta-songbook-store --locked`:
  **8 pruebas correctas**, 0 doc-tests. Nunca se unifican los motores nativos.
- `cargo build -p proyecta-songbook-store --example browser_bridge --locked`
  y sintaxis JS de todos los módulos/smoke: correctos.
- `node tests/smoke.mjs`: PASS y código 0, con regresión de fases 1–4 y nuevos
  casos de configuración guardada sin asumir conectividad, solo consulta,
  pull sin envío, exclusión de operaciones simultáneas, error/reintento sin
  pérdida, desconexión conservando datos y reporte atrasado tras edición.
- [browser_bridge.rs](../crates/songbook-store/examples/browser_bridge.rs)
  añade instantáneas de prueba y usa `accept_cloud`, `merge_cloud`,
  `pending_songs`, `acknowledge_cloud`, `resolve_cloud` y `disconnect_cloud`
  reales sobre SQLite temporal. No llama Turso ni contiene un token no vacío.
  El comando de fixture no está registrado en Tauri/APK.
- Conflictos de pruebas: copia local conservada y operación preparada, posponer
  y cancelar sin mutar, y versión compartida eliminada que limpia referencias.
  Errores de red y tiempos de respuesta se simulan; no hay escrituras en datos
  del grupo. La conexión válida del puente omite autenticación/TLS remota:
  demuestra estado/recorridos, **no validez de un token ni conectividad Turso**.
- Wi-Fi de prueba simula el transporte y pasa el archivo al importador Rust;
  comprueba fallo de enlace caducado, conservación de datos y reintento aditivo.
  No afirma haber probado HTTP/LAN real desde Chromium. Las restricciones del
  cliente Tauri no se han relajado ni reimplementado en JS.
- Recorridos completos ejercitados: buscar→leer→transportar; editar→guardar→
  pendiente→sincronizar; preparar repertorio→ensayar; error→datos conservados→
  reintentar. Continúan pasando persistencia tras reinicio real del proceso,
  UUID/tonos independientes y selectores simulados de archivo de fases previas.
- Conectar y diálogos: 360×740, 740×360 horizontal, 1200×917, claro/oscuro y
  texto al 200 %, sin desbordamiento de página. Capturas locales de pantalla
  y conflicto inspeccionadas; se reutilizan componentes/tokens existentes.
- Recursos nuevos limitados a la allowlist exacta del servidor de pruebas.
  Comprobación de enlaces documentales y `git diff --check` correctas.

### Estado de fases y diferencias justificadas frente a Figma

| Fase | Estado de implementación | Desviación o validación restante |
| --- | --- | --- |
| 0 | Terminada | Referencias locales inventariadas; siguen fuera de la ruta canónica/versionado |
| 1 | Terminada | Tokens M3 aproximados a las exportaciones, sin dependencias ni extracción exacta de Figma; pruebas de sistema Android pendientes |
| 2 | Terminada | Editor con todos los campos, incluidos acordes generales; exportación JSON completa/individual, no ChordPro; importación omite duplicados, sin revisión/sobrescritura inventada |
| 3 | Terminada | Transporte Rust; sidebar muestra original+desplazamiento, sin transpositor JS. Líneas largas usan scroll horizontal para mantener alineación |
| 4 | Terminada | Edición de repertorio en diálogo con Guardar/Cancelar, no autoguardado inline. Botones accesibles de ordenación, sin arrastre |
| 5 | Terminada en código y pruebas locales | Guardar+descargar, no guardar ajustes offline; sin detector PC/conteo previo ni promesa de reenvío automático; comparación detallada de conflicto pendiente de API |

Se preservan operaciones reales y reglas actuales frente a textos/acciones de
Figma que todavía exigirían funciones nuevas. No se abre otro rediseño para
completarlas ni se presentan como disponibles.

### Lista de comprobaciones Android pendientes

- [ ] Instalar **como actualización** sobre la misma app/firma y verificar que
  canciones, repertorios, UUID/tonos y configuración sobreviven. No desinstalar
  una copia con datos importantes: los repertorios aún no se exportan.
- [ ] Reiniciar actividad/dispositivo, rotar y comprobar teclado, gestos, áreas
  del sistema, fuente ampliada, foco, TalkBack y tablet real en ambos temas.
- [ ] Selector WebView de importación y SAF de exportación, cancelación,
  proveedores de archivos, permisos/espacio y reimportación del JSON.
- [ ] En una base **de pruebas**, conexión TLS, token de lectura, escritura,
  caducado/revocado, sin red y reintento; comparar cola antes/después.
- [ ] Con dos clientes de prueba, conflictos de edición/borrado y ambas
  elecciones explícitas, sin alterar canciones reales del grupo.
- [ ] En la Wi-Fi real, PC encendido/apagado, mismo punto de acceso, enlace
  Escenario actual/caducado/control incorrecto y disponibilidad offline.
- [ ] Confirmar que token/enlace no aparecen en registros, estado/exportaciones
  ni copias automáticas; el aislamiento privado existente no se declara cifrado
  adicional con Keystore.

### Generar y probar la APK (acción del usuario)

1. Guardar/publicar estos cambios en una rama de GitHub. El workflow solo puede
   compilar código publicado; no incluye modificaciones locales sin commit.
2. Abrir **Actions → Proyecta Ensayo · APK Android**, elegir esa rama y **Run
   workflow**. Mantener la firma de pruebas existente y una copia duradera de
   su clave; la caché temporal no sustituye esa copia.
3. Descargar `Proyecta-Ensayo-Android-arm64-preview`, extraer la APK e instalar
   sobre la versión anterior compatible, sin borrar datos.
4. Recorrer la lista Android anterior con datos/base de prueba antes de usar
   la APK en el ensayo del grupo. No se ha compilado APK ni lanzado workflows
   desde esta sesión.


## Integración con main

Se conserva la [revisión inicial de main](design/DIAGNOSTICO_MAIN.md) del commit
`2cf5bb4`, incluida su línea base adicional de herramientas Turso: fallos
reportados de parser CRLF y limpieza EBUSY. No se repiten ni se declaran resueltos
por esta integración documental. El plan de fases implementadas de este archivo
es el vigente; la numeración del diagnóstico archivado es histórica. Se conserva
también la regla de exclusión de documentos y referencias incorporada en main.
