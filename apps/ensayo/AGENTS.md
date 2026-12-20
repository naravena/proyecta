# Proyecta Ensayo

## SDD

- Sigue el flujo y la definición de terminado del [AGENTS.md raíz](../../AGENTS.md). Consulta [la ficha de dominio](../../docs/specs/README.md) y distingue intención confirmada, comportamiento observado y aceptación de cada adaptador.

## Arquitectura

- Aplicación Android complementaria de Proyecta, construida con Tauri 2 y Rust.
- Las canciones y los repertorios deben funcionar sin conexión. Rust es la fuente de verdad para las reglas de negocio.
- El núcleo compartido es `lumenstage-core`, dependencia local del workspace raíz. El módulo musical se reconcilió con `77ca5dd`; no duplicar lógica en los adaptadores.
- Todos los crates que consuman `lumenstage-core` deben heredar la misma dependencia del workspace.
- Validar ambos consumidores al cambiar el núcleo compartido y guardar `Cargo.lock`.
- La persistencia SQLite pertenece a `crates/songbook-store`; los adaptadores Tauri, a `src-tauri`; la interfaz, a `web`.

## Datos y credenciales

- No guardar en Git proyectos Android generados, compilaciones, credenciales ni claves de firma.
- No incluir credenciales dentro de la APK.
- Los perfiles compartidos usan únicamente la API HTTPS. Los datos de Turso directo de Android son recuperación local; no reactivar la conexión ni reenviar la cola archivada.
- Mantener las credenciales heredadas en el almacenamiento original privado; excluirlas de recuperación, exportaciones, diagnósticos y registros.
- Conservar los datos existentes al actualizar la aplicación o modificar la interfaz.
- Las canciones se sincronizan mediante una cola de cambios sin conexión y resolución explícita de conflictos. Los repertorios locales son distintos de borradores y publicaciones de banda. El historial local y las interpretaciones confirmadas son flujos distintos.
- No afirmar que una función está implementada hasta que su comportamiento exista y se haya comprobado.

## Validación y compilación

- Ejecutar por separado:
  - `cargo test -p proyecta-turso-sync --features local-tests --lib --locked`
  - `cargo test -p proyecta-songbook-store --locked`
- No combinar estas pruebas en una misma ejecución de Cargo: utilizan dos motores SQLite nativos que no deben unificarse.
- Ejecutar la prueba de interfaz con Rust y SQLite reales cuando se modifique la interfaz.
- Centrar las comprobaciones en el cambio realizado. No repetir pruebas completas sin cambios, fallos o dudas que lo justifiquen.
- Añadir pruebas cuando un comportamiento nuevo o una regresión lo requieran; evitar pruebas que solo reproduzcan detalles de implementación.
- La APK se genera mediante GitHub Actions. Dejar su generación al usuario, salvo petición expresa.
- Mantener separadas las firmas de pruebas y producción. La caché de GitHub Actions es temporal y no sustituye una copia duradera de la clave.

## Interfaz compartida

- Android y PWA consumen `web` con adaptadores distintos. Mantén temas, adaptación, accesibilidad y alineación de acordes; comprueba el consumidor afectado. El [rediseño anterior](docs/REDISENO.md) es histórico.
