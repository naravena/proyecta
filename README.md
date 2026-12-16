# Proyecta

Herramientas para preparar música y proyectar reuniones e iglesias: **Proyecta para Windows** para operar y proyectar, y **Proyecta Ensayo** para preparar canciones y repertorios en Android o en la web. La biblioteca local, la proyección y el control LAN pueden funcionar sin Internet; las funciones compartidas necesitan una API configurada y conexión para sincronizar.

## Proyecta para Windows

### Canciones y servicios

- Crea, edita, busca y organiza canciones con letras y acordes. Divide letras en diapositivas automáticamente o edita y reordena las diapositivas.
- Prepara servicios con nombre y fecha: añade canciones, textos, pasajes bíblicos y medios, cambia el orden y repite elementos. Guarda y abre servicios `.lumen`.
- Consulta el historial local de canciones enviadas al directo. Importa módulos bíblicos JSON y busca por libro, capítulo y versículo; consulta el [formato de módulos](docs/BIBLE-MODULE.md).
- Accede a la biblioteca local sin iniciar sesión. Con una conexión compartida configurada, consulta el cancionero y los repertorios publicados de tu equipo.

### Proyección y directo

- Prepara una diapositiva en vista previa sin alterar el directo; envíala a proyección cuando corresponda. Navega con botones o teclado y activa la pantalla negra.
- Personaliza temas: fondo, texto, fuente, tamaño y alineación. Añade imágenes como contenido o fondo; los archivos `.lumen` incluyen las imágenes del servicio.
- Reproduce audio y vídeo locales con controles de reproducción, posición y volumen. Los medios se referencian por ruta y deben estar disponibles en el otro equipo.
- Configura pantallas y perfiles de salida, consulta la topología y usa la monitorización local. La vista de escenario puede mostrar notas y avisos privados que no se envían a la salida pública.
- Personaliza los paneles del operador y envía avisos a proyección o escenario.

### Control en red local

- Abre el mando y la vista de escenario desde otro dispositivo mediante enlace o código QR en la misma red, sin depender de Internet.
- El mando permite controlar el directo, seleccionar la vista previa y enviar avisos; las notas de escenario no se incluyen en su estado.
- La corrección reciente de conexión LAN tiene una prueba local en Windows; la aceptación completa en dispositivos y red reales sigue pendiente.

## Proyecta Ensayo: Android y web

- Crea, edita, busca y lee canciones con letras, acordes y notas; admite importación JSON y ChordPro y exportación de canciones en JSON.
- Organiza canciones en repertorios, incluyendo repeticiones, y transpón acordes. Puedes guardar el tono de una canción dentro de un repertorio local.
- Conserva una biblioteca local para trabajar sin conexión. En Android se pueden incorporar canciones desde el PC por Wi-Fi; ese traslado no sincroniza repertorios ni envía ediciones al PC.
- Con perfiles y una API configurada, accede a biblioteca compartida, propuestas y repertorios de banda. Las operaciones pendientes y los conflictos se gestionan sin sustituir silenciosamente los cambios locales.
- La versión web instalable utiliza almacenamiento del navegador y lógica musical Rust/WASM. Para LAN abre por separado el enlace HTTP de Escenario; la aplicación web HTTPS no evita las restricciones del navegador.

## Colaboración y privacidad

- Las canciones compartidas admiten propuestas y revisión según los permisos; los repertorios publicados conservan sus revisiones, orden y tonos. Un cambio remoto no modifica automáticamente un servicio activo.
- Los perfiles, bandas y permisos dependen del servicio configurado. La sincronización requiere conectividad; las copias y cambios locales permiten continuar trabajando offline.
- Exporta copias de tus canciones con regularidad: la exportación de Ensayo no incluye repertorios. El almacenamiento del navegador puede eliminarse por cuota, configuración o desinstalación.

## Instalar

- **Windows:** descarga un instalador EXE o MSI autorizado desde [Releases](https://github.com/naravena/proyecta/releases), cuando esté disponible, y ejecútalo. Requiere Windows 10/11 y WebView2.
- **Android:** instala un APK autorizado para tu dispositivo. Para actualizar una instalación existente debe conservarse la firma original.
- **Web:** abre una instancia autorizada por HTTPS. En iPhone/iPad usa **Compartir → Añadir a pantalla de inicio**; en otros navegadores, **Instalar aplicación**. Ábrela una vez con conexión antes de usarla offline.

La disponibilidad de versiones publicadas depende de su validación y distribución; generar un candidato no lo publica. Consulta [distribución](docs/DISTRIBUTION.md) y [Ensayo web](docs/ENSAYO_WEB.md).

## Estado y desarrollo

Las funciones implementadas no implican aceptación de todos los dispositivos ni despliegue en producción. Siguen pendientes, entre otras, la aceptación física de LAN y de Safari en iPhone/iPad, y la validación de la PWA con HTTPS y API reales. Consulta el [estado de integración](docs/STATUS.md) y los [criterios de prueba](docs/TESTING.md).

Para desarrollar, instala Bun 1.4.5 y las herramientas nativas correspondientes, ejecuta `bun install --frozen-lockfile` y después:

| Comando | Resultado |
| --- | --- |
| `bun run dev:desktop` | Desktop de desarrollo |
| `bun run dev:android` | Android de desarrollo |
| `bun run dev:web` | Ensayo web local |
| `bun run build:desktop` | Candidatos instalables Windows |
| `bun run build:android` | APK local sin firma de distribución |
| `bun run build:web` | Assets PWA locales |
| `bun run build:api` | Bundle API local, sin despliegue |
| `bun run test:regression` | Regresión local; requiere los prerrequisitos documentados |

Consulta el [mapa del repositorio](docs/REPO_MAP.md), los [requisitos de desarrollo](docs/DEV_ENVIRONMENT.md) y el [catálogo de pruebas](docs/qa/README.md).
