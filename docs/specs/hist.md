# SPEC-HIST — Historial e interpretaciones

Estado: S7.6-A ratificado (`1B–9B`) y bloque 6 de S6 ampliado.

**Alcance:** Separación estricta entre historial local de proyección, repertorios previstos/publicados, servicio activo, preferencias personales de tonalidad e historial musical compartido de interpretaciones confirmadas y sus estadísticas deterministas.

## Requisitos y aceptación

| ID | Estado | Comportamiento verificable | Escenarios |
| --- | --- | --- | --- |
| REQ-HIST-001 | observado | El historial local distingue apariciones y no contabiliza cada diapositiva como una nueva canción. | QA-REP-001, QA-REP-007 |
| REQ-HIST-002 | confirmado | Una interpretación requiere confirmación explícita independiente de proyectar o publicar; puede registrarse sin proyección previa y admite confirmaciones manuales por aparición desde repertorio o improvisadas. | QA-HIST-001, QA-HIST-002, QA-HIST-008, QA-HIST-009, QA-HIST-010 |
| REQ-HIST-003 | confirmado | Una confirmación sella instantánea histórica inmutable (evento, tipo `service/rehearsal/meeting/other`, zona horaria, título/revisión de canción, participantes, partes normalizadas, cantantes, director opcional, tono real y modulaciones), admite repeticiones legítimas y solo se corrige anulando sin borrar el registro original ni reescribir el pasado. | QA-REP-010, QA-HIST-001, QA-HIST-002, QA-HIST-003, QA-HIST-008 |
| REQ-HIST-004 | confirmado | Las interpretaciones se registran manualmente, una por aparición real (individual o por lotes manuales tras revisar apariciones). Proyectar, avanzar diapositivas o publicar nunca genera ni precarga confirmaciones. | QA-HIST-001, QA-HIST-002, QA-HIST-009 |
| REQ-HIST-005 | confirmado | Cada interpretación registra cantantes explícitos y el tono realmente usado (`performedKey` + `keyChanges` opcionales); si no se conoce, se muestra como desconocido. Cambios posteriores de preferencias, catálogo, nombres o bajas no reescriben el historial ni estadísticas pasadas. | QA-CAN-017, QA-HIST-001, QA-HIST-002, QA-HIST-005, QA-HIST-009, QA-HIST-010 |
| REQ-HIST-006 | confirmado | Un integrante autorizado del grupo puede confirmar interpretaciones. Puede anular (y emitir corrección vinculada `supersedesPerformanceId`) el autor que registró, o un director o administrador autorizado; la anulación conserva el registro original con motivo y autor. | QA-REP-010, QA-HIST-003, QA-HIST-006 |
| REQ-HIST-007 | confirmado | El historial confirmado se consulta paginado dentro de la iglesia/grupo (con vista consolidada de iglesia exclusiva para `admin`), separado del historial local de proyección, con filtros combinables, distinción explícita de pendientes offline y estadísticas deterministas sin IA ni exportación ni caducidad automática. | QA-HIST-001, QA-HIST-004, QA-HIST-005, QA-HIST-006, QA-HIST-007, QA-HIST-008, QA-HIST-009, QA-HIST-010, QA-HIST-011, QA-HIST-012 |

## Evidencia y límites

La paginación también recorre toda la caché autorizada y la cola visible sin
conexión. Cambiar los filtros vuelve a la primera página; las estadísticas
abarcan todo el periodo filtrado, no solo la página visible. En «días desde
la última», «hoy» es la fecha civil del dispositivo que consulta; la fecha
histórica de cada actuación conserva la zona sellada del evento.
Si aún no hay fecha civil sellada, el núcleo calcula el día a partir de la zona
IANA del evento usando la misma base incorporada en Rust y WASM. Una zona
legada no reconocida conserva el fallback UTC.

[Dominio de historial](../../crates/core-engine/src/history.rs), [Store SQLite](../../crates/songbook-store/src/api.rs), [API `collaboration.ts`](../../apps/api/src/sync/collaboration.ts), [UI compartida](../../apps/shared-web/collaboration.js) y [contratos](../../contracts/README.md).

## Ratificación S7.6 (decisiones 1B–9B)

- **1B · Confirmación guiada + improvisadas:** coexisten alta manual libre (`improvised = true`, `setlistEntryId = null`) y confirmación manual por lotes marcando explícitamente apariciones de un repertorio vinculado/publicado (`setlistId`, `setlistRevision`, `setlistEntryId`). Jamás se precarga ni confirma automáticamente desde proyección o publicación.
- **2B · Cantantes, modulaciones y director:** múltiples `singerIds` explícitos, secuencia opcional `keyChanges` dentro de la misma actuación sin duplicar apariciones, y campo opcional explícito `directorUserId` sin inferirlo jamás como cantante o desde autoría de variante.
- **3B · Eventos e instrumentos:** se añade tipo `meeting` (*Reunión*) junto a `rehearsal` (*Ensayo*), `service` (*Culto*) y `other` (*Otro*); partes/instrumentos conservan sugerencias estándar normalizadas sin impedir partes libres.
- **4B · Corrección inmutable:** «Anular y emitir corrección» crea un nuevo registro sellado con `supersedesPerformanceId` apuntando al registro anulado con motivo y autor, preservando intactos ambos documentos.
- **5B · Alcance y offline:** miembros/directores consultan el grupo activo; solo `admin` puede consultar vista agregada por iglesia respetando permisos de banda. Confirmaciones y anulaciones encoladas sin red se marcan explícitamente como **«Pendiente de confirmación del servidor»** separadas de las confirmadas y nunca se exportan en copias locales S7.5.
- **6B–9B · Definiciones formales de estadísticas deterministas (cero IA):**
  1. **Universo válido:** interpretaciones selladas (`sealed_at IS NOT NULL`, `pending = false`) no incluidas en `performance_voids`.
  2. **Repeticiones legítimas:** cada aparición confirmada válida suma `1` aunque ocurra varias veces en un mismo evento o canción.
  3. **Cantantes e instrumentos:** cada aparición suma `1` al total de la canción/evento y `1` a cada cantante confirmado; por instrumento cuenta apariciones únicas `(performanceId, partNormalizado)` sin multiplicar el total global de actuaciones.
  4. **Tonos por cantante y desconocidos:** la moda tonal excluye `performedKey = null` (*desconocido*), indica recuentos desconocidos aparte y declara explícitamente los empates.
  5. **Calendario y comparativas:** agrupación por fecha local del evento calculada en su `timezone` histórica sellada (tolerante a DST); comparaciones mensuales/anuales solo sobre periodos cerrados o rango seleccionado sin extrapolación.
  6. **Catálogo y previsto vs. real:** el denominador de rotación usa canciones activas no eliminadas distinguiendo *Nunca interpretada* de *Sin historial confirmado*; la comparativa por evento coteja entradas del repertorio vinculado frente a `setlistEntryId` confirmados vigentes, omitidas, improvisadas y diferencias `plannedKey → performedKey`.
