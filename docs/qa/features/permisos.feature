# language: es
Característica: Permisos

  @QA-PER-001 @P0 @integración @automatizada
  Escenario: Conservar propietario y último administrador
    # Entorno: Herramientas de datos y API; libSQL local o adaptador simulado, no Turso remoto
    # Prueba: tools/turso/test/ecosystem.test.mjs :: owner and last admin survive demotion, removal and soft deletion
    Dada una iglesia con propietario y último administrador
    Cuando se intenta degradar, borrar o desactivar las cuentas protegidas
    Entonces siguen existiendo propietario y último administrador

  @QA-PER-002 @P0 @integración_de_sistemas @automatizada
  Escenario: Un miembro no hereda privilegios del director
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: band member collaboration does not grant director, global key, administration or foreign church access
    Dado un miembro de un grupo y recursos propios y ajenos
    Cuando el miembro colabora e intenta acciones de dirección, administración y otra iglesia
    Entonces solo se permiten las acciones de su alcance y se deniegan el tono global y la escalada

  @QA-PER-003 @P0 @integración_de_sistemas @automatizada
  Escenario: Último administrador, versión obsoleta y baja de permisos
    # Entorno: API para Desktop, Android y PWA; workerd y libSQL locales, Hrana simulado
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: last legacy administrator, stale versions, membership revocation and strict bounded input
    Dada una iglesia con administración heredada y miembros
    Cuando se intenta eliminar al último administrador, modificar con versión obsoleta y operar tras revocación
    Entonces se conserva el administrador y se rechazan versiones, permisos y entradas inválidos
