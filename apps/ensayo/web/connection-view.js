import { state } from './state.js';
import { esc } from './format.js';
import { button, linearProgress } from './components.js';
import { hasTauri } from './commands.js';
import { backupSectionMarkup } from './backup-ui.js';

function activeSharedProfile() {
  const shared = state.sharedStatus;
  if (!shared?.active) return null;
  return shared.profiles?.find(profile => profile.id === shared.active.id) || null;
}

export function cloudHint() {
  const active = state.sharedStatus?.active;
  const profile = activeSharedProfile();
  const churchLabel = profile ? (profile.workspaceName || profile.workspaceId) : '';
  const sharedSummary = active
    ? ` · ${churchLabel ? `Iglesia: ${churchLabel}` : 'Iglesia activa'}${active.needsAuthentication ? ' (vuelve a iniciar sesión)' : active.connection ? ` · ${active.connection}` : ''}`
    : '';
  return `${state.library.songs.length} canciones en este dispositivo${sharedSummary}${state.syncing ? ' · operación en curso' : ''}${state.connection.error ? ' · error de conexión, copia local conservada' : ''}`;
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
    <p class="helper">Usa la invitación de tu iglesia para incorporar este dispositivo.</p>
  </section>`;
}

function readRecoverySong(raw) {
  try { return JSON.parse(raw); } catch { return null; }
}

export function connectionStateMarkup() {
  const entries = state.legacyRecovery;
  if (!entries) return '<p role="alert">No se pudo leer la recuperación local. Vuelve a abrir la aplicación; no se ha borrado ningún dato.</p>';
  if (!entries.length) return '';
  return `<section class="panel"><h2>Recuperación local de Turso</h2>
    <p>Estos cambios se conservaron al retirar la conexión directa. No se enviará ninguno automáticamente.</p>
    ${entries.map((entry, index) => {
      const local = readRecoverySong(entry.local);
      const base = readRecoverySong(entry.base);
      const remote = readRecoverySong(entry.conflict);
      const title = local?.title || base?.title || remote?.song?.title || entry.id;
      const versions = [['local', 'Copia del dispositivo', local], ['base', 'Última base conocida', base], ['remote', 'Copia remota guardada', remote?.song]];
      return `<details class="tech-details"><summary>${esc(title)} · ${entry.conflict ? 'Conflicto' : entry.local ? 'Cambio pendiente' : 'Borrado pendiente'}</summary>
        ${remote?.deleted ? '<p>La revisión remota guardada estaba eliminada.</p>' : ''}
        ${versions.filter(([, , song]) => song).map(([source, label, song]) => `<details><summary>${label}</summary>
          <pre>${esc(song.slides.map(slide => slide.chordsBody || slide.body).join('\n\n'))}</pre>
          ${song.notes ? `<p>${esc(song.notes)}</p>` : ''}
          <button type="button" class="button" data-action="restore-legacy-song" data-id="${index}:${source}">Añadir una copia local</button></details>`).join('')}
        </details>`;
    }).join('')}
  </section>`;
}

export function legacySongCopy(id) {
  const [index, source] = id.split(':');
  const entry = state.legacyRecovery?.[Number(index)];
  const song = source === 'remote' ? readRecoverySong(entry?.conflict)?.song : readRecoverySong(entry?.[source]);
  if (!song || !['local', 'base', 'remote'].includes(source)) throw new Error('No hay una copia recuperable.');
  return JSON.stringify({formatVersion:1,songs:[{...song,id:crypto.randomUUID(),sourceId:null,
    title:`${song.title} (recuperada)`,slides:song.slides.map(slide=>({...slide,id:crypto.randomUUID()}))}]});
}

export function connectionMarkup() {
  const filter = state.connectFilter || 'all';
  const showCloud = filter === 'all' || filter === 'cloud';
  const showWifi = filter === 'all' || filter === 'wifi';
  const showFile = filter === 'all' || filter === 'file';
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
        ${showCloud ? `${sharedChurchMarkup()}` : ''}
        ${showWifi ? wifiMarkup : ''}
      </div>
      <aside class="connections-supporting">
        ${showFile ? `<section class="panel"><h2>Usar un archivo</h2><div class="page-actions">${button('import','Importar archivo','down','tonal')}${button('export','Exportar canciones','up')}</div><p class="helper">JSON o ChordPro de entrada; salida JSON con notas, sin repertorios.</p></section>${backupSectionMarkup()}` : ''}
        ${installPwaMarkup}
      </aside>
    </div>
  </section>`;
}

export function lanStateMarkup() {
  const session = state.lanSession;
  const sessionBanner = session?.connected
    ? `<div class="connection-banner lan-session-card">
        <strong>${session.role === 'director' ? 'Sesión LAN · Dirección musical' : session.role === 'remote' ? 'Sesión LAN · Control remoto' : 'Sesión LAN · Escenario / Proyección'}</strong>
        <p>Equipo: ${esc(session.hostLabel)}${session.serviceName ? ` · Servicio: ${esc(session.serviceName)}` : ''}${session.entryCount ? ` (${session.entryCount} elementos)` : ''}</p>
        <p class="helper">${session.role === 'director' ? 'Tus saltos se aplican al directo. El operador conserva el negro y la parada.' : session.role === 'remote' ? 'Sesión de control remoto validada. Puedes operar Proyecta Windows desde Control o mirar las salidas en Visor.' : 'Sesión de solo lectura validada. Puedes ver Principal/Escenario en Visor o descargar el cancionero.'}</p>
        <div class="page-actions">
          ${['remote','director'].includes(session.role) ? `<button type="button" class="button primary" data-tab="live">${session.role === 'director' ? 'Abrir Dirección musical' : 'Abrir Control'}</button>` : ''}
          <button type="button" class="button ${session.role === 'stage' ? 'primary' : ''}" data-tab="viewer">Abrir Visor</button>
          ${session.role === 'stage' && hasTauri ? '<button type="button" class="button" data-action="download-lan-session" data-connection>Descargar del PC conectado</button>' : ''}
          <button type="button" class="button" data-action="disconnect-lan" data-connection>Desconectar PC</button>
        </div>
      </div>`
    : '';
  return `${sessionBanner}${state.connection.lanError ? `<p class="connection-error" role="alert">${esc(state.connection.lanError)}</p>` : ''}${state.connection.lanNotice ? `<p class="connection-banner" role="status">${esc(state.connection.lanNotice)}</p>` : ''}`;
}
