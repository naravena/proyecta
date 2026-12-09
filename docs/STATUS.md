# Estado de integración

Arquitectura 1.0 documentada; F0–F7 pendientes. No se ha modificado código, ejecutado pruebas ni consultado Turso real.
Base auditada: Desktop 4034f00, Ensayo fbdd2c7, core de Ensayo 77ca5dd.
Hallazgos: falta rehearsal.rs en main Desktop; Desktop JSON, Ensayo SQLite; sync solo canciones, token Turso local y actor dispositivo, repertorios solo locales aunque tablas existen; web depende de Tauri; LAN HTTP y QR existentes.
Bloqueos/validaciones: esquema real Turso, firma APK, compatibilidad WASM, límites Workers, Safari físico, reglas de autoaprobación/arreglos y purga histórica. No secretos en documentación.
Siguiente acción: Hilo 1, F0, verificar HEAD y línea base de ambos repositorios, rama integración, preservar historial y productos. No tocar producción.
Al cerrar fase: fecha/fase, archivos, pruebas y resultados reales, bloqueos, commit, siguiente acción.
