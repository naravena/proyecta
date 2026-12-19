# Proyecta Ecosystem — arquitectura vigente

Estado: arquitectura multi-tenant sobre tronco `main` (Trunk-Based Development). Véanse `ADR-001` a `ADR-008`.

## Límites y plataforma
Monorepo `naravena/proyecta`; Desktop Windows, Ensayo Android y PWA iOS/web son productos independientes. Infraestructura compartida a coste 0 €: una única base Turso (`proyecta-ecosystem`), una única API en Supabase Edge Functions (`/functions/v1/proyecta/v1`) y PWA estática en Cloudflare Pages. Rust compartido para música (`crates/core-engine`); SQLite nativo (`crates/songbook-store`), IndexedDB web. JS existente, TS selectivo; misma UI Ensayo para Android/PWA. Bun para tooling. No añadir microservicios ni frameworks adicionales sin justificación.

## Dependencias
Presentación → casos de uso → dominio Rust puro. Adaptadores SQLite, HTTPS y LAN separados; API TS sobre APIs web estándar, autorización y transacciones en servidor. WASM (`crates/ensayo-web`) para lógica musical web; no duplicar lógica musical fuera de Rust. API y PWA no dependen de Tauri.

## Datos multi-tenant
Esquema SQLite/libSQL en [las migraciones 0001–0007](../database/migrations/), incluidas recuperación de plataforma y sesiones de perfil seleccionado, particionado por `workspace_id` (iglesia): `workspaces`, `workspace_owners`, `workspace_members`, `users`, `people`, `bands`, `band_members`, `songs`, `song_revisions`, `song_proposals`, `proposal_decisions`, `events`, `setlists`, `setlist_items`, `setlist_revisions`, `setlist_revision_items`, `setlist_publications`, `event_assignments`, `performances`, `performance_participants`, `performance_voids`, `sync_operations`, `sync_changes`, `audit_events`. Mantener UUID, revisiones inmutables, `pinned_revision`, `target_key` y `deleted_at`. No purgar referencias históricas ni inferir historial musical desde clics de proyección.

## Identidad, iglesias y permisos
Bootstrap inicial protegido (`POST /bootstrap`, uso único). La creación de iglesias adicionales (`POST /workspaces`) requiere autorización de plataforma (`BOOTSTRAP_TOKEN`), sin registro público abierto. Un usuario (`user_id`) puede pertenecer a varias iglesias con rol independiente por iglesia (`admin`, `editor`, `viewer`) y por grupo (`director`, `member`). Invitación temporal de un uso, vinculación segura de dispositivo/perfil y sesión revocable por iglesia/dispositivo. La bóveda con clave manual es compatible con perfiles legados; los perfiles nuevos dependen del adaptador (protección Windows, perfil de dispositivo Android o sesión PWA no persistida). Contraseña administrativa de mínimo 15 caracteres, scrypt, limitación de intentos y refuerzo de sesión de 5 minutos; recuperación del propietario mediante passkeys y códigos de un solo uso.

Un único cancionero oficial compartido por todas las bandas de cada iglesia; revisiones inmutables, `target_key` absoluto por entrada de repertorio y transposición personal local. El flujo de propuestas exige decisión explícita (incluida autoaprobación auditada); además, el contrato expone una escritura oficial auditada mediante `song.sync`. La política de producto entre ambos flujos no debe inferirse del código. Cualquier miembro de banda puede crear, editar y publicar repertorios de su banda y gestionar membresías ordinarias de su banda, sin elevar privilegios, nombrar directores ni retirar responsables protegidos. Solo `director`/`admin` modifica la tonalidad global del repertorio (`key.write`). Papelera recuperable; purga definitiva restringida al propietario con refuerzo y sin referencias.

## Sincronización y offline
Local primero; persistir edición y cola atómicamente por ámbito (`workspace:user:band`). Operación UUID, actor autenticado por Bearer opaco, revisión base y hash. Servidor verifica membresía y permisos vigentes en cada transacción. Reintento idempotente; rechazo explícito sin descartar borradores ni bloquear la descarga remota; conflictos por revisión con resolución manual (nunca last-write-wins). Cursores HMAC ligados a ámbito y huella de acceso; recuperación consistente por snapshot si caduca o cambia visibilidad. Sync cada 30 s en primer plano y al abrir, guardar o reconectar, con backoff exponencial y jitter.

## Producción y seguridad
El servicio activo no recibe cambios remotos automáticamente. Una publicación fija revisiones y tonos; Desktop puede abrirla explícitamente y conservar su procedencia; publicar no equivale a activar. El historial local de envíos al directo no confirma interpretaciones: la API registra confirmaciones explícitas y anulaciones por separado. LAN y QR son independientes de Internet. Los perfiles compartidos usan HTTPS y no reciben el token Turso de la API. La conexión libSQL directa de Ensayo es compatibilidad heredada separada, no autenticación multi-tenant.

## CI y entrega
Cargo Workspace + Bun Workspace. Trunk-Based Development sobre `main`, ramas cortas por cambio y borrado tras integrar. CI selectiva por rutas; empaquetado manual/tags independientes (`desktop-v*`, `ensayo-v*`, `web-v*`). No publicar ni tocar producción sin autorización.
