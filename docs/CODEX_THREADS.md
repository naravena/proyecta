# Seis hilos de Codex

Secuenciales por hitos; no seis agentes simultáneos. Hilo maestro de arquitectura fuera de ejecución. Medio por defecto, alto para core/seguridad/conflictos; subagentes excepcionalmente. Reiniciar contexto al cerrar hito, no por reloj. Leer AGENTS, STATUS, REPO_MAP y solo fase/ADR pertinentes. Cada prompt incluye cierre: pruebas, STATUS, commit/push rama autorizada, detener ante fallo crítico. No tocar producción sin autorización.

| Hilo | Fases | Resultado |
|---|---|---|
| 1 | F0-F1 | Monorepo y único core Rust/persistencia |
| 2 | F2-F3 | Turso, contratos, API y seguridad |
| 3 | F4.1-F4.3 | Sync, aprobaciones, repertorios e historial |
| 4 | F5.1-F5.2 | Desktop y Android conectados, directo protegido |
| 5 | F6 | PWA iOS/web con UI compartida |
| 6 | F7 | Regresión, rendimiento y distribución |

## Prompts
1. Lee AGENTS.md, docs/STATUS.md, REPO_MAP y F0-F1 de ECOSYSTEM_ROADMAP. Importa naravena/Proyecta-Ensayo preservando historial/firma/identidad y reconcilia core 77ca5dd. No rediseñes ni toques Turso. Ejecuta secuencialmente y valida cada fase.
2. Lee F2-F3 y ADR 003/004. Evoluciona esquema, OpenAPI y Worker seguro en pruebas. Verifica runtime y autorización; no producción.
3. Lee F4 y ADR 005. Reutiliza sync existente, migra HTTPS, añade propuestas, papelera, repertorios e historial. Valida conflictos y reintentos por subfase.
4. Lee F5 y ADR 006. Integra Desktop/Android sin perder UI ni funciones. Protege directo y conserva LAN. Valida migraciones y pruebas cruzadas.
5. Lee F6 y ADR 007. Adapta UI Ensayo, IndexedDB, SW, paridad musical y LAN; registra pruebas Safari físico pendientes.
6. Lee F7 y TESTING. Regresión completa, mediciones, backups, recuperación y artefactos. No activar producción ni revocar tokens sin autorización.

Añade a cada prompt: ejecuta solo el alcance, actualiza STATUS/REPO_MAP, pruebas y resultados reales, commit y push por fase validada, detente ante bloqueo crítico, resumen conciso.
