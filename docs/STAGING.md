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
   Plan Paid requerido por KDF; medir CPU/RSS/p50/p95/errores/coste, filas leídas/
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
exposición pública deshabilitada por defecto. Ambos dry-run pasan. Solo tras
autorización: habilitar Workers Paid si sigue en Free, crear staging, verificar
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
