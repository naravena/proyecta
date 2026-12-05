# Proyecta — hoja de ruta de funciones

Todas las funciones de esta lista forman parte del alcance acordado. Se implementarán por entregas pequeñas y verificables; no se marcará ninguna como terminada hasta que su comportamiento exista en Windows.

## Principios

- La biblioteca, los servicios y la proyección deben funcionar sin Internet.
- Las funciones web sirven en la red local; no implican dependencia de nube.
- Las notas y avisos privados de escenario nunca se publican en la salida del proyector.
- Los textos bíblicos deben proceder de traducciones que el usuario pueda usar legalmente. Proyecta admitirá módulos locales para conservar el funcionamiento offline.
- Las integraciones externas, como SongSelect, serán opcionales y no bloquearán el uso local.
- Priorizar estabilidad y recuperación de la salida en vivo antes de sumar capas de producción complejas.

## Entregas

### 1. Control LAN y escenario web — prioridad inmediata

Estado: primera implementación en el código; pendiente de validación manual desde móvil/tablet en la red local de Windows.

- Arranque y parada explícitos del servidor local desde Proyecta.
- Mostrar la dirección local y un método sencillo de emparejamiento para móvil/tablet.
- Controlar vista previa, directo, avance/retroceso, pantalla negra y avisos desde navegador.
- Mostrar letra actual, siguiente diapositiva/elemento, acordes y notas privadas en la vista de escenario web.
- Separar los permisos y destinos para que el público nunca reciba notas o indicaciones privadas.
- Seguir operando en el PC si no hay Wi-Fi ni red local.

### 2. Temas visuales

- Editor de temas con fuente, tamaño, color, alineación y fondo.
- Temas reutilizables para canciones, textos, pasajes bíblicos e imágenes.
- Tema predeterminado legible y vista previa antes de aplicarlo.

### 3. Imágenes, audio y vídeo

- Añadir imágenes a un servicio y como fondo de diapositiva.
- Reproducir audio/vídeo local sin depender de páginas o recursos remotos.
- Mantener controles de avance y salida accesibles durante la reproducción.
- Conservar medios locales al guardar/abrir servicios o indicar claramente cuándo falta un archivo.

### 4. Biblias offline

- Buscar libros, capítulos, versículos y rangos de versículos.
- Añadir pasajes al servicio y dividirlos en diapositivas con el tema seleccionado.
- Importar módulos locales de traducciones autorizadas; no descargar textos protegidos automáticamente.

### 5. Varias salidas y diseños por pantalla

- Elegir monitor para proyección, escenario y otras salidas.
- Duplicar una salida o mostrar contenido distinto en cada pantalla.
- Asignar capas/diseños a cada salida sin filtrar contenido privado al público.
- Mantener primero fiable la salida principal; ampliar el número de salidas después.

### 6. Historial e informes

- Registrar fecha, servicio, canción y veces que se proyectó.
- Consultar y filtrar el historial local.
- Informes de canciones más y menos utilizadas y exportación sencilla.

### 7. Programación de equipos

- Registrar miembros y funciones.
- Asignar participantes a servicios y consultar el calendario.
- Mantener los datos del equipo en el PC; sincronización remota queda fuera de esta entrega.

### 8. Automatización e integración de equipos

- Macros para agrupar acciones repetitivas.
- Control MIDI/OSC primero; valorar DMX y timecode después de estabilizar el modelo de acciones.
- Mostrar y registrar qué acción se disparó y permitir detener automatizaciones.

### 9. Importación opcional de canciones

- Adaptador opcional para SongSelect u otros catálogos con credenciales y permisos válidos.
- Importar a la biblioteca local para que las canciones ya guardadas sigan disponibles sin Internet.
- No automatizar el acceso ni la descarga desde sitios que no autoricen esa integración.

## Orden de trabajo recomendado

1. Control LAN y escenario web.
2. Temas visuales.
3. Imágenes y vídeo local.
4. Biblias offline.
5. Varias salidas.
6. Historial e informes.
7. Programación de equipos.
8. Macros y control MIDI/OSC.
9. Integraciones de catálogos.

Las entregas 1–4 completan el uso de culto que ya definimos. Las siguientes amplían Proyecta hacia producción en vivo y administración del equipo.
