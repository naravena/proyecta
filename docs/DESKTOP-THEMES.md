# Temas, directo y escenario — especificación

## Criterios de aceptación

1. El editor permite cambiar colores, fuente, tamaño, negrita, cursiva, interlineado, alineación horizontal/vertical, margen y sombra. Su muestra refleja los cambios sin modificar el directo hasta aplicar; cancelar no cambia nada.
2. Se puede aplicar el tema general o solo a la entrada seleccionada del servicio y guardar una copia con nombre para reutilizarla en otras canciones. Guardar una copia no vincula ni modifica las entradas que ya la usaron. Los ajustes persisten localmente y los datos anteriores siguen siendo legibles.
3. Las salidas públicas, incluidas las asignadas a monitores, muestran el tema aplicado. Los perfiles de pantalla conservan su selección de campos. Preview y directo resuelven su propia entrada, sin compartir accidentalmente el tema seleccionado.
4. «Directo» solo aparece cuando existe una salida pública visible y no está activo el negro global. Cerrar la salida conserva la posición, pero elimina la etiqueta. Reiniciar no abre salidas ni marca un directo antiguo como activo.
5. Cerrar Operador finaliza la aplicación y sus ventanas de proyección/escenario; no quedan salidas huérfanas.
6. Escenario muestra un único bloque de contenido: letra con acordes (si existen) o solo letra, configurable. Permite fuente, tamaño y colores, y ocultar siguiente/notas. Los perfiles de monitores siguen siendo independientes; cuando incluyen acordes, estos sustituyen la letra repetida. Nunca se entregan notas o avisos privados a público.

## Diseño y verificación

- Rust valida y persiste temas, copias nombradas y configuración de escenario. Tauri adapta comandos; frontend edita borradores y presenta los valores.
- Compatibilidad aditiva mediante valores predeterminados; no se modifican migraciones ni servicios remotos.
- Pruebas Rust: validación, compatibilidad, copia independiente y rechazo atómico. WebView2 real: edición/cancelación, aplicación y reutilización, etiquetas al cerrar, escenario y cierre del operador con salidas abiertas.
- La aceptación física en distintos monitores y la distribución siguen siendo controles separados.
