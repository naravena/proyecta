# LAN directo del director v1 — contrato de diseño S7.3

Navegación automática y arbitraje ratificados. El rol director usa una clave LAN distinta de Control y Escenario. Este contrato no amplía la API de sincronización HTTPS ni el permiso de los enlaces LAN existentes.

## Sesión y mensajes

Desktop emite la identidad de sesión al iniciar el directo y mantiene su revisión de ejecución. La autorización se comprueba por operación y sesión activa, no por el nombre o rol que declare un cliente. Una capacidad de director musical se limita a ese directo; un visor o mando público no obtiene dicha capacidad.

| Mensaje | Campos de diseño |
| --- | --- |
| Orden | `sessionId`, `commandId` (UUID), `connectionEpoch`, `expectedRevision` (decimal en texto), tipo y argumentos específicos |
| Navegación | Identificador de la aparición y de la sección o diapositiva de destino; no usar solo el identificador de canción, porque puede repetirse |
| Resultado | `applied`, `duplicate`, `stale`, `forbidden`, `inactiveSession` o `stopped`; revisión aplicada cuando corresponda y revisión vigente |
| Estado | Sesión, revisión, posición, negro, parada y último cambio aceptado. El actor lo deriva Desktop. El operador y las interfaces autorizadas ven el responsable; la salida pública no recibe identidad privada ni campos musicales |

Procesar autorización, comprobación de revisión, mutación y registro de idempotencia como una única transición. Repetir la misma orden autorizada dentro de su conexión vigente devuelve el resultado previo sin aplicar otro cambio; el mismo identificador con otro contenido se rechaza. Una nueva conexión obtiene estado completo y un nuevo identificador de conexión. El cliente descarta acciones sin confirmar al perder la conexión y espera estado vigente antes de admitir otra acción. No usa hora del cliente para prioridad.

Una navegación aceptada actualiza la posición compartida; la edición musical mantiene esa posición y modifica solo las vistas musicales autorizadas. Reordenar secciones futuras mantiene la identidad de la diapositiva actual. Preview, lectura personal y actualizaciones de nube no producen órdenes. Las distintas vistas derivan de la misma revisión de Desktop; una edición musical no se envía al canal público.

## Rutas

- POST /api/director/session abre una conexión y devuelve su época; GET /api/director/state lee el estado sin cambiarla. Incluyen sesión, revisión, parada, responsable y snapshot privado autorizado.
- POST /api/director/action usa entryId y slideIndex, con change opcional. Por defecto es navigate; music acepta chart ChordPro y/o targetKey; futureOrder acepta slideIds como permutación exacta de las diapositivas futuras de la aparición activa.
- HTTP 200 devuelve duplicate y appliedRevision. HTTP 409 devuelve code y la revisión vigente; HTTP 403 rechaza una credencial o un rol ajeno. Estas rutas no se autorizan con claves de Control ni de Escenario.

## Arbitraje operador/director — ratificado

- Desktop procesa las órdenes por revisión. Con la misma revisión base gana la primera transición válida; la otra recibe `stale` y no se reintenta automáticamente. El operador puede enviar una orden manual nueva sobre el estado vigente. No hay ventana de espera, toma de control ordinaria ni confirmación para la navegación del director.
- Negro y parada del operador tienen precedencia sobre navegación. El negro permanece aunque cambie la posición musical; la parada invalida el turno de mando remoto y no admite navegación del director hasta una reanudación explícita del operador. Ninguna orden musical activa o levanta esos controles.
- Sustituir el servicio inicia otra sesión de dirección, detenida hasta que el operador la reactive. El mando antiguo no puede escribir sobre el nuevo servicio.
