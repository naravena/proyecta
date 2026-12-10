import { state } from './state.js';
import { esc } from './format.js';
import { button } from './components.js';
import { hasTauri } from './commands.js';

export function cloudHint() {
  const status = state.cloudStatus;
  return `${state.library.songs.length} canciones en este dispositivo${state.syncing ? ' · operación en curso' : ''}${status.configured ? ` · configuración Turso guardada${status.writeEnabled ? '' : ' (solo consulta)'}` : ''}${status.pending ? ` · ${status.pending} pendientes` : ''}${status.conflicts.length ? ` · ${status.conflicts.length} conflictos` : ''}${state.connection.error ? ' · error de conexión, copia local conservada' : ''}`;
}

export function connectionStateMarkup() {
  const status = state.cloudStatus;
  return `<div class="connection-banner"><strong>Copia local disponible</strong><p>${state.library.songs.length} canciones para leer sin Internet. Los repertorios y sus tonos siguen solo en este dispositivo.</p></div>
    <div class="connection-banner"><strong>${status.configured ? 'Configuración Turso guardada' : 'Turso sin configurar'}</strong><p>${status.configured ? `${status.writeEnabled ? 'Envío activado' : 'Solo consulta'}. Guardar una configuración no demuestra conectividad actual.` : 'Puedes seguir usando tu cancionero local.'}</p>${status.lastSync ? `<p>Última actualización registrada: ${esc(new Date(status.lastSync).toLocaleString('es-ES'))}</p>` : ''}</div>
    ${state.syncing ? `<p class="connection-banner" role="status">${esc(state.connection.operation)}…</p>` : ''}
    ${state.connection.error ? `<p class="connection-error" role="alert">${esc(state.connection.error)} Los datos locales se conservan. Puedes corregir la configuración o reintentar.</p>` : ''}
    ${state.connection.notice ? `<p class="connection-banner" role="status">${esc(state.connection.notice)}</p>` : ''}
    <div class="connection-banner"><strong>${status.pending} ${status.pending === 1 ? 'cambio pendiente' : 'cambios pendientes'} · ${status.conflicts.length} ${status.conflicts.length === 1 ? 'conflicto' : 'conflictos'}</strong><p>Los pendientes pertenecen a la cola persistente de este dispositivo. Actualizar no envía cambios. Los conflictos requieren elegir una versión.</p>
    ${status.conflicts.map(item => `<div class="conflict-summary"><strong>${esc(item.title)}</strong><p>${item.remoteDeleted ? 'La versión compartida está eliminada. Tu copia local se conserva hasta que decidas.' : 'La versión compartida y tus cambios locales son diferentes.'}</p><button type="button" class="button" data-review-conflict="${esc(item.id)}">Revisar conflicto</button></div>`).join('')}</div>`;
}

export function connectionMarkup() {
  if (!hasTauri) return `<section class="connections"><h1>Conecta tu cancionero</h1><section class="panel"><h2>Perfiles y colaboración HTTPS</h2><p>Biblioteca, propuestas y repertorios de tu banda.</p><button class="button primary" data-action="shared-library">Abrir perfiles y colaboración</button></section><section class="panel"><h2>Instalar Ensayo</h2><p>En iPhone/iPad: Compartir → Añadir a pantalla de inicio. En otros navegadores utiliza Instalar aplicación. Abre una vez con conexión antes de usarla offline.</p><p>El navegador puede eliminar datos por cuota o configuración. Exporta copias de tus canciones; no borres los datos del sitio si tienes cambios pendientes.</p></section><section class="panel"><h2>PC y Wi-Fi local</h2><p>Abre por separado el enlace HTTP/QR de Escenario del PC. Importa aquí el archivo exportado; esta aplicación HTTPS no evita las restricciones de mixed content ni CORS.</p></section><section class="panel"><h2>Usar un archivo</h2>${button('import','Importar archivo','down')}${button('export','Exportar canciones','up')}</section></section>`;
  return `<section class="connections"><h1>Conecta tu cancionero</h1><section class="panel"><h2>Perfiles y colaboración HTTPS</h2><p>Biblioteca oficial, propuestas, repertorios y tonos de tu banda. Disponible offline tras sincronizar. El transporte antiguo permanece aislado.</p><button class="button primary" data-action="shared-library">Abrir perfiles y colaboración</button></section><div id="connection-state">${connectionStateMarkup()}</div>
    <section class="panel"><h2>Cancionero compartido · Turso</h2><form id="cloud-form">
    <label for="cloud-url">URL de la base de datos</label><input id="cloud-url" name="url" class="field" type="url" autocomplete="off" autocapitalize="none" spellcheck="false" required value="${esc(state.cloudStatus.url || 'libsql://proyecta-dev-naravena.aws-eu-west-1.turso.io')}" />
    <label for="cloud-token">Token de esta base</label><input id="cloud-token" name="token" class="field" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="${state.cloudStatus.configured ? 'Vacío para mantener el guardado' : 'Pega el token de esta base'}" ${state.cloudStatus.configured ? '' : 'required'} />
    <label class="cloud-option"><input type="checkbox" name="writeEnabled" ${!state.cloudStatus.configured || state.cloudStatus.writeEnabled ? 'checked' : ''} /> Enviar mis ediciones y eliminaciones al grupo</label>
    <p class="helper">Desmarca para usar un token de solo lectura. El token se guarda únicamente en el almacenamiento privado de la app; no se exporta ni se devuelve al consultar estado. Si cambias de base, introduce otro token. Equipo de confianza: los permisos reales son los del token.</p>
    <p id="form-error" role="alert" tabindex="-1"></p><button class="button primary" type="submit" data-connection>Guardar conexión y descargar</button></form>
    <div class="page-actions">${state.cloudStatus.configured ? `<button type="button" class="button primary" data-action="cloud-sync" data-connection ${!state.cloudStatus.writeEnabled ? 'disabled' : ''}>Sincronizar cambios</button><button type="button" class="button" data-action="cloud-pull" data-connection>Actualizar desde Turso</button><button type="button" class="button" data-action="cloud-disconnect" data-connection>Desconectar</button>` : ''}</div><p class="helper">Desconectar elimina la configuración del token, no tus canciones. La conexión inicial descarga; no sube masivamente el cancionero.</p></section>
    <section class="panel"><h2>Descargar por Wi-Fi</h2><ol><li>Abre Proyecta en el PC y activa LAN.</li><li>Conecta ambos dispositivos a la misma Wi-Fi o punto de acceso.</li><li>Pega el enlace de Escenario (no el de control remoto).</li></ol>
    <label for="lan-url">Enlace de Escenario</label><input id="lan-url" class="field" type="url" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Pega aquí el enlace privado del PC" />
    <p class="helper">Solo HTTP a una IP privada/local, sin redirecciones ni proxies. Máximo 16 MB. El enlace caduca al reiniciar LAN. No hay escáner QR integrado: usa la cámara del teléfono y copia su enlace.</p>
    <button type="button" class="button primary" data-action="download" data-connection>Descargar canciones</button><div id="lan-state">${lanStateMarkup()}</div>
    <p class="helper">Wi-Fi añade canciones nuevas y omite duplicados. No envía tus ediciones al PC ni sincroniza repertorios. Las canciones descargadas quedan disponibles sin conexión.</p></section>
    <section class="panel"><h2>Usar un archivo</h2><div class="page-actions">${button('import','Importar archivo','down')}${button('export','Exportar canciones','up')}</div><p class="helper">JSON o ChordPro de entrada; salida JSON con notas, sin repertorios.</p></section></section>`;
}

export function lanStateMarkup() {
  return `${state.connection.lanError ? `<p class="connection-error" role="alert">${esc(state.connection.lanError)}</p>` : ''}${state.connection.lanNotice ? `<p class="connection-banner" role="status">${esc(state.connection.lanNotice)}</p>` : ''}`;
}

export function conflictMarkup(item, choice = null) {
  if (choice !== null) return `<div class="dialog-heading"><h2>Confirmar elección</h2></div><p>${esc(item.title)}</p><p>${choice ? 'Se conservarán tus cambios locales y se prepararán para un próximo envío. Si la versión compartida vuelve a cambiar, puede aparecer otro conflicto.' : item.remoteDeleted ? 'Descartarás tus cambios y se eliminará esta canción local y sus apariciones en repertorios, porque está eliminada en el grupo.' : 'Descartarás tus cambios locales de esta canción y los sustituirás por la versión compartida. No se combinarán automáticamente.'}</p><p id="form-error" role="alert" tabindex="-1"></p><div class="dialog-actions">${button('close','Cancelar')}${button('confirm-conflict',choice ? 'Conservar mis cambios' : 'Descartar y usar versión del grupo',null,choice ? 'primary' : 'danger')}</div>`;
  return `<div class="dialog-heading"><h2>Resolver conflicto</h2></div><p>${esc(item.title)}</p><p>${item.remoteDeleted ? 'La versión compartida está eliminada; tu copia local sigue conservada.' : 'La canción cambió aquí y en el grupo.'}</p><p class="helper">El estado actual permite elegir una versión, pero no ofrece una comparación detallada de letra, BPM o notas. No se afirma que sean iguales. Decidir después mantiene el conflicto.</p><div class="sheet-actions">${button('choose-local','Conservar este dispositivo',null,'primary')}${button('choose-remote','Usar versión del grupo')}${button('close','Decidir después')}</div>`;
}
