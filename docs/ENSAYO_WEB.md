# Ensayo web (F6)

Reutiliza `apps/ensayo/web` y `apps/shared-web`; no frontend alternativo ni bundler/framework nuevo. Música y ChordPro se ejecutan en el core Rust por WASM. No tiene transporte Turso directo.

## Construir y comprobar

- Bun 1.4.5: `bun install --frozen-lockfile`.
- Rust: `rustup target add wasm32-unknown-unknown`.
- Instalar la CLI oficial wasm-bindgen **0.2.130** localmente; añadir su directorio al PATH del terminal o indicar `WASM_BINDGEN` con ruta al ejecutable. No se requiere instalación global.
- `bun tools/build-ensayo-web.mjs` genera bindings, WASM, copia el icono existente y calcula la lista pública/hash de caché. Los generados están ignorados; servir el directorio web completo después del build.
- `cargo build -p proyecta-ensayo-web --example music_bridge --locked`; `bun apps/ensayo/tests/wasm.mjs` comprueba paridad nativa/WASM.
- `bunx playwright install chromium webkit`; `bun apps/ensayo/tests/web.mjs` valida UI, almacenamiento, offline, actualización SW y transporte sintético. No prueba Safari físico ni staging.

## Instalar y actualizar

Servir sobre HTTPS con MIME `application/wasm` y `text/javascript`; localhost se admite en desarrollo. La API debe autorizar exactamente el origen web mediante CORS existente, sin comodines ni credenciales ambientales. No se cambia configuración de producción aquí.

iPhone/iPad: Compartir → Añadir a pantalla de inicio. Otros navegadores: Instalar aplicación. Abrir una vez online y esperar a que el Service Worker esté listo antes de desconectar. La nueva versión queda esperando hasta cerrar todas las pestañas; guardar primero. No se fuerza recarga de editores ni se borra IndexedDB/cola.

El navegador puede eliminar datos por cuota, configuración o desinstalación. Los errores de escritura no confirman guardado. Exportar canciones con regularidad (el formato existente no incluye repertorios ni sesiones). Nunca limpiar el sitio para resolver un conflicto con cambios pendientes. Reabrir perfiles exige la clave local; conservarla. Una sesión revocada detiene envíos, pero no se promete borrar remotamente datos offline.

LAN: abrir por separado la página HTTP/QR de Escenario existente; importar el cancionero exportado. No se intentan saltar mixed content, CORS ni restricciones de Safari.

## Puertas de distribución

Pendientes: Safari e instalación física iPhone/iPad, LAN física, staging HTTPS con origen autorizado y API real, interacción entre dispositivos físicos, actualización APK con firma original. No son bloqueos para desarrollo sintético; no autorizan distribución/producción automática. F7 prepara candidatos manuales; véanse [distribución](DISTRIBUTION.md) y [staging](STAGING.md).
