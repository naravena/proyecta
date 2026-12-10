import { state } from './state.js';
import { button } from './components.js';
import { esc } from './format.js';

const modal = document.querySelector('#modal');
const toast = document.querySelector('#toast');
let toastTimer;
let returnFocus;

export function showActivity(message = '') {
  document.querySelector('#activity').textContent = message;
  document.querySelector('#app').setAttribute('aria-busy', String(Boolean(message)));
}

export function notify(message) {
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 5000);
}

export function applyTheme() {
  document.documentElement.dataset.theme = state.dark ? 'dark' : 'light';
  document.documentElement.style.setProperty('--reading-size', `${state.fontSize / 16}rem`);
  const color = getComputedStyle(document.documentElement).getPropertyValue('--color-surface').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
}

export function showDialog(html, kind = 'confirm') {
  if (!modal.open) returnFocus = document.activeElement;
  state.dialog = kind;
  modal.dataset.kind = kind;
  modal.innerHTML = html; // Trusted templates; interpolated song text is escaped by views.
  const heading = modal.querySelector('h2');
  if (heading) { heading.id = 'dialog-title'; modal.setAttribute('aria-labelledby', heading.id); }
  if (!modal.open) modal.showModal();
}

export function closeDialog() {
  if (state.busy || state.submitting || state.filePending || (state.syncing && state.dialog === 'conflict-confirm')) return;
  if (!modal.open) return;
  modal.close();
  modal.innerHTML = '';
  state.dialog = null;
  if (returnFocus?.isConnected) returnFocus.focus();
  document.dispatchEvent(new CustomEvent('dialog-closed'));
}

modal.addEventListener('cancel', event => { event.preventDefault(); closeDialog(); });

export function confirmDelete(title, text, action, cancelAction = 'close') {
  showDialog(`<div class="dialog-heading"><h2>${esc(title)}</h2></div><p>${esc(text)}</p><p id="form-error" role="alert" tabindex="-1"></p><div class="dialog-actions">${button(cancelAction,'Cancelar')}${button(action,'Eliminar',null,'danger')}</div>`);
}
