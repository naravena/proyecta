# SPEC-SONG — Cancionero, acordes y transposición

Estado: decisiones S7.2 ratificadas; evidencia automatizada local disponible, aceptación física pendiente.

**Alcance:** Desktop, Ensayo y API.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-SONG-001 | observado | La transposición conserva letra, formato compatible y acordes con bajos o extensiones; cambiar el tono de lectura no reescribe el original. | QA-CAN-001, QA-CAN-002, QA-CAN-003, QA-CAN-009, QA-CAN-010, QA-OFF-010 |
| REQ-SONG-002 | observado | El cancionero local permite crear, buscar y leer sin duplicar envíos ni mostrar resultados obsoletos. | QA-CAN-007, QA-CAN-008 |
| REQ-SONG-003 | observado | Las propuestas anteriores se conservan en solo lectura y su reutilización explícita crea una revisión nueva, sin sustituir el historial. Las revisiones publicadas y referencias históricas se protegen frente a papelera y purga. | QA-CAN-004, QA-CAN-005, QA-CAN-006, QA-CAN-011 |
| REQ-SONG-004 | confirmado | El administrador y el proyeccionista pueden crear canciones del catálogo de la iglesia y modificar su letra y estructura compartidas. Las canciones que crea el proyeccionista se dan de alta sin acordes. El proyeccionista no puede editar acordes ni tonalidades en ese rol. La biblioteca propia queda fuera de esta restricción. | QA-CAN-015, QA-SIN-017 |
| REQ-SONG-005 | confirmado | Ajustar el tono para intérpretes no cambia el tono base, la letra ni la salida pública. El ajuste es visible para los integrantes que lo usan y en la salida de escenario, no en la proyección pública. | QA-CAN-012, QA-CAN-013 |
| REQ-SONG-006 | confirmado | Se puede guardar un tono por cantante y canción sin sustituir el de otro cantante. Se puede consultar el historial de canciones, cantantes y tonos asociados. Una preferencia guardada no confirma por sí sola una interpretación. | QA-CAN-013, QA-CAN-017 |
| REQ-SONG-007 | observado | Se mantienen las reglas actuales de papelera, restauración y purga con las protecciones históricas existentes. La propuesta de cambiar la gestión ordinaria no fue aprobada. | QA-CAN-011 |
| REQ-SONG-008 | confirmado | Las variantes de acordes y tonalidad coexisten por canción y miembro autor; ninguna es el arreglo oficial. Un integrante puede editar su variante musical y copiar voluntariamente la de otro a la suya sin modificar la variante de origen ni la letra o estructura compartidas. El rol proyeccionista no concede edición musical. | QA-CAN-012, QA-CAN-014, QA-CAN-016 |
| REQ-SONG-009 | confirmado | El administrador puede tomar como base el trabajo musical de un integrante para actualizar la canción original. La decisión es expresa y no elimina ni reemplaza las versiones de miembro. | QA-CAN-016 |
| REQ-SONG-010 | confirmado | El proyeccionista solo puede borrar canciones creadas por él y debe confirmar el borrado en un segundo paso. Solo el administrador puede borrar canciones creadas por el administrador. | QA-SIN-017 |

## Evidencia y límites

[Núcleo musical](../../crates/core-engine/src/rehearsal.rs), [acciones de API](../../apps/api/src/sync/songbook.ts) y [contrato](../../contracts/README.md).

## Ratificación S7.2

- **Visibilidad y copia (1A):** el autor y los integrantes activos con grupo común pueden consultar la variante; un integrante autorizado puede copiarla a su propia variante. Un administrador sin grupo común necesita permiso explícito del autor. No se concede acceso entre iglesias ni edición de una variante ajena.
- **Estructura (2A):** se puede publicar la letra aunque una línea con acordes cambie o desaparezca. Conservar el arreglo anterior y marcar los acordes afectados para recolocación explícita: nunca desplazarlos automáticamente a otra línea.
- **Adopción (4A):** incorpora como conjunto acordes, ubicación y tonalidad; no toca letra, estructura, tempo ni compás. El administrador revisa los cambios y confirma expresamente; la variante fuente y los arreglos fijados se conservan.
- **Tono por cantante y ocasión (6C, 7):** cada cantante tiene su tono por canción y puede elegir otro al cantarla, incluso de una semana a otra. El cantante, el director de su grupo y el administrador de la iglesia pueden guardar la preferencia; registrar quién hizo el cambio. El repertorio fija el tono por aparición, no un tono global para toda la lista; si intervienen varias voces, no deducir automáticamente el tono ni sobrescribir sus preferencias: conservar la selección explícita de la aparición que ya contempla REQ-REP-004. Elegir un tono para la ocasión no cambia la preferencia por sí solo ni registra una interpretación.
- **Bajas y papelera (8A, 9B):** la canción de un antiguo integrante sigue en catálogo con autoría intacta y solo el administrador puede retirarla. Se mantiene la gestión ordinaria vigente de papelera, restauración y purga, respetando las protecciones de historial existentes.
- **Propuestas anteriores (10A):** conservarlas consultables; una pendiente solo puede reutilizarse mediante acción explícita. No mantener su flujo anterior de aprobación ordinaria ni migrarlas automáticamente a variantes u originales.

## S7.2-A — Diseño técnico preliminar

- Mantener `songs` como identidad estable por iglesia y `song_revisions` como formato histórico de lectura. Hoy cada revisión contiene un `Song` completo; repertorios fijados e interpretaciones ya referencian esas revisiones. No reescribirlas ni derivar el creador de una canción de quien firmó una revisión: dejar la autoría histórica sin determinar cuando no exista evidencia.
- Propuesta técnica: versionar letra/estructura y composición original por separado; conservar la revisión completa compatible como proyección de ambas para lectores y referencias existentes. Una variante tiene identidad por iglesia, canción y miembro autor, historial inmutable y revisión de estructura explícita. Una copia guarda la referencia a la revisión fuente, no un enlace que se actualice. No incluir contenido privado en el feed general de la iglesia ni asumir que filtrar solo en la interfaz es suficiente.
- El formato actual ya tiene UUID de diapositiva, pero el editor Rust vuelve a crearlos al construir las diapositivas. No permiten inferir correspondencia entre revisiones anteriores. Para nuevas escrituras, conservar UUID explícitos de sección y línea cuando haya identidad conocida; no emparejar por índice ni por coincidencia de texto en líneas repetidas. Mantener el arreglo anclado a su revisión original cuando no se pueda demostrar la correspondencia.
- Mantener seis valores independientes: tono del original, de variante, preferencia cantante/canción, tono temporal del lector, tono de aparición y tono histórico. El historial ya almacena un tono nullable por interpretación y participantes; falta verificar la identificación explícita del cantante y la consulta autorizada. No registrar interpretaciones a partir de una preferencia ni de la proyección. La autoría de una variante no identifica al cantante.
- Antes de activar escrituras: migraciones aditivas con claves compuestas por iglesia, referencias inmutables e idempotencia existente; probar actualización interrumpida y lecturas antiguas. Mantener `Song` v1 para importaciones y biblioteca propia; evolucionar los contratos de colaboración sin cambiar el significado de `song.sync` para clientes instalados por accidente. La validación y transformación musical pertenece al núcleo Rust, con los adaptadores usando el mismo modelo.

## Ratificación S6 — bloque 2

Fuente: decisiones explícitas del usuario en la revisión de cancionero.

- **REQ-SONG-004:** hoy la API permite edición oficial directa por integrantes y conserva propuestas. S7 debe alinear permisos de servidor y clientes con la nueva política, incluida la excepción expresa de edición de letra y estructura para proyección. No se decidió borrar propuestas existentes ni su historial. Esta decisión cambia el flujo ordinario descrito en los ADR anteriores.
- **REQ-SONG-005 y REQ-SONG-006:** el tono personal, el tono de una aparición y el tono de una interpretación registrada son conceptos distintos. El tono personal existente no acredita un registro consultable por cantante y canción. Quedan por decidir quién puede guardar tonos ajenos, cómo se determina el tono de una aparición con varios cantantes y en qué momento se registra el tono histórico. No se infiere una interpretación a partir de proyectar.
- **REQ-SONG-007:** papelera sin purga ordinaria es la opción preferida, pendiente de confirmación definitiva. La ruta excepcional actual y la retención no cambian en S6.


## Aclaración posterior en S6 — bloque 3

La versión por miembro puede cambiar acordes, no solo transponer. La autoría de
la variante y el cantante asociado al tono histórico no se presuponen iguales.
Copiar no crea un vínculo que actualice la variante de destino automáticamente.
Quedan abiertos los conflictos de una misma variante desde varios dispositivos,
el alcance de la visibilidad entre grupos y qué ocurre si cambia la estructura
base de una canción con arreglos existentes. La aplicación de una corrección
al directo se decide en el bloque de proyección; no se presume.

## Aclaración posterior en S6 — bloque 4

La adopción administrativa de un aporte musical no obliga a los integrantes a
sustituir sus variantes ni cambia una lista ya fijada. Falta precisar qué campos
del original se actualizan al adoptar el aporte. El borrado autorizado no da por
aprobada la purga irreversible ni define el tratamiento de canciones creadas por
un proyeccionista anterior.
