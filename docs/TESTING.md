# Estrategia QA

Se conservan Cargo, Bun Test, Playwright, Page Objects, fixtures, bridges y JUnit. Según CTAL-TAE, se prueba cada riesgo en el nivel mínimo que lo detecta y se valida también la propia automatización. Las relaciones metamórficas (CT-AI) comparan ejecuciones relacionadas con un oráculo explícito; la paridad entre adaptadores no sustituye los valores esperados de dominio. No hay un LLM en el veredicto.

## Ejecución local

Desde la raíz, usa Bun 1.4.5, Python 3, Rust 1.100.1 y `bun install --frozen-lockfile`. No se necesitan credenciales ni red hacia servicios reales. `bun run test:quick` ejecuta los controles de selección, las pruebas del runner y TypeScript. `bun run test` mantiene su alcance anterior. `bun run test:regression` reúne las suites locales sin empaquetar; para ejecutarla completa, prepara primero los binarios y navegadores de la tabla.

| Nivel y entorno | Ejecución selectiva | Prerrequisito específico |
| --- | --- | --- |
| Componente e integración Rust; proyección, persistencia y transporte local | `cargo test --workspace --locked` o paquete afectado; después `cargo test -p proyecta-turso-sync --features local-tests --lib --locked` | Ejecutar ambas invocaciones por separado: libSQL local y rusqlite no se enlazan juntos. Para cambios Rust, ejecutar también `cargo fmt --all -- --check` y `cargo clippy --workspace --all-targets --locked -- -D warnings`. El workspace completo usa Windows. |
| Integración SQLite y contratos OpenAPI | `bun run test:tools` | Bases temporales locales. La prueba histórica de importación usa el fixture versionado, no una copia de Atelier. |
| Integración de sistemas API + almacenamiento local | `bun run --cwd apps/api check` y `bun run --cwd apps/api test` | workerd/Miniflare y almacenamiento temporal; autenticación y datos de prueba. No prueba Supabase Edge ni Turso remotos. |
| Integración UI Ensayo / UI compartida | `bun run test:ensayo` y `bun run test:clients` | `cargo build -p proyecta-songbook-store --examples --locked` y `bunx playwright install chromium` (`--with-deps` en Linux CI). Ensayo usa IPC Tauri simulado y bridge Rust/SQLite real; colaboración distingue un caso solo simulado y otro con bridge real. No es Android ni WebView2. |
| Contrato y paridad musical WASM/Rust | `bun run test:wasm` | `rustup target add wasm32-unknown-unknown`, CLI wasm-bindgen 0.2.130 en PATH (o `WASM_BINDGEN`), `bun run build:web` y `cargo build -p proyecta-ensayo-web --example music_bridge --locked`. |
| Sistema PWA e integración con API simulada | `bun run test:pwa` | Generar los assets con `bun run build:web`; `bunx playwright install chromium webkit` (`--with-deps` en Linux CI). WASM, IndexedDB y Service Worker reales; HTTP sintético interceptado. WebKit automatizado no equivale a Safari en iPhone. |
| Sistema Desktop, Tauri y WebView2 real | `bun run test:desktop` | Windows interactivo con WebView2; `cargo build -p proyecta-desktop --locked` (debug, sin instalador). Usa CDP y rutas temporales de datos y perfil. Si se indica `PROYECTA_DESKTOP_BIN`, debe ser el binario debug actual; no se ejecutan binarios sin soporte de aislamiento. El job de Windows comprueba que el runtime esté instalado y registra su versión y sesión para diagnosticar fallos de CDP. |
| Aceptación e integración de sistemas físicos | [STAGING](STAGING.md) y [MINIMUM-TESTS](MINIMUM-TESTS.md) | Medir en dispositivos y entorno de aceptación autorizados, no en producción. |

## CI y resultados

Los workflows de validación se inician en push a main y PR, también para documentación. Usan el diff Git completo (push: antes vs HEAD; PR: merge base vs head), sin el límite de rutas de los filtros de GitHub. Las suites no aplicables quedan omitidas. Contratos y configuración compartida activan regresión; el núcleo activa sus consumidores y la API activa pruebas de clientes además de sus propios controles. Las rutas desconocidas o un diff incompleto activan todas las pruebas, no el empaquetado. `[full-ci]` en el mensaje del commit de un push o la ejecución manual fuerzan regresión en los workflows iniciados.

El APK sin firma de validación se compila solo si cambia su configuración/generación o si se solicita explícitamente en Ensayo. NSIS/MSI y APK firmado son candidatos manuales separados; se conservan los checksums, la verificación de firma y los controles previos existentes. La PWA solo se empaqueta bajo opción explícita de candidato. No hay despliegue. Antes de integrar o promover, exigir los checks aplicables correctos; una omisión por alcance no significa que se ejecutó esa suite.

`PROYECTA_TEST_ARTIFACTS_DIR` activa JUnit y trazas/capturas Playwright ante fallo; `PROYECTA_JUNIT_PATH` permite un XML explícito para una sola suite. CI adjunta los resultados incluso si falla la prueba. JUnit distingue duración, éxito, fallo y omisión; los errores de setup y teardown quedan visibles. Consultar también la duración de los jobs y pasos en Actions. Usar solo datos sintéticos en los artefactos. Registrar tiempos con entorno y alcance comparables; no extrapolar tiempos locales a CI frío/caliente.

### Bloqueo observado en Windows alojado

[Core 49016837214](https://github.com/naravena/proyecta/actions/runs/49016837214) y [Core 49017628343](https://github.com/naravena/proyecta/actions/runs/49017628343) no abrieron CDP en la imagen Windows alojada. En el segundo intento se confirmó WebView2 158.0.4370.61, sesión 2 y `ECONNREFUSED` en loopback. Instalar el runtime no era la carencia. Con el binario debug actual en una sesión local interactiva pasaron los tres casos. El job alojado sigue marcando fallo; no convertir la falta de CDP en omisión ni sustituir WebView2 por Chromium. Para cerrar la ejecución alojada se necesita una sesión Windows que exponga el CDP de WebView2.
