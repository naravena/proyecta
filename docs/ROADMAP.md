# Hoja de ruta de Proyecta

El alcance acordado se implementará por bloques. «En el código» no significa que una función esté lista: cada bloque necesita pruebas automáticas donde tengan sentido y validación manual en Windows antes de darse por terminado.

## Principios

- La biblioteca, los servicios y la proyección deben funcionar sin Internet.
- Las funciones web sirven dentro de la red local y no dependen de la nube.
- Las notas e indicaciones privadas de escenario nunca se envían a la salida pública.
- Las traducciones bíblicas deben ser legales para el usuario; Proyecta no descarga textos protegidos.
- Las integraciones externas son opcionales y no bloquean el uso local.
- La prioridad es conservar una salida en directo estable y recuperable.

## Estado por entregas

### 1. Control LAN y vista de escenario

**Código implementado; falta validar el uso real en Windows y en un segundo dispositivo.** El usuario ya probó el control LAN y reportó que funciona parcialmente.

- Iniciar y detener el servidor desde Proyecta.
- Compartir enlaces de control y escenario para la misma red local.
- Controlar vista previa, directo, avance, retroceso, pantalla negra y avisos.
- Mostrar letra actual, siguiente diapositiva, acordes y notas privadas.
- Excluir notas privadas, biblioteca e imágenes de los estados transmitidos al mando.
- Comprobar el flujo sin Internet y el comportamiento cuando no hay red.

### 2. Temas visuales

**Primera versión implementada; falta validación visual y ampliar la reutilización.**

- Cambiar fondo, texto, fuente, tamaño y alineación de la proyección.
- Mantener una vista legible en los distintos monitores.
- Pendiente: guardar varios temas con nombre y asignarlos a canciones, textos, pasajes e imágenes.

### 3. Imágenes, audio y vídeo

**Importación local y reproducción básica implementadas; falta prueba visual y mejor portabilidad de medios.**

- Añadir PNG, JPEG, WebP y GIF como elementos de servicio o fondos.
- Guardar las imágenes dentro del archivo `.lumen` para que el servicio sea portable.
- Añadir audio y vídeo locales con controles del reproductor.
- Los archivos de audio/vídeo se guardan en la carpeta local de medios y el servicio conserva su ruta. Si se abre en otro equipo y falta el medio, Proyecta debe avisarlo; aún no los empaqueta dentro de `.lumen`.
- Pendiente: probar códecs y controles durante una proyección real.

### 4. Biblias sin conexión

**Importación JSON y referencias de un capítulo implementadas; faltan formatos y validación manual.**

- Importar módulos JSON locales de traducciones que el usuario puede utilizar legalmente.
- Añadir referencias como `Juan 3:16-18`; cada versículo se convierte en una diapositiva.
- Pendiente: importar formatos bíblicos comunes, elegir temas, referencias entre capítulos y pruebas con módulos completos.
- No se distribuye ninguna traducción bíblica con la aplicación.

### 5. Varias salidas y diseños por pantalla

**Pendiente.**

- Elegir monitor para proyección y escenario.
- Duplicar contenido o mostrar contenido distinto en cada salida.
- Mantener las notas privadas fuera de las salidas públicas.

### 6. Historial e informes

**Conteo local básico implementado; faltan filtros y exportación.**

- Registrar cuándo una canción pasa al directo.
- Consultar las canciones más utilizadas.
- Pendiente: filtrar por fechas/servicio y exportar informes.

### 7. Programación de equipos

**Pendiente.**

- Registrar miembros y funciones.
- Asignar participantes a servicios y consultar un calendario local.
- Mantener los datos en el PC; no incluir sincronización remota por ahora.

### 8. Automatización e integración de equipos

**Pendiente.**

- Crear macros para agrupar acciones repetitivas.
- Añadir control MIDI/OSC y, después, valorar DMX y timecode.
- Mostrar qué acción se ejecutó y permitir detener automatizaciones.

### 9. Importación opcional de canciones

**Pendiente.**

- Evaluar adaptadores de catálogos como SongSelect solo cuando el proveedor lo autorice y existan credenciales válidas.
- Importar canciones a la biblioteca local para que sigan disponibles sin Internet.

## Orden recomendado

1. Terminar y validar LAN, escenario y proyección en Windows.
2. Validar imágenes, temas, audio y vídeo.
3. Completar módulos bíblicos y el manejo de medios de los archivos `.lumen`.
4. Añadir varias salidas.
5. Ampliar informes.
6. Incorporar programación de equipos.
7. Añadir macros y MIDI/OSC.
8. Revisar integraciones autorizadas de catálogos.
