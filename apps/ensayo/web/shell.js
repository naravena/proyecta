import { state } from './state.js';
import { esc } from './format.js';
import { icon } from './components.js';

export const destinations = [
  { id: 'library', icon: 'music', label: 'Canciones' },
  { id: 'setlists', icon: 'list', label: 'Repertorios' },
  { id: 'live', icon: 'remote', label: 'Control' },
  { id: 'viewer', icon: 'viewer', label: 'Visor' },
  { id: 'connect', icon: 'link', label: 'Conectar' },
];

export function shell(content, { reading = false } = {}) {
  if (state.qrScanning) {
    return `<div class="qr-scanner-hud" role="dialog" aria-label="Escáner QR de Proyecta">
      <header class="qr-hud-topbar">
        <button type="button" class="icon-button qr-hud-cancel" data-action="cancel-qr" aria-label="Cancelar escáner">${icon('back')}</button>
        <span class="topbar-title">Escanea el QR de Proyecta</span>
      </header>
      <div class="qr-hud-center">
        <div class="qr-reticle" aria-hidden="true"></div>
        <p class="qr-hud-hint">Apunta al código QR de Control o Escenario en Proyecta Windows</p>
      </div>
      <div class="qr-hud-actions">
        <button type="button" class="button" data-action="cancel-qr">Cancelar</button>
      </div>
    </div>`;
  }
  if (state.tab === 'viewer' && state.viewer?.clean && state.lanSession?.connected) {
    return `<div class="shell shell-clean"><main id="content" tabindex="-1">${content}</main></div>`;
  }
  const setlist = reading ? state.library.setlists.find(item => item.id === state.reader?.setlistId) : null;
  const themeIcon = state.dark ? 'sun' : 'moon';
  const themeButton = `<button type="button" class="icon-button" data-action="theme" aria-label="${state.dark ? 'Activar tema claro' : 'Activar tema oscuro'}">${icon(themeIcon)}</button>`;
  const topbar = reading
    ? `<header class="topbar topbar-reading">
        <button type="button" class="icon-button" data-action="back" aria-label="Volver">${icon('back')}</button>
        <span class="topbar-title">${esc(setlist?.name || 'Lector')}</span>
        <div class="topbar-actions">
          <button type="button" class="icon-button" data-action="edit-song" aria-label="Editar canción">${icon('edit')}</button>
          ${themeButton}
        </div>
      </header>`
    : `<header class="topbar"><span class="brand">Proyecta Ensayo</span><div class="topbar-actions">${themeButton}</div></header>`;

  return `<div class="shell ${reading ? 'shell-reading' : ''}">
    ${topbar}
    <div class="shell-scroll" id="shell-scroll">
      <div class="pull-indicator" id="pull-indicator" aria-hidden="true"><span class="m3-spinner"></span></div>
      <main id="content" tabindex="-1">${content}</main>
    </div>
    <nav class="bottom-nav" aria-label="Principal">${destinations.map(item => {
      const active = state.tab === item.id;
      return `<button type="button" data-tab="${item.id}" ${active ? 'aria-current="page"' : ''}>${icon(item.icon, { filled: active })}<span>${item.label}</span></button>`;
    }).join('')}</nav>
  </div>`;
}
