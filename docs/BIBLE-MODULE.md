# Módulos bíblicos locales

Para probar la importación sin Internet, usa [este módulo ficticio](example-bible-module.json).

Proyecta puede importar módulos bíblicos JSON guardados en el equipo. La aplicación no descarga textos ni incluye traducciones que puedan tener derechos de autor. Importa únicamente una traducción que tengas derecho a utilizar.

Guarda el archivo en UTF-8. El identificador `id` es opcional; si no aparece, Proyecta lo genera al importar. Los nombres de libros deben coincidir con el nombre que se escriba en la referencia.

```json
{
  "name": "Traducción local",
  "books": [
    {
      "name": "Libro de ejemplo",
      "chapters": [
        {
          "number": 1,
          "verses": [
            { "number": 1, "text": "Texto de muestra para validar el módulo." },
            { "number": 2, "text": "Segundo versículo de muestra." }
          ]
        }
      ]
    }
  ]
}
```

Este formato anterior sigue disponible bajo «Módulos Proyecta anteriores». Sus referencias de un capítulo, como `Libro de ejemplo 1:1-2`, conservan el comportamiento previo. No se convierte ni elimina automáticamente ningún módulo anterior.

## OSIS JSON (Desktop)

En **Biblia → Importar traducción**, elige el JSON OSIS local en UTF-8.
Se admite la estructura exportada con osis/osisText, osisRefWork, header,
div, chapter y verse; no es un lector de OSIS XML o USFX. La importación
valida toda la traducción antes de escribir, es transaccional e idempotente
para el mismo contenido y conserva texto e identificadores originales.

Las traducciones OSIS, el índice FTS5 y el historial de los últimos 20
pasajes se guardan en bible.sqlite3 en los datos privados de Desktop,
separado de canciones, servicios y nube. Para respaldarlo, cerrar Proyecta.
La eliminación de una traducción quita su índice e historial, no las
diapositivas ya incorporadas a servicios.

Selecciona traducción, libro y capítulo o busca por texto o referencia (por
ejemplo Jn 3:16-18). La búsqueda textual ignora tildes y mayúsculas.
Los rangos incompletos generan un error para evitar proyecciones parciales
sin aviso. Selecciona uno o varios versículos, compara con otra traducción
por el mismo ID OSIS y revisa la vista previa. Ctrl+F enfoca el buscador;
Enter busca y Ctrl+Enter proyecta la selección. Los controles fijos de
directo conservan anterior/proyectar/siguiente. Añadir al servicio cambia
preview, no el directo; Proyectar es explícito. Los textos largos se
dividen sin descartar caracteres. Las diapositivas llevan su referencia y
traducción y siguen el motor y los temas existentes, incluidas las vistas
LAN autorizadas; no se transmite el archivo de la Biblia por LAN.

### Auditoría del archivo del propietario (sin distribución)

NTV.json (SHA256 7018e766d2d5661e5cfe1527de509267916330d230f896dcb3e81c27a034c1ff):
66 libros, 1.040 capítulos y 28.760 versículos con IDs concordantes y
sin duplicados. Faltan 149 capítulos: Ps.2–Ps.150. Ps.1 contiene 176
versículos con los identificadores que declara el archivo. No se corrigen
ni reasignan automáticamente. Se detectaron 17 capítulos con huecos en la
numeración de versículos: diagnóstico, no reconstrucción del texto.
La prueba local D8 abre el archivo por ruta, usa SQLite en memoria y no
lo incorpora a Git, CI, staging ni instaladores. Verificar los derechos
antes de cualquier distribución.
