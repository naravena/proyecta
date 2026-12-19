import { state } from './state.js';
import { destinations } from './shell.js';
import { closeDialog } from './feedback.js';
import { cancelQrScan } from './native.js';

const HOME_TAB = 'library';
let ignorePopstate = 0;

export function snapshot() {
  return {
    tab: state.tab,
    reader: state.reader && { ...state.reader },
    drawer: state.drawer || null,
  };
}

export function scrollContainer() {
  return document.querySelector('#shell-scroll');
}

export function resetScroll() {
  const scroller = scrollContainer();
  if (scroller) scroller.scrollTop = 0;
  window.scrollTo(0, 0);
}

function focusPage() {
  document.querySelector('#content')?.focus({ preventScroll: true });
}

export function notePopstateSkip() {
  ignorePopstate++;
}

export function navigate(tab, render) {
  if (!destinations.some(item => item.id === tab)) return;
  state.navigationEpoch++;
  const leavingReader = Boolean(state.reader);
  const changingTab = state.tab !== tab;
  state.reader = null;
  state.drawer = null;
  state.readerRequest++;
  state.tab = tab;
  if (leavingReader || (changingTab && tab !== HOME_TAB && history.state?.tab === HOME_TAB)) {
    history.pushState(snapshot(), '');
  } else {
    history.replaceState(snapshot(), '');
  }
  render();
  resetScroll();
  focusPage();
}

export function openReader(id, context, render) {
  state.navigationEpoch++;
  history.replaceState(snapshot(), '');
  state.reader = { id, semitones: 0, ...context };
  history.pushState(snapshot(), '');
  render();
  resetScroll();
}

// Strict Android back hierarchy:
// Context menu -> Dialog -> ModalBottomSheet -> Drawer/Panel -> Detail (Reader) -> Initial tab -> Exit.
export function goBack(render) {
  if (state.qrScanning) {
    state.qrScanning = false;
    document.documentElement.classList.remove('qr-scanning');
    cancelQrScan();
    render();
    return true;
  }
  if (state.tab === 'viewer' && state.viewer?.clean) {
    state.viewer.clean = false;
    render();
    return true;
  }
  if (state.dialog) {
    closeDialog();
    return true;
  }
  if (state.drawer) {
    state.drawer = null;
    render();
    return true;
  }
  if (history.state?.reader || state.reader) {
    if (history.state?.reader) history.back();
    else { state.reader = null; render(); focusPage(); }
    return true;
  }
  if (state.tab !== HOME_TAB) {
    if (history.state?.tab && history.state.tab !== HOME_TAB && history.length > 1) {
      history.back();
    } else {
      navigate(HOME_TAB, render);
    }
    return true;
  }
  return false;
}

export function installNavigation(render) {
  history.replaceState(snapshot(), '');
  window.__PROYECTA_BACK__ = () => goBack(render);

  window.addEventListener('popstate', event => {
    state.navigationEpoch++;
    if (ignorePopstate > 0) {
      ignorePopstate--;
      return;
    }
    if (state.qrScanning || (state.tab === 'viewer' && state.viewer?.clean)) {
      history.pushState(snapshot(), '');
      goBack(render);
      return;
    }
    const modal = document.querySelector('#modal');
    if (modal?.open || state.dialog) {
      const closed = closeDialog({ fromPopstate: true });
      if (!closed) {
        // Guarded dialog (busy/submitting): keep stack aligned until action completes.
        history.pushState({ ...snapshot(), uiLayer: state.dialog }, '');
      }
      return;
    }
    if (state.drawer) {
      state.drawer = null;
      render();
      return;
    }
    state.readerRequest++;
    state.tab = destinations.some(item => item.id === event.state?.tab) ? event.state.tab : HOME_TAB;
    state.reader = event.state?.reader ? { ...event.state.reader } : null;
    render();
    focusPage();
  });
}
