import { state } from './state.js';
import { esc } from './format.js';
import { button, linearProgress } from './components.js';
import { hasTauri } from './commands.js';

function activeSharedProfile() {
  const shared = state.sharedStatus;
  if (!shared?.active) return null;
  return shared.profiles?.find(profile => profile.id === shared.active.id) || null;
}

export function cloudHint() {
  const status = state.cloudStatus;
  const active = state.sharedStatus?.active;
  const profile = activeSharedProfile();
  const churchLabel = profile ? (profile.workspaceName || profile.workspaceId) : '';
  const sharedSummary = active
    ? ` · ${churchLabel ? `Iglesia: ${churchLabel}` : 'Iglesia activa'}${active.needsAuthentication ? ' (vuelve a iniciar sesión)' : active.connection ? ` · ${active.connection}` : ''}`
    : '';
  return `${state.library.songs.length} canciones en este dispositivo${sharedSummary}${state.syncing ? ' · operación en curso' : ''}${status.configured ? ` · configuración Turso guardada${status.writeEnabled ? '' : ' (solo consulta)'}` : ''}${status.pending ? ` · ${status.pending} pendientes` : ''}${status.conflicts.length ? ` · ${status.conflicts.length} conflictos` : ''}${state.connection.error ? ' · error de conexión, copia local conservada' : ''}`;
}

export function sharedChurchMarkup() {
  const shared = state.sharedStatus;
  const active = shared?.active;
  const profile = activeSharedProfile();
  const profiles = shared?.profiles || [];
  const syncing = Boolean(active && ['authentication', 'download', 'apply'].includes(active.phase));
  const revoked = Boolean(active?.needsAuthentication || active?.phase === 'reauthorize' || profile?.needsAuthentication);
  const bandName = profile?.bands?.find(b => b.id === active?.bandId)?.name || '';
  const pendingCount = active?.pending?.length || 0;
  const songCount = Number.isInteger(active?.availableSongs) ? active.availableSongs : null;

  let summaryHtml = '<p>Vincula tu perfil creado de la iglesia con un código o enlace de invitación para descargar el cancionero compartido y ensayar sin Internet.</p>';
  if (active && profile) {
    summaryHtml = `<div class="connection-banner ${revoked ? 'connection-error' : ''}">
      <strong>${esc(profile.displayName)} · ${esc(profile.workspaceName || profile.workspaceId)}</strong>
      <p>${esc(bandName ? `Banda: ${bandName}` : 'Biblioteca de la iglesia')}${songCount !== null ? ` · ${songCount} canciones en la nube` : ''}${pendingCount ? ` · ${pendingCount} pendiente(s)` : ''}</p>
      <p>${esc(revoked ? 'Sesión revocada o caducada. Tus canciones locales se conservan; vuelve a iniciar sesión o vincular el dispositivo.' : active.connection || 'Sincronizado')}</p>
    </div>`;
  } else if (profiles.length) {
    summaryHtml = `<div class="connection-banner"><strong>${profiles.length} ${profiles.length === 1 ? 'perfil guardado' : 'perfiles guardados'}</strong><p>Abre un perfil en «Perfiles y colaboración» o añade otro perfil creado de tu iglesia.</p></div>`;
  }

  return `<section class="panel" id="shared-cloud-state">
    <h2>Iglesia y perfil en la nube</h2>
    ${syncing ? linearProgress(active.connection || 'Descargando cancionero de la iglesia') : ''}
    ${summaryHtml}
    ${state.sharedNotice ? `<p class="connection-banner" role="status">${esc(state.sharedNotice)}</p>` : ''}
    ${state.sharedError ? `<p class="connection-error" role="alert">${esc(state.sharedError)}</p>` : ''}
    <div class="page-actions">
      <button type="button" class="button ${!active || revoked ? 'primary' : 'tonal'}" data-action="add-church-profile">${revoked ? 'Volver a vincular perfil' : 'Añadir perfil de mi iglesia'}</button>
      ${hasTauri ? '<button type="button" class="button" data-action="scan-qr">Escanear QR de invitación</button>' : ''}
      <button type="button" class="button ${active && !revoked ? 'primary' : ''}" data-action="shared-library">Abrir perfiles y colaboración</button>
      <button type="button" class="button" data-action="sync-songbook">Sincronizar cancionero</button>
    </div>
    <p class="helper">Usa la invitación de tu iglesia para elegir un perfil creado o crear uno nuevo. En este dispositivo no pide contraseña local adicional.</p>
  </section>`;
}

export function connectionStateMarkup() {
  const status = state.cloudStatus;
  return `<div class="connection-overview"><strong>Copia local disponible</strong> · ${state.library.songs.length} canciones · <strong>${status.configured ? 'Configuración Turso guardada' : 'Turso sin configurar'}</strong></div><details class="connection-details" ${status.configured ? 'open' : ''}><summary>Estado y conflictos</summary>${state.syncing ? linearProgress(state.connection.operation || 'Sincronizando') : ''}
    <div class="connection-banner"><strong>Copia local disponible</strong><p>${state.library.songs.length} canciones para leer sin Internet. Los repertorios y sus tonos siguen solo en este dispositivo.</p></div>
    <div class="connection-banner"><p>${status.configured ? `${status.writeEnabled ? 'Envío activado' : 'Solo consulta'}. Guardar una configuración no demuestra conectividad actual.` : 'Puedes seguir usando tu cancionero local.'}</p>${status.lastSync ? `<p>Última actualización registrada: ${esc(new Date(status.lastSync).toLocaleString('es-ES'))}</p>` : ''}</div>
    ${state.syncing ? `<p class="connection-banner" role="status">${esc(state.connection.operation)}…</p>` : ''}
    ${state.connection.error ? `<p class="connection-error" role="alert">${esc(state.connection.error)} Los datos locales se conservan. Puedes corregir la configuración o reintentar.</p>` : ''}
    ${state.connection.notice ? `<p class="connection-banner" role="status">${esc(state.connection.notice)}</p>` : ''}
    <div class="connection-banner"><strong>${status.pending} ${status.pending === 1 ? 'cambio pendiente' : 'cambios pendientes'} · ${status.conflicts.length} ${status.conflicts.length === 1 ? 'conflicto' : 'conflictos'}</strong><p>Los pendientes pertenecen a la cola persistente de este dispositivo. Actualizar no envía cambios. Los conflictos requieren elegir una versión.</p>
    ${status.conflicts.map(item => `<div class="conflict-summary"><strong>${esc(item.title)}</strong><p>${item.remoteDeleted ? 'La versión compartida está eliminada. Tu copia local se conserva hasta que decidas.' : 'La versión compartida y tus cambios locales son diferentes.'}</p><button type="button" class="button" data-review-conflict="${esc(item.id)}">Revisar conflicto</button></div>`).join('')}</div></details>`;
}

export function connectionMarkup() {
  const filter = state.connectFilter || 'all';
  const showCloud = filter === 'all' || filter === 'cloud';
  const showWifi = filter === 'all' || filter === 'wifi';
  const showFile = filter === 'all' || filter === 'file';
  const activeChurch = Boolean(state.sharedStatus?.active);

  const tursoFormMarkup = hasTauri ? `<section class="panel"><h2>Cancionero compartido · Turso</h2>
    <details class="tech-details" ${!activeChurch || state.cloudStatus.configured ? 'open' : ''}><summary>Conexión directa heredada por URL y token</summary>
    <form id="cloud-form">
      <label for="cloud-url">URL de la base de datos</label><input id="cloud-url" name="url" class="field" type="url" autocomplete="off" autocapitalize="none" spellcheck="false" required value="${esc(state.cloudStatus.url || 'libsql://proyecta-dev-naravena.aws-eu-west-1.turso.io')}" />
      <label for="cloud-token">Token de esta base</label><input id="cloud-token" name="token" class="field" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="${state.cloudStatus.configured ? 'Vacío para mantener el guardado' : 'Pega el token de esta base'}" ${state.cloudStatus.configured ? '' : 'required'} />
      <label class="cloud-option"><input type="checkbox" name="writeEnabled" ${!state.cloudStatus.configured || state.cloudStatus.writeEnabled ? 'checked' : ''} /> Enviar mis ediciones y eliminaciones al grupo</label>
      <p id="form-error" role="alert" tabindex="-1"></p><button class="button primary" type="submit" data-connection>Guardar conexión y descargar</button>
    </form>
    <div class="page-actions">${state.cloudStatus.configured ? `<button type="button" class="button primary" data-action="cloud-sync" data-connection ${!state.cloudStatus.writeEnabled ? 'disabled' : ''}>Sincronizar cambios</button><button type="button" class="button" data-action="cloud-pull" data-connection>Actualizar desde Turso</button><button type="button" class="button" data-action="cloud-disconnect" data-connection>Desconectar</button>` : ''}</div>
    <details class="tech-details"><summary>Notas de seguridad y desconexión</summary><p class="helper">Desmarca para usar un token de solo lectura. El token se guarda únicamente en el almacenamiento privado de la app; no se exporta ni se devuelve al consultar estado. Desconectar elimina el token, no tus canciones.</p></details>
    </details>
  </section>` : '';

  const wifiMarkup = hasTauri
    ? `<section class="panel"><h2>Descargar por Wi-Fi</h2>
        <div class="page-actions">${button('scan-qr','Escanear QR','qr','primary')}</div>
        <label for="lan-url">Enlace de Escenario</label><input id="lan-url" class="field" type="url" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Pega aquí el enlace privado del PC" />
        <button type="button" class="button primary" data-action="download" data-connection>Descargar canciones</button>
        <button type="button" class="button" data-action="connect-lan" data-connection>Conectar al PC</button>
        <div id="lan-state">${lanStateMarkup()}</div>
        <details class="tech-details"><summary>Pasos y requisitos de red local</summary>
          <ol><li>Abre Proyecta en el PC y activa LAN.</li><li>Conecta ambos dispositivos a la misma Wi-Fi o punto de acceso.</li><li>Escanea el QR de Control o Escenario, o pega el enlace.</li></ol>
          <p class="helper">Solo HTTP a una IP privada/local, sin redirecciones ni proxies. Máximo 16 MB. Wi-Fi añade canciones nuevas y omite duplicados; no envía cambios al PC.</p>
        </details>
      </section>`
    : `<section class="panel"><h2>PC y Wi-Fi local</h2>
        <p>LAN funciona solo en la red local, no por Internet. Para acceder desde fuera utiliza la app web y los perfiles HTTPS. El navegador puede bloquear la conexión por contenido mixto, permisos o CORS; también puedes abrir el enlace por separado.</p>
        <label for="lan-url">Enlace privado de Control o Escenario</label><input id="lan-url" class="field" type="url" autocomplete="off" autocapitalize="none" spellcheck="false" />
        <button type="button" class="button primary" data-action="connect-lan">Conectar</button>
        <div id="lan-state">${lanStateMarkup()}</div>
      </section>`;

  const installPwaMarkup = !hasTauri
    ? `<section class="panel"><h2>Instalar Ensayo</h2><p>En iPhone/iPad: Compartir → Añadir a pantalla de inicio. En otros navegadores utiliza Instalar aplicación. Abre una vez con conexión antes de usarla offline.</p><p class="helper">El navegador puede eliminar datos por cuota o configuración. Exporta copias de tus canciones; no borres los datos del sitio si tienes cambios pendientes.</p></section>`
    : '';

  return `<section class="connections">
    <h1>Conecta tu cancionero</h1>
    ${hasTauri ? `<div id="connection-state">${connectionStateMarkup()}</div>` : ''}
    <div class="filter-chips connect-chips" aria-label="Filtrar métodos de conexión">
      <button type="button" data-connect-filter="all" aria-pressed="${filter === 'all'}">Todo</button>
      <button type="button" data-connect-filter="cloud" aria-pressed="${filter === 'cloud'}">Iglesia / Nube</button>
      <button type="button" data-connect-filter="wifi" aria-pressed="${filter === 'wifi'}">Wi-Fi LAN</button>
      <button type="button" data-connect-filter="file" aria-pressed="${filter === 'file'}">Archivo</button>
    </div>
    <div class="connections-layout">
      <div class="connections-main">
        ${showCloud ? `${sharedChurchMarkup()}${tursoFormMarkup}` : ''}
        ${showWifi ? wifiMarkup : ''}
      </div>
      <aside class="connections-supporting">
        ${showFile ? `<section class="panel"><h2>Usar un archivo</h2><div class="page-actions">${button('import','Importar archivo','down','tonal')}${button('export','Exportar canciones','up')}</div><p class="helper">JSON o ChordPro de entrada; salida JSON con notas, sin repertorios.</p></section>` : ''}
        ${installPwaMarkup}
      </aside>
    </div>
  </section>`;
}

export function lanStateMarkup() {
  const session = state.lanSession;
  const sessionBanner = session?.connected
    ? `<div class="connection-banner lan-session-card">
        <strong>${session.role === 'remote' ? 'Sesión LAN · Control remoto' : 'Sesión LAN · Escenario / Proyección'}</strong>
        <p>Equipo: ${esc(session.hostLabel)}${session.serviceName ? ` · Servicio: ${esc(session.serviceName)}` : ''}${session.entryCount ? ` (${session.entryCount} elementos)` : ''}</p>
        <p class="helper">${session.role === 'remote' ? 'Sesión de control remoto validada. Puedes operar Proyecta Windows desde Control o mirar las salidas en Visor.' : 'Sesión de solo lectura validada. Puedes ver Principal/Escenario en Visor o descargar el cancionero.'}</p>
        <div class="page-actions">
          ${session.role === 'remote' ? '<button type="button" class="button primary" data-tab="live">Abrir Control</button>' : ''}
          <button type="button" class="button ${session.role === 'stage' ? 'primary' : ''}" data-tab="viewer">Abrir Visor</button>
          ${session.role === 'stage' && hasTauri ? '<button type="button" class="button" data-action="download-lan-session" data-connection>Descargar del PC conectado</button>' : ''}
          <button type="button" class="button" data-action="disconnect-lan" data-connection>Desconectar PC</button>
        </div>
      </div>`
    : '';
  return `${sessionBanner}${state.connection.lanError ? `<p class="connection-error" role="alert">${esc(state.connection.lanError)}</p>` : ''}${state.connection.lanNotice ? `<p class="connection-banner" role="status">${esc(state.connection.lanNotice)}</p>` : ''}`;
}

export function conflictMarkup(item, choice = null) {
  if (choice !== null) return `<div class="dialog-heading"><h2>Confirmar elección</h2></div><p>${esc(item.title)}</p><p>${choice ? 'Se conservarán tus cambios locales y se prepararán para un próximo envío. Si la versión compartida vuelve a cambiar, puede aparecer otro conflicto.' : item.remoteDeleted ? 'Descartarás tus cambios y se eliminará esta canción local y sus apariciones en repertorios, porque está eliminada en el grupo.' : 'Descartarás tus cambios locales de esta canción y los sustituirás por la versión compartida. No se combinarán automáticamente.'}</p><p id="form-error" role="alert" tabindex="-1"></p><div class="dialog-actions">${button('close','Cancelar',null,'text-button')}${button('confirm-conflict',choice ? 'Conservar mis cambios' : 'Descartar y usar versión del grupo',null,choice ? 'primary' : 'danger')}</div>`;
  return `<div class="dialog-heading"><h2>Resolver conflicto</h2></div><p>${esc(item.title)}</p><p>${item.remoteDeleted ? 'La versión compartida está eliminada; tu copia local sigue conservada.' : 'La canción cambió aquí y en el grupo.'}</p><p class="helper">El estado actual permite elegir una versión, pero no ofrece una comparación detallada de letra, BPM o notas. No se afirma que sean iguales. Decidir después mantiene el conflicto.</p><div class="sheet-actions">${button('choose-local','Conservar este dispositivo',null,'primary')}${button('choose-remote','Usar versión del grupo',null,'tonal')}${button('close','Decidir después',null,'text-button')}</div>`;
}
