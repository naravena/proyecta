# Pruebas mínimas de Proyecta

## Automatizadas ahora

Comando: `cargo test --workspace`

El workflow `.github/workflows/core-tests.yml` ejecuta la misma suite en cada push y pull request.

1. Las letras se dividen en diapositivas por párrafos vacíos y se ignoran líneas vacías al principio/final.
2. La misma canción se puede añadir dos veces como entradas distintas del servicio.
3. Cambiar la vista previa no modifica el directo hasta ejecutar `go_live`.
4. El avance y retroceso cruzan diapositivas y elementos, y se detienen en los extremos del servicio.
5. Pantalla negra/restaurar conserva la diapositiva que estaba en directo.
6. El servicio se serializa y recupera con sus notas privadas.
7. El estado que recibe el mando LAN no contiene notas privadas ni avisos solo de escenario.
8. La vista de escenario recibe sus notas privadas y descarta avisos solo de proyección.

## E2E de escritorio mínimos pendientes

Estos necesitan abrir el ejecutable Windows real. No se consideran cubiertos por las pruebas Rust:

1. Crear una canción, añadirla dos veces, guardar el servicio, reiniciar y volver a abrirlo.
2. Enviar una diapositiva al directo, avanzar/retroceder con teclado y apagar/restaurar la pantalla.
3. Enviar una indicación privada y comprobar en pantalla que aparece en Escenario y no en Proyección.

Antes de automatizarlos, el runner debe usar un directorio de datos temporal para no alterar la biblioteca del usuario. La opción propuesta es WebdriverIO con el servicio de Tauri, que puede automatizar el WebView de escritorio en Windows.

## Comprobación manual de hardware

- Probar pantalla completa en el segundo monitor real.
- Cerrar Proyección con el botón y con `Escape`; verificar que el operador sigue respondiendo.
- Desconectar/reconectar el monitor y confirmar que la ventana de control no queda bloqueada.

La conexión LAN desde un segundo dispositivo se añadirá a esta lista cuando se implemente el servidor local.
