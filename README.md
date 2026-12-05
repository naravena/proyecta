# Proyecta

Software de proyección para reuniones e iglesias, desarrollado en Rust y pensado primero para Windows. Funciona sin conexión a Internet. Es un prototipo inicial inspirado en los flujos de trabajo de OpenLP que seleccionamos para el MVP; todavía no sustituye a OpenLP.

## Funciones disponibles en el prototipo

- Biblioteca local de canciones con búsqueda por título, autor y letra; permite editar letras y acordes.
- Las letras se dividen en diapositivas al encontrar párrafos en blanco. Después se pueden editar y reordenar manualmente.
- Creación, apertura y guardado de servicios en formato `.lumen`; permite repetir canciones, añadir diapositivas de texto, reordenar elementos y guardar notas privadas.
- Vistas previa y en directo independientes, navegación con el teclado, pantalla negra y selección del destino de los avisos.
- Ventanas independientes para proyección y escenario. Si detecta un segundo monitor, la ventana de proyección se abre en esa pantalla.
- Los datos de la aplicación se guardan en el equipo, en la carpeta de datos de usuario de Windows. No se utilizan servicios en la nube ni recursos alojados en Internet.

El control desde el navegador de la red local y la vista de escenario web ya están incluidos en el código, pero aún deben probarse manualmente desde otro dispositivo conectado a la red local. Todavía faltan la gestión de imágenes, los metadatos editables de los servicios y los instaladores. Consulta los [criterios de aceptación del MVP](docs/MVP-ACCEPTANCE.md).

La [hoja de ruta](docs/ROADMAP.md) recoge las funciones acordadas para futuras entregas, como biblias sin conexión, medios, varias salidas, informes, programación y automatización.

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

El ejecutable se genera en `target\release`. Por ahora no está configurada la generación de un instalador como artefacto de publicación.

## Pruebas básicas

Para ejecutar las pruebas de regresión del workspace:

```powershell
cargo test --workspace
```

Las pruebas actuales cubren la división de letras por párrafos, la repetición de canciones en un servicio, la separación entre vista previa y directo, los límites de navegación en directo, la conservación de la diapositiva al activar la pantalla negra, la serialización de servicios y el filtrado de datos privados en la red local.

La prueba de extremo a extremo de la interfaz WebView de escritorio queda pendiente. Consulta el [plan de pruebas mínimas](docs/MINIMUM-TESTS.md).
