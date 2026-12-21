# F7.3 — staging y transición (sin ejecutar)

## Inspección Turso — 2026-12-10 (parcial, solo lectura)

- WSL accesible; CLI `~/.turso/turso` v1.0.34 instalada fuera del PATH de `sh`.
  Autenticación confirmada mediante `auth whoami` con salida descartada y `db list`.
- Ocho bases visibles: aravena-reformas-wa, attendance-db, music-academy,
  ocr-laura, padel-project-wa, proyecta-dev, rosalba-ingresos y sierra-blanca-consumo.
  Todas figuran como SQLite, grupo default. Ninguna staging identificada.
- Ensayo documenta `libsql://proyecta-dev-naravena.aws-eu-west-1.turso.io`
  en [TURSO.md](../apps/ensayo/docs/TURSO.md). Coincide con el inventario real;
  no acredita la configuración privada actual de cada dispositivo. Las 87 canciones
  citadas allí son evidencia histórica, no un recuento actual.
- **Compatibilidad no determinada**: no se consultaron esquema, tablas, índices,
  relaciones, registro de migraciones ni recuentos reales. La sesión de control
  no aporta credencial SQL y no hay token de base en caché de la CLI ni variables
  TURSO_DATABASE_URL/TURSO_AUTH_TOKEN en el entorno WSL comprobado.
- No se ejecutó `db shell`: [código oficial v1.0.34](https://github.com/tursodatabase/turso-cli/blob/v1.0.34/internal/cmd/db_shell.go)
  (`tokenFromDb`) genera un token cuando no hay uno en caché. Se respeta la
  prohibición de generar tokens; solo se inspeccionaron nombres/tipos de claves
  de configuración, sin imprimir valores secretos. No hubo consultas a otras bases.

### Diferencias y riesgos pendientes

El [migrador](../tools/turso/migrations.mjs) exige historial consecutivo y SHA256
exactos: rechaza tablas sin registro o historial divergente. No fabricar historial
ni aplicar 0001 sobre tablas existentes. Checksums locales, no contrastados con remoto:

| Migración | SHA256 |
| --- | --- |
| 0001_initial.sql | 053e975222fc3c149c551995acdd13ef3f610aaf5b79626cd3c59825e2adc829 |
| 0002_ecosystem.sql | 6a004782c80f891bf4d0026074bddd5189a398bb373685ecc1561627c2c51d77 |
| 0003_passkey_metadata.sql | c6fd38826fffc8c1e08fa788f127259661cb7f29295f4fe5a5e18b310c86eb61 |
| 0004_restricted_song_purge.sql | 0ee52d141991e126899c0fea9d507220233099e49683b8d7a546c6cd2243f630 |
| 0005_collaboration_documents.sql | 9bbe10d32c37f223517e3f6b0470fa294928ae87a399a81790c413ae60edea64 |

0002 incorpora identidad/seguridad/bandas/publicaciones y reconstruye sync_changes:
verificar conservación de secuencias/feed y restricciones. 0003 requiere passkeys e
invitations previas; 0004 sustituye el trigger de borrado de revisiones; 0005 añade
documentos y metadatos colaborativos. Riesgos por verificar: drift, FK huérfanas,
datos incompatibles con CHECK/UNIQUE, actor técnico legado frente a identidad real
y clientes directos que puedan seguir escribiendo durante una transición.

### Plan hacia staging (sin ejecutar)

Reanudar con una credencial SQL **ya existente**, por canal seguro/entorno local,
sin pegarla al chat ni al repositorio. Confirmar base objetivo; consultar metadatos
sqlite_schema (incluidos triggers/views), PRAGMA y schema_migrations, contar filas
por tabla y violaciones FK solo de forma agregada, sin leer contenido personal.
Comparar DDL e historial/checksums con 0001–0005; no basta con los nombres de tablas.
Si falta/diverge historial, diseñar reconciliación/importación explícita en copia,
sin falsear registro ni reescribir migraciones aplicadas.

Tras autorización independiente para recursos/copia: staging aislada sintética,
migraciones versionadas, luego ensayo con clon autorizado protegido/anonimizado.
Comparar IDs, revisiones, tombstones, repertorios, historial, operaciones/feed y
recuentos antes/después; validar integridad, rollback transaccional y restauración.
No apuntar clientes antiguos a staging ni cortar producción. El procedimiento
operativo y sus puertas de autorización siguen debajo.

1. Inspeccionar sqlite_schema y schema_migrations, PRAGMA table_info/index_list/
   foreign_key_list y recuentos agregados sin datos personales. Comparar con
   database/migrations/0001–0005 y checksums del migrador. Registrar diferencias,
   no ejecutar applyMigrations contra producción. No asumir que esquema legado
   coincide con el fixture. Preservar token/transporte antiguo hasta corte autorizado.
2. Crear base/Worker/origen PWA staging separados con autorización de recursos/coste;
   nunca reutilizar URL, claves, usuarios, RP_ID o rutas de producción. Empezar con
   datos sintéticos; copia real requiere autorización y protección/anominización.
3. Configuración modelo existente apps/api/wrangler.jsonc: workers_dev/preview false,
   sin routes ni despliegue automático. Crear config staging independiente con nombre
   y ruta explícitos cuando existan dominios. ALLOWED_ORIGIN exacto HTTPS y RP_ID
   correspondiente; secretos TURSO_DATABASE_URL/TURSO_AUTH_TOKEN/BOOTSTRAP_TOKEN/
   RATE_LIMIT_KEY en almacén Worker, nunca bundle. Clave de MAC estable y separada.
4. Ejecutar dry-run y revisar bundle; autorizar despliegue staging por separado.
   Comprobar CORS origen permitido/denegado/preflight, TLS y ausencia de cache API.
   Paid descartado por presupuesto; medir CPU/RSS/p50/p95/errores, filas leídas/
   escritas/egress, límites 20 operaciones/16 KiB, páginas 100/256 KiB y concurrencia.
   Probar transacción rollback, replay tras ACK perdido, cortes y revocación real.
5. Bootstrap un uso por canal seguro, step-up propietario, passkey y códigos de
   recuperación custodiados fuera del dispositivo. Probar recuperación una vez,
   rotar códigos, vincular dispositivo sin duplicar usuario, revocar sesión y
   comprobar que cola offline no envía al reconectar. No guardar PIN/tokens en logs.

## Checklist física — registrar PASS/FAIL, versión y evidencia

Todo pendiente; WebKit automatizado no equivale a Safari físico.

| Equipos | Ensayo obligatorio |
| --- | --- |
| PC A/B Windows | Instalar/actualizar, reinicio, segundo monitor, preview/live separados, negro, imágenes/audio/vídeo y medios ausentes; LAN sin Internet y sin notas privadas |
| Android 1–4 ARM64 | Upgrade sobre APK original, datos/IDs/sesión, biblioteca/repertorios/tonos, offline/reinicio/reconexión, propuestas/roles/bandas/historial/conflictos |
| iPhone/iPad Safari | Instalar PWA HTTPS, teclado/safe areas, offline/reinicio, almacenamiento, actualización SW, QR LAN separado |
| Todos juntos | Cambios compatibles/conflictivos, revisión publicada estable, revocación offline, propietario recuperado, convergencia sin duplicados y sin alterar servicio activo |

Medir arranque frío/caliente, memoria tras 30 min, tamaño artefactos, sync y CI con
SHA/entorno/datos/iteraciones. Optimizar solo si evidencia demuestra cuello.

## Corte y rollback — autorización explícita pendiente

Congelar escrituras de clientes antiguos, inventariar pendientes/exportarlos, backup
consistente verificado y ensayo clon, validar compatibilidad/identidades. Autorizar
ventana, migración y corte por separado; revocar token directo antiguo en el corte
sin mantener una vía de acceso indebida. Verificar permisos/contadores/integridad y
vinculación al API. No entregar token Turso a clientes nuevos.

Si falla aceptación: detener escrituras y distribución, conservar evidencia/colas,
restaurar backup compatible en entorno separado, reconciliar cambios posteriores y
aprobar retorno. Una credencial revocada no se reactiva silenciosamente. Publicación
por productos independiente, progresiva a probadores antes de producción. No hay
migración, revocación, deploy, hosting ni publicación realizados por este documento.

## Puesta en marcha D1–D6 — estado operativo

- **Destino limpio:** proyecta-ecosystem inicializada a 0005, checksums coincidentes,
  integridad/FK sin errores y protección de eliminación activa. proyecta-dev queda
  intacta. La comparación del esquema antiguo queda como antecedente no verificado,
  no es la estrategia de inicialización seleccionada. No hay cancionero cargado.
- **Worker:** el dry-run de la configuración existente pasa. Primero autenticar
  Wrangler e identificar cuenta, plan y orígenes HTTPS disponibles; no hay dominios
  decididos. Mantener Workers distintos para validación/producción y bases distintas:
  validación sintética aislada; reservar proyecta-ecosystem para datos reales.
  Usar ALLOWED_ORIGIN exacto de cada PWA y RP_ID de su host (o padre válido
  deliberadamente elegido). No reutilizar claves ni sesiones. Mantener URL/token
  Turso, BOOTSTRAP_TOKEN y RATE_LIMIT_KEY en secretos del Worker, distintos por entorno.
  Bootstrap de un uso (token aleatorio de al menos 43 caracteres), MAC estable de al
  menos 32 caracteres, passkey y recuperación bajo control del propietario. Reusar
  sesiones, límites y autorización del código. No derivar secretos del token D1.
- **Coste:** [Workers Standard](https://developers.cloudflare.com/workers/platform/pricing/)
  desde USD 5/mes: incluye 10 M solicitudes y 30 M ms CPU; excesos USD 0,30/M y
  USD 0,02/M respectivamente. Free limita a 10 ms CPU por solicitud y no es el
  objetivo para el KDF existente; conservar el límite configurado y medir
  autenticación en staging. Verificar plan activo y aprobación antes de contratar.
- **PWA:** usar assets estáticos de Cloudflare sobre HTTPS, sin ejecutar un Worker
  por archivo. Mantener /sw.js, /public-assets.js e /index.html revalidables;
  respetar MIME application/wasm y text/javascript. Desplegar conjunto atómico;
  confirmar cabeceras, origen autorizado y API sin caché antes de vincular equipos.
- **Inicialización:** bootstrap propietario en staging sintético, luego iglesia,
  banda y perfiles por API. El SQL en database/imports contiene JSON canónico
  (87 canciones con UUID distintos y 689 bloques); confirmar que es el origen
  elegido y elegir iglesia destino antes de cargar. No ejecutar el launcher legado
  que fija proyecta-dev. Reusar parser y lógica de idempotencia; validar en copia
  conservación de UUID, texto, acordes, tonos y metadatos, dos pasadas sin duplicados
  y visibilidad por snapshot API. Mantener staging sintético; datos reales solo
  tras validar origen/destino y las puertas de aceptación. No hay bootstrap ejecutado.

### D2–D6 — Cloudflare autenticado; staging pendiente de autorización

La cuenta OAuth existente tiene una suscripción Free, cero Workers y cero
proyectos Pages; hay un subdominio workers.dev de cuenta disponible. La única
zona activa no se usará para Proyecta. No hay un despliegue existente que
reutilizar: se reutilizan la cuenta, el subdominio y el código, no la zona.
Staging propuesto: Worker proyecta-api-staging, Pages de subida directa
proyecta-ensayo-staging y base Turso separada con datos sintéticos. Confirmar
los hosts HTTPS asignados antes de configurar ALLOWED_ORIGIN y RP_ID; no
autorizar comodines ni URLs de preview para passkeys.

Los entornos staging y production de Wrangler tienen nombres distintos y
exposición pública deshabilitada por defecto. Ambos dry-run pasan. Este plan anterior de Worker queda sustituido por la decisión de coste cero. En el proveedor validado, verificar
host Pages exacto, configurar variables públicas por entorno y cargar en un
lote los cuatro secretos del Worker por stdin desde un proceso de servidor.
No usar la base reservada proyecta-ecosystem en staging. No habilitar producción.

Ensayo local dirigido (workerd + libSQL local): bootstrap de propietario,
importar las 87 canciones dos veces dentro de su iglesia, leer snapshot
paginado y comparar UUID y JSON completos sin duplicados. PASS. La prueba no
es cloud ni cambia datos remotos. Para datos reales, primero bootstrap en el
destino explícitamente confirmado, luego primera banda/perfiles, importar
durante la ventana sin clientes vinculados y comprobar el snapshot inicial.
El importador histórico apuntado a proyecta-dev no se ejecuta. Solicitar al
propietario el autenticador físico y custodiar la contraseña y recuperación
sin imprimirlas; no reutilizar la credencial local de prueba.

### Presupuesto obligatorio: 0 €/mes

Ver [ADR-003](adr/ADR-003.md). Workers Free no se aprueba para el backend con
el KDF existente; no contratar Paid. Pages Free estático, sin Functions,
reutiliza el paquete y _headers para caché revalidable y MIME WASM/JS. Usar host
pages.dev asignado, HTTPS y CORS exacto una vez conocido; validar en dispositivos
solo tras staging. Supabase Free es el siguiente candidato, no seleccionado
definitivamente; Render Free queda en reserva.

Modelo de tráfico: 2 h/día en primer plano, 30 días, una ronda cada 30 s;
1–3 invocaciones por ronda (pull, posible preflight y margen para push/reintento).
Egress ilustrativo a 4 KiB/invocación; no son métricas cloud. Snapshots de
reconexión y edición intensiva pueden superar esos supuestos.

| Dispositivos | Invocaciones/día | Invocaciones/mes | Egress/mes máximo del modelo |
| --- | ---: | ---: | ---: |
| 5 | 1.200–3.600 | 36.000–108.000 | 0,44 GB |
| 10 | 2.400–7.200 | 72.000–216.000 | 0,88 GB |
| 20 | 4.800–14.400 | 144.000–432.000 | 1,77 GB |

Supabase Free: 500.000 invocaciones/mes, 5 GB de egress; revisar margen real
en el dashboard de la organización antes de habilitar sincronización. A 20
dispositivos el extremo alto usa 86,4 % de la cuota sin otros proyectos.
Workers 100.000 solicitudes/día compartidas; Pages estático no consume
invocaciones. Turso Free publicado: 500 M filas leídas, 10 M escritas y 5 GB
compartidos en el plan; verificar plan, uso y overages de la organización
(Turso no confirmado para este paso). En la API cada petición autenticada
puede escribir rate limits además de la operación; medir filas reales, no
equiparar invocaciones a filas. No conectar si no se puede acreditar coste cero.

Operación: medir a 5/10/20 con lotes y reconexiones; alertar al 70 % y pausar
sync remoto antes del 80 % contando todos los proyectos y crecimiento hasta
el siguiente control. A 20 equipos validar menos de 2 h/día o carga medida
menor antes de admitir el escenario alto. No añadir keep-alives para esquivar
suspensión. Preservar cola, caché y directo offline; cancelar reintentos
operativos durante agotamiento, reanudar tras reset/restauración del proyecto,
vincular de nuevo si se revocó sesión, usar snapshot si caduca cursor y
repetir operaciones con sus UUID. Ninguna ampliación automática ni cobros.

### Supabase Edge Free — staging europeo

CLI oficial 3.6.0 autenticada; una organización visible con un proyecto activo
ajeno. La CLI no confirmó plan ni consumo: Billing/Usage debe acreditar Free,
plaza y margen disponible sin opciones de pago. No usar el proyecto existente.
Preparar un proyecto separado en eu-west-1 y una base Turso staging sintética
solo con cuotas gratuitas comprobadas; no elegir tamaño de pago ni habilitar HA.
No usar proyecta-ecosystem ni proyecta-dev en staging.

1. Desde el repo, Bun frozen y bun run --cwd apps/api build:supabase. El bundle
   generado no entra a Git. La función usa el config de supabase/config.toml.
   Desplegar solo staging apuntando al ref confirmado, con CLI functions deploy
   proyecta --project-ref REF --use-api. No enlazar ni ejecutar db push.
2. Cargar TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, BOOTSTRAP_TOKEN, RATE_LIMIT_KEY,
   ALLOWED_ORIGIN y RP_ID exclusivamente en secretos de la función. Diferenciar
   el token de staging por base; no imprimirlo ni exponerlo en Pages ni cliente.
   Configurar Pages estático con el empaquetado existente; origen HTTPS exacto
   y RP_ID del host asignado. En perfiles nuevos introducir la base API
   https://HOST/functions/v1/proyecta/v1. No convertir perfiles existentes
   automáticamente. No usar anon key ni JWT Supabase en la autenticación v1.
3. Probar CORS, Bearer válido/revocado/falso y cabeceras de IP forjadas,
   bootstrap de un uso, scrypt, step-up, passkeys/recuperación, transacciones y
   replay. Usar cuentas sintéticas y tandas de 1, 5 y 10 concurrentes;
   separar CPU, memoria y latencia. Confirmar que ráfagas de reconexión respetan
   el límite global sin perder cola, y mantener ronda de 30 s. No usar datos
   reales ni publicar si falla una puerta. Verificar límites de CPU alojado
   y el plan antes de ampliar de 10 a un máximo operativo de 20 simultáneos.
4. Tras aceptación sintética, validar importación de 87 canciones por orden
   bootstrap → banda/perfiles → carga idempotente → snapshot. Preparar nuevos
   candidatos nativos desde el SHA validado: los instaladores H6 verifican
   integridad pero solo aceptan la ruta antigua, no el mount directo Supabase.
   APK sigue condicionada a firma original comprobada.

### Staging desplegado — evidencia del 2026-12-10

- PWA: https://proyecta-ensayo-staging.pages.dev/ (Cloudflare Pages Free, solo
  estático). API: https://lntxdblvftapkmxpckly.supabase.co/functions/v1/proyecta/v1
  (proyecto proyecta-staging, eu-west-1). La CLI llama production a la rama
  principal de ese proyecto desechable y aislado; no es producción Proyecta.
- Turso staging: proyecta-staging en el grupo/región existentes, límite 32 MB,
  protección de eliminación activa, 0001–0005 aplicadas solo a esa nueva base.
  Starter, overages desactivados, 10/100 bases, 281 MB/5 GB, 155,9 M/500 M lecturas,
  0,1 M/10 M escrituras compartidas. El contador de ubicaciones ya estaba 7/3
  antes de crear staging; no se añadió ubicación ni grupo.
- Supabase CLI 3.6.0 aceptó la creación sin tamaño de pago ni HA. No se contrató
  nada. Para comprobar margen real y factura, abrir Supabase Dashboard →
  organización → Billing (Subscription/Invoices) y Usage → Edge Function
  Invocations y Egress, incluyendo el proyecto ajeno; mantener Free. Para CPU/
  memoria y errores del entorno, abrir proyecto proyecta-staging → Edge
  Functions → proyecta → Logs/Invocations; no equiparar tiempos siguientes
  a CPU. No ampliar la carga si falta margen.
- Seis secretos aprovisionados solo en la función. Token Turso exclusivo de
  staging con caducidad de 7 días: rotarlo antes de expirar solo desde servidor
  o dejar staging offline. Bootstrap/propietario sintéticos custodiados con
  DPAPI Windows. No copiar datos reales ni compartir esas credenciales.
- Backend alojado: bootstrap, CORS exacto/preflight, Bearer falso y revocado,
  scrypt/refuerzo/login, permisos de miembro, replay de banda con mismo UUID,
  409 con payload divergente, passkey ES256 virtual sin UV rechazada y con UV
  aceptada, recuperación y revocación PASS. Las tandas usan 10 identidades
  sintéticas distintas, no solo 10 conexiones con un bearer.
- Snapshot + cambios: 1/1 a 641 ms, 5/5 a 1420–2202 ms, 10/10 a
  2299–4013 ms, cero errores. Tiempos de pared de la ronda de dos peticiones
  desde el equipo, una muestra por tanda; no son SLA ni certifican 20 simultáneos.
- Pages: MIME WASM y no-cache del SW confirmados. Chromium/WebKit contra
  staging: HTTPS, preflight, recarga offline y reconexión PASS tras resolver
  redirección de /index.html. Prueba local simula esa redirección. No hay
  dispositivos físicos ni validación de cola nativa contra staging aún.
- Las 87 canciones se verificaron en importación local anterior; staging sigue
  sintético. No se activó producción, no se cambió proyecta-dev ni otro proyecto.

### Aceptación D4–D6: dispositivos (máximo 10 simultáneos)

- Instalar un solo candidato Windows (EXE o MSI, no ambos), tras verificar
  SHA256 y respaldar perfil/datos con la app cerrada. La PWA de pruebas es
  https://proyecta-ensayo-staging.pages.dev/ ; en iPhone/iPad usar Safari →
  Compartir → Añadir a pantalla de inicio. Abrir online hasta activar el SW.
  No desinstalar Android previo: esperar APK con certificado original y
  entonces actualizar con adb install -r, conservando datos y perfil.
- Base para vincular: https://lntxdblvftapkmxpckly.supabase.co/functions/v1/proyecta/v1
  En Perfiles → Vincular otro perfil o dispositivo, introducir la URL exacta,
  nombre sintético y etiqueta diferenciada (PC A/B, Android, iPhone/iPad).
  El propietario se vincula primero con un enlace de su identidad y refuerza
  su sesión en Seguridad y sesiones. Para probadores: seleccionar Banda
  sintética → Invitar a la banda seleccionada; un enlace por participante.
  Para añadir otro dispositivo al mismo usuario usar Vincular otro dispositivo
  a mi identidad. Invitación 24 h; vínculo de identidad 5 min; ambos de un
  uso. Mostrar solo al receptor por canal privado, nunca en chat, logs o
  captura. No usar la cuenta propietaria en dispositivos de probadores.
- Si no hay ningún perfil propietario vinculado aún, emitir el primer vínculo
  justo antes de instalar. En el mismo Windows que custodia la prueba, abrir
  PowerShell 7 y ejecutar el bloque de abajo. Usa el archivo DPAPI existente;
  copia solo el vínculo de 5 minutos al portapapeles. Pegar en el campo oculto
  del dispositivo propietario, vincular y limpiar el portapapeles con
  Set-Clipboard -Value ''. Para iPhone/Android generar después una invitación
  no administrativa y entregarla mediante gestor de contraseñas/canal privado.

```powershell
$base = 'https://lntxdblvftapkmxpckly.supabase.co/functions/v1/proyecta/v1'
$secret = Import-Clixml (Join-Path $env:LOCALAPPDATA 'Proyecta-Staging/owner.xml')
$owner = [System.Net.NetworkCredential]::new('', $secret).Password | ConvertFrom-Json
$login = Invoke-RestMethod "$base/admin/login" -Method Post -ContentType 'application/json' -Body (
  @{userId=$owner.userId; workspaceId=$owner.workspaceId; password=$owner.password; deviceLabel='Operador de staging'} | ConvertTo-Json -Compress
)
$auth = @{Authorization="Bearer $($login.session)"}
try {
  $null = Invoke-RestMethod "$base/admin/reinforce" -Headers $auth -Method Post -ContentType 'application/json' -Body (
    @{password=$owner.password} | ConvertTo-Json -Compress
  )
  $link = Invoke-RestMethod "$base/devices/link" -Headers $auth -Method Post
  Set-Clipboard -Value $link.token
} finally {
  $null = Invoke-RestMethod "$base/sessions/current" -Headers $auth -Method Delete
  Remove-Variable owner,secret,login,auth,link -ErrorAction SilentlyContinue
}
```

- Aceptación física (anotar versión, equipo y PASS/FAIL): comprobar actualización
  sin pérdida, abrir la misma banda y un repertorio sintético en dos clientes,
  producir una edición offline, reiniciar, reconectar y verificar convergencia
  sin duplicados. Revocar un dispositivo y comprobar que la cola rechazada
  queda recuperable. En Windows con segundo monitor, comprobar preview/directo,
  negro, multimedia y LAN sin Internet; una revisión remota no cambia el
  servicio activo ni publica notas privadas. Confirmar instalación/offline
  desde la pantalla de inicio en Safari físico. No ampliar de 10 simultáneos.

### Usage y ensayo de recuperación alojada

Usage de la organización (All projects, 25 nov–25 dic 2026): Free, 0 de
500.000 invocaciones y 0,00 de 5 GB de egress no cacheado (también 0,00 de 5 GB
cacheado), sobreuso 0 según el panel al consultar. Puede tardar hasta una hora
en reflejar actividad; no equivale a cero solicitudes reales. Billing confirmado
por propietario: Free, spend cap activo, Marketplace Vercel, sin cobro por
exceso; sin cambios. Con 10 equipos estimación de 72.000–216.000 invocaciones/
mes y hasta 0,88 GB del modelo, antes de otros proyectos.

Backup/restauración: rama alojada proyecta-staging-restore-check desde
proyecta-staging en el grupo existente, aislada y con protección de borrado;
sin conectar a Supabase. Coincidieron 88 objetos de esquema, checksums 0001–0005,
recuentos de 40 tablas (1 iglesia, 11 usuarios sintéticos, 1 banda, 0 canciones);
integrity_check OK y cero infracciones FK en ambas. Escritura y rollback de
prueba solo en la rama; recuentos intactos en origen y destino. Tokens de
verificación exclusivos y de un día, fuente solo lectura, no persistidos.
No se probó apuntar tráficos de dispositivos al clon. Si hay incidente, pausar
sync, conservar colas, validar un clon antes de cambiar el destino de staging,
no sobrescribir origen y reconciliar revisiones posteriores.

### Preparar las 87 canciones — no ejecutar hasta aceptación y autorización

Fuente canónica: database/imports/proyecta-inicial.sql, SHA256 de este checkout
6e59575b978bf134d09586258e14f2eefdb4a0e7450eaae5145368ca0a05c1c, 87 UUID y
689 bloques ya validados. Tras aceptación y autorización separada: confirmar
por escrito origen SHA, host proyecta-ecosystem y UUID de iglesia; hacer
backup consistente, bootstrap del propietario y crear banda/perfiles antes de
la carga. Debe haber exactamente esa iglesia activa y estar sin sincronización
de clientes durante el lote. Usar readInitialSongs/executeImport del importador
compartido con una credencial temporal restringida al destino confirmado;
no usar el launcher legado, fijado a proyecta-dev. Antes de escribir comprobar
las cinco migraciones, 87 UUID distintos y ausencia de colisiones por UUID,
origen o título/artista. Después comparar los 87 UUID y todo el Song JSON,
comprobar FK/integridad, una segunda ejecución sin nuevas revisiones y el
snapshot completo en un perfil nuevo. Si falla, detener la activación y
restaurar en copia. Ningún dato real cargado en esta fase.

### Estado de la aceptación física

Android conectado por USB: preview 2000 → 2001 con adb install -r, sin
desinstalar. MainActivity quedó abierta; retención de datos y vinculación
todavía requieren comprobarlas desde la app. Windows: respaldo de datos
Roaming y Local con Desktop cerrado en el PC de aceptación; elegir un solo
instalador e iniciar la aplicación. No se instaló Windows automáticamente.

Staging tiene la canción sintética **Prueba física Proyecta**. Para verla,
abrir el perfil **sin banda**: el cancionero se sincroniza en el ámbito de
iglesia; seleccionar **Banda sintética** para probar repertorios. El
snapshot API de iglesia contiene la canción. La PWA real aceptó un vínculo
de prueba y se revocó esa sesión; la comprobación de la canción en ámbito
de banda no es una prueba válida del cancionero. El reintento en ámbito
correcto quedó bloqueado por 429 del refuerzo administrativo: respetar
Retry-After de 900 s, sin tocar el limitador ni intentar de nuevo en bucle.

En el PC de aceptación existe Nuevo-Vinculo.ps1 bajo
LOCALAPPDATA/Proyecta-Aceptacion. Ejecutar en PowerShell 7 después del
cooldown, con -Tipo Propietario solo para el equipo del propietario o
-Tipo Miembro para cada otro equipo. Crea un vínculo de un uso de staging,
lo pone en el portapapeles sin imprimirlo y revoca la sesión temporal que
lo emitió. Para otro equipo, usar canal privado y vaciar el portapapeles
después. No generar vínculos antes de que el dispositivo esté listo.

### Reanudación D5–D6: instalación y aceptación

Desktop 0.1.0 instalado con NSIS (exit 0) en LOCALAPPDATA/Proyecta tras
respaldar el perfil. Abrió el servicio vacío y mostró 87 canciones locales:
no son una carga cloud nueva. Control LAN arranca y escucha; /api/state
sin clave devuelve 403 desde este PC. Falta comprobar desde otro dispositivo
en la misma Wi‑Fi, con Internet cortado pero Wi‑Fi activo, la Vista de
escenario (usar su QR, no el de Control) y que preview/directo no se mezclan.
No cambiar firewall a red pública. Al terminar, Detener servidor LAN.

En PWA desplegada se reanudó login/refuerzo sin 429 y sin alterar límites.
Una invitación real de staging permitió activar banda e iglesia, descargar
Prueba física Proyecta y, después de recargar Chromium offline, desbloquear
el mismo perfil y leer la canción desde caché. Sesiones de prueba revocadas.
Esto no acredita sincronización con los clientes nativos ni Safari físico.

Android 2001 ya instalado; si ADB indica unauthorized, desbloquear el
teléfono y aceptar la huella RSA de este PC. En Desktop y Android,
desbloquear personalmente el almacén local y dejar visible Vincular otro
perfil o dispositivo. Emitir el enlace privado con Nuevo-Vinculo.ps1 solo
cuando estén listos; tras vincular, buscar la canción sin banda y probar
cambios/reconexión. No pegar contraseñas ni enlaces en el chat.

Para D7: no activar producción hasta registrar PASS físico y reconciliar
pendientes. Confirmar nombres de iglesia/banda, propietario y lista de
usuarios/roles (hasta 10 simultáneos) antes de emitir invitaciones. El orden
autorizado será backup del destino, bootstrap, banda, carga verificada de
87, snapshot desde perfil nuevo y vinculación; mantener rollback al clon
sin sobrescribir ni modificar proyecta-dev.

## D10 — Transición autorizada a `proyecta-ecosystem` (0 €)

- Estado confirmado de Atelier en `proyecta-ecosystem`: iglesia ya inicializada
  con 91 canciones oficiales. **No repetir `POST /bootstrap` ni reimportar
  canciones.** `proyecta-dev` y `antoniogaudi` permanecen intactos.
- Dado el límite de 2 proyectos activos gratuitos en Supabase (ocupados por
  `antoniogaudi` y `proyecta-staging`), la vía sin coste tras autorización es
  reutilizar `proyecta-staging` (`lntxdblvftapkmxpckly`, `eu-west-1`) para
  alojar la API definitiva `/functions/v1/proyecta/v1` apuntando a
  `proyecta-ecosystem`.
- Estado de ejecución D10 tras autorización:
  - Backups permanentes con verificación de integridad (`integrity_check: ok`,
    `fk: []`) y `.sha256` almacenados en
    `%LOCALAPPDATA%\Proyecta-Atelier\backups\`:
    `proyecta-ecosystem-20261212.db` (91 canciones y propietario de Atelier
    intactos) y `proyecta-staging-20261212.db`.
  - PWA publicada en Cloudflare Pages: `https://proyecta-ensayo.pages.dev`.
  - API Supabase Edge `proyecta` (`lntxdblvftapkmxpckly`) desplegada sobre
    `proyecta-ecosystem`:
    `https://lntxdblvftapkmxpckly.supabase.co/functions/v1/proyecta/v1`
    (`ALLOWED_ORIGIN=https://proyecta-ensayo.pages.dev`,
    `RP_ID=proyecta-ensayo.pages.dev`; `BOOTSTRAP_TOKEN` guardado cifrado con
    DPAPI en `%LOCALAPPDATA%\Proyecta-Atelier\bootstrap-token.dpapi`).
  - Acceso inicial simplificado sin UUID en los tres clientes:
    `POST /admin/login` admite `workspaceName` + `password` (+ `displayName`
    opcional si hubiese más de un administrador), los clientes pre-rellenan la
    URL oficial de la API y aceptan tanto enlaces PWA (`https://proyecta-ensayo.pages.dev/#<token>`)
    como enlaces `/v1#<token>` o tokens de 64 caracteres hexadecimales.
  - Versiones alineadas e instaladores disponibles:
    - Desktop `0.2.0`:
      `C:\Users\Nico\Documents\Codex\2026-12-04\new-chat-2\work\lumenstage\target\release\bundle\nsis\Proyecta_0.2.0_x64-setup.exe`
      y
      `C:\Users\Nico\Documents\Codex\2026-12-04\new-chat-2\work\lumenstage\target\release\bundle\msi\Proyecta_0.2.0_x64_en-US.msi`.
    - Ensayo Android `0.2.1` (`versionCode 2002`): workflow firmado
      `candidate-android.yml` (`release-candidate`) despachado sobre `main`.

## Instrucciones de instalación y vinculación (Atelier)

1. **Desktop Windows (`0.2.0`):**
   - Cerrar instancias previas de Proyecta y ejecutar `Proyecta_0.2.0_x64-setup.exe`
     o `Proyecta_0.2.0_x64_en-US.msi` sin desinstalar datos previos.
   - Abrir **Biblioteca compartida** → crear/introducir la clave local del almacén
     (mínimo 12 caracteres) → desplegar **Entrar como propietario o administrador**.
   - Introducir **Iglesia:** `Atelier`, **Contraseña del administrador** y pulsar
     **Entrar como administrador** (la URL oficial de la API ya viene pre-rellenada;
     no hace falta ningún UUID).
2. **Primer grupo de alabanza e invitaciones:**
   - Una vez dentro del perfil `Atelier`, crear el grupo de alabanza (por
     ejemplo, `Alabanza`) y generar una invitación de un uso (**QR** o enlace
     `https://proyecta-ensayo.pages.dev/#<token>`).
3. **Miembros en PWA (`https://proyecta-ensayo.pages.dev`) y Android (`0.2.1`):**
   - **Android:** instalar el artefacto `ensayo-arm64-candidate-*` de GitHub
     Actions encima de la instalación previa (`adb install -r`) preservando la
     firma original.
   - **PWA / Android:** abrir el enlace o escanear el QR, introducir la clave
     local del dispositivo (mínimo 12 caracteres), escribir el **Nombre visible**
     y pulsar **Vincular**. Si el usuario ya pertenece a otra iglesia, elegir esa
     identidad en **Identidad al unirte**.
   - Para añadir un segundo dispositivo propio sin invitación de administrador,
     usar **Vincular otro dispositivo a mi identidad** desde una sesión activa.
4. **Aceptación física pendiente en los tres clientes:**
   - Verificar en dispositivo real (Desktop, Android y PWA): inicio de sesión del
     propietario, creación del grupo, invitación aceptada, carga de las 91
     canciones oficiales, edición/publicación de repertorio, sincronización
     cruzada y funcionamiento offline.

## Protocolo reproducible de aceptación física S7.4 (datos sintéticos)

No utilizar datos de producción, servicios reales ni sesiones activas durante la
comprobación. Registrar versión/SHA, equipo, entorno (**Desktop WebView2 Windows 11**,
**Android APK ARM64 instalada**, **PWA instalada** o **Navegador móvil**) y
veredicto `PASS/FAIL` por separado.

| Paso | Entorno | Procedimiento | Resultado esperado | Evidencia pendiente |
| --- | --- | --- | --- | --- |
| 1. Salidas y pantallas | Desktop Windows 11 (2+ monitores HDMI/DP, DPI mixto) | Asignar monitor público (auto-apertura activa) y monitor escenario con notas privadas y acordes. Reiniciar app; proyectar selección; desconectar y reconectar HDMI; duplicar y volver a extender; suspender y reanudar Windows. | No abre salidas al iniciar; al proyectar abre solo la pública asignada; durante HDMI/duplicación/suspensión no filtra contenido privado al monitor público; solo pantallas con EDID único recuperan su estado previo sin migrar a otro monitor. | Captura de protocolo con 2.º monitor físico (`--physical-output`) y suspensión real. |
| 2. Radar y captura | Desktop Windows 11 (WebView2) | Abrir Pantallas → Radar (sin vídeo) y Radar flotante; después activar Captura real y volver a Radar. | Radar no inicia trabajadores de captura ni muestra fotogramas; el flotante no accede a producción; Captura real muestra canvas y telemetría FPS; al volver a Radar o cerrar se liberan los trabajadores sin guardar ni enviar imágenes. | Medición prolongada y multi-monitor real según [DESKTOP-DISPLAYS](DESKTOP-DISPLAYS.md). |
| 3. LAN y privacidad sin Internet | Desktop + Android APK ARM64 + Navegador/PWA en Wi-Fi local aislada (sin Internet) | Preparar servicio sintético con canción repetida, notas privadas y avisos solo escenario. Conectar 3 clientes distintos: Control público, Escenario y Dirección musical. | Mando público y proyección no muestran acordes, tono, notas ni avisos privados; Escenario sí recibe notas y sigue operativo durante negro público; cruzar claves/rutas devuelve HTTP 403. | Prueba física en Wi-Fi aislada sin Internet en Android APK, navegador y PWA instalada. |
| 4. Pérdida Wi-Fi y recuperación | Android APK instalada y PWA/navegador móvil | Con Dirección y Control conectados, cortar Wi-Fi del móvil (sin Internet ni LAN), pulsar controles, restaurar Wi-Fi; luego detener y reabrir LAN en Desktop (o sustituir servicio). | Al caer Wi-Fi se desactivan controles y no se reenvía orden atrasada al volver; la biblioteca local de Ensayo sigue operable; tras sustituir servicio Dirección queda detenida; tras cerrar/reabrir LAN el enlace previo caduca (HTTP 403) y no reconecta silenciosamente. | Corte real de radio Wi-Fi en Android instalado y Safari PWA instalada. |
| 5. Medios ausentes | Desktop Windows 11 (WebView2) | Abrir un servicio con un MP4/MP3 movido después de abrir. Probar Reintentar (antes y después de restaurar), Volver a localizar (cancelar y elegir archivo), y Omitir con pantalla negra activa. | Solo el operador ve el aviso y los botones; proyección pública y clientes LAN no ven rutas ni avisos técnicos; cancelar/reintentar/localizar/omitir preservan servicio, posición y pantalla negra. | Verificación multimedia con audio/vídeo en segundo monitor físico (`QA-PRO-009`). |

## Protocolo reproducible de aceptación física S7.5 (datos sintéticos)

No utilizar bibliotecas personales reales ni sesiones de iglesias reales. Comprobar en dispositivo físico y registrar resultado `PASS/FAIL` junto al hash/versión instalada:

| Paso | Entorno físico | Procedimiento reproducible | Resultado esperado |
| --- | --- | --- | --- |
| 1. Respaldo y relocalización Desktop | Desktop Windows 11 con archivos >25 MiB | Crear copia `.proyectabackup` cifrada en modo estándar (umbral 25 MiB) con servicio, imagen y vídeo >25 MiB; mover el vídeo a otra carpeta; abrir previsualización en **Copias** y usar **Relocalizar…** con el vídeo movido. | Embebe la imagen, guarda huella SHA-256 del vídeo, valida SHA-256 al relocalizar y restaura el servicio sin sesiones ni cachés de iglesia. |
| 2. Android APK SAF y actualización | Dispositivo Android ARM64 físico | Exportar copia `.proyectabackup` usando selector SAF del sistema; instalar actualización (`adb install -r`) preservando firma sobre biblioteca con canciones, repertorios y variantes; inspeccionar y restaurar copia. | Conserva biblioteca sin pérdida al actualizar; escritura/lectura `.proyectabackup` vía SAF funciona sin Internet; variantes sin base quedan como desvinculadas y se re-enlazan al sincronizar iglesia. |
| 3. Safari iOS / Chrome PWA offline | PWA instalada en pantalla de inicio (sin red) | Poner el dispositivo en modo avión; crear canción + repertorio; leer advertencia de almacenamiento IndexedDB; descargar `.proyectabackup` cifrada; limpiar/corromper registro de sitio o reinstalar en otra pestaña e importar la copia. | Exportación y restauración offline funcionan 100 % en WASM; los datos locales restaurados coinciden sin depender de servidor ni reactivar sesiones revocadas. |
| 4. Recuperación tras corrupción real | Desktop Windows 11 y Android físico | Con la app cerrada, sustituir los primeros bytes de `songbook.sqlite3` en una carpeta de pruebas aislada; iniciar la aplicación; elegir restaurar copia verificada o iniciar espacio separado. | No confunde con instalación nueva ni entra en bucle; conserva el archivo corrupto intacto bajo `quarantine/*.corrupt-<marca>` y recupera el espacio operativo. |

## Protocolo reproducible de aceptación física S7.6 (datos sintéticos)

No utilizar iglesias de producción, datos reales de integrantes ni historiales importados de mensajería. Registrar versión/commit, equipo y veredicto `PASS/FAIL` por separado:

| Paso | Entorno físico | Procedimiento reproducible | Resultado esperado |
| --- | --- | --- | --- |
| 1. Separación con proyección en directo | Desktop Windows 11 (2 monitores físicos) | Proyectar un servicio sintético en el segundo monitor, avanzar diapositivas y activar negro público; abrir **Biblioteca compartida → Historial musical**. | Proyectar y publicar nunca genera ni precarga interpretaciones; el historial musical confirmado se mantiene separado de **Informes** locales y del servicio activo. |
| 2. Confirmación guiada y repetición | Desktop Windows 11 y Android APK ARM64 | Crear evento tipo **Reunión** vinculado a un repertorio publicado; abrir **Confirmar** (todas desmarcadas), confirmar dos canciones previstas y una repetición legítima + improvisada sin tono conocido. | Las casillas inician desmarcadas; todas las apariciones se conservan sin deduplicación; tonos desconocidos aparecen explícitos y cada integrante/cantante queda separado del director. |
| 3. Modo offline PWA y reconexión real | Safari iOS PWA / Android Chrome PWA instalada | Activar modo avión; confirmar una interpretación manual; verificar etiqueta **Pendiente de confirmación del servidor** y estadísticas; restaurar red y sincronizar. | La confirmación pendiente no altera `totalConfirmed` hasta sellarse en servidor; tras reconectar pasa a historial sellado visible en Desktop y Android. |
| 4. Anulación, corrección e inmutabilidad | Desktop Windows 11 + Android APK ARM64 | Desde un dispositivo anular e emitir corrección enlazada (`Anular y emitir corrección`); editar el título de la canción en el catálogo; consultar **Historial musical** y **Estadísticas**. | El registro original sigue visible como **Anulada** con motivo; la corrección enlazada muestra el nuevo registro; el pasado conserva su título e historia sin reescritura y las copias `.proyectabackup` S7.5 no exportan el historial compartido. |

## Protocolo reproducible de aceptación física S7.7

Usar una biblioteca, iglesia, dispositivos, cuentas y perfiles de prueba
aislados. Preparar una canción con acordes y variantes, dos repertorios,
101 actuaciones sintéticas, una copia recuperable y el módulo bíblico
ficticio. Registrar candidato, equipo, SO, navegador/WebView, tecnología de
asistencia, escala y resultado por fila (`PASS`, `FAIL` o `NO EJECUTADO`),
con el último control alcanzado y pasos de reproducción si falla.

| Entorno | Recorrido | Evidencia esperada |
| --- | --- | --- |
| Windows 11: teclado, Narrador y NVDA si está disponible | Sin ratón: acceso, perfil, iglesia, grupo; Biblioteca, Buscar, Editor, Repertorios, Historial, Pantallas, Copias y Recuperación aislada. Repetir con Narrador y NVDA por separado, con Tab/Mayús+Tab, flechas, Espacio, Enter y Escape. | Orden lógico, foco visible, controles anunciados por nombre, estado y propósito; error comprensible; Escape cierra diálogo y devuelve el foco. Ningún control ni tecla queda atrapado. |
| Windows 11: segundo monitor físico y escala alta | Con salidas de operador y proyector separadas, repetir al 100 % y 200 % de escala de pantalla. Mantener una letra pública y otra en preview; abrir un editor, pulsar Espacio y flechas dentro del campo y cancelar. Activar negro y parar al director; probar un salto LAN y proyectar Biblia sin salir del servicio. | Sin filtración de acordes, notas o avisos privados, sin cambio accidental de directo, sin anuncios por cada evento de sincronización. Negro y parada priorizan al operador; el servicio y la selección se conservan. |
| Android físico: TalkBack y teclado virtual | Repetir con texto de sistema al 100 %, 150 % y 200 % o valores más cercanos registrados. En teléfono pequeño y tablet, vertical y horizontal: Conectar, vincular perfil de prueba, cancionero, repertorio, lector, transposición, variantes, historial offline, control y dirección LAN, respaldar y recuperar. | Controles nombrados y utilizables con foco táctil y gestos; no se pierde el control al abrir teclado; acordes sobre su sílaba, desplazamiento horizontal si es necesario y sin reducir áreas táctiles. Estado de conexión anunciado al cambiar, no por sondeos. |
| iOS físico: VoiceOver y Safari/PWA instalada | Repetir el recorrido de Ensayo con VoiceOver y Safari, usando tamaño de texto y zoom al 100 %, 150 % y 200 %. Poner en modo avión y recorrer dos páginas de historial; recuperar red y verificar un cambio de conexión. | Sin recorte de funciones, orden de lectura comprensible, retorno de foco desde diálogos y caché musical disponible sin conexión; el backoffice no se abre desde caché. |
| Biblia y soporte autorizado | Importar la edición OSIS autorizada solo si está disponible, verificar ausencias contra el original y repetir el protocolo sin red. En entorno de pruebas, verificar identidad por canal humano antes de emitir una credencial; entregarla en privado, forzar cambio y comprobar revocación y auditoría sin anotar la credencial. | Fixture sintético no sustituye la auditoría de la edición real; la credencial anterior no se recupera, la temporal caduca y el rol no cambia. Sin usar datos reales ni enviar mensajes automáticos. |
