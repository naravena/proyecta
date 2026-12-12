# Proyecta

Software de proyección para reuniones e iglesias, desarrollado en Rust y pensado primero para Windows. Funciona sin conexión a Internet. Es un prototipo inicial inspirado en los flujos de trabajo de OpenLP que seleccionamos para el MVP; todavía no sustituye a OpenLP.

## Funciones implementadas en el prototipo

- Biblioteca local de canciones: crear, editar, borrar y buscar por título, autor o letra; acordes editables.
- División automática de letras en diapositivas por párrafo en blanco y edición/reordenación manual.
- Servicios con nombre y fecha; añadir, repetir, ordenar y quitar canciones o textos; guardar y abrir archivos `.lumen`.
- Proyección independiente de la vista previa, navegación con teclado, pantalla negra y ventanas para proyección y escenario.
- Panel lateral personalizable: reordena vista en vivo, controles, vista previa y avisos; el diseño queda guardado en este PC. Un solo botón abre o cierra la proyección.
- Temas editables para color de fondo/texto, tipografía, tamaño y alineación.
- Importación de imágenes PNG, JPEG, WebP y GIF de hasta 8 MB, como elemento o fondo. Los archivos `.lumen` incluyen las imágenes del servicio para poder trasladarlo a otro equipo.
- Importación de módulos bíblicos JSON locales y selección de versículos. Consulta [docs/BIBLE-MODULE.md](docs/BIBLE-MODULE.md) para el formato.
- Control remoto y vista de escenario desde el navegador en la red local; no requieren Internet. Las notas privadas y los archivos de imagen no se transmiten al control remoto.
- Historial e informe local de canciones enviadas al directo.
- Reproducción de archivos locales de audio y vídeo. El servicio conserva la ruta del medio y avisa si el archivo falta en otro equipo.

El control LAN ya está incluido, pero su comportamiento debe validarse manualmente en la red y en los dispositivos que vayas a usar. También tienes que probar las funciones nuevas de temas, imágenes, módulos bíblicos y servicios en Windows. Consulta los [criterios de aceptación del MVP](docs/MVP-ACCEPTANCE.md).

## Funciones pendientes

Aún faltan la validación manual en el PC de las nuevas funciones, formatos bíblicos adicionales, selección de varias salidas/monitores, informes con filtros y exportación, programación del equipo, macros, MIDI/OSC e integraciones autorizadas de catálogos. La [hoja de ruta](docs/ROADMAP.md) contiene el alcance completo acordado.

## Descargar para Windows

Las versiones autorizadas estarán en [Releases](https://github.com/naravena/proyecta/releases).
El workflow manual Windows prepara candidatos EXE/MSI y checksums en Actions;
crear un tag no publica automáticamente. El EXE es instalador, no portable.
Seguir [distribución controlada](docs/DISTRIBUTION.md) antes de entregar o publicar.

## Desarrollo y candidatos

Desde la raíz, usar Bun 1.4.5: `bun install --frozen-lockfile`. Rust/Cargo
según CI. Windows requiere MSVC «Desarrollo para el escritorio con C++» y
WebView2; Android requiere JDK 21, SDK 36, NDK 27.2 y el target Rust
aarch64-linux-android; Web requiere wasm32-unknown-unknown y wasm-bindgen
CLI 0.2.130 (o definir WASM_BINDGEN); la API no requiere Rust.

| Comando Bun | Resultado |
| --- | --- |
| `bun run dev:desktop` | Desktop Tauri de desarrollo |
| `bun run dev:android` | Android Tauri de desarrollo en dispositivo/emulador |
| `bun run dev:web` | Ensayo Web/WASM local en http://127.0.0.1:4173 |
| `bun run build:desktop` | EXE NSIS/MSI en target/release/bundle |
| `bun run build:android` | APK local ARM64 **sin firma de distribución** en apps/ensayo/src-tauri/gen/android/app/build/outputs/apk |
| `bun run build:web` | Assets PWA completos en apps/ensayo/web |
| `bun run build:api` | Bundle Edge en supabase/functions/proyecta/api.generated.js, sin deploy |
| `bun run build:all` | Los cuatro builds locales, no publica nada |
| `bun test` | Descubrimiento nativo Bun; para la regresión del repo usar `bun run test` |

En Actions, **Prepare application candidates (no publication)** selecciona
Desktop, Android, Web o todas y reutiliza los workflows existentes. Para
Android proporcionar el mayor versionCode instalado: el workflow protegido
genera uno superior y verifica la firma original. Los artefactos llevan el
SHA del código y checksums. No se crean releases ni se activa producción.

Consultar [distribución](docs/DISTRIBUTION.md), [staging y aceptación](docs/STAGING.md),
[mapa del repositorio](docs/REPO_MAP.md) y [estado](docs/STATUS.md). D5–D6
siguen parcialmente verificadas; no se presume aceptación física ni carga
de datos reales.

Auditar los casos en el [catálogo Gherkin](docs/qa/features/) y su [matriz de trazabilidad](docs/qa/TRACEABILITY.md).
