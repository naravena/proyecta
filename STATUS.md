# Estado

- Publicación automática Ensayo web preparada en Actions tras validación web de push a main, con build validado como artefacto. Pendiente configurar/verificar el entorno `ensayo-production` y sus credenciales en GitHub y comprobar un despliegue real; no se ha publicado con este flujo.

- Ensayo web: alineada la presentación de Conectar y el aviso PWA con el tema; pruebas nuevas primero en rojo y después en verde. Build web local, PWA Chromium/WebKit 6/6, UI con Rust/SQLite 7/7 y tipos correctos. Pendiente aceptación física iPhone/Android y comparación visual; LAN directa y cambios de transporte no implementados. Próximo paso: revisión en CI y dispositivos.

- CI Ensayo: la prueba de repertorios espera la confirmación del guardado antes de transponer; smoke local 7/7 y TypeScript correctos. Pendiente comprobar el siguiente pipeline en Linux.
- LAN Windows: reproducido error 10035 con lectura diferida; socket aceptado configurado en modo bloqueante y prueba local de lectura superada (5 pruebas LAN).
- Pendiente: verificar HTTP 200 integral, regresiones de lentitud, autorización y parada, trazabilidad QA y controles Rust completos. Aceptación física Android/red real pendiente; no se ha probado ejecución única de órdenes.
