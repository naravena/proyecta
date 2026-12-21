import { openCollaboration } from './collaboration.js';
import { state, preference } from './state.js';
import { invoke, hasTauri } from './commands.js';
import { loading, message, button } from './components.js';
import { shell } from './shell.js';
import { notify, showActivity, applyTheme, showDialog, closeDialog, confirmDelete } from './feedback.js';
import { installNativeBehavior, installIncomingLanLink, setKeepScreenOn, setViewerFullscreen, haptic } from './native.js';
import { installMotion } from './motion.js';
import { navigate, openReader, goBack, installNavigation, scrollContainer, resetScroll } from './navigation.js';
import { downloadSongs, connectLanLink, routeIncomingUrl, isChurchInviteLink, scanAndConnectQr, cancelQrAndRestore, downloadFromActiveSession, disconnectLanSession, refreshRemoteState, sendRemoteCommand, refreshViewerState, updateConnectionUI, refreshSharedStatus } from './connections.js';
import { screenMarkup } from './screens.js';
import { legacySongCopy } from './connection-view.js';
import { setlistEditorMarkup, addToSetlistMarkup, newOccurrence, moveOccurrence } from './setlists.js';
import { readerMarkup } from './reader.js';
import { songById, songList, matchingSongs, songActionsMarkup } from './catalog.js';
import { songEditorMarkup, songDraft, validateSongForm } from './song-form.js';
import { importPanel, exportPanel, saveExport, importSelectedFile } from './song-files.js';
import { openBackupCreateDialog, openBackupRestoreDialog, openDetachedVariantsDialog, renderMobileRecoveryScreen } from './backup-ui.js';
const root = document.querySelector('#app');
const modal = document.querySelector('#modal');
let editingOriginal = null;
let editingScope = 'local';

function setlistEditor(setlist = null) {
  if (setlist?.id) state.previewSetlistId = setlist.id;
  state.editingSetlist = setlist ? structuredClone(setlist) : { id: crypto.randomUUID(), name: '', date: '', entries: [] };
  drawSetlistEditor();
}

function captureSetlist() { const form = document.querySelector('#setlist-form'); if (form && state.editingSetlist) { state.editingSetlist.name = form.elements.name.value; state.editingSetlist.date = form.elements.date.value; } }

async function mutate(command, args) {
  if (state.busy) return null;
  state.busy = true;
  showActivity('Procesando cambios…');
  try {
    const result = await invoke(command, args);
    state.library = result.library || result;
    state.libraryRevision++;
    return result;
  } finally { state.busy = false; showActivity(); }
}

function savedMessage() {
  return 'Guardado en este dispositivo.';
}

function deleteSong(id) {
  if (!songById(id)) throw new Error('La canción ya no está disponible.');
  state.selectedSongId = id;
  confirmDelete('Eliminar canción', 'Se quitará de este dispositivo y de sus apariciones en repertorios. Las demás canciones se conservan.', 'confirm-delete-song');
}

function editSong(id) {
  const song = songById(id);
  if (!song) throw new Error('La canción ya no está disponible.');
  return songEditor(song);
}
async function addToSetlist(context) {
  if (!context || !songById(context.id)) throw new Error('La canción ya no está disponible.');
  const expectedReader = state.reader;
  const view = await invoke('mobile_rehearsal_view', { id: context.id, semitones: context.semitones });
  if (state.reader !== expectedReader) return;
  state.addToSetlist = { songId: context.id, semitones: context.semitones, readingKey: view.key, preferredSetlistId: context.setlistId };
  showDialog(addToSetlistMarkup(), 'add-to-setlist');
}
function previewSongId() {
  const list = matchingSongs();
  return (state.previewSongId && list.some(song => song.id === state.previewSongId)) ? state.previewSongId : list[0]?.id;
}
async function openSharedPanel({ focusLink = false, inviteUrl = '', autoInspectInvite = false } = {}) {
  await openCollaboration(
    invoke,
    null,
    () => refreshSharedStatus({ refreshLibrary: true, render }),
    {
      webLocal: !hasTauri,
      deviceLocal: hasTauri,
      focusLink,
      inviteUrl,
      autoInspectInvite,
      onScanQr: hasTauri ? () => actions['scan-qr']() : null,
    },
  );
}
const actions = {
  'shared-library': () => openSharedPanel({ focusLink: false }),
  'add-church-profile': (inviteUrl = '') => {
    const clean = typeof inviteUrl === 'string' ? inviteUrl.trim() : '';
    return openSharedPanel({ focusLink: true, inviteUrl: clean, autoInspectInvite: Boolean(clean) });
  },
  'sync-songbook': async () => {
    try {
      state.sharedError = '';
      state.sharedNotice = '';
      const status = await invoke('shared_action', { request: { action: 'status' } });
      const active = status.active;
      if (!active) throw new Error('Abre primero un perfil de la iglesia.');
      const profile = status.profiles.find(p => p.id === active.id);
      if (!confirm(`¿Sincronizar las canciones locales con ${profile?.workspaceName || profile?.workspaceId || 'la iglesia activa'}?`)) return;
      const result = await invoke('shared_action', { request: { action: 'syncLocalSongbook', scope: active.scope } });
      await refreshSharedStatus({ refreshLibrary: true, render });
      const msg = result.needsAuthentication
        ? `${result.queued} cambio(s) guardado(s); inicia sesión para enviarlos.`
        : `${result.queued} cambio(s) preparado(s); revisa los pendientes y conflictos en colaboración.`;
      notify(msg);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'No se pudo sincronizar el cancionero.';
      notify(msg);
    }
  },
  theme() { state.dark = !state.dark; preference.set('ensayo-dark', state.dark); render(); },
  'scan-qr': () => scanAndConnectQr(render, inviteUrl => actions['add-church-profile'](inviteUrl)),
  'cancel-qr': () => cancelQrAndRestore(render),
  'connect-lan': () => connectLanLink(document.querySelector('#lan-url')?.value || '', render),
  'disconnect-lan': () => disconnectLanSession(render),
  'download-lan-session': () => downloadFromActiveSession(render),
  'remote-refresh': () => refreshRemoteState({}, render),
  'remote-next': () => sendRemoteCommand({ type: 'step_live', delta: 1 }, render),
  'remote-prev': () => sendRemoteCommand({ type: 'step_live', delta: -1 }, render),
  'remote-toggle-blank': () => sendRemoteCommand({ type: 'set_blank', blank: state.remote.snapshot?.blankMode !== 'black' }, render),
  'remote-go-live': () => sendRemoteCommand({ type: 'go_live' }, render),
  'director-reconnect': async () => {
    try {
      state.remote.snapshot = await invoke('reconnect_lan_director');
      state.remote.connectionState = 'connected';
      state.remote.error = '';
      state.remote.failures = 0;
    } catch (error) {
      const text = String(error).toLowerCase();
      state.remote.connectionState = text.includes('caduc') ? 'expired' : 'reconnecting';
      state.remote.error = String(error);
      notify(state.remote.error);
    }
    render();
  },
  'director-music': () => {
    const remote=state.remote.snapshot,live=remote?.live;
    const slide=remote?.service.find(entry=>entry.id===live?.entryId)?.slides[live?.slideIndex];
    if(!slide)return;
    const input=document.querySelector('#director-chart'),target=document.querySelector('#director-key')?.value.trim();
    const chart=input?.value!==(slide.chordsBody||slide.body)?input?.value:null;
    if(chart!==null || target) return sendRemoteCommand({type:'director_music',chart,target_key:target||null},render,document.querySelector('#director-edit')?.dataset.revision);
  },
  'director-reorder': () => {
    const remote=state.remote.snapshot,live=remote?.live;
    const selected=document.querySelector('#director-next')?.value;
    const future=remote?.service.find(entry=>entry.id===live?.entryId)?.slides.slice(live.slideIndex+1).map(slide=>slide.id);
    if(future?.includes(selected) && future[0]!==selected)
      return sendRemoteCommand({type:'director_future_order',slide_ids:[selected,...future.filter(id=>id!==selected)]},render,document.querySelector('#director-edit')?.dataset.revision);
  },
  'remote-clear-alert': () => sendRemoteCommand({ type: 'clear_alert' }, render),
  'viewer-clean'() { state.viewer.clean = !state.viewer.clean; haptic('selection'); render(); },
  'viewer-refresh': () => refreshViewerState({}, render),
  'new-song': () => songEditor(),
  'edit-song': () => editSong(state.reader?.id),
  'edit-selected-song': () => editSong(state.selectedSongId),
  'edit-preview-song': () => editSong(previewSongId()),
  'export-selected-song': () => exportPanel(state.selectedSongId),
  'delete-selected-song': () => deleteSong(state.selectedSongId),
  'save-export': saveExport,
  'choose-import'() { const input = document.querySelector('#import-file'); input.value = ''; input.click(); },
  'all-songs'() { state.inSetlistsOnly = false; render(); },
  'setlist-songs'() { state.inSetlistsOnly = true; render(); },
  'clear-filters'() { state.query = ''; state.inSetlistsOnly = false; render(); },
  close: closeDialog,
  back() { goBack(render); },
  'transpose-down'() { transposeTo(state.reader.semitones - 1); },
  'transpose-up'() { transposeTo(state.reader.semitones + 1); },
  'reset-key'() { transposeTo(0); },
  chords() { state.showChords = !state.showChords; renderReader(); },
  'font-down'() { state.fontSize = Math.max(16,state.fontSize-2); preference.set('ensayo-font',state.fontSize); applyTheme(); renderReader(); },
  'font-up'() { state.fontSize = Math.min(34,state.fontSize+2); preference.set('ensayo-font',state.fontSize); applyTheme(); renderReader(); },
  import: importPanel, export: () => exportPanel(),
  'open-backup-create': () => openBackupCreateDialog(),
  'open-backup-restore': () => openBackupRestoreDialog(render),
  'open-detached-variants': () => openDetachedVariantsDialog(render),
  async demo() { const result = await mutate('import_mobile_songs',{filename:'ejemplo.cho',content:'{title: Una luz en el camino}\n{artist: Ejemplo de Proyecta}\n{key: C}\n{tempo: 84}\n{time: 4/4}\n{start_of_verse: Verso 1}\n[C]Una luz en el [Am]camino,\n[F]una voz para [G]seguir.\n{end_of_verse}\n\n{start_of_chorus}\n[F]Hoy volvemos a can[C]tar,\n[Am]juntos al cami[G]nar.\n{end_of_chorus}'}); if (result) { render(); notify('Canción de ejemplo añadida.'); } },
  'delete-song': () => deleteSong(state.reader?.id),
  async 'confirm-delete-song'() {
    const id = state.selectedSongId;
    if (await mutate('delete_mobile_song', { id })) {
      closeDialog();
      if (state.reader?.id === id) state.reader = null;
      render();
      notify(savedMessage(id).replace('Guardado', 'Eliminación guardada'));
    }
  },
  'new-setlist': () => setlistEditor(),
  'edit-setlist-again': () => drawSetlistEditor(),
  'add-to-setlist': () => addToSetlist(state.reader),
  'add-selected-to-setlist': () => addToSetlist({id:state.selectedSongId,semitones:0}),
  'add-preview-to-setlist': () => { const id = previewSongId(); if (id) addToSetlist({ id, semitones: 0 }); },
  'delete-setlist'() { captureSetlist(); confirmDelete('Eliminar repertorio','Se elimina solo este repertorio y sus apariciones. Las canciones seguirán en tu cancionero.','confirm-delete-setlist','edit-setlist-again'); },
  async 'confirm-delete-setlist'() { if (await mutate('delete_mobile_setlist',{id:state.editingSetlist.id})) { closeDialog(); render(); notify('Repertorio eliminado.'); } },
  async 'save-key'() { const setlist = structuredClone(state.library.setlists.find(item=>item.id===state.reader.setlistId)); const entry=setlist?.entries.find(item=>item.id===state.reader.entryId); if (!entry) return; entry.semitones=state.reader.semitones; if (await mutate('save_mobile_setlist',{setlist})) { renderReader(); notify('Tono guardado solo en este repertorio.'); } },
  'previous-song': () => moveSong(-1), 'next-song': () => moveSong(1),
  download: () => downloadSongs(render),
  async 'restore-legacy-song'(id) {
    const result = await mutate('import_mobile_songs', { content: legacySongCopy(id), filename: 'recuperacion.json' });
    if (result) {
      render();
      notify(result.summary.imported ? 'Copia añadida a la biblioteca local.' : 'La biblioteca local ya contiene esa copia.');
    }
  },
  'retry-startup': () => start(),
};

function moveSong(delta) { const setlist=state.library.setlists.find(item=>item.id===state.reader.setlistId); const index=setlist?.entries.findIndex(entry=>entry.id===state.reader.entryId); const entry=setlist?.entries[index+delta]; if (entry) { state.reader={id:entry.songId,semitones:entry.semitones,setlistId:setlist.id,entryId:entry.id}; resetScroll(); render(); } }

document.addEventListener('click', async event => {
  const target=event.target.closest('button'); if (!target || target.disabled || state.busy || state.pendingAction || state.submitting || state.filePending) return;
  state.pendingAction = target.dataset.action || target.dataset.resolveId || 'navigation';
  try {
    if (target.dataset.action && actions[target.dataset.action]) {
      target.disabled=true;
      try { await actions[target.dataset.action](target.dataset.id); }
      finally { if (target.isConnected) target.disabled=false; }
    }
    else if (target.dataset.connectFilter) { state.connectFilter = target.dataset.connectFilter; render(); }
    else if (target.dataset.tab) {
      navigate(target.dataset.tab, render);
      if (target.dataset.tab === 'live' && ['remote','director'].includes(state.lanSession?.role)) refreshRemoteState({ quiet: Boolean(state.remote.snapshot) }, render);
      if (target.dataset.tab === 'viewer' && state.lanSession?.connected) refreshViewerState({ quiet: Boolean(state.viewer.snapshot) }, render);
    }
    else if (target.dataset.viewerOutput) { state.viewer.output = target.dataset.viewerOutput; haptic('selection'); render(); }
    else if (target.dataset.remoteEntry) { await sendRemoteCommand({ type: 'send_entry_live', entryId: target.dataset.remoteEntry, slideIndex: 0 }, render); }
    else if (target.dataset.remoteSlide !== undefined) { await sendRemoteCommand({ type: 'send_entry_live', entryId: target.dataset.entryId, slideIndex: Number(target.dataset.remoteSlide) }, render); }
    else if (target.dataset.songMenu) {
      state.selectedSongId = target.dataset.songMenu;
      showDialog(songActionsMarkup(state.selectedSongId), 'song-actions');
    }
    else if (target.dataset.readerEntry) {
      const setlist = state.library.setlists.find(item => item.id === state.reader?.setlistId);
      const entry = setlist?.entries.find(item => item.id === target.dataset.readerEntry);
      if (entry && songById(entry.songId)) {
        state.reader = {id:entry.songId, semitones:entry.semitones, setlistId:setlist.id, entryId:entry.id};
        resetScroll(); render();
      }
    }
    else if (target.dataset.song) openSong(target.dataset.song);
    else if (target.dataset.setlist) setlistEditor(state.library.setlists.find(item=>item.id===target.dataset.setlist));
    else if (target.dataset.openSetlistId) {
      const setlist = state.library.setlists.find(item => item.id === target.dataset.openSetlistId);
      const entry = setlist?.entries.find(item => item.id === target.dataset.openEntryId);
      if (setlist && entry) openSong(entry.songId, { setlistId: setlist.id, entryId: entry.id, semitones: entry.semitones });
    }
    else if (target.dataset.move !== undefined) {
      captureSetlist(); moveOccurrence(target.dataset.move, Number(target.dataset.delta)); drawSetlistEditor();
      modal.querySelector(`[data-move="${target.dataset.move}"][data-delta="${target.dataset.delta}"]`)?.focus();
    }
    else if (target.dataset.remove !== undefined) {
      captureSetlist();
      const index = state.editingSetlist.entries.findIndex(entry => entry.id === target.dataset.remove);
      if (index >= 0) state.editingSetlist.entries.splice(index, 1);
      drawSetlistEditor();
    }
    else if (target.dataset.readEntry) { captureSetlist(); if (!state.editingSetlist.name.trim()) { document.querySelector('#form-error').textContent='Escribe un nombre antes de abrir el repertorio.'; return; } const entry=state.editingSetlist.entries.find(item=>item.id===target.dataset.readEntry); if (await mutate('save_mobile_setlist',{setlist:state.editingSetlist})) { closeDialog(); openSong(entry.songId,{setlistId:state.editingSetlist.id,entryId:entry.id,semitones:entry.semitones}); } }
  } catch(error) { const alert = modal.querySelector('#form-error'); if (alert) { alert.textContent = String(error); alert.focus(); } else notify(String(error)); }
  finally { state.pendingAction = null; }
});
document.addEventListener('input',event=>{ if(event.target.id==='search') { state.query=event.target.value; document.querySelector('#song-list').innerHTML=songList(); } });
document.addEventListener('change',event=>{ if (event.target.id === 'import-file') importSelectedFile(event.target.files[0], { mutate, render, savedMessage }); if(event.target.id==='add-to-set' && event.target.value) { captureSetlist(); state.editingSetlist.entries.push(newOccurrence(event.target.value)); drawSetlistEditor(); } });
document.addEventListener('submit',async event=>{
  const formId = event.target.getAttribute('id');
  if (formId === 'remote-alert-form') {
    event.preventDefault();
    const text = event.target.elements.text.value.trim();
    const destination = event.target.elements.destination.value;
    if (text && ['projector', 'stage', 'both'].includes(destination)) {
      await sendRemoteCommand({ type: 'send_alert', text, destination }, render);
      event.target.reset();
    }
    return;
  }
  if (!['song-form','setlist-form','add-to-setlist-form'].includes(formId)) return;
  event.preventDefault(); if(state.busy || state.submitting) return;
  const submit=event.target.querySelector('[type=submit]'); if (!submit) return;
  state.submitting = formId;
  submit.disabled=true;
  const submitLabel = submit.textContent;
  if (formId === 'song-form') submit.textContent = 'Guardando…';
  event.target.setAttribute('aria-busy', 'true');
  try {
    let result;
    if(formId==='song-form') {
      if (!validateSongForm(event.target)) return;
      event.target.querySelector('#form-error').textContent = '';
      result = await mutate('save_mobile_song', {
        draft: songDraft(event.target, state.editingSongId), original: editingOriginal, expectedScope: editingScope,
      });
    }
    else if (formId === 'add-to-setlist-form') {
      const data = new FormData(event.target);
      const current = state.library.setlists.find(item => item.id === data.get('setlistId'));
      if (!current) throw new Error('El repertorio ya no está disponible. Cierra el panel y elige otro.');
      if (!songById(state.addToSetlist.songId)) throw new Error('La canción ya no está disponible.');
      const setlist = structuredClone(current);
      setlist.entries.push(newOccurrence(state.addToSetlist.songId, data.get('keepTransport') === 'on' ? state.addToSetlist.semitones : 0));
      result = await mutate('save_mobile_setlist', {setlist});
    }
    else { captureSetlist(); result=await mutate('save_mobile_setlist',{setlist:state.editingSetlist}); }
    if(result) {
      state.submitting = null;
      closeDialog(); render(); notify(formId === 'song-form' ? savedMessage(state.editingSongId) : formId === 'add-to-setlist-form' ? 'Nueva aparición añadida. Guardada solo en este dispositivo; no se sincroniza.' : 'Repertorio guardado solo en este dispositivo; no se sincroniza.');
    }
  } catch(error) { const alert=event.target.querySelector('#form-error'); if(alert) { alert.textContent=String(error); alert.focus(); } }
  finally {
    state.submitting = null;
    submit.disabled=false;
    submit.textContent = submitLabel;
    event.target.setAttribute('aria-busy', 'false');
  }
});

function transposeTo(semitones) {
  state.reader = { ...state.reader, semitones: Math.max(-12, Math.min(12, semitones)) };
  renderReader();
}
function readPosition() {
  const scroller = scrollContainer();
  return { y: scroller ? scroller.scrollTop : window.scrollY, charts: [...document.querySelectorAll('.reader .chart')].map(chart => chart.scrollLeft) };
}
function restorePosition(position) {
  const scroller = scrollContainer();
  if (scroller) scroller.scrollTop = position.y;
  else window.scrollTo(0, position.y);
  document.querySelectorAll('.reader .chart').forEach((chart, index) => { chart.scrollLeft = position.charts[index] || 0; });
}
document.addEventListener('dialog-closed', () => {
  if (state.readerReturn && state.reader?.id === state.readerReturn.id && state.reader?.entryId === state.readerReturn.entryId) {
    restorePosition(state.readerReturn.position);
    renderReader();
  }
  state.readerReturn = null;
});
function render() {
  applyTheme();
  setViewerFullscreen(Boolean(!state.reader && state.tab === 'viewer' && state.viewer?.clean && state.lanSession?.connected));
  state.readerRequest++;
  setKeepScreenOn(Boolean(
    state.reader
    || (state.tab === 'live' && ['remote','director'].includes(state.lanSession?.role))
    || (state.tab === 'viewer' && state.lanSession?.connected)
  ));
  if (state.reader) { renderReader(); return; }
  const scrollTop = scrollContainer()?.scrollTop || 0;
  root.innerHTML = screenMarkup();
  const scroll = scrollContainer();
  if (scroll) scroll.scrollTop = scrollTop;
  updateConnectionUI();
}
async function renderReader() {
  const context = state.reader;
  const request = ++state.readerRequest;
  const position = readPosition();
  const focusAction = document.activeElement?.dataset.action;
  if (!songById(context.id)) { state.reader = null; render(); return; }
  setKeepScreenOn(true);
  try {
    const song = await invoke('mobile_rehearsal_view', { id: context.id, semitones: context.semitones });
    if (state.reader !== context || request !== state.readerRequest) return;
    root.innerHTML = shell(readerMarkup(song, context), { reading: true });
    restorePosition(position);
    if (!modal.open && focusAction) root.querySelector(`[data-action="${focusAction}"]`)?.focus({preventScroll:true});
  } catch (error) { if (state.reader === context && request === state.readerRequest) notify(String(error)); }
}
async function songEditor(song = null) {
  editingScope='local';
  try {const status=await invoke('shared_action',{request:{action:'status'}});editingScope=status.active?.scope || 'local';} catch { /* Local editing remains available; adapters guard an active scope. */ }
  editingOriginal = song ? structuredClone(song) : null;
  state.readerRequest++;
  state.readerReturn = state.reader ? { id: state.reader.id, entryId: state.reader.entryId, position: readPosition() } : null;
  state.editingSongId = song?.id ?? null;
  showDialog(songEditorMarkup(song), 'song');
}
function drawSetlistEditor() { showDialog(setlistEditorMarkup(), 'setlist'); }
function openSong(id, context = {}) { state.previewSongId = id; openReader(id, context, render); }

let startedPolling = false;
export function start() {
  root.innerHTML = loading('Abriendo tu cancionero…');
  installNativeBehavior();
  installNavigation(render);
  installMotion({
    modal,
    onSheetDismiss: () => closeDialog(),
    onPullRefresh: () => {
      haptic('selection');
      if (state.sharedStatus?.active) {
        invoke('shared_action', { request: { action: 'reconnect' } })
          .then(() => refreshSharedStatus({ refreshLibrary: true, render }))
          .catch(() => {});
        return;
      }

      invoke('get_mobile_library')
        .then(data => { state.library = data; render(); notify('Cancionero local actualizado.'); })
        .catch(error => notify(String(error)));
    },
  });
  applyTheme();
  const ready = invoke('backup_storage_status')
    .catch(() => null)
    .then(diagnostic => {
      if (diagnostic) {
        renderMobileRecoveryScreen(root, {
          diagnostic,
          onRecovered: () => start(),
        });
        return { recoveredPending: true };
      }
      return invoke('shared_action', { request: { action: hasTauri ? 'openDeviceProfiles' : 'openLocal' } })
        .catch(() => null)
        .then(shared => Promise.all([
          invoke('get_mobile_library'),
          hasTauri ? invoke('get_legacy_recovery').catch(() => null) : Promise.resolve([]),
          hasTauri ? invoke('get_lan_session').catch(() => null) : Promise.resolve(null),
          shared || invoke('shared_action', { request: { action: 'status' } }).catch(() => null),
        ]));
    })
    .then((result) => {
      if (!Array.isArray(result)) return;
      const [data, status, lanSession, sharedStatus] = result;
      state.library = data;
      state.legacyRecovery = status;
      state.lanSession = lanSession;
      state.sharedStatus = sharedStatus;
      render();
      if (isChurchInviteLink(location.href)) {
        actions['add-church-profile'](location.href);
      }
    })
    .catch(error => {
      root.innerHTML = message('No se pudo abrir el cancionero', String(error) + '. Cierra y vuelve a abrir la aplicación; conserva sus datos para recuperarlos.', button('retry-startup', 'Reintentar', 'reset', 'primary'));
    });
  if (hasTauri) {
    installIncomingLanLink(url => ready.then(() => routeIncomingUrl(url, render, inviteUrl => actions['add-church-profile'](inviteUrl))));
  }
  if (!startedPolling) {
    startedPolling = true;
    setInterval(() => {
      if (!document.hidden && !modal.open && !state.reader && state.sharedStatus?.active && ['authentication', 'download', 'apply'].includes(state.sharedStatus.active.phase)) {
        refreshSharedStatus({ render });
      }
    }, 1500);
    setInterval(() => {
      if (!document.hidden && !modal.open && !state.reader && !state.qrScanning) {
        if (state.tab === 'live' && ['remote','director'].includes(state.lanSession?.role)) refreshRemoteState({ quiet: true }, render);
        else if (state.tab === 'viewer' && state.lanSession?.connected) refreshViewerState({ quiet: true }, render);
      }
    }, 650);
  }
}

const sharedSignal=request=>invoke('shared_action',{request}).catch(()=>{});
window.addEventListener('online',()=>sharedSignal({action:'reconnect'}));
document.addEventListener('visibilitychange',()=>sharedSignal({action:'foreground',active:!document.hidden}));
