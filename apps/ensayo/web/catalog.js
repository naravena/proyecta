import { state } from './state.js';
import { esc, normalized } from './format.js';
import { button, icon, empty } from './components.js';

export function songById(id) { return state.library.songs.find(song => song.id === id); }

function matchingSongs() {
  const filter = normalized(state.query);
  const included = new Set(state.library.setlists.flatMap(setlist => setlist.entries.map(entry => entry.songId)));
  return state.library.songs.filter(song =>
    (!state.inSetlistsOnly || included.has(song.id)) &&
    normalized([song.title, song.artist, song.author, ...song.slides.map(slide => slide.body)].join(' ')).includes(filter)
  ).sort((a, b) => a.title.localeCompare(b.title, 'es'));
}

export function songList() {
  const songs = matchingSongs();
  if (!state.library.songs.length) return empty('Tu cancionero, siempre a mano',
    'Crea o importa canciones para ensayar sin Internet.',
    `${button('new-song','Crear canción','plus','primary')}${button('import','Importar cancionero','down')}${button('demo','Probar con una canción de ejemplo')}`);
  if (!songs.length) return empty('Sin coincidencias', 'Prueba con otro título, artista o letra, o cambia a Todas.');
  return `<p class="catalog-count" role="status">${songs.length} ${songs.length === 1 ? 'canción' : 'canciones'}</p><div class="song-list">${songs.map(song => `
    <div class="song-row">
      <button type="button" class="song-card" data-song="${esc(song.id)}">
        <span class="song-info"><strong>${esc(song.title)}</strong><span>${esc(song.artist || song.author || 'Sin artista')}${song.bpm ? ` · ${esc(song.bpm)} BPM` : ''}${song.timeSignature ? ` · ${esc(song.timeSignature)}` : ''}</span></span>
        <span class="key-badge">${esc(song.key || '—')}</span>
      </button>
      <button type="button" class="icon-button song-menu" data-song-menu="${esc(song.id)}" aria-label="Acciones de ${esc(song.title)}">${icon('more')}</button>
    </div>`).join('')}</div>`;
}

export function libraryMarkup(hint) {
  return `<section class="catalog"><h1>Tus canciones</h1>
    <label class="search">${icon('search')}<input id="search" type="search" value="${esc(state.query)}" placeholder="Buscar título, artista o letra" aria-label="Buscar canciones" autocomplete="off" /></label>
    <div class="filter-chips" aria-label="Filtrar canciones"><button type="button" data-action="all-songs" aria-pressed="${!state.inSetlistsOnly}">Todas</button><button type="button" data-action="setlist-songs" aria-pressed="${state.inSetlistsOnly}">En repertorios</button></div>
    <div class="page-actions catalog-actions">${button('import','Importar','down','primary')}${button('export','Exportar canciones','up','primary')}</div>
    <p class="helper">${esc(hint)}</p><div id="song-list">${songList()}</div>
    ${state.library.songs.length ? `<button type="button" class="button primary create-song" data-action="new-song" aria-label="Nueva canción">${icon('plus')}Crear canción</button>` : ''}
  </section>`;
}

export function songActionsMarkup(id) {
  const song = songById(id);
  if (!song) throw new Error('La canción ya no está disponible.');
  return `<div class="dialog-heading"><h2>${esc(song.title)}</h2></div><p class="helper">Gestionar canción</p>
    <div class="sheet-actions">${button('edit-selected-song','Editar canción','edit','primary')}${button('add-selected-to-setlist','Añadir a repertorio','plus','primary')}${button('export-selected-song','Exportar canción','up','primary')}${button('delete-selected-song','Eliminar canción','trash','danger-text')}${button('close','Cerrar')}</div>`;
}
