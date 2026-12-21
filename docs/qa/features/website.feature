# language: es
Característica: Portal web de Proyecta

  @QA-WEB-101 @P0 @integracion @automatizada
  Escenario: El portal no consulta fuentes privadas sin sesión
    # Entorno: Bun; handler de Pages y GitHub sintético
    # Prueba: apps/website/tests/website.test.ts :: Bloquea páginas y URLs privadas antes de consultar GitHub
    Dada una petición sin sesión válida
    Cuando se abre directamente una página, informe o evidencia privada
    Entonces el servidor deniega el acceso antes de consultar GitHub

  @QA-WEB-102 @P0 @integracion @automatizada
  Escenario: Validar el acceso de un único administrador
    # Entorno: Bun; Web Crypto y peticiones HTTP sintéticas
    # Prueba: apps/website/tests/website.test.ts :: Valida credenciales, caducidad, cierre y límite de intentos en servidor
    Dada una configuración administrativa sintética
    Cuando se inicia o cierra sesión o se repiten intentos fallidos
    Entonces el servidor emite y elimina la cookie segura, rechaza orígenes ajenos y permite solo intentos acotados

  @QA-WEB-103 @P0 @integracion @automatizada
  Escenario: Actualizar contenido al consultar el commit integrado
    # Sin requisito: Integración técnica del snapshot con Git; no impone una política de actualización de producto.
    # Entorno: Bun; dos revisiones GitHub sintéticas
    # Prueba: apps/website/tests/website.test.ts :: Consulta Markdown y Gherkin del commit integrado sin incluirlos en el área pública
    Dada una fuente GitHub con documentación, catálogo y releases
    Cuando el portal consulta un commit posterior
    Entonces muestra la revisión nueva y en novedades solo aparecen los datos publicables

  @QA-WEB-104 @P0 @integracion @automatizada
  Escenario: Exportar informes sin ofrecer evidencias no autorizadas
    # Entorno: Bun; GitHub sintético, ZIP y JUnit
    # Prueba: apps/website/tests/website.test.ts :: Conserva estados JUnit y exporta solo el artefacto autorizado
    Dado un JUnit con resultados correctos, fallidos, omitidos y errores
    Cuando el administrador exporta el informe
    Entonces se conservan resultados y duraciones y se deniegan descargas no autorizadas

  @QA-WEB-105 @P1 @integracion @automatizada
  Escenario: Generar un snapshot compacto al terminar CI
    # Sin requisito: Soporte técnico de CI, sin criterio funcional independiente.
    # Entorno: Bun; metadatos Actions y JUnit sintéticos
    # Prueba: apps/website/tests/website.test.ts :: Genera snapshot compacto atribuible sin duplicar diagnósticos
    Dada una ejecución CI terminada con commit, entorno y artefactos
    Cuando se resumen los resultados existentes
    Entonces se conserva la atribución de cada informe sin copiar diagnósticos

  @QA-WEB-106 @P0 @componente @automatizada
  Escenario: Renderizar Markdown y analizar informes sin interpretar contenido activo
    # Entorno: Bun; Markdown y JUnit sintéticos
    # Prueba: apps/website/tests/website.test.ts :: Sanea Markdown y conserva anclas, pasos y enlaces a código
    Dado un documento con enlaces y marcado no confiable
    Cuando se prepara la vista privada y se analiza JUnit
    Entonces se eliminan el contenido activo y los esquemas no permitidos y se conservan las anclas

  @QA-WEB-107 @P1 @integracion @automatizada
  Escenario: Encontrar información técnica en el espacio de trabajo privado
    # Entorno: Bun; datos GitHub sintéticos y rutas privadas del sitio
    # Prueba: apps/website/tests/website.test.ts :: Navega y busca documentos y escenarios dentro del espacio privado
    Dada una sesión de administración y documentos y escenarios en la misma revisión
    Cuando se busca un término y se abren las secciones de documentación, trazabilidad, informes y roadmap
    Entonces aparecen enlaces y resultados privados sin incorporarlos a las páginas públicas

  @QA-WEB-108 @P0 @componente @automatizada
  Escenario: Backoffice privado de iglesias y clave temporal
    # Entorno: Bun; API sintética sin red externa
    # Prueba: apps/website/tests/website.test.ts :: Backoffice privado consulta iglesias y entrega la clave temporal solo en la respuesta del reset
    Dada una sesión de administrador de plataforma
    Cuando se consultan iglesias y se restablece una cuenta
    Entonces solo la sesión autorizada accede y la clave temporal aparece exclusivamente en la respuesta privada

  @QA-WEB-109 @P0 @integración @automatizada
  Escenario: Ensayo protege el backoffice y no cachea rutas administrativas
    # Entorno: Bun local, servidor y API sintéticos; no acredita configuración Cloudflare
    # Prueba: apps/ensayo/tests/backoffice.test.ts :: backoffice de Ensayo exige sesión y restringe las rutas
    # Prueba: apps/ensayo/tests/backoffice.test.ts :: service worker no intercepta rutas administrativas
    # Prueba: apps/ensayo/tests/backoffice.test.ts :: Pages habilita el rechazo seguro de redirecciones
    # Prueba: apps/ensayo/tests/backoffice.test.ts :: el estilo del backoffice se incluye en la web compilada
    Dada la aplicación web de Ensayo
    Cuando se consulta el backoffice sin sesión o una ruta administrativa no admitida
    Entonces se exige identificación o se rechaza la ruta
    Y el service worker no intercepta las rutas administrativas
  @QA-WEB-110 @P0 @integración_de_sistemas @parcial
  Escenario: El superadministrador gestiona integrantes y restablece solo credenciales existentes
    # Entorno: workerd/libSQL locales y backoffice con API simulada; aceptación física pendiente
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: platform member CRUD is scoped, versioned and audited
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd: platform resets an existing password without restoring administrative authority
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd backoffice: temporary credentials expire, limit attempts and reset is transactional
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd backoffice: reset retry never silently rotates an issued temporary credential
    # Prueba: apps/website/tests/website.test.ts :: Soporte de dispositivos exige una sesión separada y una revocación confirmada
    Dada una sesión de soporte independiente del portal técnico
    Cuando se crea, renombra o da de baja un integrante en su iglesia, o se restablece una contraseña existente
    Entonces el alta es idempotente, se comprueba la versión y se auditan las modificaciones
    Y la contraseña temporal exige sustitución, revoca sesiones y no concede un rol nuevo

  @QA-WEB-111 @P0 @integración_de_sistemas @automatizada
  Escenario: Portal técnico, sesiones de iglesia y soporte no intercambian autoridad
    # Entorno: handlers Website y Service Worker sintéticos; autorización de plataforma en workerd/libSQL local
    # Prueba: apps/website/tests/website.test.ts :: Soporte de dispositivos exige una sesión separada y una revocación confirmada
    # Prueba: apps/ensayo/tests/backoffice.test.ts :: service worker no intercepta rutas administrativas
    # Prueba: apps/api/tests/runtime.test.mjs :: workerd backoffice: only the configured platform administrator lists churches and resets a church administrator
    Dadas credenciales independientes para el portal técnico, el soporte y una sesión de iglesia
    Cuando se consulta documentación, informes, artefactos o rutas de administración desde otro ámbito
    Entonces el acceso se deniega sin consultar la fuente privada, cerrar soporte no elimina la sesión técnica y las rutas administrativas no se sirven desde la caché
