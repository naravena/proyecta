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

## Android: Proyecta Ensayo

La aplicación Android se desarrolla en un repositorio independiente: [Proyecta Ensayo](https://github.com/naravena/Proyecta-Ensayo). Allí están sus fuentes, las instrucciones de instalación y la compilación de APK en GitHub Actions.

El núcleo de canciones, acordes y transposición permanece en `crates/core-engine` de Proyecta. La app móvil lo consume como dependencia Cargo de GitHub fijada a un commit; no mantiene una copia del dominio. La integración de escritorio permite exportar canciones por JSON y descargarlas por LAN con el enlace Escenario. Consulta [la integración Android](docs/ANDROID.md).

## Descargar para Windows

Las versiones publicadas estarán en [Releases](https://github.com/naravena/proyecta/releases). Al subir una etiqueta `v*` (por ejemplo, `v0.1.0`), GitHub Actions compilará Proyecta y publicará un instalador `.exe` recomendado y uno `.msi` alternativo. El `.exe` es el instalador de Windows, no una versión portable.

Para publicar una versión, primero sube los cambios a `main` y luego ejecuta:

```powershell
git tag v0.1.0
git push origin v0.1.0
```

La etiqueta debe coincidir con la versión de `apps/desktop/src-tauri/tauri.conf.json`. Cuando termine el workflow, los instaladores aparecerán en **Releases**.

## Compilar en Windows

Instala Rust mediante `rustup` (incluye Cargo) y la carga de trabajo **Desarrollo para el escritorio con C++** de Visual Studio Build Tools. Tauri también necesita el entorno de ejecución de WebView2, que ya está instalado en la mayoría de los Windows actuales.

Abre PowerShell en esta carpeta y ejecuta:

```powershell
cargo check --workspace
cargo run -p proyecta-desktop
```

Si PowerShell indica que no reconoce `cargo` después de instalar Rust, cierra y vuelve a abrir la terminal para que cargue la nueva configuración de `PATH`. Normalmente, Cargo se instala en `$env:USERPROFILE\.cargo\bin\cargo.exe`.

Para generar una compilación optimizada:

```powershell
cargo build --release -p proyecta-desktop
```

El ejecutable de desarrollo se genera en `target\release`. Para distribuir Proyecta, descarga el instalador publicado en [Releases](https://github.com/naravena/proyecta/releases).

## Pruebas básicas

Para ejecutar las pruebas de regresión del workspace:

```powershell
cargo test --workspace
```

Las pruebas actuales cubren la división de letras por párrafos, la repetición de canciones en un servicio, la separación entre vista previa y directo, los límites de navegación en directo, la conservación de la diapositiva al activar la pantalla negra, la serialización de servicios y el filtrado de datos privados en la red local.

La prueba de extremo a extremo de la interfaz WebView de escritorio queda pendiente. Consulta el [plan de pruebas mínimas](docs/MINIMUM-TESTS.md).
