# Revisión inicial conservada de main

Fuente: commit `2cf5bb4`. Se conserva como evidencia histórica al integrar las
fases implementadas. Su numeración de fases y estado inicial no sustituyen al
[plan actualizado](../REDISENO.md). Los resultados de pruebas de esta revisión
son los reportados entonces; no se han vuelto a ejecutar durante la integración.

## Plan original

# Rediseño de Proyecta Ensayo

Alcance actual: fase 0, solo diagnóstico y planificación. No se modifican interfaz, contratos, SQLite, núcleo ni compilación Android. [Inventario y huecos visuales](README.md).

## Diferencias y alcance

**V** visual · **R** reorganización de una función existente · **N** comportamiento nuevo · **P** pendiente, fuera del alcance base.

| Área | Punto de partida y comparación | Clasificación |
| --- | --- | --- |
| Navegación y estado | `web/app.js` usa `tab`, lector superpuesto al destino, `<dialog>` y un único marcador de historial del lector; tema manual y fuente persistentes, acordes en memoria. `web/styles.css` tiene paletas y algunos insets; desde 650 px ensancha y usa dos columnas en tarjetas, sin barra lateral ni panel maestro-detalle. | V: tokens, barra móvil, estados y hojas. R: navegación adaptativa y lista de apariciones junto al lector, sin rutas ni comandos nuevos por sí mismos. |
| Canciones | `sortedSongs` busca sin tildes en título/artista/autor/letra; tarjeta abre el lector, con edición/borrado allí; la biblioteca vacía ofrece crear, importar y ejemplo. El compás ya existe en el modelo. | V: densidad, insignia, recuento y compás en fila. R: botón crear y menú por canción para editar/borrar; conservar confirmación, búsqueda y vacío. N: filtro «En repertorios» (pertenencia local, una fila por canción; combinar con búsqueda si se incorpora). |
| Lector y tono | `mobile_rehearsal_view` delega a Rust; JS presenta cifrado y maneja ±12, reset a 0, acordes y tamaño 16–34 px. Una aparición abre en su desplazamiento guardado; «Guardar tono» actualiza esa aparición explícitamente. Editar abre los datos originales. | V/R: mover reset y controles; mostrar autor además de artista y distinguir original/tono efectivo. No convertir la notación ni transponer al editar el campo tonalidad por lo que muestre la maqueta. |
| Editor | `songEditor` usa el mismo formulario de alta/edición, con acordes generales que el PNG no muestra y versión base para Turso. Reconstruye ChordPro desde las secciones. | R: llevar el formulario a pantalla, mantener campos y versión; no inventar un selector de canciones en el editor solo por ver dos chips. Validar qué representa `{c: Estribillo}` antes de usarlo como delimitador. |
| Repertorios | `drawSetlistEditor` edita una copia en modal, añade con tono original, ordena con flechas y guarda al abrir una aparición. Anterior/siguiente sigue el ID de aparición, no el de canción. | R: selector y detalle en destino, conservar alta, fecha, borrado y orden. N: añadir desde lector/menú guardando original o tono temporal, siempre como nueva aparición; arrastre no es necesario para conservar la función existente. |
| Archivos | `importFile` abre selector, límite 16 MB; Rust importa JSON Proyecta/Songbook y ChordPro, omite duplicados y devuelve recuentos. `export_mobile_library` exporta solo biblioteca JSON con canciones originales y notas, sin repertorios ni configuración; Tauri guarda vía plugins. | R: hojas y acceso desde Canciones. N: exportación individual y ChordPro; definir formato y pérdidas antes de ofrecerlos. P: revisión y reemplazo de duplicados; la fase base conserva las copias existentes y ajusta el texto. |
| Turso | `connect_cloud` guarda solo tras verificar y descargar; hay envío habilitable, actualización solo descarga, desconexión y última actualización. Cola persistente; edición dispara intento de envío, arranque y sondeo visible cada 30 s solo descargan. `configured` no mide conectividad. | R: reagrupar controles, preservar solo lectura y desconexión. N: estado fiable de alcance/fallo, separar guardar sin red de sincronizar si se solicita, desglose de cola y reintento automático al reconectar si se promete. No mostrar datos inferidos como comprobados. |
| Conflictos | `ConflictSummary` expone ID, título y borrado remoto; SQLite conserva copia remota. `resolve_cloud_conflict` elige explícitamente; hoy se deja pendiente sin pulsar ninguna acción. | R: hoja, «Decidir después», confirmación/resultado veraz. N: detalle comparativo local/remoto, incluido borrado y texto/acordes, mediante lectura Rust acotada; sin fusión automática ni cambios implícitos. |
| Wi-Fi | `download_mobile_songbook` exige enlace Escenario, obtiene el JSON y llama al mismo importador; no descubre ni previsualiza. Conserva duplicados. | R: presentar enlace manual, progreso y resultado. P: descubrimiento, QR integrado y previsualización/revisión previa (requieren contrato con escritorio y decisión sobre duplicados). |
| Fuera de fase | Historial compartido, sincronización/exportación de repertorios, control de proyección, fusión automática y otras funciones no mostradas. | P: no añadir ni simular. |

## Riesgos y cambios justificados

- **Navegación y foco:** `render` y `renderReader` reemplazan el árbol; `showDialog` reutiliza un único nodo; `popstate` cierra diálogo y lector a la vez. Borrar desde el lector pone `reader=null` sin retirar el marcador. Separar transición de pantalla, cierre de hoja y restauración del foco al tocar esa navegación (fase 1); probar Atrás desde hoja, lector y edición y retorno a búsqueda/desplazamiento. No rehacer todo el estado.
- **Ritmo y alineación:** `chartMarkup` detecta por prefijo y una vez activado convierte cualquier bloque entre corchetes de esa línea en acorde; CSS usa unidades inline y desplazamiento horizontal, y líneas heredadas en monoespaciado. Conservar escape y decisión musical en Rust; tocar el adaptador de presentación solo con un caso reproducible. Probar acordes contiguos/largos, bajos, líneas heredadas, corchetes literales y texto grande; no «resolver» cortes reubicando acordes.
- **Borradores y paradas:** en el handler `data-read-entry` leer también guarda; `save-key` clona y guarda el repertorio entero; `captureSetlist` recupera valores antes de redibujarlo. Definir qué pasa al navegar con cambios y evitar una actualización obsoleta del repertorio si se añaden nuevos puntos de escritura. Preservar ID de aparición y usar reglas Rust existentes. Comprobar ida/vuelta del editor sin perder acordes generales, secciones ni notas importadas.
- **Comandos y estado remoto:** `mutate` decide empujar por el texto del nombre del comando (`includes('song')` con excepción), mientras `syncCloud` y el formulario actualizan instantáneas y reconstruyen el DOM por caminos separados. Un guardado puede haberse confirmado en SQLite y reportarse como fallo si falla la lectura posterior de estado; un render de Conectar puede perder un enlace/borrador cuando ya no tiene foco. Si se toca esa zona, hacer explícitos los disparadores y separar éxito local de refresco/envío; comprobar reintento y caída de red. Conservar versión base, guardia Rust y tratamiento de respuestas tardías.
- **No duplicar en JS:** `importFile` y `download` presentan resúmenes separados para la misma semántica Rust; reutilizar el texto/componente al diseñar hojas, no implementar otro deduplicador. Los accesos a archivos en Canciones y Conectar ya comparten acciones. Reutilizar etiquetas, encabezados, control de error y botones entre editor, repertorio y Conectar; conservar mensajes específicos.
- **Límites de prueba:** `tests/smoke.mjs` usa el puente del almacén, no plugins ni WebView Android. El chequeo actual de desbordamiento se hace al volver a Canciones, no con cartas largas en lector. Su limpieza cierra stdin sin esperar la salida de Rust antes de borrar SQLite; tratar el fallo Windows como previo (abajo).

## Fases y criterios de salida

### 0 · Revisión y línea base

- [x] Localizar y revisar las exportaciones (incluidas las variantes de la lámina), registrar faltantes y separar diferencias.
- [x] Inspeccionar código, contratos, persistencia y pruebas; registrar riesgos y línea base.
- [x] Delimitar las fases siguientes sin comenzar su implementación.

### 1 · Fundamentos, navegación y Canciones

- [ ] Resolver ubicación/canon de las exportaciones, y fijar tokens semánticos M3, barra móvil y lateral para ancho amplio, insets, foco y reglas de Atrás. No introducir un framework.
- [ ] Adaptar Canciones: fila/menú y creación, búsqueda y estados (vacío, sin resultados, local); decidir si entra el filtro nuevo y probar su combinación con búsqueda. Mantener rutas existentes a editar, borrar e importar/exportar, sin anunciar formatos nuevos.
- [ ] Validar claro/oscuro, tablet, giro, texto ampliado y teclado en lo tocado; smoke con búsqueda, menú y retorno sin perder foco/consulta. Tener en cuenta el fallo de limpieza Windows, sin darlo por regresión.

### 2 · Lector y editor

- [ ] Sobre la navegación de fase 1, adaptar lector compacto y amplio, reset, acordes, tamaño y notas; conservar anterior/siguiente. El panel integrado de apariciones se completa con fase 3.
- [ ] Adaptar alta/edición; decidir si los chips son indicadores o navegación antes de activarlos. Conservar original, acordes generales y versión de edición; probar alta, edición, cancelar, error y guardado sin red.
- [ ] Comparar visualmente cifrado latino/anglosajón y heredado, ±12/reset, acordes ocultos, alineación y scroll con letra ampliada y en horizontal. Guardar y reabrir sin pérdida.

### 3 · Repertorios locales

- [ ] Depende de fases 1–2. Adaptar selector/detalle y lector tablet con lista, resaltado por aparición y anterior/siguiente. Preservar reordenación accesible, incluso si se añade arrastre.
- [ ] Resolver referencia de tono original y política de borradores; diseñar añadir desde biblioteca/lector, con y sin repertorios. No modificar la canción fuente ni una aparición anterior.
- [ ] Probar canción repetida con original y +1, cambio temporal sin guardar, guardado de una sola aparición, reordenación, quitar/borrar y recarga sin red; confirmar ausencia de cambios en cola remota.

### 4 · Archivos, Conectar, Turso y Wi-Fi

- [ ] Depende de componentes fase 1 y de los flujos de canciones/repertorios ya adaptados. Incorporar hojas de archivo/resultado y configuración/estados reales de Turso y LAN por enlace. Mantener JSON, límites, solo lectura y políticas actuales.
- [ ] Si se aprueban nuevos formatos, exportación individual, reintento/desglose o previsualización, especificar contratos y casos antes de exponerlos; de lo contrario omitir esas acciones/afirmaciones.
- [ ] Adaptar resolución explícita y definir lectura Rust para comparación; probar remoto borrado, «Decidir después», ambas decisiones, cola persistente y ediciones concurrentes, sin exponer token.
- [ ] Verificar archivo válido, cancelado e inválido, duplicados, LAN con PC actualizado/enlace caducado o PC apagado y fallo/recuperación Turso en entorno de prueba, sin enviar a una base real durante el smoke.

### 5 · Integración y aceptación

- [ ] Tras fases 1–4, validar navegación, temas, tablet/teléfono, orientación, teclado, barras del sistema, accesibilidad y texto ampliado; comparar con el inventario.
- [ ] Repetir suites pertinentes y verificar en Android ya disponible o en una compilación autorizada: selector, LAN, reinicio, lectura sin red y actualización conservando una biblioteca previa/repertorios. No liberar con pérdida de datos ni mezclar firmas.
- [ ] Registrar diferencias aceptadas, comprobaciones no ejecutadas y funciones pendientes. La generación de APK queda a cargo del usuario salvo petición expresa.

## Línea base y ejecución futura

Base Git: 2e7e6b6, con las exportaciones locales preexistentes. Windows / PowerShell, Node 22.13.0 y Cargo 1.100.1. Ejecutados por separado:

| Comando | Resultado de fase 0 |
| --- | --- |
| `cargo test -p proyecta-turso-sync --features local-tests --lib --locked` | 2 aprobadas: URL y dos clientes locales (versiones, idempotencia, conflicto e historial del cliente; no equivale a historial en la app). |
| `cargo test -p proyecta-songbook-store --locked` | 8 aprobadas: datos persistentes, rollback, reconciliación, conflicto offline, borrado, confirmación tardía y editor obsoleto. |
| `npm ci` y `cargo build -p proyecta-songbook-store --example browser_bridge --locked` | Correctos. Chromium ya disponible. |
| `node tests/smoke.mjs` | Todas las aserciones pasaron con Rust/SQLite real; el proceso salió con código 1 por `EBUSY` al borrar `library.sqlite3-wal` en la limpieza. El rechazo de URL Turso ajena es esperado. |
| `npm --prefix tools/turso test` | Primero faltaba `@libsql/client`; tras `npm --prefix tools/turso ci --ignore-scripts`: 2 aprobadas, 11 fallidas. Tres de importación no encuentran el bloque del SQL (el parser exige LF y el checkout usa CRLF); ocho de esquema fallan en la limpieza de la base temporal por `EBUSY`. No se cambió el SQL ni el runner. |

Para reproducir el smoke en otro entorno, instalar Chromium con `npx playwright install chromium` si falta, compilar el puente y ejecutar el script. Mantener las dos ejecuciones Cargo separadas (motores SQLite distintos). Las pruebas del subproyecto Turso son locales y no requieren una base desplegada. No se probó WebView, selector nativo, LAN real, servicio Turso real ni actualización Android en fase 0. No se generó APK ni se lanzó ningún workflow.


## Inventario original

# Referencias del rediseño

Se revisaron las 14 exportaciones PNG recibidas en [la carpeta real de referencias][ref]. La ruta prevista `docs/design/referencia/` no existe en el punto de partida; no se han movido ni duplicado los originales ni se ha tocado el README vacío que los acompaña. Hay doce capturas de 412 × 917, una de tablet de 1200 × 917 y una lámina de componentes de 4464 × 3686. Las capturas son referencias visuales, no especificaciones de datos, conectividad ni gestos.

| Exportación | Pantalla, panel o estados observados |
| --- | --- |
| 01 · Canciones | Buscador, filtros Todas/En repertorios, fila con tono y menú, importar/exportar, creación y navegación inferior. |
| 02 · Lector | Tono original, metadatos, transposición y restablecimiento, acordes visibles, tamaño de texto, notas y añadir a repertorio. |
| 03 · Editor | Edición de existente a pantalla completa, metadatos, ChordPro, notas y guardar/cancelar. |
| 04 · Repertorios | Selector, nombre/fecha, lista ordenada con repetición y tonos por aparición, asas y quitar. |
| 05 · Conectar | Estado sin conexión, configuración Turso, sincronización desactivada, desglose de pendientes y acceso al conflicto. Solo se ve el encabezado del bloque Wi-Fi. |
| 06 · Lector tablet · Oscuro | Barra lateral, lista de apariciones con selección, lector, tema oscuro y anterior/siguiente. |
| Acciones de canción | Hoja inferior con editar, añadir, exportar una canción, eliminar y cerrar. |
| Añadir a repertorio | Selección de repertorio existente y conmutador activo «Guardar este tono: Do♯ (+1 st)»; añade otra aparición. |
| Añadir canción original | Pese al nombre, también muestra el conmutador activo y «Añadir con Do♯»; no documenta el estado apagado. |
| Componentes · Proyecta Ensayo | Material 3 y objetivos táctiles de 48 dp; fila, estados local/sin conexión/conflicto, búsqueda con resultado, lector original/+1/−1 y acordes ocultos, editor nuevo/existente y hojas. Incluye confirmación de borrado y «Elección guardada». |
| Conflicto de sincronización | Contrasta tono, tempo y notas de las dos copias; indica si cambia letra/acordes; conservar local, usar Turso o decidir después. |
| Descarga por Wi-Fi | «Proyecta encontrado», dirección, recuento previo y descarga; promete revisión de duplicados. |
| Exportar canciones | Biblioteca a JSON o ChordPro; excluye repertorios. |
| Importar canciones | Selector para JSON/ChordPro y texto sobre revisión de títulos coincidentes. |

## Decisiones y huecos

- Usar las capturas claras de móvil, la tablet oscura y la lámina como base Material 3. No hay archivo fuente editable ni especificación de tokens, tipografía o breakpoints; documentar los valores elegidos al implementarlos, sin atribuirlos al diseño original.
- Faltan como referencias específicas móvil oscuro, tablet clara y tablet para el resto de destinos, móvil horizontal, teclado abierto, texto ampliado y barras del sistema reales. No bloquean el diagnóstico; derivar variantes y comprobarlas en la fase correspondiente.
- Faltan el estado «añadir en tono original» (corregir o sustituir la exportación duplicada), repertorio vacío o inexistente al añadir, sin coincidencias, errores de formulario/red/archivo, progreso y resultado parcial, duplicados reales, conflicto con borrado y bloque Wi-Fi completo para introducir el enlace. Mantener el comportamiento vigente donde la referencia no lo define.
- Los textos «Proyecta encontrado», «se enviarán cuando vuelvas» y «se revisan antes de reemplazar» no autorizan presumir descubrimiento, reintento automático de envíos ni reemplazo. Las decisiones de producto están separadas en el [plan](../REDISENO.md).

[ref]: ../../crates/docs/design/referencia/
