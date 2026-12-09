# Carga inicial puntual sin CLI ni WSL

El workflow [Proyecta · Cargar canciones iniciales](https://github.com/naravena/Proyecta-Ensayo/actions/workflows/turso-import.yml) carga el cancionero inicial de 87 canciones en `proyecta-dev`. No requiere instalar nada en el ordenador ni en el móvil, ni añadir nuevas claves.

## Ejecutar

1. El secreto `TURSO_AUTH_TOKEN` de lectura/escritura ya utilizado para inicializar las tablas debe seguir configurado en el repositorio.
2. En **Actions → Proyecta · Cargar canciones iniciales**, pulsa **Run workflow → main → Run workflow**.
3. Comprueba que termine en verde. El último paso mostrará el total de canciones activas de la base; en una base inicialmente vacía serán 87.

La carga conserva canciones existentes y puede repetirse sin duplicarlas. Usa el único grupo activo o crea `Proyecta` si la base no tiene ninguno. Si hay varios grupos activos o el esquema inicial no coincide, se detiene. El workflow extrae las canciones del SQL y las envía como parámetros en un único lote transaccional, sin ejecutar el script completo ni crear tablas temporales en Turso. Un fallo revierte todo el lote. El archivo SQL sigue disponible para uso local; las canciones y su conversión al modelo `Song` se han comprobado con el núcleo Rust y libSQL local.

`proyecta-inicial.sql` contiene el cancionero proporcionado para esta carga puntual, sin cifrar. El token de Turso permanece como secreto de Actions y no se incluye en el cancionero ni en la APK. Se ejecuta manualmente en `main` o al publicar una corrección con el marcador explícito `[turso-import]` en su mensaje de commit. Otras modificaciones no lanzan la carga. La ejecución se serializa con las migraciones de esta misma base.

Esta operación carga únicamente los datos iniciales. No crea cuentas de usuarios, repertorios ni historial de interpretaciones. No activa todavía la API o la sincronización de Android/escritorio; al implementar esa API habrá que incluir este cancionero en la descarga inicial completa o generar su feed inicial antes de usar cursores incrementales.

## Comprobaciones automáticas

`npm test` en `tools/turso` verifica el esquema y el cancionero real: 87 canciones/689 bloques, segunda carga sin duplicados, respeto de ediciones y eliminaciones, rechazo de varios grupos y rollback ante un fallo durante la importación.
