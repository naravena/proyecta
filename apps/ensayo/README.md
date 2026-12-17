> Integración F0: el código vive en `apps/ensayo`; Cargo y Bun se ejecutan desde la raíz del monorepo. `bun install --frozen-lockfile`; `bun run --cwd apps/ensayo android:init`. El bridge de pruebas está en `target/debug/examples` de la raíz. CI compila Android sin firma y no publica APK. Para distribución sigue siendo obligatoria la clave original (huella y bloqueo en `docs/STATUS.md` de la raíz). Los workflows Turso originales se conservan aquí como referencia, no se activan en el monorepo.

# Proyecta Ensayo · Android

Aplicación Android con Tauri 2 y Rust, desarrollada en un repositorio independiente de [Proyecta para Windows](https://github.com/naravena/proyecta). Comparte el modelo de canciones y las reglas de ensayo Rust con Proyecta. Su cancionero local se conserva en SQLite; funciona con el ordenador apagado y sin Internet.

## Qué permite esta versión

- Crear, consultar, buscar, editar y eliminar canciones en el móvil.
- Leer letra y acordes, cambiar el tamaño de letra y usar tema claro/oscuro.
- Transportar acordes entre −12 y +12 semitonos sin modificar la canción original. Reconoce cifrado C/D/E y Do/Re/Mi, acordes extendidos y bajos como D/F#.
- Crear, editar, ordenar y eliminar repertorios. Una canción puede repetirse con tonos distintos; cada interpretación tiene su propio identificador.
- Guardar el transporte de cada interpretación en el repertorio, y avanzar por sus canciones.
- Importar canciones JSON de Proyecta (`songs` con `slides`), el JSON Songbook ya admitido en escritorio o un archivo ChordPro de una canción.
- Exportar canciones JSON mediante el selector de archivos de Android. Incluye notas; **no incluye los repertorios** en esta primera versión.
- Descargar canciones nuevas por LAN, usando el enlace **Escenario** de un Proyecta de escritorio actualizado con la integración de [proyecta#1](https://github.com/naravena/proyecta/pull/1).

Todavía no se incluyen sincronización de repertorios e historial del equipo, combinación automática de letras en conflicto, controlador de proyección dentro de la APK, escáner QR integrado, metrónomo o desplazamiento automático. El navegador remoto de Proyecta sigue disponible por separado.

## Descargar la APK desde GitHub

1. Abre [Actions → Proyecta Ensayo · APK Android](https://github.com/naravena/Proyecta-Ensayo/actions/workflows/android.yml). El ordenador puede estar apagado.
2. Entra en la última ejecución correcta de `main`. Para generar otra, pulsa **Run workflow → main → Run workflow** y espera a que termine en verde.
3. En **Artifacts**, descarga `Proyecta-Ensayo-Android-arm64-preview`.
4. Descomprime el ZIP e instala la APK en un teléfono o tablet **ARM64 con Android 7 o posterior**. Android puede pedir permiso para instalar desde la aplicación que abre el archivo.

Es una compilación de pruebas, optimizada y firmada con la configuración de depuración de Android. El identificador es `es.proyecta.ensayo.preview` para separarla de una futura publicación de producción. La firma de este repositorio es distinta de la APK inicial compilada en `naravena/proyecta`. Android puede impedir actualizar aquella APK: conserva antes tus canciones y ten en cuenta que los repertorios todavía no se pueden exportar. No desinstales una copia con datos importantes sin disponer de respaldo.

El script crea una clave de pruebas explícita fuera del repositorio (`~/.android/proyecta-ensayo-preview.jks`). El workflow verifica que la APK esté firmada con esa misma clave y la conserva en caché; si esa caché se pierde, Android puede exigir reinstalar. Exporta antes las canciones que quieras conservar. No uses esta firma para Google Play.

## Llevar canciones desde el PC

### Por archivo, sin necesidad de conexión LAN

En Windows, abre **Biblioteca → Importar / exportar → Exportar para Android**. Comparte el JSON con el móvil y usa **Canciones → Importar cancionero**. También se puede importar una copia del `library.json` ya existente.

Para añadir canciones nuevas creadas en Android al PC, expórtalas y usa **Importar cancionero JSON** en Windows. Las canciones que ya existan se omiten, por identificador o título/artista; sus ediciones no se reemplazan. Los repertorios todavía no se transfieren.

### Descarga por LAN

1. Actualiza el Proyecta del PC con estos cambios y activa LAN.
2. Conecta el móvil y el PC a la misma Wi-Fi o a un punto de acceso local. No hace falta Internet.
3. Copia el enlace de **Escenario**, o lee su QR con una cámara externa y copia el enlace resultante.
4. En Android, abre **Conectar**, pega el enlace y pulsa **Descargar canciones**.

El endpoint `GET /api/songbook?role=stage&key=…` exige el token de Escenario; el token de control remoto no lo autoriza. Envía canciones y sus notas de ensayo, sin estado del directo, imágenes, rutas del PC ni metadatos desconocidos de fuentes externas. El enlace se debe tratar como una credencial de lectura y cambia al reiniciar LAN. El cliente solo acepta HTTP a direcciones IP privadas/locales, sin redirecciones ni proxies, con límite de 16 MB y tiempo de espera. No se abre un servicio en Internet.

La importación por archivo o LAN añade canciones y conserva las copias existentes. Para sincronizar ediciones con versiones y conflictos, utiliza la conexión directa con Turso descrita más abajo.

## Formato de acordes

Es preferible ChordPro, por ejemplo:

```chordpro
{title: Una luz en el camino}
{key: C}
{start_of_verse: Verso 1}
[C]Una luz en el [Am]camino,
[F]una voz para [G]seguir.
{end_of_verse}
```

Los acordes entre corchetes quedan vinculados a su sílaba. También se transportan líneas que contienen únicamente acordes; un texto libre o un PDF no permite identificar de manera fiable qué debe transportarse. No se analizan partituras ni se modifica el tono de archivos de audio. Los nombres de sección, la letra y las notas se mantienen.

## Cómo se comparte el núcleo con Proyecta

El cancionero, la importación y la transposición proceden de `lumenstage-core`, definido en `crates/core-engine` del repositorio de escritorio. Los dos crates de esta app heredan una única dependencia de `[workspace.dependencies]` en [Cargo.toml](Cargo.toml), fijada a un SHA completo. Cargo descarga ese código al compilar; queda incluido en la APK y el móvil no necesita consultar GitHub para usarlo.

No hay una copia de ese núcleo en este repositorio, ni es necesario clonar el escritorio junto a la app. Cada proyecto conserva su historial y sus compilaciones. Un cambio de núcleo no llega automáticamente a las APK instaladas: actualiza `rev`, regenera `Cargo.lock`, ejecuta las comprobaciones y publica una nueva compilación. La documentación oficial de [dependencias Git de Cargo](https://doc.rust-lang.org/cargo/reference/specifying-dependencies.html#specifying-dependencies-from-git-repositories) describe este mecanismo.

Estructura: `web/` contiene la interfaz; `src-tauri/`, los adaptadores Android; `crates/songbook-store/`, SQLite local; `crates/ci-tools/` (`configure-android`), la configuración reproducible del proyecto Android generado.

## Conexión directa con Turso · Android 0.2

La APK ya incluye conexión directa al cancionero Turso, sin servidor adicional. En **Conectar → Cancionero compartido · Turso**, introduce la URL y un token exclusivo de esa base y pulsa **Guardar conexión y descargar**. Para este proyecto, la URL está precompletada. Puedes desmarcar el envío de ediciones y usar un token de solo lectura.

Las canciones se conservan en SQLite para trabajar sin Internet. Las altas, ediciones y eliminaciones locales se marcan como pendientes y, con el envío activado, se intentan enviar después de guardar. **Sincronizar cambios** permite reintentar; **Actualizar desde Turso** solo descarga. La vista del cancionero comprueba cambios cada 30 segundos mientras está visible y no se está editando. Un conflicto conserva tu copia y requiere elegir explícitamente entre la versión local y la del grupo.

El token no viene incluido en la APK ni en GitHub: se introduce una vez en el dispositivo y se guarda en datos privados de Android, excluidos de las copias automáticas. No aparece en exportaciones ni en el estado de conexión. Desconectar mantiene las canciones y elimina la configuración del token.

Este modo está pensado para un equipo de confianza. Los permisos reales son los del token de Turso; no implementa cuentas individuales ni autorización por persona. Consulta [alcance y permisos de la conexión](docs/TURSO.md).

**Los repertorios, su transporte y el historial de participantes todavía no se sincronizan en esta versión.** La app de escritorio aún necesita integrar el cliente compartido para recibir cambios de Turso. Esta actualización conecta las canciones de Android; no afirma completar esas otras funciones.

## Compilar localmente

Requisitos: Rust estable, Bun 1.4.5, Node 22, Java 21 y Android SDK/NDK. Instala `platforms;android-36`, `build-tools;36.0.0` y `ndk;27.2.12479018`, y configura `ANDROID_HOME`, `NDK_HOME` y `JAVA_HOME`.

Desde la raíz del repositorio:

```sh
git clone https://github.com/naravena/Proyecta-Ensayo.git
cd Proyecta-Ensayo
rustup target add aarch64-linux-android
cargo test -p proyecta-songbook-store --locked
bun install --frozen-lockfile
bun run android:init
cargo run -p proyecta-ci-tools --locked -- configure-android
bun run android:apk
```

El proyecto Android se genera con la versión fijada de Tauri CLI y se configura con el script versionado; no se guardan rutas de una máquina en Git. La APK aparece bajo `src-tauri/gen/android/app/build/outputs/apk/`.

## Validación pendiente en dispositivos reales

- Instalar en el teléfono y tablet del grupo; verificar el selector de archivos, importación y exportación.
- Reiniciar la aplicación y el dispositivo y comprobar canciones/repertorios.
- Probar tonalidades, acordes por sílaba, letra grande, tema oscuro, giro y teclado.
- Probar descarga en la Wi-Fi real con PC encendido, token caducado y PC apagado; con el PC apagado, leer las canciones ya descargadas.
- Comprobar la APK sobre la versión anterior antes de distribuir actualizaciones a todo el grupo.

## Comprobaciones automáticas

Las pruebas del núcleo se mantienen en el repositorio de Proyecta y cubren transposición, importaciones atómicas y conservación del original. Esta app comprueba la revisión compartida a través del almacén y el flujo de interfaz real. Las pruebas SQLite comprueban reinicio y rollback. `tests/smoke.mjs` usa Chromium y el dominio Rust real a través de un adaptador de pruebas con SQLite: CRUD, búsqueda sin tildes, texto importado escapado, repertorios con canciones repetidas, tonos independientes, recarga y tamaños de teléfono/tablet.

```sh
cargo build -p proyecta-songbook-store --example browser_bridge --locked
bun install --frozen-lockfile
bunx playwright install chromium
node tests/smoke.mjs
```

El adaptador del navegador es exclusivo de las pruebas; la APK utiliza comandos Tauri. Estas comprobaciones no sustituyen las pruebas del selector de archivos ni de la LAN en Android real.

## Tiempo del workflow Android

Los jobs `domain` y `apk` se ejecutan en paralelo. Comprueba que ambos terminan correctamente antes de distribuir la APK: el artefacto puede estar disponible aunque las pruebas fallen.

Bun instala las dependencias con `bun.lock`; Node 22 sigue ejecutando Tauri, las pruebas y las herramientas que lo requieren. La caché ARM64 de Rust está separada de las pruebas, y Gradle tiene caché y ejecución paralela activadas. No se modifica la firma ni el perfil release de Rust.

El objetivo de 3–4 minutos es una estimación con cachés calientes, pendiente de medir en GitHub Actions. La compilación fría puede tardar más. `tools/turso` conserva npm y su lockfile independiente; las referencias npm de `docs/REDISENO.md` documentan comprobaciones históricas.
