import { esc } from './format.js';

// Offline Material Symbols Rounded 24dp geometry (CSP-safe, zero textContent leakage).
const glyphs = {
  qr: { stroke: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM19 19h2v2h-2z' },
  remote: { stroke: 'M3 3h18v14H3zM8 21h8v-2H8z' },
  viewer: { stroke: 'M3 3h18v14H3zM8 21h8v-2H8z' },
  reset: { stroke: 'M17.65 6.35A7.96 7.96 0 0 0 12 4a8 8 0 1 0 7.75 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35Z', filled: true },
  more: { stroke: 'M12 7a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm0 6.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm0 6.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z', filled: true },
  up: { stroke: 'M12 4.5 6.5 10l1.4 1.4 3.1-3.1V17h2V8.3l3.1 3.1L17.5 10 12 4.5ZM5 19v-2h14v2H5Z', filled: true },
  down: { stroke: 'M12 16.5 6.5 11l1.4-1.4 3.1 3.1V4h2v8.7l3.1-3.1L17.5 11 12 16.5ZM5 20v-2h14v2H5Z', filled: true },
  trash: { stroke: 'M7 21c-.55 0-1.02-.2-1.41-.59A1.93 1.93 0 0 1 5 19V6H4V4h5V3h6v1h5v2h-1v13c0 .55-.2 1.02-.59 1.41-.39.39-.86.59-1.41.59H7ZM17 6H7v13h10V6ZM9 17h2V8H9v9Zm4 0h2V8h-2v9Z', filled: true },
  music: {
    stroke: 'M10 21c-1.1 0-2.04-.39-2.83-1.17A3.85 3.85 0 0 1 6 17c0-1.1.39-2.04 1.17-2.83A3.85 3.85 0 0 1 10 13c.38 0 .74.05 1.08.15.33.1.64.24.92.42V3h6v4h-4v10c0 1.1-.39 2.04-1.17 2.83A3.85 3.85 0 0 1 10 21Zm0-2c.55 0 1.02-.2 1.41-.59.39-.39.59-.86.59-1.41s-.2-1.02-.59-1.41A1.93 1.93 0 0 0 10 15c-.55 0-1.02.2-1.41.59-.39.39-.59.86-.59 1.41s.2 1.02.59 1.41c.39.39.86.59 1.41.59Z',
    fill: 'M10 21c-1.1 0-2.04-.39-2.83-1.17A3.85 3.85 0 0 1 6 17c0-1.1.39-2.04 1.17-2.83A3.85 3.85 0 0 1 10 13c.38 0 .74.05 1.08.15.33.1.64.24.92.42V3h6v4h-4v10c0 1.1-.39 2.04-1.17 2.83A3.85 3.85 0 0 1 10 21Z',
  },
  list: {
    stroke: 'M4 17a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm0-4a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm0-4a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm4 8v-2h12v2H8Zm0-4v-2h12v2H8Zm0-4V7h12v2H8Z',
    fill: 'M4 17.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm0-4.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm0-4.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm4.5 8.5v-2.5H20V17H8.5Zm0-4.25v-2.5H20v2.5H8.5Zm0-4.25V6H20v2.5H8.5Z',
  },
  link: {
    stroke: 'M11 17H7a5 5 0 0 1 0-10h4v2H7a3 3 0 1 0 0 6h4v2Zm-3-4v-2h8v2H8Zm5 4v-2h4a3 3 0 1 0 0-6h-4V7h4a5 5 0 0 1 0 10h-4Z',
    fill: 'M11 17.5H7A5.5 5.5 0 0 1 7 6.5h4v2.4H7a3.1 3.1 0 1 0 0 6.2h4v2.4Zm-3-4.3v-2.4h8v2.4H8Zm5 4.3v-2.4h4a3.1 3.1 0 1 0 0-6.2h-4V6.5h4a5.5 5.5 0 0 1 0 11h-4Z',
  },
  plus: { stroke: 'M11 13H5v-2h6V5h2v6h6v2h-6v6h-2v-6Z', filled: true },
  search: { stroke: 'm19.6 21-6.3-6.3c-.5.4-1.08.72-1.73.95A6.2 6.2 0 0 1 9.5 16c-1.82 0-3.35-.63-4.61-1.89A6.27 6.27 0 0 1 3 9.5c0-1.82.63-3.35 1.89-4.61A6.27 6.27 0 0 1 9.5 3c1.82 0 3.35.63 4.61 1.89A6.27 6.27 0 0 1 16 9.5c0 .73-.12 1.42-.35 2.08-.23.65-.55 1.23-.95 1.72l6.3 6.3-1.4 1.4ZM9.5 14c1.25 0 2.31-.44 3.19-1.31.87-.88 1.31-1.94 1.31-3.19s-.44-2.31-1.31-3.19A4.34 4.34 0 0 0 9.5 5c-1.25 0-2.31.44-3.19 1.31A4.34 4.34 0 0 0 5 9.5c0 1.25.44 2.31 1.31 3.19.88.87 1.94 1.31 3.19 1.31Z', filled: true },
  back: { stroke: 'm10.8 12 5.3-5.3a.98.98 0 0 0 0-1.4.98.98 0 0 0-1.4 0l-6 6a.98.98 0 0 0 0 1.4l6 6a.98.98 0 0 0 1.4 0 .98.98 0 0 0 0-1.4L10.8 12Z', filled: true },
  edit: { stroke: 'M5 19h1.4l9.8-9.8-1.4-1.4L5 17.6V19Zm-2 2v-4.25L16.2 3.58c.2-.18.42-.32.66-.42.25-.1.5-.16.77-.16s.52.05.76.15c.25.1.47.25.67.45l1.37 1.37c.2.2.35.42.44.67.1.24.15.49.15.74 0 .26-.05.51-.14.76-.1.25-.24.47-.45.67L7.25 21H3Zm14.5-11.9-1.4-1.4 1.4 1.4Z', filled: true },
  sun: { stroke: 'M12 17a5 5 0 1 1 0-10 5 5 0 0 1 0 10Zm0-2a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-8-2H1v-2h3v2Zm19 0h-3v-2h3v2ZM11 4V1h2v3h-2Zm0 19v-3h2v3h-2ZM6.4 7.8 4.3 5.7 5.7 4.3l2.1 2.1-1.4 1.4Zm11.9 11.9-2.1-2.1 1.4-1.4 2.1 2.1-1.4 1.4Zm-1.9-11.9L15 6.4l2.1-2.1 1.4 1.4-2.1 2.1ZM5.7 19.7l-1.4-1.4 2.1-2.1 1.4 1.4-2.1 2.1Z', filled: true },
  moon: { stroke: 'M12 21a8.8 8.8 0 0 1-6.36-2.64A8.8 8.8 0 0 1 3 12c0-2.13.66-4.01 1.98-5.65A8.8 8.8 0 0 1 10.1 3.2c.28-.06.54.02.77.22.24.2.33.46.28.76A6.8 6.8 0 0 0 13.05 10.95a6.8 6.8 0 0 0 6.77 1.9c.3-.05.55.04.76.28.2.23.27.49.22.77a8.8 8.8 0 0 1-3.15 5.12A8.74 8.74 0 0 1 12 21Zm0-2c1.42 0 2.7-.38 3.85-1.15a6.8 6.8 0 0 0 2.48-2.98 8.9 8.9 0 0 1-6.75-2.55 8.9 8.9 0 0 1-2.55-6.75A6.8 6.8 0 0 0 6.15 8.05 6.7 6.7 0 0 0 5 12c0 1.94.68 3.6 2.05 4.95C8.4 18.32 10.06 19 12 19Z', fill: 'M12 21a9 9 0 0 1-9-9c0-4.3 3-7.9 7.1-8.8.4-.1.8.3.7.7-.4 1.8.1 3.8 1.6 5.3s3.5 2 5.3 1.6c.4-.1.8.3.7.7A9 9 0 0 1 12 21Z' },
};

export function icon(name, { filled = false } = {}) {
  const glyph = glyphs[name] || glyphs.music;
  const path = filled && glyph.fill ? glyph.fill : glyph.stroke;
  return `<svg class="m3-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" data-filled="${filled ? '1' : '0'}"><path d="${path}"/></svg>`;
}

export function button(action, label, name, extra = '') {
  return `<button type="button" class="button ${extra}" data-action="${esc(action)}">${name ? icon(name) : ''}${esc(label)}</button>`;
}

// action is trusted component markup, never imported song text.
export function empty(title, text, action = '') {
  return `<div class="empty">${icon('music')}<h2>${esc(title)}</h2><p>${esc(text)}</p>${action}</div>`;
}

export function loading(message) {
  return `<main class="startup startup-loading" role="status" aria-busy="true">
    <div class="m3-linear-progress" aria-hidden="true"><span></span></div>
    <div class="startup-status"><span class="m3-spinner" aria-hidden="true"></span><span>${esc(message)}</span></div>
    <div class="skeleton-stack" aria-hidden="true">
      <div class="skeleton-card"></div>
      <div class="skeleton-card"></div>
      <div class="skeleton-card"></div>
    </div>
  </main>`;
}

export function linearProgress(label = '') {
  return `<div class="m3-linear-progress" role="progressbar" aria-label="${esc(label || 'Cargando')}"><span ></span></div>`;
}

export function message(title, text, action = '') {
  return `<main class="startup" role="alert"><h1>${esc(title)}</h1><p>${esc(text)}</p>${action}</main>`;
}

export function field(name, label, value = '', options = {}) {
  const attributes = ['type','placeholder','maxlength','min','max','step','inputmode','rows']
    .filter(key => options[key] !== undefined).map(key => `${key}="${esc(options[key])}"`).join(' ');
  const shared = `id="song-${esc(name)}" name="${esc(name)}" class="field ${options.mono ? 'chart-editor' : ''}" aria-describedby="song-${esc(name)}-error" ${options.required ? 'required' : ''} ${attributes}`;
  return `<div class="form-field"><label for="song-${esc(name)}">${esc(label)}</label>${options.multiline ? `<textarea ${shared}>${esc(value ?? '')}</textarea>` : `<input ${shared} value="${esc(value ?? '')}" />`}<p class="field-error" id="song-${esc(name)}-error" aria-live="polite"></p></div>`;
}
