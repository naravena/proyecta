# Estado

- Visor/control web: interfaz y transporte LAN web implementados; suite TDD optativa con iPhone WebKit 5/5 tras 0/4 inicial. PWA 8/8 y smoke Rust/SQLite 7/7. La intercepción no acredita HTTPS/HTTP, CORS, permisos, servidor real ni conectividad física; pendiente integrar la suite en CI y verificar Safari/iPhone real.

- Ensayo web: barra de transposición del lector adaptada a móvil y tablet; caso Chromium/WebKit primero en rojo y luego en verde, build web y suite PWA 8/8. No se ha adaptado el control LAN nativo: siguen las restricciones del navegador. Pendientes comparación visual y Safari/iPhone físico.

- Publicación automática Ensayo web: se reutiliza el entorno `website-production`, donde existe el token. Pendiente verificar la variable de cuenta, los permisos del token y el despliegue real.

- Ensayo web: alineada la presentación de Conectar y el aviso PWA con el tema; pruebas nuevas primero en rojo y después en verde. Build web local, PWA Chromium/WebKit 6/6, UI con Rust/SQLite 7/7 y tipos correctos. Pendiente aceptación física iPhone/Android y comparación visual; LAN directa y cambios de transporte no implementados. Próximo paso: revisión en CI y dispositivos.

- CI Ensayo: la prueba de repertorios espera la confirmación del guardado antes de transponer; smoke local 7/7 y TypeScript correctos. Pendiente comprobar el siguiente pipeline en Linux.
- LAN Windows: reproducido error 10035 con lectura diferida; socket aceptado configurado en modo bloqueante y prueba local de lectura superada (5 pruebas LAN).
- Pendiente: verificar HTTP 200 integral, regresiones de lentitud, autorización y parada, trazabilidad QA y controles Rust completos. Aceptación física Android/red real pendiente; no se ha probado ejecución única de órdenes.
