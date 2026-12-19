import { state } from './state.js';
import { esc, normalized } from './format.js';
import { button, icon, empty, linearProgress } from './components.js';

export function songById(id) { return state.library.songs.find(song => song.id === id); }

export function matchingSongs() {
  const filter = normalized(state.query);
  const included = new Set(state.library.setlists.flatMap(setlist => setlist.entries.map(entry => entry.songId)));
  return state.library.songs.filter(song =>
    (!state.inSetlistsOnly || included.has(song.id)) &&
    normalized([song.title, song.artist, song.author, ...song.slides.map(slide => slide.body)].join(' ')).includes(filter)
  ).sort((a, b) => a.title.localeCompare(b.title, 'es'));
}

function detailPreviewMarkup(songs) {
  if (!state.library.songs.length) return '';
  const selected = (state.previewSongId && songs.find(s => s.id === state.previewSongId)) || songs[0] || null;
  if (!selected) {
    return `<aside class="catalog-detail-pane" aria-label="Vista previa"><div class="detail-empty">${icon('music')}<h2>Sin canción seleccionada</h2><p>Ajusta la búsqueda o los filtros para ver el detalle de una canción aquí.</p></div></aside>`;
  }
  const meta = [selected.artist || selected.author, selected.key ? `Tono ${selected.key}` : '', selected.bpm ? `${selected.bpm} BPM` : '', selected.timeSignature].filter(Boolean);
  return `<aside class="catalog-detail-pane" aria-label="Vista previa de canción">
    <div class="detail-header">
      <div>
        <p class="eyebrow">Vista previa</p>
        <h2>${esc(selected.title)}</h2>
        <p class="helper detail-meta">${esc(meta.join(' · ') || 'Sin metadatos adicionales')}</p>
      </div>
      <div class="detail-actions">
        <button type="button" class="button primary" data-song="${esc(selected.id)}">Abrir lector</button>
        <button type="button" class="button tonal" data-action="edit-preview-song">Editar</button>
        <button type="button" class="button" data-action="add-preview-to-setlist">Al repertorio</button>
      </div>
    </div>
    <div class="detail-slides">
      ${selected.slides.slice(0, 4).map((slide, idx) => `<section class="detail-slide"><h3>${esc(slide.label || `Parte ${idx + 1}`)}</h3><pre>${esc(slide.chordsBody || slide.body)}</pre></section>`).join('')}
      ${selected.slides.length > 4 ? `<p class="helper">+${selected.slides.length - 4} secciones más en el lector.</p>` : ''}
    </div>
  </aside>`;
}

export function songList() {
  const songs = matchingSongs();
  if (!state.library.songs.length) {
    return empty('Tu cancionero, siempre a mano',
      'Crea o importa canciones para ensayar sin Internet.',
      `${button('new-song','Crear canción','plus','primary')}${button('import','Importar cancionero','down')}${button('demo','Probar con una canción de ejemplo')}`);
  }
  if (!songs.length) {
    return empty('Sin coincidencias', 'Prueba con otro título, artista o letra, o limpia los filtros activos.', button('clear-filters', 'Limpiar filtros', 'reset', 'tonal'));
  }
  const activePreviewId = (state.previewSongId && songs.some(s => s.id === state.previewSongId)) ? state.previewSongId : songs[0].id;
  return `<p class="catalog-count" role="status">${songs.length} ${songs.length === 1 ? 'canción' : 'canciones'}</p><div class="song-list">${songs.map(song => `
    <div class="song-row ${song.id === activePreviewId ? 'is-selected' : ''}">
      <button type="button" class="song-card" data-song="${esc(song.id)}">
        <span class="song-icon" aria-hidden="true">${icon('music')}</span>
        <span class="song-info"><strong>${esc(song.title)}</strong><span>${esc(song.artist || song.author || 'Sin artista')}${song.bpm ? ` · ${esc(song.bpm)} BPM` : ''}${song.timeSignature ? ` · ${esc(song.timeSignature)}` : ''}</span></span>
        <span class="key-badge">${esc(song.key || '—')}</span>
      </button>
      <button type="button" class="icon-button song-menu" data-song-menu="${esc(song.id)}" aria-label="Acciones de ${esc(song.title)}">${icon('more')}</button>
    </div>`).join('')}</div>`;
}

export function libraryMarkup(hint) {
  const songs = matchingSongs();
  return `<section class="catalog">
    ${state.syncing ? linearProgress('Sincronizando cancionero') : ''}
    <div class="catalog-layout ${state.library.songs.length ? 'has-items' : ''}">
      <div class="catalog-list-pane">
        <h1>Tus canciones</h1>
        <label class="search">${icon('search')}<input id="search" type="search" value="${esc(state.query)}" placeholder="Buscar título, artista o letra" aria-label="Buscar canciones" autocomplete="off" /></label>
        <div class="catalog-toolbar"><div class="filter-chips" aria-label="Filtrar canciones">
          <button type="button" data-action="all-songs" aria-pressed="${!state.inSetlistsOnly}">Todas</button>
          <button type="button" data-action="setlist-songs" aria-pressed="${state.inSetlistsOnly}">En repertorios</button>
        </div>
        <div class="catalog-actions"><button type="button" class="icon-button" data-action="import" aria-label="Importar">${icon('down')}</button><button type="button" class="icon-button" data-action="export" aria-label="Exportar canciones">${icon('up')}</button></div></div>
        <p class="helper">${esc(hint)}</p>
        <div id="song-list">${songList()}</div>
      </div>
      ${detailPreviewMarkup(songs)}
    </div>
    ${state.library.songs.length ? `<button type="button" class="button primary create-song" data-action="new-song" aria-label="Nueva canción">${icon('plus')}Crear canción</button>` : ''}
  </section>`;
}

export function songActionsMarkup(id) {
  const song = songById(id);
  if (!song) throw new Error('La canción ya no está disponible.');
  return `<div class="dialog-heading"><h2>${esc(song.title)}</h2></div><p class="helper">Gestionar canción</p>
    <div class="sheet-actions">${button('edit-selected-song','Editar canción','edit','text-button sheet-item')}${button('add-selected-to-setlist','Añadir a repertorio','plus','text-button sheet-item')}${button('export-selected-song','Exportar canción','up','text-button sheet-item')}${button('delete-selected-song','Eliminar canción','trash','danger-text sheet-item')}${button('close','Cerrar',null,'text-button')}</div>`;
}
