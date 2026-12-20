# language: es
Característica: Grupos

  @QA-GRU-003 @P0 @integración_de_sistemas @parcial
  Escenario: El administrador dirige todos los grupos de su iglesia
    # Entorno: workerd/libSQL locales; verifica autorización ya existente, no el nuevo modelo ni el relevo
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: church administrator directs groups without a band membership
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: appointed directors gain and lose authority across linked devices
    Dado un administrador de iglesia sin pertenencia explícita a un grupo y un director asignado a otro
    Cuando ambos intentan leer y cambiar el tono de un repertorio de ese grupo
    Entonces el administrador de la iglesia puede hacerlo
    Y el director de otro grupo y un administrador de otra iglesia reciben rechazo
    Y al promover y retirar a un director adicional se aplica la autoridad vigente a todos sus dispositivos

  @QA-GRU-001 @P0 @integración @automatizada
  Escenario: No referenciar canciones, eventos o personas de otro grupo
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/schema.test.mjs :: cross-group songs, events, people and revisions cannot be linked
    Dado recursos sintéticos con pertenencia a grupos diferentes
    Cuando se intentan relacionar entre ámbitos incompatibles
    Entonces se rechazan las referencias cruzadas

  @QA-GRU-002 @P0 @integración @automatizada
  Escenario: Separar grupos, dispositivos y revisiones fijadas
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/ecosystem.test.mjs :: band isolation, device ownership and published pinned revisions are enforced
    Dado grupos, usuarios y revisiones en SQLite local
    Cuando se prueban cruces de grupo, de propietario de dispositivo y cambios a la revisión publicada
    Entonces se rechazan cruces y se conserva la revisión fijada
