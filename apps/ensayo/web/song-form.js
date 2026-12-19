import { esc } from './format.js';
import { button, field } from './components.js';

export function songEditorMarkup(song = null) {
  const chart = song?.slides.map(slide => `${slide.label ? `{start_of_verse: ${slide.label}}\n` : ''}${slide.chordsBody || slide.body}${slide.label ? '\n{end_of_verse}' : ''}`).join('\n\n') || '';
  return `<form id="song-form" novalidate>
    <div class="dialog-heading"><h2>${song ? 'Editar canción' : 'Nueva canción'}</h2><button type="button" class="icon-button" data-action="close" aria-label="Cerrar">×</button></div>
    <p class="editor-mode">${song ? 'Editar existente' : 'Nueva canción'} · Datos de la canción</p>
    ${field('title','Título',song?.title,{required:true,maxlength:300})}
    <div class="form-grid">${field('artist','Artista',song?.artist)}${field('author','Autor',song?.author)}</div>
    <div class="form-grid thirds">${field('key','Tono',song?.key,{placeholder:'C / Do'})}${field('bpm','BPM',song?.bpm,{type:'number',min:1,max:1000,step:'0.1',inputmode:'decimal'})}${field('timeSignature','Compás',song?.timeSignature,{placeholder:'4/4'})}</div>
    ${field('chart','Letra con acordes',chart,{multiline:true,rows:9,required:true,mono:true})}
    <p class="helper">Escribe acordes entre corchetes antes de su sílaba. Una línea en blanco separa las partes. Se admiten directivas ChordPro.</p>
    ${field('chords','Acordes generales (opcional)',song?.chords,{multiline:true,rows:2,mono:true})}
    ${field('notes','Notas para ensayar',song?.notes,{multiline:true,rows:3})}
    <p id="form-error" role="alert" tabindex="-1"></p>
    <div class="dialog-actions editor-actions">${button('close','Cancelar',null,'text-button')}<button class="button primary" type="submit">Guardar canción</button></div>
    <p class="helper">Se guarda en este dispositivo, también sin Internet. Editar el tono aquí cambia la tonalidad original.</p>
  </form>`;
}

// Explicit request: DOM inputs cannot add unexpected fields or change the edit ID.
export function songDraft(form, id) {
  const value = name => form.elements.namedItem(name).value;
  return {
    id, title: value('title'), artist: value('artist'), author: value('author'),
    key: value('key'), bpm: value('bpm') ? Number(value('bpm')) : null,
    timeSignature: value('timeSignature'), chart: value('chart'),
    chords: value('chords'), notes: value('notes'),
  };
}

export function validateSongForm(form) {
  let first;
  for (const input of form.querySelectorAll('input,textarea')) {
    const empty = input.required && !input.value.trim();
    const error = empty ? 'Completa este campo.' : !input.validity.valid ? 'Revisa el valor y sus límites.' : '';
    form.querySelector(`#${input.id}-error`).textContent = error;
    input.setAttribute('aria-invalid', String(Boolean(error)));
    if (error && !first) first = input;
  }
  first?.focus();
  return !first;
}
