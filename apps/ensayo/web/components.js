import { esc } from './format.js';
const paths = {
  reset:'M3 10a9 9 0 1 1 2 9M3 4v6h6',
  more:'M12 5h.01M12 12h.01M12 19h.01',
  up:'M12 21V9m-5 5 5-5 5 5M4 8V3h16v5',
  trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  music:'M9 18V5l12-2v13M9 8l12-2M6 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm12-2a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  list:'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  plus:'M12 5v14M5 12h14', search:'m21 21-4.3-4.3M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  back:'m15 18-6-6 6-6', edit:'m16 3 5 5M4 20l5-1L21 7a2.1 2.1 0 0 0-4-4L4 16l-1 5Z',
  down:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5', sun:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
};

export function icon(name) { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(paths[name] || paths.music).split(/(?=M)/).filter(Boolean).map(d => `<path d="${d}"/>`).join('')}</svg>`; }
export function button(action, label, name, extra = '') { return `<button type="button" class="button ${extra}" data-action="${esc(action)}">${name ? icon(name) : ''}${esc(label)}</button>`; }
// action is trusted component markup, never imported song text.
export function empty(title, text, action = '') { return `<div class="empty">${icon('music')}<h2>${esc(title)}</h2><p>${esc(text)}</p>${action}</div>`; }
export function loading(message) { return `<main class="startup" role="status" aria-busy="true">${esc(message)}</main>`; }
export function message(title, text) { return `<main class="startup" role="alert"><h1>${esc(title)}</h1><p>${esc(text)}</p></main>`; }

export function field(name, label, value = '', options = {}) {
  const attributes = ['type','placeholder','maxlength','min','max','step','inputmode','rows']
    .filter(key => options[key] !== undefined).map(key => `${key}="${esc(options[key])}"`).join(' ');
  const shared = `id="song-${esc(name)}" name="${esc(name)}" class="field ${options.mono ? 'chart-editor' : ''}" aria-describedby="song-${esc(name)}-error" ${options.required ? 'required' : ''} ${attributes}`;
  return `<div class="form-field"><label for="song-${esc(name)}">${esc(label)}</label>${options.multiline ? `<textarea ${shared}>${esc(value ?? '')}</textarea>` : `<input ${shared} value="${esc(value ?? '')}" />`}<p class="field-error" id="song-${esc(name)}-error" aria-live="polite"></p></div>`;
}
