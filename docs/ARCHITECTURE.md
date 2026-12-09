# Proyecta Ecosystem — arquitectura 1.1

Estado: arquitectura 1.1 ratificada para F2/F3, implementación en curso. Véanse ADR-001 a ADR-008 y ECOSYSTEM_ROADMAP.md.

## Límites
Monorepo naravena/proyecta; Desktop Windows, Ensayo Android y PWA iOS/web son productos independientes. API Cloudflare Workers + Turso. Rust compartido para música; SQLite nativo, IndexedDB web. JS existente, TS selectivo; misma UI Ensayo para Android/PWA. Bun para tooling, no runtime Workers (workerd). No frameworks adicionales sin justificación.

## Dependencias
Presentación → casos de uso → dominio Rust puro. Adaptadores SQLite, HTTPS, LAN separados; API TS sobre APIs web estándar, autorización y transacciones en servidor. WASM para lógica musical web sujeto a prueba; no duplicar sin ADR. No dependencia circular. Conservar core-engine y songbook-store; adaptar turso-sync hacia HTTPS sin perder comportamiento. API y PWA no dependen de infraestructura Tauri.

## Datos
Conservar esquema de Ensayo: workspaces (iglesia), users, people, workspace_members, songs, song_revisions, events, setlists, setlist_items, event_assignments, performances, performance_participants, performance_voids, sync_operations, sync_changes. Ampliar mediante migraciones nuevas: bandas/membresías, sesiones/dispositivos/invitaciones, propuestas, configuraciones musicales por banda, revisiones publicadas de repertorio y auditoría. Nombres finales sujetos a esquema real. Mantener UUID, revisiones inmutables, pinned_revision, target_key, deleted_at. No purgar referencias históricas. Conservar distinción entre clics de proyección e interpretaciones confirmadas.

## Identidad y permisos
Nombre visible + identidad UUID, invitación temporal de un solo uso, vinculación segura y sesión revocable. PIN de al menos seis dígitos exclusivamente local, nunca credencial remota. Contraseña administrativa de mínimo 15 caracteres, hash seguro, limitación de intentos y refuerzo de sesión de cinco minutos. Recuperación del propietario mediante passkeys previamente registradas y códigos de recuperación de un solo uso, con bibliotecas consolidadas compatibles con Workers. Bootstrap inicial protegido y no reutilizable. Al menos un administrador/propietario activo; no exponer datos personales ni secretos en logs.

Un único cancionero y arreglo musical oficial compartido por todas las bandas; ninguna variante musical por banda. Revisiones inmutables, tono absoluto por entrada de repertorio y transposición personal local. Todos proponen canciones/ediciones; administrador/propietario aprueba mediante acción explícita auditable, incluida la autoaprobación. Todos los miembros pueden crear, modificar y publicar repertorios de su banda y gestionar sus membresías, sin elevar privilegios, nombrar directores ni eliminar responsables protegidos. Solo director/admin modifica la tonalidad global del repertorio; publicar no permite eludirlo. Papelera recuperable; borrado definitivo solo del propietario con autenticación reforzada y sin romper revisiones, repertorios ni historial.

## Sincronización
Local primero; persistir edición y cola atómicamente. Operación UUID, actor autenticado, revisión base y contenido/hash. Servidor verifica membresía y permiso actual, valida, registra resultado y feed en una transacción. Reintento idempotente; rechazo explícito sin perder borrador; conflictos por revisión, fusión de campos independientes solo si preserva invariantes; resto manual. Cursor incremental por ámbito, recuperación consistente si obsoleto. No usar reloj del cliente como autoridad. Propuestas nunca sustituyen automáticamente revisión oficial. Repertorios versionados y publicación explícita.

## Producción
Servicio activo es copia estable de revisión publicada y canciones fijadas. Biblioteca puede actualizarse sin alterar diapositiva, preview, notas, pantalla negra ni salida activa. Cambios urgentes solo deliberados por operador local. Servidor HTTP LAN y QR existentes, claves independientes de control/escenario; no exponer notas privadas. Dos PC independientes, sin failover sincronizado en esta entrega. Medios, temas y monitores locales. Historial musical no inferido de clics.

## Seguridad
Token Turso solo en Worker. Sesiones nativas en almacenamiento seguro; web cookies HttpOnly/Secure y CSRF según diseño. Límites de intentos y caducidad; permisos verificados en cada operación incluso al reconectar. No prometer borrado remoto de cachés offline. No registrar secretos. Migración de clientes directos y revocación de tokens antiguos en cutover autorizado. Entornos separados; verificar esquema Turso real antes de despliegue (no bloquea desarrollo sintético). Validar workerd local y documentar CPU/latencia/coste y transacciones libSQL; staging solo con acceso disponible, nunca inventar resultados.

## CI y entrega
Cargo Workspace + Bun Workspace. Lockfiles y herramientas fijadas. Bun install --frozen-lockfile; Cargo fmt/clippy/test; Bun Test, Playwright y pruebas runtime Worker. Filtros transitivos, cachés Cargo/Gradle/Bun, jobs paralelos; empaquetar por hitos/manual/tags, publicación condicionada a tests. Preservar firma APK e identidad Tauri. Versiones independientes desktop-v*, ensayo-v*, web-v*. No producción sin autorización y recuperación probada.

## No alcance
Rediseño completo, iOS nativo, chat, notificaciones push, estadísticas avanzadas, multimedia cloud, failover de proyección, WebSocket nuevo, microservicios. Safari físico, WASM, esquema Turso real, límites Worker y migraciones deben validarse.
