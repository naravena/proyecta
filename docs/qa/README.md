# Catálogo QA de Proyecta

[Escenarios Gherkin por dominio](features/) · [Matriz de trazabilidad](TRACEABILITY.md) · [Inventario técnico](TECHNICAL.md)

Una ficha describe el comportamiento comprobable de un caso existente o un control de aceptación identificado. Un test ejecutable puede abarcar varias aserciones; en general cada ficha representa ese caso completo, no cada aserción. El idioma es español y el catálogo es documentación, no un runner Cucumber.

- **Riesgo:** P0 (privacidad, permisos, integridad de datos o directo); P1 (flujo principal o compatibilidad); P2 (presentación o ergonomía sin pérdida funcional).
- **Estados:** automatizada = existe un test que ejecuta este alcance; parcial = existe evidencia de una parte pero falta la aceptación indicada; manual = procedimiento físico documentado, no implica que haya pasado; pendiente = alcance identificado sin ejecución establecida; bloqueada = test existente con un prerrequisito no disponible en la regresión.
- **Entorno:** cada ficha distingue bancos simulados, componentes y servicios locales reales, WebView2 interactivo o hardware físico. «Automatizada» incluye Desktop interactivo y no implica que corra en CI ni que equivalga a instalar un candidato.
- **Trazabilidad:** conservar IDs cuando cambie el nombre de una prueba o el enunciado. Añadir referencias exactas como `# Prueba: ruta :: nombre`. No reaprovechar IDs eliminados. CI comprueba las declaraciones Rust, Bun y suites Playwright del repositorio y que la matriz no esté desactualizada.

El vínculo se declara una vez en la [especificación](../specs/README.md).
El verificador construye ambas direcciones y comprueba IDs, escenarios y pruebas.
Un escenario sin requisito debe incluir `# Sin requisito: motivo` (por ejemplo,
soporte técnico histórico); no se admite junto a un vínculo. Los huecos con
`—` quedan en la matriz sin bloquear CI. El inventario `QA-TEC` no es Gherkin.

En fichas parciales, `# Entorno:` describe la aceptación objetivo y
`# Entorno de prueba:` identifica lo que ejecuta la referencia automática.
La matriz no comunica veredictos de ejecución; registra evidencias aparte.

Desde la raíz, tras modificar especificaciones, fichas o nombres de pruebas:

```text
cargo run -p proyecta-ci-tools --locked -- check-qa --write
cargo run -p proyecta-ci-tools --locked -- check-qa
```

Las fichas manuales y pendientes se apoyan en [pruebas mínimas](../MINIMUM-TESTS.md) y [aceptación](../STAGING.md). La [estrategia QA](../TESTING.md) especifica los comandos y el control interactivo previo a distribuir Desktop.

Para la monitorización y las salidas gestionadas, consulta las [pruebas físicas de Windows 11](../DESKTOP-DISPLAYS.md#evidencia-local-y-aceptación-física-pendiente).
