# Proyecta Ensayo

## Arquitectura

- Aplicación Android complementaria de Proyecta, construida con Tauri 2 y Rust.
- Las canciones y los repertorios deben funcionar sin conexión. Rust es la fuente de verdad para las reglas de negocio.
- El núcleo compartido es `lumenstage-core`, del repositorio `naravena/proyecta`, fijado a un SHA completo en el `Cargo.toml` raíz. No copiar su código dentro de este repositorio.
- Todos los crates que consuman `lumenstage-core` deben heredar la misma dependencia del workspace.
- Actualizar la revisión del núcleo deliberadamente y guardar `Cargo.lock` después de validar el cambio.
- La persistencia SQLite pertenece a `crates/songbook-store`; los adaptadores Tauri, a `src-tauri`; la interfaz, a `web`.

## Datos y credenciales

- No guardar en Git proyectos Android generados, compilaciones, credenciales ni claves de firma.
- No incluir credenciales dentro de la APK.
- Para acceder directamente a Turso, el usuario introduce un JWT exclusivo de esa base de datos. Este modelo está destinado a un equipo de confianza.
- Guardar el token en el almacenamiento privado de la aplicación. Excluirlo de exportaciones, estados de conexión y registros.
- Conservar los datos existentes al actualizar la aplicación o modificar la interfaz.
- Las canciones se sincronizan mediante una cola de cambios sin conexión y resolución explícita de conflictos. Los repertorios siguen siendo locales y el historial está pendiente.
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

## Rediseño de la interfaz

- Utilizar las exportaciones acordadas del diseño de Proyecta Ensayo como referencia visual.
- Seguir Google Material Design 3 y los patrones de interacción de Android.
- Registrar las fases, su alcance y el progreso en `docs/REDISENO.md`.
- Reutilizar componentes y tokens de diseño para colores, tipografía, espaciado, controles y diálogos.
- Implementar la adaptación a teléfonos y tablets y los temas claro y oscuro junto con cada pantalla.
- Contemplar las barras del sistema, el teclado, la orientación horizontal, el texto ampliado y las áreas táctiles.
- Priorizar la legibilidad durante el ensayo y conservar la alineación entre acordes y letra.
- Distinguir la transposición temporal del lector, el tono guardado por aparición en un repertorio y la edición de la tonalidad original.
- Mantener el funcionamiento sin conexión y la sincronización existentes.
- Identificar las funciones nuevas que requiera el diseño y diferenciarlas de los cambios visuales.
- No mostrar acciones sin implementar como si funcionaran.
- Limitar los cambios a la fase actual y evitar refactorizaciones ajenas a su alcance.
- No añadir dependencias sin una necesidad concreta.
- Informar brevemente de los cambios, las comprobaciones realizadas y las limitaciones pendientes.