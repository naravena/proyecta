# Ensayo web (F6)

Reutiliza `apps/ensayo/web` y `apps/shared-web`; no frontend alternativo ni bundler/framework nuevo. Música y ChordPro se ejecutan en el core Rust por WASM. No tiene transporte Turso directo.

## Construir y comprobar

- Bun 1.4.5: `bun install --frozen-lockfile`.
- Rust: `rustup target add wasm32-unknown-unknown`.
- Instalar la CLI oficial wasm-bindgen **0.2.130** localmente; añadir su directorio al PATH del terminal o indicar `WASM_BINDGEN` con ruta al ejecutable. No se requiere instalación global.
- `bun tools/build-ensayo-web.mjs` genera bindings, WASM, copia el icono existente y calcula la lista pública/hash de caché. Los generados están ignorados; servir el directorio web completo después del build.
- `cargo build -p proyecta-ensayo-web --example music_bridge --locked`; `bun apps/ensayo/tests/wasm.mjs` comprueba paridad nativa/WASM.
- `bunx playwright install chromium webkit`; `bun apps/ensayo/tests/web.mjs` valida UI, almacenamiento, offline, actualización SW y transporte sintético. No prueba Safari físico ni staging.
- Suite de visor/control: `bun apps/ensayo/tests/pwa-lan-acceptance.mjs`. Emula iPhone con WebKit e intercepta HTTP con datos sintéticos. No se incluye todavía en CI ni acredita CORS, contenido mixto, LAN física o Safari real.

## Publicación automática

Un push a `main` que seleccione la validación web compila y prueba la PWA; solo si el job termina correctamente, el job `deploy` publica ese mismo build en el proyecto Cloudflare Pages `proyecta-ensayo`. Pull requests y ejecuciones manuales no publican. En GitHub Actions, el entorno compartido `website-production` debe disponer del secreto `CLOUDFLARE_API_TOKEN` (permiso de edición de Cloudflare Pages para la cuenta/proyecto) y la variable `CLOUDFLARE_ACCOUNT_ID`. Sin ellos el despliegue falla, no se considera publicado. La publicación modifica producción; no modifica la API ni los datos. Para recuperar una versión anterior, usar rollback de Cloudflare Pages y revisar el siguiente push, que podría volver a publicar `main`.

## Instalar y actualizar

Servir sobre HTTPS con MIME `application/wasm` y `text/javascript`; localhost se admite en desarrollo. La API debe autorizar exactamente el origen web mediante CORS existente, sin comodines ni credenciales ambientales. No se cambia configuración de producción aquí.

iPhone/iPad: Compartir → Añadir a pantalla de inicio. Otros navegadores: Instalar aplicación. Abrir una vez online y esperar a que el Service Worker esté listo antes de desconectar. La nueva versión queda esperando hasta cerrar todas las pestañas; guardar primero. No se fuerza recarga de editores ni se borra IndexedDB/cola.

El navegador puede eliminar datos por cuota, configuración o desinstalación. Los errores de escritura no confirman guardado. Exportar canciones con regularidad (el formato existente no incluye repertorios ni sesiones). Nunca limpiar el sitio para resolver un conflicto con cambios pendientes. Los perfiles nuevos no requieren clave local: la sesión solo permanece en memoria y, al reabrir, la biblioteca descargada se puede consultar sin conexión; para enviar cambios se debe iniciar sesión o volver a vincular el dispositivo. Para migrar un almacén anterior se necesita su clave original y se conserva la copia cifrada. Una sesión revocada detiene envíos, pero no se promete borrar remotamente datos offline.

Un administrador puede crear integrantes antes de que tengan dispositivo y asignarlos a grupos. Quien reciba una invitación general válida puede consultar y elegir uno de los perfiles normales disponibles en esa iglesia o grupo; no se verifica su identidad individual. Los perfiles de administradores y directores no se ofrecen por este mecanismo. Al promover un perfil, se revocan sus sesiones abiertas mediante selección sin verificar; se puede acceder desde otro dispositivo con una nueva invitación general. La invitación sigue siendo de un uso y caduca.

LAN funciona solo en la red local, no por Internet: abrir por separado la página HTTP/QR de Escenario existente e importar el cancionero exportado. Para acceso remoto se usa la PWA HTTPS con la API de la iglesia. El botón «Sincronizar cancionero» pide confirmar la iglesia activa y encola canciones locales nuevas y ediciones; las colisiones o revisiones obsoletas requieren revisión y no borran los borradores. No se intentan saltar mixed content, CORS ni restricciones de Safari.

LAN: el visor y control web pueden intentar conectar con un enlace HTTP de IP privada, pero el navegador y el servidor pueden bloquearlo por contenido mixto, permisos de red local o CORS. La comunicación real aún no está acreditada; si falla, abre por separado la página HTTP/QR del PC. Importar canciones sigue siendo mediante archivo; no se eluden las restricciones del navegador.

## Puertas de distribución

Pendientes: Safari e instalación física iPhone/iPad, LAN física, staging HTTPS con origen autorizado y API real, interacción entre dispositivos físicos, actualización APK con firma original. No son bloqueos para desarrollo sintético; no autorizan distribución/producción automática. F7 prepara candidatos manuales; véanse [distribución](DISTRIBUTION.md) y [staging](STAGING.md).
