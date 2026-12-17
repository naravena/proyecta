# Proyecta Website

Landing pública y portal privado, independientes de Desktop, Ensayo y API. HTML y CSS, TypeScript en Pages Functions y Bun para tooling. No hay datos estáticos del portal ni base de datos. El diseño deriva de las exportaciones Desktop, Tablet, Mobile y Styles de **Modern Product Launch (Community)** facilitadas para este proyecto: se usan recortes de las fotografías, nunca las capturas completas. El hero es HTML/CSS con contenido ilustrativo de Proyecta, no una captura del producto ni un panel con cifras.

## Ejecutar y validar

Dentro de `apps/website`, Bun 1.4.5 y Node.js 24 para Wrangler:

```sh
bun install --frozen-lockfile
bun run check
bun src/check-public.ts
bun test
PLAYWRIGHT_SKIP_BROWSER_GC=1 bunx playwright install chromium
bun tests/browser.mjs
bun run dev
```

El comando de instalación del navegador se muestra para shell POSIX; en PowerShell, usa `$env:PLAYWRIGHT_SKIP_BROWSER_GC = '1'` antes de instalar. `WEBSITE_SCREENSHOTS` puede apuntar a un directorio temporal para guardar las vistas de 1440, 800 y 375 px. El test de navegador usa Chromium y un servidor Bun local; no es una validación de infraestructura productiva.

## Espacio de trabajo privado

Resumen, Documentación, Casos de prueba, Trazabilidad, Ejecuciones, Informes y Roadmap comparten navegación y búsqueda. La búsqueda consulta nombres de archivos, contenido Markdown y escenarios de la misma revisión. Si el catálogo supera el presupuesto de solicitudes de Pages, el contenido Markdown se divide en lotes. El ancho y el estado de la barra lateral, así como el tema, se conservan en el navegador. No se guarda contenido privado en las preferencias.

Los enlaces de revisión fijan el SHA. Las tablas se filtran y ordenan en el navegador tras cargar los datos autorizados. Los informes mantienen los controles existentes de acceso y caducidad; los ZIP de evidencias siguen sujetos a la bandera administrativa.

## Administrador y secretos

- Ejecuta `bun src/credentials.ts` en una terminal privada. Guarda la contraseña aleatoria de 192 bits en un gestor y usa el hash con sal generado. No sustituyas la contraseña por una frase humana: el verificador SHA-256 con sal está diseñado para contraseñas aleatorias de alta entropía y evita superar el presupuesto CPU de Workers Free.
- Configura `ADMIN_USER`, `ADMIN_PASSWORD_HASH`, `SESSION_SECRET` y `WEBSITE_GITHUB_TOKEN` como secretos de **este** proyecto Pages. En local, usa `.dev.vars`, ignorado por Git. No copies credenciales a capturas, logs o archivos versionados. El token GitHub debe restringirse a `naravena/proyecta` con permisos de solo lectura **Contents** y **Actions**.
- El backoffice de iglesias está en `/admin/churches`, tras la misma sesión privada. Para habilitarlo, configura también `PLATFORM_API_BASE` y el secreto independiente `PLATFORM_ADMIN_TOKEN` en el servidor del sitio y el mismo token en la API; no se envía al navegador. No reutilices el token de bootstrap. La configuración, el alcance de las cuentas y el procedimiento están en [soporte de cuentas](../../docs/PLATFORM_SUPPORT.md). No se ha configurado ni desplegado ningún entorno con este cambio.
- La cookie firmada tiene cuatro horas de vigencia, `HttpOnly`, `Secure`, `SameSite=Strict` y prefijo `__Host-`. Cerrar sesión elimina la cookie del navegador; rotar `SESSION_SECRET` invalida todas las cookies previas. No hay almacén ni revocación por sesión. Para probar con otro host que no sea localhost, usa HTTPS.
- El servidor limita los intentos por IP (cinco por diez minutos, por instancia). En un dominio controlado por Cloudflare añade la regla gratuita de rate limiting para `POST /admin/login`; deshabilita el acceso alternativo al admin por hosts de preview/no protegidos, o no configures secretos en esos entornos. El contador de una instancia no es un límite distribuido global.
- Las páginas, exportaciones e informes llevan `private, no-store`. `ALLOW_QA_EVIDENCE=true` habilita los ZIP de los nombres de artefacto permitidos. Déjalo desactivado salvo que la evidencia esté autorizada. Mantén los datos reales y secretos fuera de cualquier artefacto generado por CI.
- GitHub es un repositorio público: esta autenticación protege las rutas de **la web**, no cambia la visibilidad de los Markdown, ejecuciones o artefactos que ya sean accesibles en GitHub. No se debe poner información confidencial en esas fuentes.

## Fuentes y actualización

- El HTML público solo contiene contenido de producto revisado, fotografías y enlaces públicos. `/novedades` consulta GitHub **sin token**: releases no borrador y títulos/estado de los bloques expresamente seleccionados de `docs/ROADMAP.md`; no devuelve el cuerpo del documento. `check-public.ts` valida el conjunto exacto de archivos que se publican y Gitleaks se ejecuta en el workflow.
- El portal lee Markdown y Gherkin de un SHA de `main`, con enlaces permanentes por SHA en documentación. La lectura no depende de reconstruir ni desplegar la web. El explorador Gherkin no ejecuta escenarios y presenta la matriz e inventario originales.
- GitHub Actions muestra las últimas ejecuciones relevantes de `main`, jobs y pasos. Si un job no publica JUnit (por ejemplo, Cargo en el workflow actual), no se infieren casos, recuentos, duración de casos ni cobertura. El portal distingue automatización, cobertura de código no medida, resultados y aceptación física pendiente.
- `website-snapshot.yml` usa únicamente ejecuciones propias de `main` al completarse. Conserva metadatos y recuentos por archivo, identificados por run e intento, durante 90 días sin repetir pruebas. No copia los diagnósticos al snapshot. Para detalle y evidencias se consulta el artefacto original; su caducidad no convierte la prueba en fallo ni éxito. El historial de Actions permanece disponible según la retención de GitHub.
- El portal acota sus consultas e importación de ZIP. Un límite o error de GitHub se indica como fuente no disponible, nunca como cero pruebas. Si aumenta el volumen, revisar los límites de CPU y subsolicitudes del nivel gratuito antes de ampliar lotes.

## Publicación

CI de la web solo necesita Bun, Node, Chromium y Gitleaks. Cambios circunscritos a la aplicación o sus workflows no seleccionan compilaciones nativas. La publicación es **manual** desde `main`: crea primero un proyecto Cloudflare Pages de Direct Upload llamado `proyecta-website` en el plan gratuito, configura los secretos y ejecuta **Publish Proyecta Website** con el entorno GitHub `website-production`. En el entorno, configura `CLOUDFLARE_API_TOKEN` y la variable `CLOUDFLARE_ACCOUNT_ID`. El workflow exige una validación de la web exitosa para el mismo SHA; si no existe, ejecuta primero **Website validation** desde ese commit de `main`. El comando publica exclusivamente `public/` y las Pages Functions; no despliega Ensayo ni cambia Turso, Supabase u otros sitios.

Antes de habilitar tráfico, comprueba en un entorno autorizado las URLs directas sin sesión, HTTPS, el límite de inicio de sesión, una consulta real a Actions y un ZIP autorizado si se ha habilitado. No se aprovisiona ni modifica producción al integrar el código.
