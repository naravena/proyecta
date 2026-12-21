# Estrategia QA

Se conservan Cargo, Bun Test, Playwright, Page Objects, fixtures, bridges y JUnit. Según CTAL-TAE, se prueba cada riesgo en el nivel mínimo que lo detecta y se valida también la propia automatización. Las relaciones metamórficas (CT-AI) comparan ejecuciones relacionadas con un oráculo explícito; la paridad entre adaptadores no sustituye los valores esperados de dominio. No hay un LLM en el veredicto.

El [catálogo Gherkin](qa/features/), su [matriz de trazabilidad](qa/TRACEABILITY.md) y el [inventario técnico](qa/TECHNICAL.md) documentan el alcance real. `cargo run -p proyecta-ci-tools --locked -- check-qa` verifica IDs, referencias, inventario y los enlaces con [las especificaciones](specs/README.md); no ejecuta Gherkin.

## Ejecución local

Desde la raíz, usa Bun 1.4.5, Rust 1.100.1 y `bun install --frozen-lockfile`. No se necesitan credenciales ni red hacia servicios reales. `bun run test:quick` ejecuta los controles de selección y configuración Rust, las pruebas del runner y TypeScript. `bun run test` mantiene su alcance anterior. `bun run test:regression` reúne las suites locales sin empaquetar; para ejecutarla completa, prepara primero los binarios y navegadores de la tabla.

| Nivel y entorno | Ejecución selectiva | Prerrequisito específico |
| --- | --- | --- |
| Componente e integración Rust; proyección, persistencia y transporte local | `cargo test --workspace --locked` o paquete afectado; después `cargo test -p proyecta-turso-sync --features local-tests --lib --locked` | Ejecutar ambas invocaciones por separado: libSQL local y rusqlite no se enlazan juntos. Para cambios Rust, ejecutar también `cargo fmt --all -- --check` y `cargo clippy --workspace --all-targets --locked -- -D warnings`. El workspace completo usa Windows. |
| Integración SQLite y contratos OpenAPI | `bun run test:tools` | Bases temporales locales. La prueba histórica de importación usa el fixture versionado, no una copia de Atelier. |
| Integración de sistemas API + almacenamiento local | `bun run --cwd apps/api check` y `bun run --cwd apps/api test` | workerd/Miniflare y almacenamiento temporal; autenticación y datos de prueba. No prueba Supabase Edge ni Turso remotos. |
| Integración UI Ensayo / UI compartida | `bun run test:ensayo` y `bun run test:clients` | `cargo build -p proyecta-songbook-store --examples --locked` y `bunx playwright install chromium` (`--with-deps` en Linux CI). Ensayo usa IPC Tauri simulado y bridge Rust/SQLite real; colaboración distingue un caso solo simulado y otro con bridge real. No es Android ni WebView2. |
| Contrato y paridad musical WASM/Rust | `bun run test:wasm` | `rustup target add wasm32-unknown-unknown`, CLI wasm-bindgen 0.2.130 en PATH (o `WASM_BINDGEN`), `bun run build:web` y `cargo build -p proyecta-ensayo-web --example music_bridge --locked`. |
| Sistema PWA e integración con API simulada | `bun run test:pwa` | Generar los assets con `bun run build:web`; `bunx playwright install chromium webkit` (`--with-deps` en Linux CI). WASM, IndexedDB y Service Worker reales; HTTP sintético interceptado. WebKit automatizado no equivale a Safari en iPhone. |
| Integración PWA y API local real | `bun run test:pwa-api` | `bun run build:web` y Chromium instalado. Navegador, WASM, IndexedDB, workerd y libSQL en memoria; HTTP/CORS se conecta mediante un puente de pruebas local. No prueba TLS, Supabase ni Turso remotos. |
| Sistema Desktop, Tauri y WebView2 real | `bun run test:desktop` | Windows interactivo con WebView2; `cargo build -p proyecta-desktop --locked` (debug, sin instalador). Usa CDP y rutas temporales de datos y perfil. Si se indica `PROYECTA_DESKTOP_BIN`, debe ser el binario debug actual; no se ejecutan binarios sin soporte de aislamiento. CI ejecuta primero el smoke CDP; la aceptación interactiva sigue siendo obligatoria antes de distribuir. |
| Aceptación e integración de sistemas físicos | [STAGING](STAGING.md) y [MINIMUM-TESTS](MINIMUM-TESTS.md) | Medir en dispositivos y entorno de aceptación autorizados, no en producción. |

### Espacio de compilación local

Desde la raíz, ejecuta `bun run disk:target` para ver el tamaño lógico de los archivos de `target` y de sus subcarpetas directas. No sigue enlaces simbólicos ni junctions. Si supera 20 GiB, avisa: no impone una cuota ni limpia nada. El tamaño lógico puede diferir del espacio físico ocupado en disco.

Los perfiles de desarrollo y pruebas usan `debug = "line-tables-only"`: conservan nombres de archivo y líneas para los backtraces, pero no la información completa de variables y tipos del depurador. La compilación incremental sigue habilitada y el perfil release no cambia. Los artefactos antiguos **no se eliminan** al cambiar de perfil. Para liberar espacio deliberadamente, ejecuta `cargo clean` desde la raíz cuando no haya compilaciones en curso: elimina los artefactos de Cargo y la siguiente compilación tendrá que regenerarlos.

## CI y resultados

Los workflows de validación se inician en push a main y PR, también para documentación. Usan el diff Git completo (push: antes vs HEAD; PR: merge base vs head), sin el límite de rutas de los filtros de GitHub. Las suites no aplicables quedan omitidas. Contratos y configuración compartida activan regresión; el núcleo activa sus consumidores y la API activa pruebas de clientes además de sus propios controles. Las rutas desconocidas o un diff incompleto activan todas las pruebas, no el empaquetado. `[full-ci]` en el mensaje del commit de un push o la ejecución manual fuerzan regresión en los workflows iniciados.

El APK sin firma de validación se compila solo si cambia su configuración/generación o si se solicita explícitamente en Ensayo. NSIS/MSI y APK firmado son candidatos manuales separados; se conservan los checksums, la verificación de firma y los controles previos existentes. La PWA solo se empaqueta como candidato bajo opción explícita; además, tras un push a main que seleccione web y supere su validación, se publica automáticamente en Cloudflare Pages si el entorno de despliegue está configurado. Véase [Ensayo web](ENSAYO_WEB.md). Antes de integrar o promover, exigir los checks aplicables correctos; una omisión por alcance no significa que se ejecutó esa suite.

`PROYECTA_TEST_ARTIFACTS_DIR` activa JUnit y trazas/capturas Playwright ante fallo; `PROYECTA_JUNIT_PATH` permite un XML explícito para una sola suite. CI adjunta los resultados incluso si falla la prueba. JUnit distingue duración, éxito, fallo y omisión; los errores de setup y teardown quedan visibles. Consultar también la duración de los jobs y pasos en Actions. Usar solo datos sintéticos en los artefactos. Registrar tiempos con entorno y alcance comparables; no extrapolar tiempos locales a CI frío/caliente.

## Aceptación interactiva de Desktop

El job Windows de **Core tests** usa el workaround de [Wry #1782](https://github.com/tauri-apps/wry/issues/1782) para [WebView2 #5645](https://github.com/MicrosoftEdge/WebView2Feedback/issues/5645): ejecuta el proceso Bun y sus hijos mediante `gsudo --integrity Medium`. Comprueba el SID de integridad del proceso del smoke. Usa la ruta al ejecutable de gsudo, no el alias de PowerShell. No cambia ACL del checkout, políticas del navegador ni binarios de producción. El smoke `bun apps/desktop/tests/e2e.mjs --cdp-smoke` exige conexión CDP y operador renderizado con un perfil y base temporales; si falla, la suite no se ejecuta y el job falla. Smoke y suite publican JUnit separados en el directorio temporal del runner.

PWA usa dos workers por defecto en el mismo job, sin duplicar navegador instalado, build ni preparación. Cada caso posee servidor/puerto, estado de versión de assets, navegador/contexto y nombre de diagnóstico propios; JUnit mantiene el orden de declaración. `PROYECTA_PWA_WORKERS=1` permite una comparación serial. Native Desktop se mantiene serial porque el foco y las ventanas comparten el escritorio. Cargo usa su paralelismo nativo, sin ejecutar varios procesos Cargo sobre el mismo target. En CI, workerd usa Bun Test con un máximo de dos casos concurrentes: cada escenario crea su propia base e instancia Miniflare. La suite de datos conserva la planificación serial.

En un Windows con MSVC y WebView2, con un usuario conectado a un escritorio interactivo, ejecuta desde la raíz **en el mismo commit del candidato** y sin apuntar a datos ni binarios de distribución:

```powershell
if (git status --porcelain) { throw 'Usa un checkout limpio del SHA del candidato' }
$sha = git rev-parse HEAD
if ($LASTEXITCODE) { exit $LASTEXITCODE }
bun install --frozen-lockfile
if ($LASTEXITCODE) { exit $LASTEXITCODE }
cargo build -p proyecta-desktop --locked
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$env:PROYECTA_DESKTOP_BIN = (Resolve-Path target/debug/proyecta-desktop.exe).Path
$env:PROYECTA_JUNIT_PATH = ''
$env:PROYECTA_TEST_ARTIFACTS_DIR = Join-Path $env:TEMP "proyecta-acceptance-$sha-$([guid]::NewGuid())"
bun run test:desktop
if ($LASTEXITCODE) { exit $LASTEXITCODE }
Get-ChildItem -LiteralPath $env:PROYECTA_TEST_ARTIFACTS_DIR
```

Antes de entregar, conservar el SHA, la versión del runtime (`pwsh -File .github/scripts/ensure-webview2.ps1`) y el JUnit de la suite completa con todos los casos correctos, cero fallos y cero omisiones. Los datos y el perfil son temporales; los diagnósticos de un fallo no autorizan distribución. La prueba de MP4 sintético verifica decodificación, no el audio físico ni la sincronía entre salidas. Segundo monitor, LAN y multimedia siguen siendo controles físicos separados.

El fixture MP4 se generó con FFmpeg a partir de un color y un tono, sin recursos externos. No se requiere FFmpeg para ejecutar las pruebas:

```text
ffmpeg -f lavfi -i color=c=blue:s=64x48:r=12 -f lavfi -i sine=frequency=440:sample_rate=44100 -t 2 -c:v libx264 -pix_fmt yuv420p -c:a aac -b:a 32k -movflags +faststart apps/desktop/tests/fixtures/blue-tone.mp4
```

Con un segundo monitor independiente y reconocible, ejecuta `bun apps/desktop/tests/e2e.mjs --physical-output` con el mismo binario debug. Usa configuración aislada: alterna la apertura automática, proyecta en negro, verifica las dimensiones físicas del viewport y cierra con Escape. También busca una posición en dos salidas y verifica que solo una está habilitada para audio, con volumen cero. No sustituye las pruebas de desconexión, capturas ni de audio físico.

Para topologías físicas, el rescate global y las mediciones de captura y directo, sigue [Desktop: salidas, radar y Biblia](DESKTOP-DISPLAYS.md#evidencia-local-y-aceptación-física-pendiente).
