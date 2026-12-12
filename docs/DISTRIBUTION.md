# F7 — candidatos y transición

## Estado y versiones

Desarrollo F0–F6 validado; F7 automatizada no acredita aceptación física ni producción.
No se han desplegado Worker/PWA, migrado Turso real ni revocado credenciales.
Versionar independientemente: `desktop-vX.Y.Z`, `ensayo-vX.Y.Z`, `web-vX.Y.Z`;
API mantiene contrato v1. Alinear cada versión nativa con Cargo/Tauri/package antes
 del candidato; incrementar versionCode Android antes de actualizar una instalación.
No cambiar identificadores: `org.lumenstage.desktop`, `es.proyecta.ensayo`,
preview distribuida `es.proyecta.ensayo.preview`.

## Generación controlada

Los workflows manuales `release-windows`, `candidate-android` y `web` generan
artefactos privados de Actions durante 14 días, ligados al SHA, con SHA256SUMS.
No crean releases, tags, despliegues ni publicación automática. Ejecutarlos sobre
el SHA aprobado después de Core/API/Ensayo/Web verdes; conservar resultados y
checksum fuera de la retención antes de entregar a probadores. Crear release
borrador manual por producto y verificar contenido antes de autorizar publicación.

- Windows x64: NSIS EXE/MSI, Windows 10/11 y WebView2; elegir un instalador,
  cerrar aplicación y hacer backup antes de actualizar sin desinstalar. La firma
  Authenticode no está configurada: no prometer editor verificado/SmartScreen limpio.
- Android ARM64: SDK/target 36, mínimo según configuración Tauri/Gradle generada;
  comprobar requisitos en APK final con aapt, instalar encima de APK anterior
  (`adb install -r`), sin desinstalar ni borrar datos. No usar downgrade forzado.
- PWA: tar.gz del directorio web construido con Bun frozen/Rust/WASM fijados;
  alojar HTTPS con MIME WASM/JS correctos, sin caché duradera para sw.js,
  public-assets.js e index.html. Assets de cada revisión consistentes, despliegue
  atómico. Cerrar pestañas para activar; nunca borrar IndexedDB. Véase ENSAYO_WEB.

Verificar SHA256 con `Get-FileHash -Algorithm SHA256` o `sha256sum -c SHA256SUMS.txt`.
Checksum no sustituye autenticidad del canal. Registrar SHA, versiones, tamaños,
certificado y evidencia de actualización antes de declarar candidato distribuible.

Antes de distribuir Desktop, ejecutar el [control WebView2 interactivo](TESTING.md#aceptación-interactiva-de-desktop)
sobre el mismo commit del candidato. Conservar su JUnit de 3 casos correctos sin omisiones.
Un fallo o la ausencia de esa evidencia impide distribuir; generar un candidato no autoriza su entrega.

## Recuperación de firma APK

No existe clave en la ruta local esperada. Buscar primero en el equipo y backups
 del propietario, antiguo ejecutor CI o almacén seguro que produjo las APK. La evidencia F0 identifica la caché del repositorio Ensayo original:
`proyecta-ensayo-preview-explicit-key-v1-Linux` (no se comparte entre repositorios).
El propietario puede ejecutar allí un workflow manual protegido que use
`actions/cache/restore` con `fail-on-cache-miss: true`, compruebe el certificado y
transfiera la clave por canal cifrado al almacén de secretos del monorepo. No ejecutar
el configurador legado si hay cache miss: genera sustituto. No subir la clave sin
cifrar como artifact; si la caché expiró, recurrir al backup/equipo original. Esta
recuperación no se ha ejecutado y requiere acceso al repositorio de origen. No
imprimir/exportar claves al chat ni subirlas a Git. Comparar certificado de APK
anterior con `apksigner verify --print-certs`: SHA256 esperado
`ec7beffe8f363dd048d0ae2a8d2980d35663d844d16884cf8107e143044e1128`.
Restaurar keystore original en almacenamiento seguro; el configurador existente
verifica ese certificado y falla si falta o difiere. El entorno protegido
`release-candidate` debe exigir revisores y guardar `ENSAYO_ORIGINAL_KEYSTORE_BASE64`;
base64 no cifra. Workflow restaura temporalmente y elimina al finalizar.
Si solo queda APK, su certificado público no permite recuperar clave privada:
no regenerar firma ni distribuir como actualización. Resolver con propietario
una nueva identidad/migración explícita únicamente si la recuperación es imposible.

## Backup y rollback

Con aplicaciones cerradas, copiar directorio privado completo y medios referidos,
incluidos perfiles cifrados y material local necesario para abrirlos; almacenar
cifrado con acceso restringido. No copiar SQLite en uso: usar backup SQLite o cerrar
conexiones y conservar WAL/SHM si existen. Exportar canciones no respalda repertorios,
colas, perfiles ni sesiones. PWA requiere conservar el origen/IndexedDB: exportación
actual de canciones NO es backup completo. No limpiar sitio/desinstalar con pendientes.

Ensayo automatizado F7 copia base sintética cerrada y restaura en otra ruta, aplica
migraciones y comprueba FK/integridad/replay/origen intacto. No prueba datos productivos.
Para copia heredada real: inventariar tablas/registro/checksums, aplicar migraciones
solo a clon aislado, comparar IDs/revisiones/repertorios/historial, ensayar restauración
antes del corte. Migrador rechaza base no registrada: no fabricar historial SQL.
Ante fallo: parar escrituras, preservar base/cola fallida, restaurar backup en entorno
compatible y volver a binario anterior solo con esquema compatible. Nunca bajar
esquema a mano ni sobrescribir cambios posteriores: reconciliar en copia y aprobar
recuperación. Rollback PWA conserva origen y almacenamiento; revisar compatibilidad
antes de reactivar bundle anterior.

## Puertas de aceptación

No publicar hasta completar [checklist de staging y física](STAGING.md) y CI integral.
No hay permiso implícito para producción por disponer de estos workflows.

## Evidencia D4

Los candidatos EXE y MSI de H6 tienen SHA256 verificado nuevamente; el código de
distribución no cambió desde su construcción. La caché original figura en el
inventario GitHub de main (solo metadatos); la clave no está en la ruta local
prevista y el certificado todavía no pudo verificarse. No recuperar mediante
artifacts ni abrir una PR con material de firma. La transferencia, si se autoriza
y existe acceso, debe ir al entorno protegido release-candidate; ningún candidato
APK firmado hasta validar el certificado.

## Restricción de distribución: 0 €/mes

Conservar los candidatos Windows ya comprobados, sin contratar Authenticode.
Para Android solo firma original comprobada; el bloqueo de acceso seguro
continúa y no se genera sustituta. Pages Free solo estático, sin dominio
comercial ni Functions; usar el paquete Ensayo con cabeceras de Pages y
validar HTTPS y offline antes de entregar enlaces públicos.

## Candidatos compatibles con el mount Supabase

Windows x64 EXE/MSI construidos desde a92378b en un worktree separado.
SHA256SUMS.txt junto a los bundles; sin Authenticode, instalación física ni
publicación. El paquete PWA corregido se sirve en Pages de staging. Para
Android la caché original no se transfiere como artifact: recuperar desde
equipo/backup o en workflow manual protegido del repositorio original con
verificación del certificado y traslado a release-candidate.

### D4: recuperación de la firma original

Búsqueda acotada en .android, Descargas, los worktrees y WSL sin el JKS
esperado. Cache exacta presente en el inventario del repo original en main;
no demuestra que se pueda extraer o que el certificado sea correcto. El
workflow Android existente usa cache con posible generación en un miss; no
usarlo para recuperar material privado. El propietario debe localizar el
backup original o habilitar una ejecución protegida de restauración exacta
y fail-on-cache-miss en el repo original. No copiar JKS en issues, artifacts
sin cifrar ni salida CI. Entregar el JKS verificado al almacén de secretos del
entorno release-candidate y después ejecutar el workflow Android ARM64
existente; verificar el certificado y SHA256 antes de instalar encima.
No se ha producido APK firmada ni se detectó dispositivo ADB listo.

### Procedimiento previo de recuperación (histórico)

La [PR #2](https://github.com/naravena/Proyecta-Ensayo/pull/2) cambia
solo el workflow manual en el repositorio original. La caché exacta consta
en main (ID 11668699194); no se ha restaurado todavía. El workflow falla si
falta la caché o si el certificado difiere, y usa `gh secret set` con stdin
y cifrado de GitHub para transferir a un destino fijo. No crea artifacts ni
lee o sustituye un secreto existente.

1. En **naravena/proyecta → Settings → Environments → release-candidate**,
   añadir **Required reviewers** y limitar ramas de despliegue a la rama
   candidata autorizada. Activar **Prevent self-review** si hay otro revisor.
   No crear otro entorno menos protegido. Si ya hay secreto
   ENSAYO_ORIGINAL_KEYSTORE_BASE64, revisar su procedencia sin sustituirlo.
2. En **GitHub → Settings personales → Developer settings → Personal access
   tokens → Fine-grained tokens**, generar un token de la menor duración
   disponible, limitado **solo a naravena/proyecta**, permiso de repositorio
   **Environments: Read and write**. No usar un PAT clásico ni una credencial
   general de la cuenta.
3. En **naravena/Proyecta-Ensayo → Settings → Environments**, crear
   **android-signature-recovery**, limitar a **main** con **Required reviewers**
   (y **Prevent self-review** si existe otro revisor). Añadir allí, como
   secretos de entorno, **ORIGINAL_STOREPASS** (contraseña original del
   almacén, no la del PAT) y **PROYECTA_RELEASE_ENV_TOKEN** (el PAT limitado).
   No introducir valores en el PR, en inputs, en Git ni en el chat.
4. Revisar la PR #2, marcarla lista y registrar el workflow en main mediante
   el merge autorizado por el propietario; GitHub requiere que exista en la
   rama por defecto para Run workflow. Después, en **Actions → Recover original
   Ensayo Android signature → Run workflow → main**, aprobar solo ese job
   tras comprobar commit y entorno. Confirmar PASS y que aparece el nombre del
   secreto de destino, sin inspeccionar el valor. Revocar el PAT de traslado y
   retirar los dos secretos de recuperación del entorno de origen.
5. El APK original archivado en el run 48043208513 tiene applicationId
   es.proyecta.ensayo.preview, arm64-v8a y versionCode **2000**; su certificado
   extraído coincide con la huella esperada. Con cada dispositivo conectado,
   consultar `adb shell dumpsys package es.proyecta.ensayo.preview` y comprobar
   su versionCode. En **naravena/proyecta → Actions → Android ARM64 candidate
   (manual, original signature) → Run workflow**, seleccionar
   **feat/ecosystem-deployment** y pasar el **mayor** versionCode de los
   dispositivos (mínimo 2000). El workflow usa anterior + 1 y verifica firma
   con apksigner, identificador y código con aapt, ABI ARM64 y SHA256 antes
   de exponer el APK firmado. Aprobar release-candidate y descargar APK y
   SHA256SUMS del run exitoso; no publicar release ni desinstalar la anterior.

### Recuperación ejecutada (10 dic 2026)

La PR #2 ya estaba fusionada por el propietario. La variante protegida de
recuperación se ejecutó desde ops/recover-android-signature en el
[run 48568484349](https://github.com/naravena/Proyecta-Ensayo/actions/runs/48568484349).
Se verificó la caché exacta y el certificado antes de cifrar la clave con
LibSodium para la clave pública de release-candidate. Solo se transportó
el ciphertext; se cargó mediante la API de secretos de GitHub sin descifrarlo
localmente. No se emitió un PAT de traslado ni se envió la credencial local
a ningún workflow. El artefacto cifrado y ORIGINAL_STOREPASS se retiraron
tras la transferencia; solo permanece el secreto de firma final en
release-candidate. Ambos entornos tienen revisor obligatorio y rama explícita.

La ruta de PAT temporal de la sección anterior no fue necesaria para esta
recuperación. En Android físico, confirmar versionCode instalado antes de
actualizar; el candidato 2001 está destinado a instalaciones hasta 2000.
Usar adb install -r y no desinstalar ni forzar una bajada de versión.

Candidato firmado: [run 48568655164](https://github.com/naravena/proyecta/actions/runs/48568655164)
PASS, descargado y comprobado localmente: es.proyecta.ensayo.preview,
versionCode 2001, arm64-v8a, certificado original. SHA256 APK:
9ef246a649b5b69c9c9d785d92adc1647013ef9939fdc069b5bc32c2805e6fc4.
El run verificó criptográficamente con apksigner; la comprobación local
contrastó SHA256, manifest, ABI y certificado inscrito. No se instaló
en un dispositivo físico ni se publicó un release.

## D7 — versionado, integración y archivo

El punto de entrada manual común es Prepare application candidates, sin
compilación de productos no seleccionados ni cambios de infraestructura.
Windows y Android conservan release-candidate; Web no usa recursos de
producción. El SHA en el nombre del artifact y SHA256SUMS vinculan el binario
al commit. El Android local es sin firma de distribución y no sirve para
actualizar una instalación original.

Se mantienen series independientes: Desktop 0.1.0 (desktop-v0.1.0),
Ensayo Android 0.2.0 (ensayo-v0.2.0) y primera serie Web 0.1.0 (web-v0.1.0).
Son referencias de versión, no tags creados. Antes de preparar un release,
alinear versión de package.json, Cargo y Tauri del producto nativo; la
versión Web es editorial e independiente del hash de caché. versionCode se
calcula con el máximo instalado + 1 y se verifica en el APK. No reutilizar
un tag publicado ni bajar versionCode.

Tras aceptación y solo en el SHA validado, preparar un borrador de GitHub
Release por aplicación, con tag independiente, instalador(es) de ese
producto, SHA256SUMS, requisitos y rollback. No publicar automáticamente.
Merge de código a main no es autorización de release, carga o producción.

El repo histórico sigue abierto: su Android automático y los tres jobs
Turso son referencia, no se vuelven a ejecutar para el monorepo. Antes
de pedir archivo al propietario: preservar sus commits y documentación,
mantener backup seguro de la firma y evidencia de recuperación, verificar
que el workflow usado para transferir dejó cero secretos temporales y que
los candidatos se generan íntegramente en el monorepo. No deshabilitar,
borrar ramas ni archivar sin autorización.
