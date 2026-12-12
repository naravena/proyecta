# Proyecta — guía de agentes

## Flujo Trunk-Based Development

- `main` es la única rama permanente de desarrollo.
- Usa ramas cortas para cambios aislados, integra con frecuencia en `main` tras validar las pruebas pertinentes y elimina las ramas ya integradas. No crees ramas por fase del roadmap ni uses `force push`.
- Mantén un único worktree por defecto (`lumenstage`).
- CI selectiva según rutas afectadas y tags independientes por producto (`desktop-v*`, `ensayo-v*`, `web-v*`). Integrar en `main` no equivale a activar producción.

## Principios e invariantes técnicos

- **Dominio y plataformas**: Rust (`crates/core-engine`) es autoritativo para lógica musical y transiciones de proyección, sin depender de Tauri, SQLite o Turso. Windows es el primer destino desktop; preserva datos, identificadores Tauri, firma APK y formatos.
- **Offline y directo**: biblioteca, proyección y LAN funcionan sin Internet. Separa preview, directo y estado musical; cambios remotos nunca mutan un servicio activo. No expongas notas privadas ni alertas de escenario en proyección pública o LAN Escenario.
- **Multi-tenant y seguridad**: una única base Turso (`proyecta-ecosystem`), una API Supabase Edge (`/functions/v1/proyecta/v1`) y una PWA en Cloudflare Pages. Autorización en servidor por operación, iglesia (`workspace_id`) y grupo (`band_id`). Sin tokens Turso en clientes, sin secretos ni datos personales en logs y criptografía mediante bibliotecas estándar.
- **Datos e idempotencia**: escrituras transaccionales e idempotentes, revisiones inmutables y borradores/cola local recuperables. No reescribas migraciones SQL aplicadas.
- **Tooling y código**: Bun para JS/TS; Cargo/Tauri/Gradle para nativo; `workerd`/Deno para API. Aplica KISS, SOLID, DRY y YAGNI; cambios pequeños, legibles y sin dependencias innecesarias.

## Verificación y protección de recursos

- Lee solo los archivos necesarios antes de editar; responde de forma concisa y reporta únicamente resultados, pruebas y bloqueos reales.
- Valida `cargo fmt`/`clippy`/tests y las pruebas JS/TS pertinentes al cambio sin rebajar aserciones. Documenta bloqueos tras dos intentos fallidos sobre la misma hipótesis.
- Cada funcionalidad o corrección aporta pruebas pertinentes cuando sea viable. Reutiliza cobertura existente y valida el comportamiento en el nivel más bajo que detecte el riesgo. Cualquier cambio funcional o de cobertura debe actualizar sus escenarios y referencias en [docs/qa](docs/qa/README.md), sin renumerar IDs existentes.
- Usa entornos aislados y datos sintéticos en ejecución y artefactos. La IA puede ayudar a diseñar pruebas, pero los veredictos son deterministas, sin LLM en ejecución.
- Mantén separadas la selección CI, la regresión y el empaquetado. Documenta alcance y prerrequisitos en [TESTING](docs/TESTING.md).
- No toques stashes, archivos de recuperación, `antoniogaudi`, `proyecta-dev` ni infraestructura o bases de producción sin autorización explícita.
