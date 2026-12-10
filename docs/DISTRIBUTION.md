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
