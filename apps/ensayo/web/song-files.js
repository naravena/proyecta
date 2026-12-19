import { state } from './state.js';
import { invoke, hasTauri } from './commands.js';
import { button } from './components.js';
import { esc } from './format.js';
import { showDialog, closeDialog, notify } from './feedback.js';
import { songById } from './catalog.js';

export function importPanel() {
  showDialog(`<div class="dialog-heading"><h2>Importar canciones</h2></div>
    <p>Selecciona un archivo ChordPro (.cho, .pro, .chordpro) o un cancionero JSON.</p>
    <p class="helper">Funciona sin Internet. Se añaden canciones nuevas; los duplicados se omiten, sin sobrescribir tus canciones. Máximo 16 MB.</p>
    <input id="import-file" type="file" accept=".json,.cho,.pro,.chordpro,.chord,.crd,text/plain,application/json,application/octet-stream" hidden />
    <p id="file-status" role="status"></p><p id="form-error" role="alert" tabindex="-1"></p>
    <div class="dialog-actions">${button('close','Cancelar',null,'text-button')}${button('choose-import','Elegir archivo','down','primary')}</div>`, 'import');
}

export function exportPanel(id = null) {
  state.exportSongId = id;
  const song = id ? songById(id) : null;
  if (id && !song) throw new Error('La canción ya no está disponible.');
  showDialog(`<div class="dialog-heading"><h2>${song ? 'Exportar canción' : 'Exportar biblioteca'}</h2></div>
    <p>${song ? esc(song.title) : `${state.library.songs.length} canciones`} con metadatos, acordes y notas. <strong>No incluye repertorios.</strong></p>
    <p class="helper">Las canciones originales se conservan. Formato disponible: JSON de Proyecta.</p>
    <p id="file-status" role="status"></p><p id="form-error" role="alert" tabindex="-1"></p>
    <div class="dialog-actions">${button('close','Cancelar',null,'text-button')}${button('save-export','Guardar JSON','up','primary')}</div>`, 'export');
}

function fileError(error) {
  const alert = document.querySelector('#modal #form-error');
  if (alert) { alert.textContent = String(error); alert.focus(); }
}

export async function importSelectedFile(file, { mutate, render, savedMessage }) {
  if (!file || state.filePending || state.busy) return;
  state.filePending = true;
  const status = document.querySelector('#file-status');
  status.textContent = `Importando ${file.name}…`;
  document.querySelector('#modal #form-error').textContent = '';
  try {
    if (file.size > 16 * 1024 * 1024) throw new Error('El archivo supera el límite de 16 MB.');
    const result = await mutate('import_mobile_songs', { content: await file.text(), filename: file.name });
    if (!result) return;
    state.filePending = false;
    closeDialog();
    render();
    notify(`${result.summary.imported} canciones añadidas; ${result.summary.skipped} duplicadas conservadas. ${savedMessage()}`);
  } catch (error) { status.textContent = file.name; fileError(error); }
  finally { state.filePending = false; }
}

export async function saveExport() {
  if (state.filePending || state.busy) return;
  state.filePending = true;
  const status = document.querySelector('#file-status');
  status.textContent = 'Preparando exportación…';
  document.querySelector('#modal #form-error').textContent = '';
  try {
    // Rust supplies the current export, not a stale copy of the UI library.
    let content = await invoke('export_mobile_library');
    if (state.exportSongId) {
      const document = JSON.parse(content);
      document.songs = document.songs.filter(song => song.id === state.exportSongId);
      if (!document.songs.length) throw new Error('La canción ya no está disponible.');
      content = JSON.stringify(document, null, 2);
    }
    if (!hasTauri) {
      const url = URL.createObjectURL(new Blob([content],{type:'application/json'}));
      const link = document.createElement('a');link.href=url;link.download='cancionero-proyecta.json';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
      status.textContent='Exportación preparada. Comprueba el archivo descargado; no incluye repertorios.';
      return;
    }
    const path = await invoke('plugin:dialog|save', { options: {
      defaultPath: state.exportSongId ? 'cancion-proyecta.json' : 'cancionero-proyecta.json',
      filters: [{ name: 'Cancionero JSON', extensions: ['json'] }],
    } });
    if (!path) { status.textContent = 'Exportación cancelada. No se ha escrito ningún archivo.'; return; }
    await invoke('plugin:fs|write_text_file', new TextEncoder().encode(content), {
      headers: { path: encodeURIComponent(path), options: '{}' },
    });
    status.textContent = 'Canciones exportadas con sus notas. No incluye repertorios.';
  } catch (error) { status.textContent = ''; fileError(error); }
  finally { state.filePending = false; }
}
