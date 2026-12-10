import { state } from './state.js';
import { destinations } from './shell.js';
import { closeDialog } from './feedback.js';

function snapshot() { return { tab: state.tab, reader: state.reader && { ...state.reader } }; }
function focusPage() { document.querySelector('#content')?.focus({ preventScroll: true }); }

export function navigate(tab, render) {
  if (!destinations.some(item => item.id === tab)) return;
  state.reader = null;
  state.readerRequest++;
  state.tab = tab;
  history.replaceState(snapshot(), '');
  window.scrollTo(0, 0);
  render();
  focusPage();
}

export function openReader(id, context, render) {
  history.replaceState(snapshot(), '');
  state.reader = { id, semitones: 0, ...context };
  history.pushState(snapshot(), '');
  window.scrollTo(0, 0);
  render();
}

export function goBack(render) {
  if (state.dialog) { closeDialog(); return; }
  if (history.state?.reader) history.back();
  else { state.reader = null; render(); focusPage(); }
}

export function installNavigation(render) {
  // Reload opens the library as before; do not revive unsaved editor data.
  history.replaceState(snapshot(), '');
  window.addEventListener('popstate', event => {
    closeDialog();
    state.readerRequest++;
    state.tab = destinations.some(item => item.id === event.state?.tab) ? event.state.tab : 'library';
    state.reader = event.state?.reader ? { ...event.state.reader } : null;
    render();
    focusPage();
  });
}
