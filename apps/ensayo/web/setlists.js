import { state } from './state.js';
import { esc } from './format.js';
import { button, icon, empty } from './components.js';
import { songById } from './catalog.js';

function setlistDetailPane() {
  if (!state.library.setlists.length) return '';
  const selected = (state.previewSetlistId && state.library.setlists.find(s => s.id === state.previewSetlistId)) || state.library.setlists[0];
  return `<aside class="setlists-detail-pane" aria-label="Detalle del repertorio">
    <div class="detail-header">
      <div>
        <p class="eyebrow">Repertorio seleccionado</p>
        <h2>${esc(selected.name)}</h2>
        <p class="helper detail-meta">${esc(selected.date || 'Sin fecha')} · ${selected.entries.length} ${selected.entries.length === 1 ? 'canción' : 'canciones'} · Solo en este dispositivo</p>
      </div>
      <button type="button" class="button tonal" data-setlist="${esc(selected.id)}">Editar repertorio</button>
    </div>
    ${selected.entries.length
      ? `<ol class="setlist-preview-entries">${selected.entries.map((entry, idx) => {
          const song = songById(entry.songId);
          return `<li>
            <button type="button" class="setlist-preview-row" data-open-setlist-id="${esc(selected.id)}" data-open-entry-id="${esc(entry.id)}">
              <span class="entry-index">${idx + 1}</span>
              <span class="song-info"><strong>${esc(song?.title || 'Canción no disponible')}</strong><span>Original: ${esc(song?.key?.trim() || 'sin tonalidad')} · ${entry.semitones ? `${entry.semitones > 0 ? '+' : ''}${entry.semitones} st` : 'Original'}</span></span>
            </button>
          </li>`;
        }).join('')}</ol>`
      : '<p class="helper">Este repertorio aún no tiene canciones. Edítalo para añadir el orden de ensayo.</p>'}
  </aside>`;
}

export function setlistsMarkup() {
  const activeId = (state.previewSetlistId && state.library.setlists.some(s => s.id === state.previewSetlistId)) ? state.previewSetlistId : state.library.setlists[0]?.id;
  return `<section class="setlists">
    <div class="setlists-layout ${state.library.setlists.length ? 'has-items' : ''}">
      <div class="setlists-list-pane">
        <div class="page-heading"><h1>Tus repertorios</h1><button type="button" class="button primary" data-action="new-setlist" aria-label="Nuevo repertorio">${icon('plus')}Crear</button></div>
        <p class="local-notice">Solo en este dispositivo. Los repertorios y sus tonos todavía no se sincronizan.</p>
        ${state.library.setlists.length ? `<div class="setlist-list">${state.library.setlists.map(setlist => `<button type="button" class="set-card ${setlist.id === activeId ? 'is-selected' : ''}" data-setlist="${esc(setlist.id)}"><span class="set-icon" aria-hidden="true">${icon('list')}</span><span class="set-card-body"><strong>${esc(setlist.name)}</strong><span>${esc(setlist.date || 'Sin fecha')} · ${setlist.entries.length} canciones</span></span></button>`).join('')}</div>` : empty('Un ensayo empieza aquí', 'Reúne las canciones, ordénalas y guarda la tonalidad de cada aparición.', button('new-setlist','Crear repertorio','plus','primary'))}
      </div>
      ${setlistDetailPane()}
    </div>
  </section>`;
}

export function setlistEditorMarkup() {
  const setlist = state.editingSetlist;
  return `<form id="setlist-form"><div class="dialog-heading"><h2>Preparar repertorio</h2><button type="button" class="icon-button" data-action="close" aria-label="Cerrar">×</button></div>
    <label>Nombre<input class="field" name="name" required value="${esc(setlist.name)}" placeholder="Ensayo del viernes" /></label>
    <label>Fecha<input class="field" name="date" type="date" value="${esc(setlist.date)}" /></label>
    <p class="local-notice">Solo en este dispositivo. Cada aparición guarda su propio transporte; la canción original no cambia. Todavía no se sincroniza.</p>
    <p>${setlist.entries.length} canciones · Orden de ensayo</p>
    <div class="setlist-entries">${setlist.entries.length ? setlist.entries.map((entry, index) => `<div class="setlist-entry" data-entry-id="${esc(entry.id)}">
      <button type="button" class="setlist-song" data-read-entry="${esc(entry.id)}"><span>${index + 1}.</span><strong>${esc(songById(entry.songId)?.title || 'Canción no disponible')}</strong><small>${entry.semitones ? `${entry.semitones > 0 ? '+' : ''}${entry.semitones} st` : 'Original'}</small></button>
      <div class="entry-actions"><button type="button" data-move="${esc(entry.id)}" data-delta="-1" aria-label="Subir aparición ${index + 1}" ${index === 0 ? 'disabled' : ''}>↑</button><button type="button" data-move="${esc(entry.id)}" data-delta="1" aria-label="Bajar aparición ${index + 1}" ${index === setlist.entries.length - 1 ? 'disabled' : ''}>↓</button><button type="button" data-remove="${esc(entry.id)}" aria-label="Quitar aparición ${index + 1} del repertorio">${icon('trash')}</button></div>
    </div>`).join('') : '<p class="helper">Este repertorio aún no tiene canciones. Añade la primera abajo.</p>'}</div>
    <label for="add-to-set">Añadir canción</label><select class="field" id="add-to-set"><option value="">Selecciona una canción…</option>${[...state.library.songs].sort((a,b)=>a.title.localeCompare(b.title,'es')).map(song => `<option value="${esc(song.id)}">${esc(song.title)}</option>`).join('')}</select>
    <p class="helper">Puedes añadir la misma canción varias veces. Quitar una aparición no elimina la canción del cancionero. Abrir una aparición guarda primero este repertorio.</p>
    ${!state.library.songs.length ? '<p class="helper">Crea o importa canciones en Canciones para poder añadirlas.</p>' : ''}
    <p id="form-error" role="alert" tabindex="-1"></p><div class="dialog-actions">
      ${state.library.setlists.some(item => item.id === setlist.id) ? button('delete-setlist','Eliminar repertorio',null,'danger-text') : ''}
      ${button('close','Cancelar',null,'text-button')}<button class="button primary" type="submit">Guardar repertorio</button></div></form>`;
}

export function addToSetlistMarkup() {
  const context = state.addToSetlist;
  const song = songById(context.songId);
  if (!song) throw new Error('La canción ya no está disponible.');
  const lists = state.library.setlists;
  return `<form id="add-to-setlist-form"><div class="dialog-heading"><h2>Añadir a repertorio</h2></div><p>${esc(song.title)}</p>
    ${lists.length ? `<label for="destination-setlist">Repertorio de destino</label><select id="destination-setlist" class="field" name="setlistId" required>${lists.map(item => `<option value="${esc(item.id)}" ${item.id === context.preferredSetlistId ? 'selected' : ''}>${esc(item.name)}${item.date ? ` · ${esc(item.date)}` : ''}</option>`).join('')}</select>
    <label class="keep-reading-key"><input type="checkbox" name="keepTransport" checked /> Guardar el transporte actual: ${esc(context.readingKey || 'sin tonalidad indicada')} (${context.semitones > 0 ? '+' : ''}${context.semitones} st)</label>
    <p class="helper">Desmarca para usar el tono original: ${esc(song.key?.trim() || 'sin tonalidad indicada')} (0 st). Se añade una nueva aparición, aunque la canción ya esté en el repertorio.</p>
    <p class="local-notice">Solo en este dispositivo. Todavía no se sincroniza. La canción original no cambia.</p>
    <p id="form-error" role="alert" tabindex="-1"></p><div class="dialog-actions">${button('close','Cancelar',null,'text-button')}<button type="submit" class="button primary">Añadir canción al repertorio</button></div>`
    : `<p class="helper">Aún no tienes repertorios. Crea uno, vuelve al lector y elige Añadir a repertorio.</p><div class="dialog-actions">${button('close','Cancelar',null,'text-button')}${button('new-setlist','Crear repertorio','plus','primary')}</div>`}
  </form>`;
}

export function newOccurrence(songId, semitones = 0) {
  return { id: crypto.randomUUID(), songId, semitones };
}

export function moveOccurrence(id, delta) {
  const entries = state.editingSetlist.entries;
  const index = entries.findIndex(entry => entry.id === id);
  const destination = index + delta;
  if (index < 0 || ![-1,1].includes(delta) || destination < 0 || destination >= entries.length) return;
  [entries[index], entries[destination]] = [entries[destination], entries[index]];
}
