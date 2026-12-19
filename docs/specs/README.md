# Especificaciones vivas

Una ficha por dominio. Empieza por el contrato de usuario, no por módulos
de código. Consulta solo la ficha afectada y sus referencias.

- **Confirmado:** decisión de producto ratificada (cita su fuente).
- **Observado:** el código o las pruebas muestran este comportamiento;
  no equivale a ratificación, despliegue ni aceptación física.
- **Propuesto:** opción todavía no aprobada; no obliga a implementarla.
- **Pendiente:** decisión abierta; no se convierte en criterio exigible.
  La validación pendiente de un requisito confirmado u observado se indica
  por separado en QA, no cambiando su estado funcional.

Los IDs `SPEC-DOMINIO` y `REQ-DOMINIO-NNN` son estables. Una ficha indica
su estado de conjunto (por ejemplo, línea base observada); cada requisito
declara el suyo. No reutilices IDs retirados.

En caso de discrepancia: la decisión ratificada y la especificación
confirmada definen la intención; el contrato versionado define la interfaz;
código y pruebas muestran lo efectivamente implementado y verificable.
Gherkin describe aceptación, no resultados. No resuelvas discrepancias
cambiando una fuente en silencio. [STATUS.md](../../STATUS.md) es continuidad,
no una especificación. Los ADR guardan decisiones y contexto histórico.

## Dominios

[Identidad](id.md) · [Sincronización](sync.md) · [Proyección](live.md) ·
[Cancionero](song.md) · [Repertorios](rep.md) · [Persistencia](data.md) ·
[LAN y escenario](lan.md) · [Historial](hist.md) · [Pantallas](display.md) ·
[Biblia y medios](media.md) · [Interfaz](ui.md) · [Administración](admin.md).

## Trazabilidad

Usa una fila por requisito en la ficha; última columna: IDs QA separados por
coma, o `—` si no existe escenario. Esta es la única declaración del enlace.
`check-qa` genera el recorrido inverso y los huecos en la
[matriz QA](../qa/TRACEABILITY.md). Un escenario parcial, manual, pendiente o
bloqueado no acredita cobertura automatizada completa. No dupliques Gherkin
ni conviertas pruebas técnicas en requisitos de producto.
