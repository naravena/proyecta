# F0.1 — Entorno de desarrollo (2026-12-09)

## Política permanente H3

Ponytail: reutilizar, KISS/YAGNI, mínimo código sin abstracciones prematuras. Caveman: comunicación y comentarios concisos, código claro. Consultas/diffs/lecturas acotados, sin logs completos ni auditorías repetidas. RTK manual para Cargo disponible, preservando exit y diagnóstico; Graphify solo si rg y REPO_MAP no bastan. Sin subagentes por defecto, instalaciones globales ni proxies. Priorizar funcionalidad y diferir refinamientos.

CI por componentes y dependencias transitivas, suites sin duplicados equivalentes, cancelación de runs obsoletos. H3 backend/docs no empaqueta APK/EXE; validación integral mediante workflow_dispatch o marcador explícito `[full-ci]` en commit de cierre F4 y en integración/publicación, o antes si afecta al destino. Tras pruebas locales y push continuar con CI pendiente registrada, sin polling; consultar resumen/logs de fallos y verificar resultados antes de cerrar. Gates de release intactos. Android: máximo dos reintentos adicionales (30/60 s) solo para descargas Maven identificadas con HTTP 429/502/503/504; otros fallos conservan su exit sin retry.

## Herramientas recomendadas

- **Base: Git/Cargo + búsquedas `rg` acotadas.** Ya disponibles; no añadir un servicio ni un proxy de contexto.
- **RTK OSS 1.3.0, opcional y explícito para Cargo.** Probado desde PowerShell mediante el ejecutor de Codex en Windows x64, sin hooks. No anteponerlo automáticamente a todos los comandos.
- **Graphify 0.9.129, piloto local opcional.** Útil para explorar relaciones Rust/JS; no necesario para localizar un símbolo conocido en este árbol pequeño. No instalar su skill, hooks, servidor MCP ni modo watch por defecto.
- **Ponytail: incorporar solo reglas nuevas**, no el plugin completo. La revisión de consumidores/exports/fixtures/configuración y la preferencia por biblioteca estándar/plataforma se añadieron en una sola regla a [AGENTS.md](../AGENTS.md). Reutilización, KISS/DRY/YAGNI, alcance cerrado y preservación de validación/errores ya estaban cubiertos.

Fuentes oficiales revisadas, no forks:

| Fuente | Versión/revisión y procedencia |
| --- | --- |
| [Ponytail](https://github.com/DietrichGebert/ponytail/blob/ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10/AGENTS.md) | Reglas y skill en `ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10`; MIT. No instalado |
| [Graphify](https://github.com/Graphify-Labs/graphify/tree/v0.9.129) | Paquete PyPI **`graphifyy==0.9.129`**, CLI `graphify`; tag `10e7522ede1b4ddd1421bdc6c710988dfe9bc35a`; Apache-2.0 y avisos MIT incluidos. Python 3.14.0, dentro de su rango `>=3.11.5,<3.15` |
| [RTK](https://github.com/rtk-ai/rtk/releases/tag/v1.3.0) | Tag `b3693b49c56ce2bf8d6529600a8a586345a6f226`; ZIP oficial **`rtk-oss-x86_64-pc-windows-msvc.zip`**, Apache-2.0. No usar la edición completa por equivalencia: incluye engine BUSL-1.1 |

RTK ZIP: SHA-256 verificado contra el digest publicado por GitHub: `dafffdafcaf7213a5ce125e5d1ffe17207ce93bbb7b69214199b0bef11dc1341`. Binario **sin firma Authenticode**: el digest verifica integridad respecto de esa publicación, no aporta un segundo origen independiente.

Graphify se instaló únicamente en un venv temporal mediante wheels (`--only-binary=:all:`); `pip check` pasó. Se comprobó que `cli.py` del paquete coincide con el tag oficial normalizando LF/CRLF; no es una auditoría de todas sus dependencias. El freeze completo queda en el directorio temporal de la evaluación. Son 32 distribuciones incluyendo pip; venv: 179.359.322 bytes (~171 MiB).

## Configuración mínima propuesta

Se prepara únicamente [`.graphifyignore`](../.graphifyignore) y documentación; las aplicaciones no reciben dependencias. Todo binario, venv, grafo, fixture, log y base RTK de la prueba está fuera del repositorio, bajo el directorio temporal `proyecta-f01-20261209` del ejecutor. No se modificaron PATH, perfiles, configuración global ni hooks.

### Graphify: extracción estructural, nunca backend implícito

Desde un terminal de evaluación desechable, con Python/Graphify en un venv local y `$audit` apuntando a un directorio temporal propio:

```powershell
$env:GRAPHIFY_BACKEND = 'none'
$env:GRAPHIFY_OUT = Join-Path $audit 'graph-output'
$env:GRAPHIFY_MAX_WORKERS = '1'
$env:PYTHONHASHSEED = '0'
& $graphifyPython -m graphify extract . --code-only --no-cluster
```

`$graphifyPython` es la ruta absoluta al Python del venv, no el alias de Windows Store. No ejecutar `graphify install`: también puede modificar la integración del agente. No usar backend automático, APIs, etiquetado LLM, exportación HTML ni conectores cloud. Revisar la lista de fuentes antes de indexar; el índice local puede contener código y debe tratarse como privado.

La exclusión preparada cubre `.env*`, directorios de secretos/credenciales, claves/certificados privados, SQLite, logs, lockfiles, binarios, medios, `target`, `node_modules`, venv/cachés, builds/dist y `gen`/`generated`. Respeta además gitignore; no usar `--no-gitignore`. No es un detector universal de secretos: archivos fuente con secretos incrustados requieren revisión y no deben compartirse. No volcar `graph.json` al contexto: usar consultas con presupuesto y luego leer las líneas fuente necesarias.

### RTK: prefijo manual y almacenamiento local separado

```powershell
$env:RTK_TELEMETRY_DISABLED = '1'
$env:RTK_SUPPRESS_HOOK_WARNING = '1'
$env:RTK_DB_PATH = Join-Path $audit 'rtk-history.db'
$env:RTK_RECALL_DB = Join-Path $audit 'rtk-recall.db'
& $rtk cargo test -p lumenstage-core --locked
```

`$rtk` es la ruta absoluta al binario OSS validado. No ejecutar `rtk init`, no registrar hooks ni instalar proxy/daemon. Telemetría: `consent=never asked`, `enabled=no`, bloqueo por variable confirmado. El tracking guarda métricas/comandos localmente; recall guarda salida completa para recuperar diagnósticos. No desactivar recuperación para ahorrar tokens, no envolver comandos que impriman secretos y no sincronizar estas bases a cloud.

Ante salida ambigua/truncada, consultar el raw capturado o `rtk recall <id> --full`; el código de salida del proceso original sigue siendo el criterio de fallo. Guardar `$LASTEXITCODE` inmediatamente, antes de otro comando. La compresión no sustituye tests ni verificaciones de CI.

Reversión: cerrar el terminal desechable para descartar variables; retirar binario/venv/índices/bases del directorio temporal propio tras recuperar los diagnósticos necesarios. Antes de borrar recursivamente, verificar su ruta absoluta; nunca usar `graphify uninstall --purge` como limpieza del proyecto. Revertir el commit de F0.1 elimina los únicos cambios versionados. No hay migraciones ni cambios funcionales que deshacer.

## Resultados y medición

Árbol evaluado: `ac9ec7c`, más configuración F0.1, 49 archivos versionados antes de los cambios. **F0 se considera completada por instrucción del usuario**, pero esta copia y su remoto consultado aún reflejan el estado anterior, sin el monorepo integrado. No se reabrió F0 ni se ejecutó F1. No extrapolar estos tamaños o cobertura a un árbol integrado distinto.

Antes de evaluación: **14:39:06 UTC**. Antes/después del benchmark RTK: **14:43:18.882 / 14:43:45.222 UTC**, 26,34 s, incluido calentamiento y fixture. Graphify: **14:45:17.347 / 14:45:19.130 UTC**. Comprobaciones finales: **14:46:39 UTC**, 7 min 33 s desde el inicio; no incluyen la redacción/commit/CI posteriores.

**Disponibilidad antes y después:** este ejecutor no expone saldo de tokens, tokens facturados, hits de caché del modelo ni presupuesto de tiempo restante. No se puede afirmar reducción de cuota ni coste global. Se midieron tamaño de salida y tiempo de pared; estimación uniforme `ceil(caracteres/4)`, no el tokenizer ni la factura de Codex.

| Caso | Salida raw → RTK (caracteres) | Tokens estimados | Tiempo raw → RTK | Resultado |
| --- | ---: | ---: | ---: | --- |
| Git status corto | 98 → 97 | 25 → 25 | 92 → 298 ms | Sin ahorro útil; usar Git directo |
| Git log, 5 entradas | 334 → 334 | 84 → 84 | 96 → 206 ms | Sin ahorro; usar Git directo |
| Cargo core, build caliente | 1.167 → 40 | 292 → 10 | 1.275 → 1.217 ms | 10 tests pasan en ambos, ~96,6% menos caracteres |
| Cargo fixture fallida | 883 → 418 | 221 → 105 | 1.279 → 414 ms | Ambos salen 101; diagnóstico sentinel conservado y recall recuperado |
| Log real Actions | 64.932 → 957 | 16.233 → 240 | filtro: 88 ms | ~98,5% menos texto, **resumen semánticamente no fiable** |

Una muestra por ruta, raw primero, caches compartidas. El fixture compila en raw y está caliente para RTK: **su diferencia de tiempo no demuestra aceleración**. Tampoco se atribuye a RTK el tiempo de compilación o red. El contador propio `rtk gain` pasó de 0 comandos/0 tokens a 4 comandos, 586 entrada/212 salida estimados (374 evitados); excluyó una salida grande. Es una heurística parcial diferente de nuestra tabla, no consumo de sesión.

Log: [job público de Core tests](https://github.com/naravena/proyecta/actions/runs/48302139760/job/148296965320), descargado mediante el conector existente y filtrado **localmente**. `rtk log` informó 8 errores en un job exitoso, incluyendo `thiserror` y nombres de tests. No usar ese resumen para decidir el estado de Actions. La implementación fijada deja `gh run view --log`, `--log-failed` y `--json` en passthrough. `gh` no está instalado: no se afirma una prueba end-to-end con GitHub CLI. Preferir estado/jobs/pasos del conector y logs específicos ante un fallo.

Graphify: extracción fría **1,745 s**, 16 archivos clasificados como código, **343 nodos/826 relaciones**, grafo de **288.093 bytes**. Pasaron 13 exclusiones con sentinels, incluyendo secretos simulados, `.env`, `target`, `node_modules` y `gen` anidado. En la prueba se bloquearon conexiones Python y subprocesos distintos de Git local de lectura: **0 intentos de red observados**. Sin auditoría de tráfico a nivel OS. La instrumentación requirió corregir el reexec de hash seed y el formato de argumentos Windows/Git `-C`; los intentos abortados no son resultados de extracción ni fallos del producto.

Consulta `go_live`: rechazó la ambigüedad entre adaptador y dominio (exit 3); con ID cualificado pasó (exit 0, 591 ms, 1.534 caracteres). Con presupuesto 300 devolvió 10/144 nodos y avisó de truncamiento. `rg` localizó las dos definiciones directamente: para este caso es más simple. Los manifiestos Cargo no produjeron símbolos en este modo; no se validó grafo transitivo Cargo ni resolución de IPC dinámico. No medir el grafo completo como ahorro de tokens.

## Riesgos y siguiente acción

- Adoptar **solo RTK manual para Cargo** si su resumen basta, con raw/recall disponibles; mantener Git corto y el conector de Actions. No se recomienda filtrar indiscriminadamente logs.
- Mantener Graphify opcional hasta disponer del árbol integrado para medir una consulta real entre productos; ningún ahorro global de exploración está demostrado todavía. Reindexar al cambiar de revisión y confirmar siempre las fuentes.
- Las herramientas ejecutan con permisos del usuario, no son una barrera de seguridad. Las protecciones locales observadas y la telemetría desactivada no equivalen a auditar todo el software o garantizar aislamiento OS.
- No se instalaron Caveman Proxy, Headroom, servicios, hooks ni herramientas globales. Sin código privado enviado a proveedores nuevos, sin cambios de código funcional, workflows o Turso.
- Configuración lista para revisión: regla única, exclusiones y esta guía. Conservarla sin activación automática; **no iniciar F1**. Para validar sobre el monorepo completado, usar su revisión real en una evaluación posterior acotada.
