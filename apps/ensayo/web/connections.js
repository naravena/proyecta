import { state } from './state.js';
import { invoke } from './commands.js';
import { notify, showActivity, showDialog, closeDialog } from './feedback.js';
import { connectionStateMarkup, lanStateMarkup, conflictMarkup } from './connection-view.js';

// Never display raw transport/SDK errors: they can contain credentials or URLs.
function safeError(error, lan = false) {
  const text = String(error).toLowerCase();
  if (lan) {
    if (text.includes('caduc')) return 'El enlace de Escenario ha caducado. Copia uno nuevo del PC.';
    if (text.includes('16 mb')) return 'El cancionero supera el límite de 16 MB.';
    if (text.includes('actualiza')) return 'Actualiza Proyecta en el PC: esa versión aún no comparte el cancionero.';
    if (text.includes('role=stage') || text.includes('enlace')) return 'Usa el enlace de Escenario de una IP privada/local (role=stage), no el de control remoto.';
    return 'No se pudo descargar del PC. Revisa la misma Wi-Fi y LAN de Proyecta. Tus canciones locales se conservan.';
  }
  if (text.includes('turso.io')) return 'Usa una URL *.turso.io sin rutas, parámetros ni credenciales.';
  if (text.includes('otra fuente')) return 'Este cancionero está vinculado a otra fuente. Exporta tus canciones antes de usar otra base.';
  if (text.includes('token') || text.includes('acceso') || text.includes('permis')) return 'Revisa el token exclusivo de esta base, su caducidad y sus permisos. Un token de lectura requiere solo consulta.';
  if (text.includes('tablas')) return 'La base aún no tiene las tablas de Proyecta.';
  if (text.includes('conflicto')) return 'El conflicto cambió o ya no está disponible. Actualiza el estado antes de elegir.';
  return 'No se pudo completar la operación con Turso. Revisa la red y reintenta.';
}

export function updateConnectionUI() {
  const status = document.querySelector('#connection-state');
  if (status) status.innerHTML = connectionStateMarkup();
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
    if (!quiet) notify(state.connection.error);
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
