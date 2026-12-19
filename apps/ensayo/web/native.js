// Native-feeling Android WebView integrations (safe fallbacks when plugins are absent).
let wakeLock = null;
let wakeWanted = false;

async function acquireWakeLock() {
  if (!wakeWanted || document.hidden || wakeLock) return;
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch { /* Ignore unsupported or denied wake lock outside active gesture. */ }
}

export async function setKeepScreenOn(enabled) {
  wakeWanted = Boolean(enabled);
  if (wakeWanted) {
    await acquireWakeLock();
    return;
  }
  const current = wakeLock;
  wakeLock = null;
  if (current) {
    try { await current.release(); } catch { /* Already released. */ }
  }
}

// Only changes the local Android window; it never sends a projection command.
export function setViewerFullscreen(enabled) {
  try { window.ProyectaAndroidBridge?.setViewerFullscreen?.(Boolean(enabled)); }
  catch { /* The regular clean view remains usable without the Android bridge. */ }
}

export function haptic(kind = 'selection') {
  if (typeof navigator?.vibrate !== 'function') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const pattern = kind === 'confirm' ? [12, 24, 12] : kind === 'error' ? [18, 28, 18] : 8;
  try { navigator.vibrate(pattern); } catch { /* Ignore blocked vibration without gesture. */ }
}

export async function scanQrCode() {
  const core = window.__TAURI__?.core;
  const scanner = window.__TAURI__?.barcodeScanner;
  if (!core?.invoke) throw new Error('El escáner QR requiere la aplicación Android.');

  if (typeof core.checkPermissions === 'function' && typeof core.requestPermissions === 'function') {
    let status = await core.checkPermissions('barcode-scanner').catch(() => null);
    let cameraState = status?.camera;
    if (cameraState && cameraState !== 'granted') {
      status = await core.requestPermissions('barcode-scanner').catch(() => null);
      cameraState = status?.camera;
    }
    if (cameraState && cameraState !== 'granted') {
      throw new Error('Permiso de cámara denegado. Actívalo en ajustes o pega el enlace manualmente.');
    }
  } else if (typeof scanner?.checkPermissions === 'function' && typeof scanner?.requestPermissions === 'function') {
    let perm = await scanner.checkPermissions().catch(() => null);
    if (perm && perm !== 'granted') perm = await scanner.requestPermissions().catch(() => null);
    if (perm && perm !== 'granted') {
      throw new Error('Permiso de cámara denegado. Actívalo en ajustes o pega el enlace manualmente.');
    }
  }

  const result = await core.invoke('plugin:barcode-scanner|scan', {
    windowed: true,
    formats: ['QR_CODE'],
  });
  return String(result?.content || '').trim();
}

export async function cancelQrScan() {
  try {
    await window.__TAURI__?.core?.invoke?.('plugin:barcode-scanner|cancel');
  } catch { /* Ignore when scanner is already closed or unavailable. */ }
}

export function installIncomingLanLink(onUrl) {
  window.__PROYECTA_RECEIVE_LAN_URL__ = url => {
    if (typeof url === 'string' && url.trim()) onUrl(url.trim());
  };
  const pending = window.ProyectaAndroidBridge?.consumePendingLanUrl?.() || window.__PROYECTA_PENDING_LAN_URL__;
  if (window.__PROYECTA_PENDING_LAN_URL__) delete window.__PROYECTA_PENDING_LAN_URL__;
  if (typeof pending === 'string' && pending.trim()) {
    queueMicrotask(() => onUrl(pending.trim()));
  }
}

export function installNativeBehavior() {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && wakeWanted) acquireWakeLock();
  });

  // Prevent browser long-press context menu on non-editable UI controls.
  document.addEventListener('contextmenu', event => {
    if (event.target.closest('input, textarea, .lyrics, .chart, .song-notes')) return;
    event.preventDefault();
  });
}
