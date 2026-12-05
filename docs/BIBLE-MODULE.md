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

Por ahora el selector admite referencias de un solo capítulo, por ejemplo `Libro de ejemplo 1:1` o `Libro de ejemplo 1:1-2`. Cada versículo del rango se convierte en una diapositiva. Los formatos OSIS, USFX y otros formatos comerciales todavía no se importan directamente; conviértelos a esta estructura JSON.
