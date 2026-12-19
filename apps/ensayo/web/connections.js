import { state } from './state.js';
import { invoke, hasTauri } from './commands.js';
import { notify, showActivity, showDialog, closeDialog } from './feedback.js';
import { sharedChurchMarkup, connectionStateMarkup, lanStateMarkup, conflictMarkup } from './connection-view.js';
import { scanQrCode, cancelQrScan, haptic } from './native.js';
import { navigate } from './navigation.js';
import * as lanWeb from './lan-web.js';

// Never display raw transport/SDK errors: they can contain credentials or URLs.
function safeError(error, lan = false) {
  const text = String(error).toLowerCase();
  if (lan) {
    if (text.includes('permiso') || text.includes('cámara') || text.includes('escáner')) return String(error);
    if (text.includes('caduc')) return 'El enlace ha caducado o no corresponde al rol indicado. Escanea de nuevo el QR del PC.';
    if (text.includes('16 mb')) return 'El cancionero supera el límite de 16 MB.';
    if (text.includes('actualiza')) return 'Actualiza Proyecta en el PC: esa versión aún no comparte esta función.';
    if (text.includes('role=stage') || text.includes('role=remote') || text.includes('enlace')) return 'Usa un enlace válido de Proyecta en tu red local (Control o Escenario).';
    return 'No se pudo conectar con Proyecta en el PC. Revisa la misma Wi-Fi y LAN de Proyecta. Tus canciones locales se conservan.';
  }
  if (text.includes('turso.io')) return 'Usa una URL *.turso.io sin rutas, parámetros ni credenciales.';
  if (text.includes('otra fuente')) return 'Este cancionero está vinculado a otra fuente. Exporta tus canciones antes de usar otra base.';
  if (text.includes('token') || text.includes('acceso') || text.includes('permis')) return 'Revisa el token exclusivo de esta base, su caducidad y sus permisos. Un token de lectura requiere solo consulta.';
  if (text.includes('tablas')) return 'La base aún no tiene las tablas de Proyecta.';
  if (text.includes('conflicto')) return 'El conflicto cambió o ya no está disponible. Actualiza el estado antes de elegir.';
  return 'No se pudo completar la operación con Turso. Revisa la red y reintenta.';
}

export function updateConnectionUI() {
  const shared = document.querySelector('#shared-cloud-state');
  if (shared) {
    shared.outerHTML = sharedChurchMarkup();
  }
  const status = document.querySelector('#connection-state');
  if (status) {
    const open = status.querySelector('.connection-details')?.open;
    status.innerHTML = connectionStateMarkup();
    const details = status.querySelector('.connection-details');
    if (details && open !== undefined) details.open = open;
  }
  const lan = document.querySelector('#lan-state');
  if (lan) lan.innerHTML = lanStateMarkup();
  document.querySelectorAll('[data-connection],[data-review-conflict]').forEach(control => {
    control.disabled = state.syncing || (control.dataset.action === 'cloud-sync' && !state.cloudStatus.writeEnabled);
  });
}

function begin(operation) {
  if (state.syncing || state.busy || state.filePending) return null;
  state.syncing = true;
  state.connection.operation = operation;
  state.connection.error = '';
  state.connection.notice = '';
  const request = ++state.connection.request;
  showActivity(operation + '…');
  updateConnectionUI();
  return { request, revision: state.libraryRevision };
}

async function acceptReport(report, started) {
  if (started.request !== state.connection.request) return;
  if (started.revision !== state.libraryRevision) {
    // A local edit completed while the network was pending: do not replace it
    // with an older report. Re-read the canonical SQLite state instead.
    const revision = state.libraryRevision;
    const [library, status] = await Promise.all([invoke('get_mobile_library'), invoke('get_cloud_status')]);
    if (revision !== state.libraryRevision || started.request !== state.connection.request) return;
    state.library = library;
    state.cloudStatus = status;
  } else {
    state.library = report.library;
    state.cloudStatus = report.status;
  }
  state.libraryRevision++;
}

function finish(started, render, { keepForm = false } = {}) {
  if (started.request !== state.connection.request) return;
  state.syncing = false;
  state.connection.operation = '';
  showActivity();
  updateConnectionUI();
  const typing = document.activeElement?.matches('input,textarea,select');
  if (!keepForm && !state.reader && !document.querySelector('#modal').open && !typing) render();
}

export async function refreshSharedStatus({ refreshLibrary = false, render = null } = {}) {
  try {
    const prevPhase = state.sharedStatus?.active?.phase;
    const prevSongs = state.sharedStatus?.active?.availableSongs;
    const next = await invoke('shared_action', { request: { action: 'status' } });
    state.sharedStatus = next;
    const completed = prevPhase !== 'complete' && next?.active?.phase === 'complete';
    const countChanged = next?.active?.availableSongs !== prevSongs;
    if (refreshLibrary || completed || countChanged) {
      state.library = await invoke('get_mobile_library');
      state.libraryRevision++;
    }
    if (render && !state.reader && !document.querySelector('#modal').open && !document.activeElement?.matches('input,textarea,select')) {
      if (refreshLibrary || completed || countChanged) render();
      else updateConnectionUI();
    } else {
      updateConnectionUI();
    }
  } catch { /* Shared status remains optional on local-only startup. */ }
}

export async function syncCloud(push, quiet, render) {
  if (!state.cloudStatus.configured || document.querySelector('#modal').open || (quiet && document.activeElement?.matches('input,textarea,select'))) return;
  if (push && !state.cloudStatus.writeEnabled) return;
  const started = begin(push ? 'Sincronizando pendientes' : 'Actualizando sin enviar');
  if (!started) return;
  try {
    const report = await invoke('sync_cloud', { push });
    await acceptReport(report, started);
    state.connection.notice = `${report.sent} ${report.sent === 1 ? 'cambio enviado' : 'cambios enviados'}; copia local actualizada.${state.cloudStatus.conflicts.length ? ' Hay conflictos que requieren revisión.' : ''}`;
    if (!quiet) notify(state.connection.notice);
    if (push && report.sent > 0 && state.cloudStatus.pending > 0 && state.cloudStatus.writeEnabled) {
      setTimeout(() => syncCloud(true, true, render), 500);
    }
  } catch (error) {
    state.connection.error = safeError(error);
    if (!quiet) notify(state.connection.error, { actionLabel: 'Reintentar', onAction: () => syncCloud(push, false, render) });
  } finally { finish(started, render); }
}

export async function connectCloud(form, render) {
  const started = begin('Guardando conexión y descargando');
  if (!started) return;
  const data = new FormData(form);
  const args = { url: String(data.get('url') || ''), token: String(data.get('token') || ''), writeEnabled: data.get('writeEnabled') === 'on' };
  // The token is only transient input to the native command, never presentation state.
  form.elements.token.value = '';
  let success = false;
  try {
    const report = await invoke('connect_cloud', args);
    await acceptReport(report, started);
    success = true;
    state.connection.notice = 'Configuración guardada y descarga completada. La copia local funciona sin Internet; no se han enviado tus pendientes.';
    notify(state.connection.notice);
  } catch (error) {
    state.connection.error = safeError(error);
    form.querySelector('#form-error').textContent = state.connection.error;
  } finally {
    args.token = '';
    finish(started, render, { keepForm: !success });
  }
}

export async function disconnectCloud(render) {
  const started = begin('Desconectando');
  if (!started) return;
  try {
    await acceptReport(await invoke('disconnect_cloud'), started);
    state.connection.notice = 'Configuración del token eliminada. Canciones y repertorios conservados en este dispositivo.';
    notify(state.connection.notice);
  } catch (error) { state.connection.error = safeError(error); }
  finally { finish(started, render); }
}

export async function downloadSongs(render) {
  const started = begin('Descargando del PC');
  if (!started) return;
  state.connection.lanError = '';
  state.connection.lanNotice = '';
  const input = document.querySelector('#lan-url');
  try {
    const result = await invoke('download_mobile_songbook', { url: input.value });
    let status = state.cloudStatus;
    try { status = await invoke('get_cloud_status'); }
    catch { state.connection.error = 'La descarga local terminó, pero no se pudo consultar el estado de sincronización.'; }
    await acceptReport({ library: result.library, status }, started);
    input.value = '';
    state.connection.lanNotice = `${result.summary.imported} ${result.summary.imported === 1 ? 'canción añadida' : 'canciones añadidas'}; ${result.summary.skipped} ${result.summary.skipped === 1 ? 'duplicada omitida' : 'duplicadas omitidas'}. Disponibles sin Internet. No se han enviado ediciones al PC.`;
    notify(state.connection.lanNotice);
    if (result.summary.imported > 0 && state.cloudStatus.configured && state.cloudStatus.writeEnabled) {
      setTimeout(() => syncCloud(true, true, render), 300);
    }
  } catch (error) { state.connection.lanError = safeError(error, true); }
  finally { finish(started, render, { keepForm: true }); }
}

export async function connectLanLink(url, render, { fromIncoming = false } = {}) {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) {
    state.connection.lanError = 'Pega o escanea un enlace válido de Proyecta en tu red local.';
    updateConnectionUI();
    return;
  }
  const started = begin('Conectando con Proyecta en red local');
  if (!started) return;
  state.connection.lanError = '';
  state.connection.lanNotice = '';
  const input = document.querySelector('#lan-url');
  if (input) input.value = '';
  try {
    if (!hasTauri) {
      const result = await lanWeb.connect(cleanUrl);
      state.lanSession = result.session;
      state.remote = { loading: false, pending: false, snapshot: result.snapshot, error: '', connectionState: 'connected' };
      state.viewer = { loading: false, snapshot: result.snapshot, error: '', output: 'projector', clean: false, connectionState: 'connected' };
      state.connection.lanNotice = `Conectado a ${result.session.hostLabel}.`;
      navigate(result.session.role === 'remote' ? 'live' : 'viewer', render);
      return;
    }
    const session = await invoke('connect_lan_session', { url: cleanUrl });
    state.lanSession = session;
    state.remote = { loading: false, pending: false, error: '', snapshot: null, connectionState: 'connected' };
    state.viewer = { loading: false, error: '', snapshot: null, output: state.viewer?.output || 'projector', clean: false, connectionState: 'connected' };
    const roleLabel = session.role === 'remote' ? 'Control remoto' : 'Escenario / Proyección';
    state.connection.lanNotice = `Conectado (${roleLabel}) a ${session.hostLabel}.`;
    haptic('confirm');
    if (session.role === 'remote') {
      try { state.remote.snapshot = await invoke('get_lan_remote_state'); }
      catch (err) { state.remote.error = safeError(err, true); }
      navigate('live', render);
    } else {
      try { state.viewer.snapshot = await invoke('get_lan_viewer_state'); }
      catch (err) { state.viewer.error = safeError(err, true); }
      navigate('viewer', render);
    }
    notify(state.connection.lanNotice);
  } catch (error) {
    state.connection.lanError = hasTauri
      ? safeError(error, true)
      : 'No se pudo conectar. Comprueba el enlace, la red y los permisos del navegador.';
    haptic('error');
    if (fromIncoming && state.tab !== 'connect') {
      navigate('connect', render);
    }
    notify(state.connection.lanError);
  } finally {
    finish(started, render, { keepForm: true });
  }
}

export function isChurchInviteLink(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return false;
  if (/^(?:invite=|token=)?[a-f0-9]{64}$/i.test(clean)) return true;
  try {
    const parsed = new URL(clean);
    const frag = parsed.hash.slice(1).trim().replace(/^(?:invite|token)=/i, '');
    if (/^[a-f0-9]{64}$/i.test(frag)) return true;
    const param = (parsed.searchParams.get('invite') || parsed.searchParams.get('token') || '').trim();
    if (/^[a-f0-9]{64}$/i.test(param)) return true;
    return parsed.protocol === 'proyecta:' && parsed.hostname === 'invite';
  } catch {
    return false;
  }
}

export async function routeIncomingUrl(url, render, onInvite) {
  const clean = String(url || '').trim();
  if (!clean) return;
  if (isChurchInviteLink(clean) && typeof onInvite === 'function') {
    if (state.tab !== 'connect') navigate('connect', render);
    await onInvite(clean);
    return;
  }
  await connectLanLink(clean, render, { fromIncoming: true });
}

export async function scanAndConnectQr(render, onInvite) {
  if (!hasTauri || state.qrScanning || state.syncing || state.busy) return;
  state.connection.lanError = '';
  state.connection.lanNotice = '';
  state.qrScanning = true;
  document.documentElement.classList.add('qr-scanning');
  render();
  let scanned = '';
  try {
    scanned = await scanQrCode();
  } catch (error) {
    const text = String(error);
    if (!text.toLowerCase().includes('cancel')) {
      state.connection.lanError = safeError(error, true);
      notify(state.connection.lanError);
    }
  } finally {
    state.qrScanning = false;
    document.documentElement.classList.remove('qr-scanning');
    render();
  }
  if (scanned) {
    await routeIncomingUrl(scanned, render, onInvite);
  }
}

export async function cancelQrAndRestore(render) {
  state.qrScanning = false;
  document.documentElement.classList.remove('qr-scanning');
  await cancelQrScan();
  render();
}

export async function downloadFromActiveSession(render) {
  if (!hasTauri) return;
  const started = begin('Descargando del PC conectado');
  if (!started) return;
  state.connection.lanError = '';
  state.connection.lanNotice = '';
  try {
    const result = await invoke('download_from_lan_session');
    let status = state.cloudStatus;
    try { status = await invoke('get_cloud_status'); }
    catch { state.connection.error = 'La descarga local terminó, pero no se pudo consultar el estado de sincronización.'; }
    await acceptReport({ library: result.library, status }, started);
    state.connection.lanNotice = `${result.summary.imported} ${result.summary.imported === 1 ? 'canción añadida' : 'canciones añadidas'}; ${result.summary.skipped} ${result.summary.skipped === 1 ? 'duplicada omitida' : 'duplicadas omitidas'}. Disponibles sin Internet.`;
    notify(state.connection.lanNotice);
  } catch (error) {
    state.connection.lanError = safeError(error, true);
  } finally {
    finish(started, render, { keepForm: true });
  }
}

export async function disconnectLanSession(render) {
  if (!hasTauri) {
    lanWeb.disconnect();
    state.lanSession = null;
    state.remote = { loading: false, pending: false, error: '', snapshot: null, connectionState: 'connected' };
    state.viewer = { loading: false, error: '', snapshot: null, output: 'projector', clean: false, connectionState: 'connected' };
    navigate('connect', render);
    return;
  }
  const started = begin('Desconectando sesión LAN');
  if (!started) return;
  try {
    await invoke('disconnect_lan_session');
    state.lanSession = null;
    state.remote = { loading: false, pending: false, error: '', snapshot: null, connectionState: 'connected' };
    state.viewer = { loading: false, error: '', snapshot: null, output: 'projector', clean: false, connectionState: 'connected' };
    state.connection.lanNotice = 'Sesión LAN desconectada.';
    notify(state.connection.lanNotice);
  } catch (error) {
    state.connection.lanError = safeError(error, true);
  } finally {
    finish(started, render, { keepForm: true });
    if (state.tab === 'live' || state.tab === 'viewer') render();
  }
}

function remoteSignature(snap) {
  if (!snap) return '';
  return `${snap.version}:${snap.blankMode}:${snap.live?.entryId || ''}:${snap.live?.slideIndex ?? -1}:${snap.preview?.entryId || ''}:${snap.preview?.slideIndex ?? -1}:${snap.alert?.id || ''}:${snap.service.length}`;
}

const polls = { remote: null, viewer: null };
let remoteRevision = 0;

async function refreshLanView(kind, { quiet = false } = {}, render) {
  const session = state.lanSession;
  const view = state[kind];
  const tab = kind === 'remote' ? 'live' : 'viewer';
  if (!session?.connected || (kind === 'remote' && session.role !== 'remote')) return;
  if ((polls[kind]?.session === session && polls[kind]?.view === view && polls[kind]?.navigationEpoch === state.navigationEpoch) || (kind === 'remote' && view.pending)) return;
  const request = { session, view, navigationEpoch: state.navigationEpoch };
  polls[kind] = request;
  const revision = remoteRevision;
  const navigationEpoch = state.navigationEpoch;
  const current = () => state.navigationEpoch === navigationEpoch && state.lanSession === session && state[kind] === view && state.tab === tab && !state.reader && (kind !== 'remote' || revision === remoteRevision);
  if (!quiet) {
    view.loading = true;
    if (state.tab === tab) render();
  }
  try {
    const previous = kind === 'remote' ? remoteSignature(view.snapshot) : viewerSignature(view.snapshot);
    const snap = hasTauri
      ? await invoke(kind === 'remote' ? 'get_lan_remote_state' : 'get_lan_viewer_state')
      : await lanWeb.refresh();
    if (!current()) return;
    const changed = previous !== (kind === 'remote' ? remoteSignature(snap) : viewerSignature(snap));
    view.snapshot = snap;
    view.error = '';
    view.failures = 0;
    view.connectionState = 'connected';
    const status = document.querySelector('[data-lan-status]');
    if (status) { status.textContent = 'Conectado'; status.dataset.state = 'connected'; }
    if (!quiet || changed) view.renderPending = true;
    if (view.renderPending && !document.activeElement?.closest('#remote-alert-form')) {
      view.renderPending = false;
      render();
    }
  } catch (error) {
    if (!current()) return;
    view.failures = (view.failures || 0) + 1;
    // One missed poll with an existing snapshot is not a disconnection.
    if (quiet && view.failures === 1 && view.snapshot) return;
    view.connectionState = 'reconnecting';
    const status = document.querySelector('[data-lan-status]');
    if (status) { status.textContent = 'Reconectando · contenido posiblemente desactualizado'; status.dataset.state = 'reconnecting'; }
    if (!quiet || view.failures >= 2 || !view.snapshot) {
      const message = hasTauri ? safeError(error, true) : 'Conexión interrumpida · contenido posiblemente desactualizado';
      view.error = message;
      if (status) status.textContent = 'Conexión interrumpida · contenido posiblemente desactualizado';
      if (!quiet) { notify(message); render(); }
    }
  } finally {
    if (polls[kind] === request) polls[kind] = null;
    view.loading = false;
  }
}

export function refreshRemoteState(options = {}, render) {
  return refreshLanView('remote', options, render);
}

export async function sendRemoteCommand(command, render) {
  const session = state.lanSession;
  const remote = state.remote;
  if (!session?.connected || session.role !== 'remote' || remote.pending) return;
  remote.pending = true;
  remoteRevision++;
  remote.error = '';
  const feedback = ['step_live', 'select_preview'].includes(command.type) ? 'selection' : 'confirm';
  const current = () => state.lanSession === session && state.remote === remote;
  try {
    const snap = hasTauri
      ? await invoke('send_lan_control', { command })
      : await lanWeb.action(command);
    if (!current()) return;
    remote.snapshot = snap;
    haptic(feedback);
    if (state.tab === 'live' && !state.reader) render();
  } catch (error) {
    if (!current()) return;
    remote.error = hasTauri ? safeError(error, true) : 'No se pudo enviar la orden. No se volverá a enviar automáticamente.';
    haptic('error');
    notify(remote.error);
    if (state.tab === 'live' && !state.reader) render();
  } finally {
    remote.pending = false;
  }
}

function viewerSignature(snap) {
  if (!snap) return '';
  return `${snap.version}:${snap.blankMode}:${snap.live?.entryId || ''}:${snap.live?.slideIndex ?? -1}:${snap.alert?.id || ''}:${snap.service.length}:${snap.theme?.backgroundColor || ''}:${snap.theme?.textColor || ''}`;
}

export function refreshViewerState(options = {}, render) {
  return refreshLanView('viewer', options, render);
}

export function reviewConflict(id) {
  const conflict = state.cloudStatus.conflicts.find(item => item.id === id);
  if (!conflict) throw new Error('El conflicto ya no está disponible. Actualiza desde Turso.');
  state.connection.conflict = conflict;
  state.connection.keepLocal = null;
  showDialog(conflictMarkup(conflict), 'conflict');
}

export function chooseConflict(keepLocal) {
  state.connection.keepLocal = keepLocal;
  showDialog(conflictMarkup(state.connection.conflict, keepLocal), 'conflict-confirm');
}

export async function resolveConflict(render) {
  if (state.connection.keepLocal === null) return;
  const started = begin('Guardando elección de conflicto');
  if (!started) return;
  let success = false;
  try {
    const keepLocal = state.connection.keepLocal;
    await acceptReport(await invoke('resolve_cloud_conflict', { id: state.connection.conflict.id, keepLocal }), started);
    success = true;
    state.connection.notice = keepLocal ? 'Copia local conservada; elección preparada para una próxima sincronización con envío habilitado.' : 'Elección aplicada: se ha usado la versión compartida.';
  } catch (error) {
    state.connection.error = safeError(error);
    document.querySelector('#modal #form-error').textContent = state.connection.error;
  } finally {
    finish(started, render, { keepForm: true });
    if (success) { closeDialog(); render(); notify(state.connection.notice); }
  }
}
