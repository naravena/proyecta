# API de seguridad F3 y motor F4 opt-in, arquitectura 1.2

## Alcance y ejecución

[Worker](../apps/api/src/index.ts) TS sobre APIs web de workerd. Bun 1.4.5 instala, compila y ejecuta pruebas; no es el runtime de producción. Cliente oficial `@libsql/client/web` 0.18.0, Noble Hashes 2.5.0 y SimpleWebAuthn 14.2.0. Tipos/compilador y Miniflare/workerd fijados en [manifest](../apps/api/package.json) y lockfile. Sin framework, cookies ni UI nueva. F4 añade `/sync/operations`, `/sync/snapshot` y `/sync/changes` opt-in, conservando clientes/transporte antiguos hasta F5.

Desde la raíz, con Bun 1.4.5:

```powershell
bun install --frozen-lockfile
bun run test:tools
bun run --cwd apps/api check
bun run --cwd apps/api build
bun run --cwd apps/api test
$env:WRANGLER_SEND_METRICS = 'false'
bun run --cwd apps/api check:bundle
```

El último comando usa **deploy --dry-run**, sin enviar despliegue. La configuración no tiene rutas ni workers.dev/preview activos; CI no tiene permisos de escritura ni secretos ni pasos de despliegue. Los adaptadores existentes aún usan el transporte antiguo: no se distribuye una migración cliente/token ni se revocan credenciales de producción en esta fase.

## Identidad y controles

- Secretos solo en entorno backend: URL/token Turso, `BOOTSTRAP_TOKEN` aleatorio de 256 bits (64 hex), `RATE_LIMIT_KEY` aleatoria de al menos 32 caracteres. `ALLOWED_ORIGIN` HTTPS exacto y `RP_ID` configurados por entorno. No poner valores en Git ni logs/chat. Sin cookies ni Authorization ambiental; CORS exacto sin credentials. Cuerpos JSON máximo 16 KiB, rechazo de propiedades no previstas, UUID y versiones validados, parámetros SQL enlazados. Respuestas sin caché; errores solo código y UUID de petición.
- Sesión opaca de 256 bits, solo hash SHA-256 persistido, 30 días sin refresh implícito. Sesión/dispositivo/iglesia/membresía activos se verifican en cada operación y dentro de cada transacción sensible. PIN no admitido por ninguna ruta. Perfil reutiliza users y workspace_members/people.
- Bootstrap con secreto fuera de banda, batch lógico transaccional y marcador irreversible de un uso. Solo sobre base vacía, sin convertir silenciosamente un administrador heredado en propietario. Alta crea sesión sin refuerzo; no evita el paso de contraseña. El operador registra passkeys y descarga códigos de recuperación antes de habilitar distribución. No hay recuperación por email/nombre ni bypass de bootstrap por entorno.
- Contraseña mínimo 15 puntos de código, máximo 256 unidades UTF-16. scrypt `N=32768,r=8,p=3`, sal aleatoria de 32 bytes, salida de 32 bytes y formato parametrizado comprobado. Comparación nativa `crypto.subtle.timingSafeEqual` de longitudes fijas. Esta configuración figura en [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html); implementación de [Noble](https://github.com/paulmillr/noble-hashes). No criptografía propia.
- Refuerzo de cinco minutos por sesión, nunca añadido por login/link/recuperación. Un administrador recién promovido puede enrolar su primera contraseña con su sesión ya autorizada, solo si aún no existe credencial; se audita y revocan todas sus sesiones. Cambios posteriores exigen refuerzo vigente. Login de contraseña crea dispositivo nuevo no reforzado. Cambiar contraseña o recuperar revoca todas las sesiones, incluido el llamante; checks de versión/credencial dentro de la transacción evitan carreras con democión/revocación.
- Recuperación solo propietario activo, mediante código aleatorio de un uso o passkey registrada antes. Diez códigos, hashes únicamente; rotación reforzada invalida los anteriores. Recuperación válida invalida sesiones, códigos y desafíos pendientes; no emite sesión ni refuerzo. Debe hacer login con su contraseña nueva.
- Passkeys: biblioteca [SimpleWebAuthn](https://simplewebauthn.dev/docs/packages/server), ES256/RS256, UV obligatoria, RP/origen/challenge/caducidad verificados. Registro ligado a sesión reforzada en ambas etapas; máximo diez claves. Challenge de cinco minutos, consumo transaccional, contador y backup metadata persistidos, revalidación de revocación/contador al confirmar. Opciones de recuperación usan credenciales descubribles y misma estructura para UUID desconocido; nunca devuelven lista de claves por identidad. Las pruebas usan un autenticador ES256 sintético; no acreditan todavía hardware/Safari físicos.
- Vinculación de dispositivo de cinco minutos y un uso, iniciada por una sesión vigente (administrador además reforzado). Conserva UUID/perfil y permisos, nunca crea un duplicado ni acepta actor/rol de cliente. Revocar dispositivo revoca sus sesiones; no promete borrar sus cachés offline.

## Permisos y transacciones

`viewer` y `editor` heredados son miembros, sin autoridad administrativa. Miembro solo gestiona miembros ordinarios de su banda; no puede nombrar director, eliminar director/protegido/admin ni operar en otra iglesia. Admin reforzado concede roles/directores. El propietario y último admin tienen también guardas SQL. El endpoint genérico no elimina responsabilidades protegidas: no hay transferencia de propietario ni bypass para eliminar el último admin.

La política musical está centralizada en [permissions.ts](../apps/api/src/permissions.ts): miembros escriben/publican repertorios de su banda, pero solo director/admin modifica tonos globales; admin/propietario aprueba explícitamente (puede autoaprobar); purga solo propietario reforzado. **No implementa** aprobar/publicar/sincronizar/purgar documentos en F3. F4 deberá llamar a esa política, validar dominio Rust y conservar FK/revisiones/historial, no usarla como permiso de borrar referencias.

Toda escritura sensible y auditoría se confirma junta. Crear banda exige Idempotency-Key UUID y reutiliza sync_operations: autorización vigente antes de replay, mismo actor/hash, resultado persistido y feed de banda junto con dominio/auditoría; 409 para reutilización incompatible. No añade transporte sync F4. Los cambios con versión esperada no duplican efectos; los tokens de un uso rechazan reenvío deliberadamente en vez de persistir sus secretos para reproducir una respuesta. Las rutas mutables reautentican en `transaction('write')`; se comprueba `PRAGMA foreign_keys=1` en el stream real (activar PRAGMA después de BEGIN no funciona). Fallo de auditoría revierte alta/consumo/revocación. Invitación comprueba también permiso actual del emisor al consumirse; no congela privilegios. SQL de auditoría solo almacena acción, sujeto y actor UUID; nunca token/hash de sesión, contraseña, PIN, IP ni documento musical privado.

## Abuso y límites reales

Límites distribuidos en Turso con UPSERT atómico, claves HMAC en vez de IP/identidad en claro: 120 solicitudes/minuto/IP; 20 operaciones de credencial/15 minutos/IP; cinco intentos de contraseña o recuperación/15 minutos/identidad. Solo se confía en `CF-Connecting-IP` provisto por Cloudflare, no X-Forwarded-For. Intentos correctos también cuentan. No se resetea el contador por éxito ni se mantiene un bloqueo infinito; 429 incluye Retry-After. Cada isolate permite una KDF simultánea (las demás reciben 429) para no multiplicar su memoria. El límite de base funciona entre isolates; no se considera defensa completa contra botnets ni sustituye controles de borde del entorno real. Retención/limpieza operacional de buckets obsoletos debe definirse antes de exposición pública; no se registra IP original.

- Runtime probado: workerd **1.20261207.1** mediante Miniflare **5.20261207.1**, sin nodejs_compat en el Worker. Bun compila 367 módulos, bundle ~0,86 MB. Wrangler dry-run final: 933,02 KiB, gzip 176,70 KiB; no es una subida ni un benchmark cloud.
- En Windows, bootstrap más step-up (incluye arranque runtime, dos KDF, HTTP simulado y SQL) dio **758 ms de pared** en la validación conjunta inicial. Es una muestra local, no CPU facturada ni latencia Turso. Parámetro scrypt: 32 MiB de memoria principal, `maxmem` 40 MiB; no se ha medido RSS de isolate.
- [Cloudflare limits](https://developers.cloudflare.com/workers/platform/limits/) consultados: 128 MB/isolate; Free 10 ms CPU, Paid 30 s por defecto, configurable hasta cinco minutos. `cpu_ms=30000` en configuración. Esta implementación **no se presenta como apta para Free**: no se reduce scrypt para entrar en 10 ms. Requiere validar plan Paid, CPU/memoria/p95/coste real antes de despliegue. [timingSafeEqual](https://developers.cloudflare.com/workers/examples/protect-against-timing-attacks/) es extensión nativa de Workers, verificada por las pruebas workerd, no un supuesto sobre Bun/navegadores.
- No se ha medido CPU/coste cloud, consultado esquema remoto ni ejecutado staging. La pasarela de pruebas implementa el subconjunto Hrana v2 usado por el SDK sobre archivos libSQL reales, no los timeouts/distribución de Turso. Las transacciones interactivas libSQL no incluyen KDF ni verificación WebAuthn dentro del lock; aún se deben validar sus límites/p95 remotos. No confundir estos tests con staging.

## Evidencia y puertas anteriores a despliegue

19 tests de datos/contratos y nueve escenarios integrados en workerd: carreras de invitaciones, expiración/repetición/revocación; rollback por auditoría; actor/PIN inyectado; límites/tamaños; última administración y versión obsoleta; aislamiento/banda/director/tono/publicación; sesiones y dispositivos; contraseña/enrolamiento; códigos de recuperación concurrentes; passkey criptográficamente válida y negativos RP/origen/UV/replay/contador/revocación.

Incidencias del ejecutor resueltas sin rebajar controles: libSQL retiene handles Windows hasta salir (runner hijo conserva exit y limpia TEMP después); Miniflare 5 usa su conversor de opciones v4 y carga el bundle como texto porque el cargador por ruta fallaba incluso con Worker mínimo en Windows. Tras dos fallos de arranque se aisló esa causa con un fixture mínimo, no se cambió la biblioteca criptográfica. Miniflare RPC filtra Origin de su propio puente: el fixture de pruebas reconstruye ese header dentro de workerd; el entrypoint de producto no contiene ese bypass ni la sonda de política. Ningún test usa Turso real.

Antes de despliegue autorizado: inspección real del esquema solo lectura; backup/restauración; staging separado con autenticadores físicos; medición cloud CPU/memoria/subrequests/latencia/coste y timeouts/reintentos libSQL; secreto bootstrap seguro y retirado de operación tras consumo, registro de recuperación; controles de borde y retención; revisión arquitectónica y corte de clientes/token antiguo en la fase autorizada. **Nada de lo anterior se declara ejecutado.** No habilitar producción ni purga mientras falte esa evidencia.

## Motor F4 (sin despliegue)

Operaciones específicas, nunca upsert oficial genérico; máximo 20/16 KiB por transacción, acciones complejas aisladas y conjuntos acotados. Revalidar sesión/permisos antes de replay; hash canónico/actor/resultados, datos, auditoría y feed atómicos. Propuestas/aprobaciones y purga propietario reforzado; referencias protegen repertorio/historial. Guard de purga transaccional no es un permiso del cliente; revisiones/auditoría/feed permanecen inmutables salvo eliminación de revisiones oficiales sin referencias autorizada.

Cursores MAC por sujeto/iglesia/banda/estado de acceso, 15 minutos; páginas 100/256 KiB. Snapshot fija watermark y se reinicia si cambia entre páginas; evita inconsistencias sin retener transacciones largas, a costa de reinicios bajo escritura continua. Cache/staging/cola/drafts SQLite atómicos; cambio de acceso exige recuperar snapshot y nunca autoriza con un cursor viejo. HTTPS WebPKI nativo, sin redirects, timeout 30 s y respuesta 512 KiB. Backoff/gate/lifecycle disponibles en el motor; conexión de perfiles/UI/productos pertenece a F5.

Canciones/documentos que excedan los límites se rechazan explícitamente sin perder borrador; no se fragmentan silenciosamente. No se han medido límites/latencias cloud, ni ejecutado staging ni aplicado migraciones a Turso real.
