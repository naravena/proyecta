# Proyecta — AGENTS.md

## Objetivo

Entrega cambios funcionales, mantenibles y verificados con el mínimo trabajo necesario. Decide cómo resolver cada tarea según su alcance, riesgos y criterios de aceptación. Reutiliza antes de crear.

## Arquitectura

- Rust es autoritativo para lógica musical y proyección. Tauri y frontend son adaptadores.
- Bun para JS/TS; Cargo, Tauri y Gradle para nativo; workerd/Deno para API.
- SQLite e IndexedDB para persistencia local.
- Turso como base central multi-tenant, Supabase Edge como API y Cloudflare Pages para PWA.
- Windows 11 es el destino principal de Desktop.
- Biblioteca, proyección y LAN funcionan offline. Preview y directo son independientes; los cambios remotos no alteran un servicio activo.
- Mantén el código sencillo, coherente con el repositorio y sin abstracciones o dependencias injustificadas.

## Ejecución

- Consulta únicamente los archivos y documentos relevantes.
- Elige herramientas, procedimiento y delegación según su utilidad y coste.
- Respeta el alcance aprobado y preserva funcionalidades existentes.
- Evita auditorías repetidas, comprobaciones equivalentes y reintentos sin evidencia nueva.
- Completa los criterios de aceptación; informa de los bloqueos reales sin declarar éxito prematuramente.

## Git y entrega

- Trunk-Based Development: main como única rama permanente, ramas temporales e integración frecuente.
- Un worktree por defecto. No crear ramas por fase ni usar force push.
- Commit por cambio coherente y validado; push a la rama autorizada.
- CI selectiva y tags independientes por producto.
- Integrar código no equivale a desplegar producción.

## Calidad

- Sigue [TESTING.md](docs/TESTING.md).
- Verifica cada riesgo en el nivel de prueba más bajo que permita detectarlo. Reutiliza cobertura y ejecuta las validaciones pertinentes.
- Añade pruebas para funcionalidades y defectos cuando corresponda.
- Actualiza el [catálogo Gherkin y su trazabilidad](docs/qa/README.md) cuando cambie el comportamiento o la cobertura. Conserva los IDs existentes.
- Usa datos sintéticos, entornos aislados y veredictos deterministas.
- Separa validación, regresión y empaquetado. Conserva los controles obligatorios de integración y distribución.
- No ocultes fallos ni debilites aserciones. Distingue simulación, integración y aceptación física.

## Seguridad e integridad

- Autorización en servidor por operación, iglesia y grupo. Aislamiento multi-tenant.
- Escrituras transaccionales e idempotentes, revisiones inmutables y colas recuperables.
- No reescribir migraciones aplicadas ni exponer credenciales o datos privados.
- No entregar notas o avisos privados a salidas públicas ni clientes no autorizados.
- Preservar datos, contratos, identificadores Tauri, formatos y firma Android.
- No modificar producción, facturación, antoniogaudi, proyecta-dev, stashes o archivos de recuperación sin autorización.

## Continuidad

Registra de forma concisa los cambios relevantes, pruebas, limitaciones y siguiente acción. Mantén actualizada únicamente la documentación afectada. Utiliza STATUS.md para facilitar la continuidad entre agentes.