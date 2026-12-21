import { state } from './state.js';
import { button } from './components.js';
import { esc } from './format.js';
import { snapshot, notePopstateSkip } from './navigation.js';
import { haptic } from './native.js';

const modal = document.querySelector('#modal');
const toast = document.querySelector('#toast');
let toastTimer;
let returnFocus;
let pendingHistoryPop = false;

const sheetKinds = new Set(['import', 'export', 'song-actions', 'confirm', 'add-to-setlist', 'conflict', 'conflict-confirm', 'backup']);
const backdropDismissible = new Set(['import', 'export', 'song-actions', 'confirm', 'add-to-setlist', 'conflict', 'conflict-confirm', 'backup']);

export function showActivity(message = '') {
  document.querySelector('#activity').textContent = message;
  document.querySelector('#app').setAttribute('aria-busy', String(Boolean(message)));
}

export function notify(message, { actionLabel = '', onAction = null, duration = 5000 } = {}) {
  toast.innerHTML = '';
  const text = document.createElement('span');
  text.className = 'snackbar-text';
  text.textContent = message;
  toast.appendChild(text);

  if (actionLabel && typeof onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'text-button snackbar-action';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => {
      toast.classList.remove('visible');
      clearTimeout(toastTimer);
      onAction();
    });
    toast.appendChild(btn);
  }

  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), duration);
}

export function applyTheme() {
  document.documentElement.dataset.theme = state.dark ? 'dark' : 'light';
  document.documentElement.style.setProperty('--reading-size', `${state.fontSize / 16}rem`);
  const color = getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-surface').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
}

export function showDialog(html, kind = 'confirm') {
  const wasOpen = modal.open;
  pendingHistoryPop = false;
  if (!wasOpen) returnFocus = document.activeElement;
  state.dialog = kind;
  modal.dataset.kind = kind;
  modal.dataset.sheet = sheetKinds.has(kind) ? 'true' : 'false';
  modal.innerHTML = html; // Trusted templates; interpolated song text is escaped by views.
  const heading = modal.querySelector('h2');
  if (heading) { heading.id = 'dialog-title'; modal.setAttribute('aria-labelledby', heading.id); }
  if (!wasOpen) {
    modal.showModal();
    history.pushState({ ...snapshot(), uiLayer: kind }, '');
  } else {
    history.replaceState({ ...snapshot(), uiLayer: kind }, '');
  }
  haptic('selection');
}

export function closeDialog({ fromPopstate = false } = {}) {
  if (state.busy || state.submitting || state.filePending || (state.syncing && state.dialog === 'conflict-confirm')) return false;
  if (!modal.open) return false;
  modal.close();
  modal.innerHTML = '';
  delete modal.dataset.sheet;
  state.dialog = null;
  if (returnFocus?.isConnected) returnFocus.focus();
  if (!fromPopstate && history.state?.uiLayer) {
    pendingHistoryPop = true;
    queueMicrotask(() => {
      if (pendingHistoryPop && !modal.open && history.state?.uiLayer) {
        pendingHistoryPop = false;
        notePopstateSkip();
        history.back();
      }
    });
  }
  document.dispatchEvent(new CustomEvent('dialog-closed'));
  return true;
}

modal.addEventListener('cancel', event => { event.preventDefault(); closeDialog(); });
modal.addEventListener('click', event => {
  if (event.target === modal && backdropDismissible.has(state.dialog)) closeDialog();
});

export function confirmDelete(title, text, action, cancelAction = 'close') {
  showDialog(`<div class="dialog-heading"><h2>${esc(title)}</h2></div><p>${esc(text)}</p><p id="form-error" role="alert" tabindex="-1"></p><div class="dialog-actions">${button(cancelAction,'Cancelar')}${button(action,'Eliminar',null,'danger')}</div>`);
}
