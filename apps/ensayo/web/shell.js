import { state } from './state.js';
import { icon } from './components.js';
import { hasTauri } from './commands.js';

export const destinations = [
  { id: 'library', icon: 'music', label: 'Canciones' },
  { id: 'setlists', icon: 'list', label: 'Repertorios' },
  ...(!hasTauri ? [{ id: 'live', icon: 'music', label: 'Control' }, { id: 'viewer', icon: 'music', label: 'Visor' }] : []),
  { id: 'connect', icon: 'link', label: 'Conectar' },
];

export function shell(content, { reading = false } = {}) {
  return `<div class="shell ${reading ? 'shell-reading' : ''}">
    <header class="topbar"><span class="brand">Proyecta Ensayo</span>
      <button class="icon-button" data-action="theme" aria-label="${state.dark ? 'Activar tema claro' : 'Activar tema oscuro'}">${icon('sun')}</button>
    </header>
    <main id="content" tabindex="-1">${content}</main>
    <nav class="bottom-nav" aria-label="Principal">${destinations.map(item => `<button type="button" data-tab="${item.id}" ${state.tab === item.id ? 'aria-current="page"' : ''}>${icon(item.icon)}<span>${item.label}</span></button>`).join('')}</nav>
  </div>`;
}
