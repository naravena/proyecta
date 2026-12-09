# Referencias del rediseño

## Inventario · fase 0 (2026-12-08)

La ruta solicitada `docs/design/referencia/` no existe en la base `2e7e6b6`.
Se localizaron y revisaron visualmente **14 PNG** en
`crates/docs/design/referencia/` del checkout original, dentro de una carpeta
**no versionada del usuario**, conservada sin mover, editar ni añadir a Git.
Estos archivos no se transfirieron al worktree aislado. Las rutas de esta tabla
son relativas a la raíz del checkout original, no a este documento.

| Archivo en `crates/docs/design/referencia/` | Dimensiones | Pantalla, panel o estados observados |
| --- | --- | --- |
| `01 · Canciones.png` | 412 × 917 | Búsqueda, Todas/En repertorios, importar/exportar, filas con tono y menú, alta flotante, navegación inferior |
| `02 · Lector.png` | 412 × 917 | Metadatos, original, ±1/restaurar, acordes, tamaño, secciones/notas, añadir a repertorio |
| `03 · Editor.png` | 412 × 917 | Editar existente/Nueva canción, metadatos, ChordPro, notas, cancelar/guardar |
| `04 · Repertorios.png` | 412 × 917 | Selección, nombre/fecha, local, aparición repetida con tono propio, asa de orden, quitar/añadir |
| `05 · Conectar.png` | 412 × 917 | Sin conexión, pendientes/conflicto, Turso, guardar ajustes/sincronizar, acceso Wi-Fi |
| `06 · Lector tablet · Oscuro.png` | 1200 × 917 | Rail, repertorio y lector simultáneos, selección, tonos, anterior/siguiente, tema oscuro |
| `Acciones de canción.png` | 412 × 917 | Panel inferior: editar, añadir a repertorio, exportar una canción, eliminar, cerrar |
| `Añadir a repertorio.png` | 412 × 917 | Destino, guardar tono actual, nueva aparición aunque ya exista, confirmar/cancelar |
| `Añadir canción original.png` | 412 × 917 | También muestra interruptor activo y Do♯ (+1 st), no el estado original anunciado por el nombre |
| `Componentes · Proyecta Ensayo.png` | 4464 × 3686 | Controles 48 dp; lector original/±1, acordes ocultos, letra ampliada; búsqueda con resultado; banners offline/pendiente/conflicto; eliminar; elección de conflicto guardada; editor nuevo/existente; paneles |
| `Conflicto de sincronización.png` | 412 × 917 | Comparación local/Turso (tono, BPM, notas), conservar/usar remoto/decidir después |
| `Descarga por Wi-Fi.png` | 412 × 917 | PC encontrado, IP/puerto, conteo previo, descargar/cancelar; anuncia revisión de duplicados |
| `Exportar canciones.png` | 412 × 917 | Biblioteca sin repertorios, JSON o ChordPro, cancelar |
| `Importar canciones.png` | 412 × 917 | Elegir ChordPro/JSON, cancelar; anuncia revisión de títulos antes de sobrescribir |

## Decisiones

- Los PNG son evidencia visual local, no una especificación de negocio ni una prueba de implementación. Véanse diferencias y fases en [REDISENO](../REDISENO.md).
- Mantener persistencia, contratos Rust y campos existentes: el editor diseñado omite «acordes generales», pero la aplicación los admite; no eliminarlos por omisión visual.
- No copiar promesas de revisión de duplicados, reenvío automático o detección de PC sin resolver primero sus diferencias funcionales.
- Confirmar el estado original frente al transportado en los dos paneles de añadir; no inferirlo del nombre del PNG.
- Canciones, fechas, conteos y URL del diseño son ejemplos, no datos que deban sustituir el cancionero o la conexión real.
- No se modifica [AGENTS.md](../../AGENTS.md): ya contiene las reglas permanentes pertinentes de arquitectura, seguridad, validación y alcance; estas decisiones específicas permanecen en la documentación.

## Faltantes e incertidumbres para fase 1

- [ ] Acordar y versionar las referencias en `docs/design/referencia/` o documentar otra ubicación canónica. Un clon limpio no permite reproducir hoy la comparación; no mover archivos del usuario implícitamente.
- [ ] Aportar variante realmente original de «Añadir canción original» o confirmar duplicación.
- [ ] Completar claro/oscuro y teléfono/tablet por pantalla: solo hay un lector tablet oscuro. Faltan teléfono horizontal, teclado abierto, texto ampliado fuera del lector y áreas de sistema.
- [ ] Definir vacíos, búsqueda sin resultados, carga, error de apertura/guardado, token inválido/caducado, solo lectura, conflicto con borrado remoto y fallos de archivo/LAN. El código contempla algunos; las imágenes no bastan para todos.
- [ ] Acordar tipografía/licencias, iconos y valores exactos de tokens: los PNG no suministran medidas ni contraste fiables como especificación.
- [ ] Acordar arrastre y alternativa accesible, pérdida de borradores al salir, filtro En repertorios, exportación individual y significado de Guardar ajustes sin red.

Estas carencias no impiden el diagnóstico. La fase 1 se ejecutó después por
petición expresa: su base y decisiones están en [REDISENO](../REDISENO.md).
No resuelve ni inventa las variantes específicas que siguen faltando.


La [revisión inicial de main](DIAGNOSTICO_MAIN.md) se conserva íntegra como
evidencia histórica de inventario y diagnóstico, sin reemplazar este plan vigente.
