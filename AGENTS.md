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

## Flujo y definición de terminado

La [especificación](docs/specs/README.md) y las decisiones ratificadas definen
intención; el contrato versionado define interfaces; código y pruebas muestran
lo implementado y verificable. Gherkin define aceptación; la matriz generada
declara cobertura, no resultados. Registra discrepancias sin asumir decisiones.

1. Identifica la necesidad, el impacto y los riesgos.
2. Consulta la especificación del dominio.
3. Crea o actualiza requisitos antes de cambiar comportamiento.
4. Define o actualiza criterios Gherkin, conservando IDs.
5. Escribe una prueba que detecte el cambio cuando sea viable.
6. Implementa la solución mínima.
7. Ejecuta validación y regresión selectiva según [TESTING.md](docs/TESTING.md).
8. Actualiza contratos y [trazabilidad](docs/qa/README.md) afectados.
9. Comprueba los criterios de aceptación; distingue simulación, integración y aceptación física.
10. Registra resultados, limitaciones y siguiente acción en [STATUS.md raíz](STATUS.md).

Aplica el flujo proporcionalmente: cambios visuales menores, verificación
específica; refactor sin cambio funcional, regresión pertinente; defectos,
reproducción y prueba de regresión; funcionalidades nuevas, SDD + BDD + TDD
cuando corresponda; cambios transversales o P0, análisis de impacto completo.
No añadas documentación ceremonial. Usa datos sintéticos, entornos aislados y
veredictos deterministas. Conserva los controles de distribución por separado.
Terminado significa criterios comprobados, documentación afectada coherente y
evidencia reproducible; si un criterio obligatorio sigue abierto, no declares cierre.

## Seguridad e integridad

- Autorización en servidor por operación, iglesia y grupo. Aislamiento multi-tenant.
- Escrituras transaccionales e idempotentes, revisiones inmutables y colas recuperables.
- No reescribir migraciones aplicadas ni exponer credenciales o datos privados.
- No entregar notas o avisos privados a salidas públicas ni clientes no autorizados.
- Preservar datos, contratos, identificadores Tauri, formatos y firma Android.
- No modificar producción, facturación, antoniogaudi, proyecta-dev, stashes o archivos de recuperación sin autorización.

## Continuidad

Registra de forma concisa los cambios relevantes, pruebas, limitaciones y siguiente acción. Mantén actualizada únicamente la documentación afectada. Usa [STATUS.md raíz](STATUS.md) como referencia vigente; el [estado bajo docs](docs/STATUS.md) es histórico.