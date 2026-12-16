import { state } from './state.js';
import { esc } from './format.js';
import { button, icon } from './components.js';
import { chartMarkup } from './charts.js';
import { songById } from './catalog.js';

const offset = value => `${value > 0 ? '+' : ''}${value} st`;

function readerControls(song, original, context, entry) {
  return `<div class="reading-tools">
    <p class="reader-original">Original: <strong>${esc(original.key?.trim() || 'Sin tonalidad indicada')}</strong>. ${original.key?.trim() ? 'Transportar solo cambia esta lectura.' : 'No se deduce del primer acorde; puedes transportar los acordes sin asignar una tonalidad.'}</p>
    ${entry ? `<p class="reader-saved">Guardado en esta aparición: ${offset(entry.semitones)} desde el original${entry.semitones !== context.semitones ? ' · La lectura actual no está guardada' : ''}.</p>${button('save-key','Guardar tono en este repertorio',null,'subtle')}` : ''}
    <div class="view-options"><button type="button" role="switch" data-action="chords" aria-checked="${state.showChords}">Mostrar acordes <span aria-hidden="true">${state.showChords ? '●' : '○'}</span></button><button type="button" data-action="font-down" aria-label="Reducir letra" ${state.fontSize <= 16 ? 'disabled' : ''}>A−</button><button type="button" data-action="font-up" aria-label="Ampliar letra" ${state.fontSize >= 34 ? 'disabled' : ''}>A+</button></div>
  </div>`;
}

function setlistPanel(setlist, context) {
  return `<aside class="reader-setlist" aria-label="Repertorio actual"><h2>${esc(setlist.name)}</h2><p class="helper">${esc(setlist.date || 'Sin fecha')} · Solo en este dispositivo</p>
    <ol>${setlist.entries.map((entry, index) => `<li><button type="button" data-reader-entry="${esc(entry.id)}" ${context.entryId === entry.id ? 'aria-current="true"' : ''}><small>${index + 1}</small><strong>${esc(songById(entry.songId)?.title || 'Canción no disponible')}</strong><span>Original: ${esc(songById(entry.songId)?.key?.trim() || 'sin tonalidad')} · ${offset(entry.semitones)}</span></button></li>`).join('')}</ol>
    <p class="helper">Cada aparición conserva su propio ajuste. Las canciones originales no cambian.</p></aside>`;
}

export function readerMarkup(song, context) {
  const original = songById(context.id);
  const setlist = state.library.setlists.find(item => item.id === context.setlistId);
  const index = setlist?.entries.findIndex(entry => entry.id === context.entryId) ?? -1;
  const entry = setlist?.entries[index];
  return `<div class="reader ${setlist ? 'reader-with-setlist' : ''}">${setlist ? setlistPanel(setlist, context) : ''}<div class="reader-page">
    <header class="reader-header"><button type="button" class="icon-button" data-action="back" aria-label="Volver">${icon('back')}</button><span>${esc(setlist?.name || 'Lector')}</span><button type="button" class="icon-button" data-action="edit-song" aria-label="Editar canción">${icon('edit')}</button></header>
    <section class="reader-body"><div class="reader-title"><h1>${esc(song.title)}</h1><p>${esc(song.artist || song.author || 'Sin artista ni autor')}${song.artist && song.author ? ` · Autor: ${esc(song.author)}` : ''}</p><p class="reader-metadata">${[song.bpm ? `${song.bpm} BPM` : '', song.timeSignature].filter(Boolean).map(esc).join(' · ')}</p></div>
    ${readerControls(song, original, context, entry)}
    <article class="song-content" aria-label="Letra y notas">
      ${state.showChords && song.chords ? `<section class="song-section"><h2>Acordes generales</h2><div class="chart" tabindex="0" aria-label="Acordes generales, desplazamiento horizontal">${chartMarkup(song.chords)}</div></section>` : ''}
      ${song.slides.map((slide, i) => `<section class="song-section"><h2>${esc(slide.label || `Parte ${i + 1}`)}</h2>${state.showChords && slide.chordsBody ? `<div class="chart" tabindex="0" aria-label="Letra con acordes, desplazamiento horizontal">${chartMarkup(slide.chordsBody)}</div>` : `<div class="lyrics">${esc(slide.body)}</div>`}</section>`).join('')}
      ${song.notes ? `<aside class="song-notes"><h2>Notas para el ensayo</h2><p>${esc(song.notes)}</p></aside>` : ''}
    </article>
    <div class="page-actions">${button('add-to-setlist','Añadir a repertorio','plus','primary')}${button('delete-song','Eliminar canción',null,'danger-text')}</div></section>
    <div class="reader-thumbbar transpose" aria-label="Transposición">
      <button type="button" data-action="transpose-down" aria-label="Bajar un semitono" ${context.semitones <= -12 ? 'disabled' : ''}>−1</button>
      <div><small>Tono de lectura</small><strong>${esc(song.key?.trim() || 'Sin tonalidad')}</strong><small>${offset(context.semitones)}</small></div>
      <button type="button" data-action="transpose-up" aria-label="Subir un semitono" ${context.semitones >= 12 ? 'disabled' : ''}>+1</button>
      ${button('reset-key','Tono original','reset')}
    </div>
    ${entry ? `<nav class="set-navigation" aria-label="Canciones del repertorio"><button type="button" data-action="previous-song" ${index <= 0 ? 'disabled' : ''}>‹ Anterior</button><span>${index + 1} / ${setlist.entries.length}</span><button type="button" data-action="next-song" ${index >= setlist.entries.length - 1 ? 'disabled' : ''}>Siguiente ›</button></nav>` : ''}
  </div></div>`;
}
