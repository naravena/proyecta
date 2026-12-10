# F7.3 — staging y transición (sin ejecutar)

## Acceso pendiente

No hay conector Turso disponible ni base staging identificada en esta sesión.
Se autoriza inspección real solo lectura, pero falta acceso concreto; no se han
consultado esquema ni datos reales. Propietario: proporcionar conexión servidor
restringida de lectura mediante canal seguro y confirmar base objetivo. No enviar
credenciales al chat ni incluirlas en artefactos/frontend.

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
