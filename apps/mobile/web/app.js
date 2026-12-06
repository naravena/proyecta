const root = document.querySelector('#app');
const modal = document.querySelector('#modal');
const toast = document.querySelector('#toast');
const invoke = window.__TAURI__?.core?.invoke;
let library = { songs: [], setlists: [] };
let tab = 'library';
let query = '';
let reader = null;
let readerRequest = 0;
let busy = false;
let toastTimer;
let fontSize = Math.min(34, Math.max(16, Number(localStorage.getItem('ensayo-font')) || 22));
let dark = localStorage.getItem('ensayo-dark') === 'true';
let showChords = true;
const esc = (value = '') => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const normalized = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const paths = {
  music:'M9 18V5l12-2v13M9 8l12-2M6 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm12-2a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  list:'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  plus:'M12 5v14M5 12h14', search:'m21 21-4.3-4.3M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  back:'m15 18-6-6 6-6', edit:'m16 3 5 5M4 20l5-1L21 7a2.1 2.1 0 0 0-4-4L4 16l-1 5Z',
  down:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5', sun:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
};
function icon(name) { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(paths[name] || paths.music).split(/(?=M)/).filter(Boolean).map(d => `<path d="${d}"/>`).join('')}</svg>`; }
function notify(message) { toast.textContent = message; toast.classList.add('visible'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('visible'), 5000); }
function applyTheme() { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; document.documentElement.style.setProperty('--reading-size', `${fontSize}px`); }
function songById(id) { return library.songs.find(song => song.id === id); }
function sortedSongs() { const filter = normalized(query); return library.songs.filter(song => normalized([song.title, song.artist, song.author, ...song.slides.map(slide => slide.body)].join(' ')).includes(filter)).sort((a,b) => a.title.localeCompare(b.title, 'es')); }
function button(action, label, name, extra = '') { return `<button type="button" class="button ${extra}" data-action="${action}">${name ? icon(name) : ''}${label}</button>`; }
function shell(content) {
  return `<div class="shell"><header class="topbar"><div class="brand"><span class="brand-mark">P</span><div><strong>Proyecta<span>Ensayo</span></strong><small>Tu música, contigo</small></div></div><button class="icon-button" data-action="theme" aria-label="${dark ? 'Activar tema claro' : 'Activar tema oscuro'}">${icon('sun')}</button></header><main id="content">${content}</main><nav class="bottom-nav" aria-label="Principal">${[['library','music','Canciones'],['setlists','list','Repertorios'],['connect','link','Conectar']].map(([id,name,label]) => `<button data-tab="${id}" ${tab === id ? 'aria-current="page"' : ''}>${icon(name)}<span>${label}</span></button>`).join('')}</nav></div>`;
}
function empty(title, text, action = '') { return `<div class="empty">${icon('music')}<h2>${title}</h2><p>${text}</p>${action}</div>`; }
function render() {
  applyTheme();
  readerRequest++;
  if (reader) { renderReader(); return; }
  if (tab === 'library') {
    root.innerHTML = shell(`<div class="page-heading"><div><p class="eyebrow">CANCIONERO LOCAL</p><h1>Tus canciones</h1><p class="muted">${library.songs.length} ${library.songs.length === 1 ? 'canción' : 'canciones'} · sin conexión</p></div><button class="icon-button accent" data-action="new-song" aria-label="Nueva canción">${icon('plus')}</button></div><label class="search">${icon('search')}<input id="search" type="search" value="${esc(query)}" placeholder="Busca título, artista o letra" aria-label="Buscar canciones" autocomplete="off" /></label><div id="song-list">${songList()}</div>${library.songs.length ? `<div class="page-actions">${button('import','Importar','down')}${button('export','Exportar canciones')}</div>` : ''}`);
  } else if (tab === 'setlists') {
    root.innerHTML = shell(`<div class="page-heading"><div><p class="eyebrow">PREPARA LA PRÓXIMA REUNIÓN</p><h1>Repertorios</h1><p class="muted">Cada interpretación, con su tonalidad.</p></div><button class="icon-button accent" data-action="new-setlist" aria-label="Nuevo repertorio">${icon('plus')}</button></div>${library.setlists.length ? `<div class="cards">${library.setlists.map(setlist => `<button class="set-card" data-setlist="${esc(setlist.id)}"><span class="set-icon">${icon('list')}</span><strong>${esc(setlist.name)}</strong><span>${esc(setlist.date || 'Sin fecha')} · ${setlist.entries.length} canciones</span></button>`).join('')}</div>` : empty('Un ensayo empieza aquí', 'Reúne las canciones, ordénalas y guarda la tonalidad que vais a usar.', button('new-setlist','Crear repertorio','plus','primary'))}`);
  } else {
    root.innerHTML = shell(`<p class="eyebrow">PROYECTA EN TU ORDENADOR</p><h1>Conecta tu cancionero</h1><p class="muted">Descarga las canciones del PC y llévatelas al ensayo.</p><section class="panel connection"><span class="connection-icon">${icon('link')}</span><h2>Descargar por Wi-Fi</h2><ol><li>Abre Proyecta en el ordenador y activa LAN.</li><li>Conecta el móvil a la misma Wi-Fi o punto de acceso.</li><li>Copia el enlace de <strong>Escenario</strong> y pégalo aquí.</li></ol><label class="field-label" for="lan-url">Enlace de Escenario</label><input id="lan-url" class="field" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="http://192.168.…/?role=stage&key=…" /><p class="helper">El enlace cambia al reiniciar LAN. También puedes escanear el QR con la cámara del teléfono y copiar su enlace.</p>${button('download','Descargar canciones','down','primary full')}<p class="helper">Se añaden canciones nuevas. Las que ya tienes conservan tus cambios; esta versión no envía ediciones al PC.</p></section><section class="panel"><h2>Usar un archivo</h2><p class="muted">Importa un cancionero JSON de Proyecta o una canción ChordPro (.cho, .pro, .chordpro).</p><div class="page-actions">${button('import','Importar archivo','down')}${button('export','Exportar canciones')}</div><p class="helper">La exportación incluye letras, acordes y notas de las canciones. Los repertorios permanecen en este dispositivo.</p></section>`);
  }
}
function songList() {
  const songs = sortedSongs();
  if (!library.songs.length) return empty('Tu cancionero, siempre a mano', 'Crea una canción o importa las que ya tienes en Proyecta. Podrás ensayar con el ordenador apagado.', `${button('new-song','Crear canción','plus','primary')}${button('import','Importar cancionero','down')}${button('demo','Probar con una canción de ejemplo')}`);
  if (!songs.length) return empty('Sin coincidencias', 'Prueba con otro título, artista o una parte de la letra.');
  return `<div class="song-list">${songs.map(song => `<button class="song-card" data-song="${esc(song.id)}"><span class="song-icon">${icon('music')}</span><span class="song-info"><strong>${esc(song.title)}</strong><span>${esc(song.artist || song.author || 'Sin artista')}${song.bpm ? ` · ${esc(song.bpm)} BPM` : ''}</span></span><span class="key-badge">${esc(song.key || '—')}</span><span class="chevron">›</span></button>`).join('')}</div>`;
}
// All text is escaped before it becomes HTML, including imported chord charts.
function chartMarkup(chart) {
  return chart.split('\n').map(line => {
    if (!/\[[A-G]|\[(?:Do|Re|Mi|Fa|Sol|La|Si)/.test(line)) return `<div class="chart-line plain-line">${esc(line) || '&nbsp;'}</div>`;
    const segments = line.split(/(\[[^\]\n]+\])/g);
    let html = '';
    for (let i=0; i<segments.length; i++) {
      if (/^\[.+\]$/.test(segments[i])) { const chord = segments[i].slice(1,-1); const text = segments[i+1] && !segments[i+1].startsWith('[') ? segments[++i] : ''; html += `<span class="chord-unit"><b>${esc(chord)}</b><span>${esc(text) || '&nbsp;'}</span></span>`; }
      else if (segments[i]) html += `<span class="chord-unit"><b aria-hidden="true">&nbsp;</b><span>${esc(segments[i])}</span></span>`;
    }
    return `<div class="chart-line">${html}</div>`;
  }).join('');
}
async function renderReader() {
  const context = reader;
  const request = ++readerRequest;
  const original = songById(context.id);
  if (!original) { reader = null; render(); return; }
  try {
    const song = await invoke('mobile_rehearsal_view', { id: context.id, semitones: context.semitones });
    if (reader !== context || request !== readerRequest) return;
    const setlist = library.setlists.find(setlist => setlist.id === context.setlistId);
    const entryIndex = setlist?.entries.findIndex(entry => entry.id === context.entryId) ?? -1;
    const general = showChords && song.chords ? `<section class="song-section"><h2>Acordes generales</h2><div class="chart">${chartMarkup(song.chords)}</div></section>` : '';
    root.innerHTML = `<div class="reader"><header class="reader-header"><button class="icon-button" data-action="back" aria-label="Volver">${icon('back')}</button><span>${esc(setlist?.name || 'ENSAYO PERSONAL')}</span><button class="icon-button" data-action="edit-song" aria-label="Editar canción">${icon('edit')}</button></header><main><div class="reader-title"><p class="eyebrow">${esc(song.artist || song.author || 'TU CANCIONERO')}</p><h1>${esc(song.title)}</h1><p class="muted">${[song.bpm ? `${song.bpm} BPM` : '', song.timeSignature].filter(Boolean).map(esc).join(' · ') || 'Letra y acordes'}</p></div><div class="reading-tools"><div class="transpose" aria-label="Transposición"><button data-action="transpose-down" aria-label="Bajar un semitono" ${context.semitones <= -12 ? 'disabled' : ''}>−</button><div><strong>${esc(song.key || 'Sin tono')}</strong><small>${context.semitones === 0 ? 'Original' : `${context.semitones > 0 ? '+' : ''}${context.semitones} semitonos`}</small></div><button data-action="transpose-up" aria-label="Subir un semitono" ${context.semitones >= 12 ? 'disabled' : ''}>+</button></div><div class="view-options"><button data-action="chords" aria-pressed="${showChords}">Acordes ${showChords ? 'sí' : 'no'}</button><button data-action="font-down" aria-label="Reducir letra">A−</button><button data-action="font-up" aria-label="Ampliar letra">A+</button></div></div>${setlist ? button('save-key','Guardar tono en este repertorio',null,'subtle') : '<p class="helper">El cambio de tono es personal. La canción original se conserva.</p>'}<article class="song-content">${general}${song.slides.map((slide, index) => `<section class="song-section"><h2>${esc(slide.label || `Parte ${index + 1}`)}</h2>${showChords && slide.chordsBody ? `<div class="chart">${chartMarkup(slide.chordsBody)}</div>` : `<div class="lyrics">${esc(slide.body)}</div>`}</section>`).join('')}${song.notes ? `<aside class="song-notes"><h2>Notas para el ensayo</h2><p>${esc(song.notes)}</p></aside>` : ''}</article><div class="page-actions">${button('reset-key','Tono original')}${button('delete-song','Eliminar canción',null,'danger-text')}</div></main>${setlist ? `<nav class="set-navigation" aria-label="Canciones del repertorio"><button data-action="previous-song" ${entryIndex <= 0 ? 'disabled' : ''}>‹ Anterior</button><span>${entryIndex + 1} / ${setlist.entries.length}</span><button data-action="next-song" ${entryIndex >= setlist.entries.length - 1 ? 'disabled' : ''}>Siguiente ›</button></nav>` : ''}</div>`;
  } catch (error) { notify(String(error)); }
}
function showDialog(html) { modal.innerHTML = html; if (!modal.open) modal.showModal(); }
function closeDialog() { modal.close(); modal.innerHTML = ''; }
function confirmDelete(title, text, action) { showDialog(`<div class="dialog-heading"><h2>${title}</h2></div><p>${text}</p><div class="dialog-actions">${button('close','Cancelar')}${button(action,'Eliminar',null,'danger')}</div>`); }
function songEditor(song = null) {
  const chart = song?.slides.map(slide => `${slide.label ? `{start_of_verse: ${slide.label}}\n` : ''}${slide.chordsBody || slide.body}${slide.label ? '\n{end_of_verse}' : ''}`).join('\n\n') || '';
  showDialog(`<form id="song-form"><div class="dialog-heading"><h2>${song ? 'Editar canción' : 'Nueva canción'}</h2><button type="button" class="icon-button" data-action="close" aria-label="Cerrar">×</button></div><input name="id" type="hidden" value="${esc(song?.id || '')}" /><label>Título<input name="title" class="field" required maxlength="300" value="${esc(song?.title || '')}" /></label><div class="form-grid"><label>Artista<input name="artist" class="field" value="${esc(song?.artist || '')}" /></label><label>Autor<input name="author" class="field" value="${esc(song?.author || '')}" /></label></div><div class="form-grid thirds"><label>Tono<input name="key" class="field" placeholder="C / Do" value="${esc(song?.key || '')}" /></label><label>BPM<input name="bpm" class="field" type="number" min="1" max="1000" step="0.1" value="${esc(song?.bpm || '')}" /></label><label>Compás<input name="timeSignature" class="field" placeholder="4/4" value="${esc(song?.timeSignature || '')}" /></label></div><label>Letra con acordes<textarea name="chart" class="field chart-editor" required rows="9" placeholder="[C]Una luz [Am]en el camino&#10;&#10;[F]Vuelve a [G]amanecer">${esc(chart)}</textarea></label><p class="helper">Escribe acordes entre corchetes justo antes de la sílaba. Una línea en blanco separa las partes. También puedes usar directivas ChordPro.</p><label>Acordes generales (opcional)<textarea name="chords" class="field chart-editor" rows="2">${esc(song?.chords || '')}</textarea></label><label>Notas para ensayar<textarea name="notes" class="field" rows="2">${esc(song?.notes || '')}</textarea></label><div id="form-error" role="alert"></div><div class="dialog-actions">${button('close','Cancelar')}<button class="button primary" type="submit">Guardar canción</button></div></form>`);
}
let editingSetlist = null;
function setlistEditor(setlist = null) {
  editingSetlist = setlist ? structuredClone(setlist) : { id: crypto.randomUUID(), name: '', date: '', entries: [] };
  drawSetlistEditor();
}
function drawSetlistEditor() {
  const setlist = editingSetlist;
  showDialog(`<form id="setlist-form"><div class="dialog-heading"><h2>Preparar repertorio</h2><button type="button" class="icon-button" data-action="close" aria-label="Cerrar">×</button></div><label>Nombre<input class="field" name="name" required value="${esc(setlist.name)}" placeholder="Ensayo del viernes" /></label><label>Fecha<input class="field" name="date" type="date" value="${esc(setlist.date)}" /></label><div class="setlist-entries">${setlist.entries.map((entry,index) => `<div class="setlist-entry"><button type="button" class="setlist-song" data-read-entry="${esc(entry.id)}"><span>${index+1}.</span><strong>${esc(songById(entry.songId)?.title || 'Canción no disponible')}</strong><small>${entry.semitones ? `${entry.semitones > 0 ? '+' : ''}${entry.semitones} st` : 'Original'}</small></button><div class="entry-actions"><button type="button" data-move="${index}" data-delta="-1" aria-label="Subir ${esc(songById(entry.songId)?.title)}" ${index === 0 ? 'disabled' : ''}>↑</button><button type="button" data-move="${index}" data-delta="1" aria-label="Bajar ${esc(songById(entry.songId)?.title)}" ${index === setlist.entries.length-1 ? 'disabled' : ''}>↓</button><button type="button" data-remove="${index}" aria-label="Quitar del repertorio">×</button></div></div>`).join('')}</div><label>Añadir canción<select class="field" id="add-to-set"><option value="">Selecciona una canción…</option>${[...library.songs].sort((a,b)=>a.title.localeCompare(b.title,'es')).map(song => `<option value="${esc(song.id)}">${esc(song.title)}</option>`).join('')}</select></label>${!library.songs.length ? '<p class="helper">Crea o importa canciones para poder añadirlas.</p>' : ''}<div id="form-error" role="alert"></div><div class="dialog-actions">${library.setlists.some(item => item.id === setlist.id) ? button('delete-setlist','Eliminar',null,'danger-text') : button('close','Cancelar')}<button class="button primary" type="submit">Guardar repertorio</button></div></form>`);
}
function captureSetlist() { const form = document.querySelector('#setlist-form'); if (form && editingSetlist) { editingSetlist.name = form.elements.name.value; editingSetlist.date = form.elements.date.value; } }
function openSong(id, context = {}) { reader = { id, semitones: 0, ...context }; history.pushState({ reader: true }, ''); window.scrollTo(0,0); render(); }
async function mutate(command, args) { if (busy) return null; busy = true; try { const result = await invoke(command, args); library = result.library || result; return result; } finally { busy = false; } }
async function importFile() {
  const input = document.createElement('input'); input.type = 'file'; input.accept = '.json,.cho,.pro,.chordpro,.chord,.crd,text/plain,application/json';
  input.addEventListener('change', async () => { const file = input.files[0]; if (!file) return; if (file.size > 16*1024*1024) { notify('El archivo supera el límite de 16 MB'); return; } try { const result = await mutate('import_mobile_songs', { content: await file.text(), filename: file.name }); if (result) { render(); notify(`${result.summary.imported} canciones añadidas; ${result.summary.skipped} duplicadas conservadas.`); } } catch (error) { notify(String(error)); } });
  input.click();
}
async function exportSongs() {
  if (!library.songs.length) { notify('Todavía no tienes canciones para exportar.'); return; }
  const content = await invoke('export_mobile_library');
  const path = await invoke('plugin:dialog|save', { options: { defaultPath: 'cancionero-proyecta.json', filters: [{ name: 'Cancionero JSON', extensions: ['json'] }] } });
  if (path) { await invoke('plugin:fs|write_text_file', new TextEncoder().encode(content), { headers: { path: encodeURIComponent(path), options: '{}' } }); notify('Canciones exportadas. Incluyen tus notas.'); }
}
const actions = {
  theme() { dark = !dark; localStorage.setItem('ensayo-dark', dark); applyTheme(); if (!reader) render(); },
  'new-song': () => songEditor(), 'edit-song': () => songEditor(songById(reader.id)),
  close: closeDialog,
  back() { if (history.state?.reader) history.back(); else { reader = null; render(); } },
  'transpose-down'() { reader.semitones = Math.max(-12, reader.semitones - 1); renderReader(); },
  'transpose-up'() { reader.semitones = Math.min(12, reader.semitones + 1); renderReader(); },
  'reset-key'() { reader.semitones = 0; renderReader(); },
  chords() { showChords = !showChords; renderReader(); },
  'font-down'() { fontSize = Math.max(16,fontSize-2); localStorage.setItem('ensayo-font',fontSize); applyTheme(); },
  'font-up'() { fontSize = Math.min(34,fontSize+2); localStorage.setItem('ensayo-font',fontSize); applyTheme(); },
  import: importFile, export: exportSongs,
  async demo() { const result = await mutate('import_mobile_songs',{filename:'ejemplo.cho',content:'{title: Una luz en el camino}\n{artist: Ejemplo de Proyecta}\n{key: C}\n{tempo: 84}\n{time: 4/4}\n{start_of_verse: Verso 1}\n[C]Una luz en el [Am]camino,\n[F]una voz para [G]seguir.\n{end_of_verse}\n\n{start_of_chorus}\n[F]Hoy volvemos a can[C]tar,\n[Am]juntos al cami[G]nar.\n{end_of_chorus}'}); if (result) { render(); notify('Canción de ejemplo añadida.'); } },
  'delete-song'() { confirmDelete('Eliminar canción', 'Se quitará de este móvil y de sus repertorios. El PC conservará su copia.', 'confirm-delete-song'); },
  async 'confirm-delete-song'() { if (await mutate('delete_mobile_song',{id:reader.id})) { closeDialog(); reader=null; render(); notify('Canción eliminada del móvil.'); } },
  'new-setlist': () => setlistEditor(),
  'delete-setlist'() { captureSetlist(); confirmDelete('Eliminar repertorio','Las canciones seguirán en tu cancionero.','confirm-delete-setlist'); },
  async 'confirm-delete-setlist'() { if (await mutate('delete_mobile_setlist',{id:editingSetlist.id})) { closeDialog(); render(); notify('Repertorio eliminado.'); } },
  async 'save-key'() { const setlist = structuredClone(library.setlists.find(item=>item.id===reader.setlistId)); const entry=setlist?.entries.find(item=>item.id===reader.entryId); if (!entry) return; entry.semitones=reader.semitones; if (await mutate('save_mobile_setlist',{setlist})) notify('Tono guardado solo en este repertorio.'); },
  'previous-song': () => moveSong(-1), 'next-song': () => moveSong(1),
  async download() { const url=document.querySelector('#lan-url').value; notify('Conectando con Proyecta…'); const result=await mutate('download_mobile_songbook',{url}); if (result) { tab='library'; render(); notify(`${result.summary.imported} canciones descargadas; ${result.summary.skipped} ya estaban en tu cancionero.`); } },
};
function moveSong(delta) { const setlist=library.setlists.find(item=>item.id===reader.setlistId); const index=setlist?.entries.findIndex(entry=>entry.id===reader.entryId); const entry=setlist?.entries[index+delta]; if (entry) { reader={id:entry.songId,semitones:entry.semitones,setlistId:setlist.id,entryId:entry.id}; window.scrollTo(0,0); render(); } }
document.addEventListener('click', async event => {
  const target=event.target.closest('button'); if (!target || target.disabled || busy) return;
  try {
    if (target.dataset.action && actions[target.dataset.action]) { target.disabled=true; try { await actions[target.dataset.action](); } finally { target.disabled=false; } }
    else if (target.dataset.tab) { reader=null; tab=target.dataset.tab; render(); }
    else if (target.dataset.song) openSong(target.dataset.song);
    else if (target.dataset.setlist) setlistEditor(library.setlists.find(item=>item.id===target.dataset.setlist));
    else if (target.dataset.move !== undefined) { captureSetlist(); const index=Number(target.dataset.move); const other=index+Number(target.dataset.delta); [editingSetlist.entries[index],editingSetlist.entries[other]]=[editingSetlist.entries[other],editingSetlist.entries[index]]; drawSetlistEditor(); }
    else if (target.dataset.remove !== undefined) { captureSetlist(); editingSetlist.entries.splice(Number(target.dataset.remove),1); drawSetlistEditor(); }
    else if (target.dataset.readEntry) { captureSetlist(); if (!editingSetlist.name.trim()) { document.querySelector('#form-error').textContent='Escribe un nombre antes de abrir el repertorio.'; return; } const entry=editingSetlist.entries.find(item=>item.id===target.dataset.readEntry); if (await mutate('save_mobile_setlist',{setlist:editingSetlist})) { closeDialog(); openSong(entry.songId,{setlistId:editingSetlist.id,entryId:entry.id,semitones:entry.semitones}); } }
  } catch(error) { notify(String(error)); }
});
document.addEventListener('input',event=>{ if(event.target.id==='search') { query=event.target.value; document.querySelector('#song-list').innerHTML=songList(); } });
document.addEventListener('change',event=>{ if(event.target.id==='add-to-set' && event.target.value) { captureSetlist(); editingSetlist.entries.push({id:crypto.randomUUID(),songId:event.target.value,semitones:0}); drawSetlistEditor(); } });
document.addEventListener('submit',async event=>{
  const formId = event.target.getAttribute('id');
  if (!['song-form','setlist-form'].includes(formId)) return;
  event.preventDefault(); if(busy) return;
  const submit=event.target.querySelector('[type=submit]'); submit.disabled=true;
  try {
    let result;
    if(formId==='song-form') { const data=Object.fromEntries(new FormData(event.target)); data.id=data.id||null; data.bpm=data.bpm ? Number(data.bpm) : null; result=await mutate('save_mobile_song',{draft:data}); }
    else { captureSetlist(); result=await mutate('save_mobile_setlist',{setlist:editingSetlist}); }
    if(result) { closeDialog(); render(); notify('Guardado en este dispositivo.'); }
  } catch(error) { const alert=event.target.querySelector('#form-error'); if(alert) alert.textContent=String(error); }
  finally { submit.disabled=false; }
});
window.addEventListener('popstate',()=>{ if(modal.open) closeDialog(); reader=null; render(); });
applyTheme();
if (!invoke) root.innerHTML='<main class="startup"><h1>Proyecta Ensayo</h1><p>Abre la aplicación Android para acceder a tu cancionero local.</p></main>';
else invoke('get_mobile_library').then(data=>{library=data;render();}).catch(error=>{root.innerHTML=`<main class="startup"><h1>No se pudo abrir el cancionero</h1><p>${esc(String(error))}</p><p>Cierra y vuelve a abrir la aplicación. Conserva sus datos para poder recuperarlos.</p></main>`;});
