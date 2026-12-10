# Proyecta — guía de agentes

- Ejecuta solo la fase asignada de docs/ECOSYSTEM_ROADMAP.md. Lee STATUS, REPO_MAP y ADR pertinentes; no repitas auditorías sin evidencia nueva.
- Arquitecto: planifica sin implementar. Desarrollador: ejecuta el alcance aprobado. Reutiliza antes de crear; no rediseñes sin autorización.
- Windows es el primer destino desktop. Preserva funciones, datos, identificadores Tauri, firma APK, formatos y compatibilidad.
- Rust es autoritativo para lógica musical y transiciones de proyección; Tauri y frontend son adaptadores. Contratos generados reproducibles y versionados.
- Dominio sin dependencia de Tauri, SQLite o Turso. SOLID, KISS, DRY, YAGNI; sin abstracciones ni dependencias injustificadas.
- Biblioteca, proyección y LAN funcionan sin Internet. Separa preview, directo y estado musical; nunca apliques cambios remotos a un servicio activo. No expongas notas privadas ni alertas de escenario en proyección pública.
- Bun para dependencias, scripts, bundling y pruebas JS/TS; install --frozen-lockfile en CI. Cargo/Tauri/Gradle para tareas nativas. Workers ejecuta workerd, no Bun. Conserva JS, TS selectivo.
- No distribuyas tokens Turso; autorización servidor por operación. No registres secretos, PIN ni datos personales. Criptografía mediante bibliotecas consolidadas.
- Escrituras transaccionales e idempotentes, revisiones inmutables, cambios pendientes recuperables. No reescribas migraciones aplicadas ni alteres producción sin autorización.
- Rust fmt/clippy/tests; JS/TS módulos cohesivos, validación externa, DOM seguro y accesibilidad. Añade pruebas pertinentes; no rebajes controles para pasar CI.
- CI selectiva según dependencias transitivas, versiones fijadas, caché y jobs independientes; publicación solo tras controles obligatorios.
- Commit y push por fase/subfase validada en rama autorizada; no force push. Coordina cambios de contratos/IPC y evita agentes simultáneos sobre los mismos archivos.
- Lee rutas y rangos relevantes; respuestas concisas, sin volcar logs/código. Sin subagentes por defecto; solo por solicitud explícita. Tras dos intentos fallidos sobre la misma hipótesis, documenta bloqueo.
- Antes de modificar una interfaz, localiza consumidores, exports, fixtures y configuración afectados. Prefiere funciones de la plataforma/biblioteca estándar antes de añadir una dependencia; un diff breve debe seguir siendo legible.
- Cierra cada fase actualizando STATUS con cambios, archivos, pruebas/resultados, riesgos y siguiente acción. No declares completa una función no verificada.
- Para reiniciar contexto: objetivo, estado, archivos, decisiones, pruebas, bloqueos y siguiente paso.
- Roadmap histórico de Desktop: docs/ROADMAP.md; preservar sus capacidades y pendientes, priorizar integración según nuevo roadmap.

## Eficiencia permanente

- Ponytail: reutilizar, KISS/YAGNI y mínimo código necesario; sin abstracciones prematuras. Priorizar producto funcional, posponer refinamientos no esenciales.
- Caveman: respuestas, informes y comentarios concisos sin reducir claridad del código. Búsquedas, diffs y lecturas acotados; no volcar logs ni repetir auditorías cerradas.
- RTK manual para Cargo si está disponible; conservar exit code y diagnóstico original. Graphify solo si rg y REPO_MAP no bastan. Sin instalaciones globales ni proxies.
- CI pertinente por dependencias transitivas; no empaquetar APK/EXE para backend/documentación. Regresión completa al cerrar F4, integrar o publicar (antes si cambia el destino). No duplicar suites equivalentes; cancelar runs obsoletos. Estado resumido y logs solo de fallos, sin polling repetitivo. Tras pruebas locales y push se puede avanzar registrando CI pendiente; revisar todos los resultados antes del cierre. Mantener gates obligatorios de integración/publicación.

## Continuidad de fases

- Antes de iniciar una fase, contrastar STATUS con HEAD, ascendencia y resultados reales de CI.
- Si la documentación está desactualizada, corregirla y continuar. No repetir fases cerradas.
- Distinguir bloqueos de desarrollo de bloqueos de distribución.
- Un target, dependencia o herramienta de desarrollo ausente no constituye un bloqueo por sí mismo: comprobar requisitos e instalar localmente lo imprescindible desde fuentes oficiales, sin modificaciones globales innecesarias.
- Registrar avances mediante commits recuperables. No detenerse tras completar una preparación aislada.