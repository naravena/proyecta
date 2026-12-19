import { state } from './state.js';

const REDUCED_MOTION = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const RIPPLE_TARGET = 'button, [role="switch"], .song-card, .set-card, .sheet-item, .bottom-nav button';

function spawnRipple(target, clientX, clientY) {
  if (REDUCED_MOTION() || target.disabled) return;
  const rect = target.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const size = Math.max(rect.width, rect.height) * 2.1;
  const x = clientX ? clientX - rect.left : rect.width / 2;
  const y = clientY ? clientY - rect.top : rect.height / 2;
  const wave = document.createElement('span');
  wave.className = 'm3-ripple';
  wave.setAttribute('aria-hidden', 'true');
  wave.style.width = `${size}px`;
  wave.style.height = `${size}px`;
  wave.style.left = `${x - size / 2}px`;
  wave.style.top = `${y - size / 2}px`;
  target.querySelectorAll('.m3-ripple').forEach((old, i, list) => {
    if (i < list.length - 1) old.remove();
  });
  target.appendChild(wave);
  wave.addEventListener('animationend', () => wave.remove(), { once: true });
  setTimeout(() => wave.remove(), 480);
}

export function installMotion({ modal, onSheetDismiss, onPullRefresh }) {
  // 1. Radial M3 touch ripple from exact touch coordinates (x, y)
  document.addEventListener('pointerdown', event => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const target = event.target.closest(RIPPLE_TARGET);
    if (!target) return;
    spawnRipple(target, event.clientX, event.clientY);
  }, { passive: true });

  // 2. Swipe-to-dismiss on ModalBottomSheet dialogs
  let sheetDrag = null;
  modal.addEventListener('pointerdown', event => {
    if (!modal.open || modal.dataset.sheet !== 'true') return;
    if (modal.scrollTop > 0) return;
    if (event.target.closest('input, textarea, select')) return;
    sheetDrag = {
      id: event.pointerId,
      startY: event.clientY,
      startTime: performance.now(),
      deltaY: 0,
      active: false,
    };
  }, { passive: true });

  modal.addEventListener('pointermove', event => {
    if (!sheetDrag || event.pointerId !== sheetDrag.id) return;
    const dy = event.clientY - sheetDrag.startY;
    if (!sheetDrag.active) {
      if (dy < 8) return;
      if (modal.scrollTop > 0) { sheetDrag = null; return; }
      sheetDrag.active = true;
      modal.classList.add('sheet-dragging');
    }
    sheetDrag.deltaY = Math.max(0, dy);
    modal.style.transform = `translateY(${sheetDrag.deltaY}px)`;
  }, { passive: true });

  const endSheetDrag = event => {
    if (!sheetDrag || event.pointerId !== sheetDrag.id) return;
    const { active, deltaY, startTime } = sheetDrag;
    sheetDrag = null;
    if (!active) return;
    modal.classList.remove('sheet-dragging');
    const elapsed = Math.max(1, performance.now() - startTime);
    const velocity = deltaY / elapsed;
    if (deltaY > 96 || (deltaY > 36 && velocity > 0.45)) {
      modal.style.transform = '';
      onSheetDismiss();
    } else {
      modal.style.transform = '';
    }
  };
  modal.addEventListener('pointerup', endSheetDrag, { passive: true });
  modal.addEventListener('pointercancel', endSheetDrag, { passive: true });

  // 3. Pull-to-refresh on synced tabs (Canciones / Conectar) inside #shell-scroll
  let pull = null;
  document.addEventListener('pointerdown', event => {
    const scroller = event.target.closest('#shell-scroll');
    if (!scroller || scroller.scrollTop > 0 || state.reader || state.dialog) return;
    if (!['library', 'connect'].includes(state.tab)) return;
    if (event.target.closest('input, textarea, select')) return;
    pull = { id: event.pointerId, startY: event.clientY, distance: 0, active: false, scroller };
  }, { passive: true });

  document.addEventListener('pointermove', event => {
    if (!pull || event.pointerId !== pull.id) return;
    const dy = event.clientY - pull.startY;
    if (!pull.active) {
      if (dy < 12 || pull.scroller.scrollTop > 0) return;
      pull.active = true;
    }
    pull.distance = Math.min(108, Math.max(0, dy * 0.55));
    const indicator = document.querySelector('#pull-indicator');
    if (indicator) {
      indicator.classList.toggle('ready', pull.distance >= 64);
      indicator.style.opacity = String(Math.min(1, pull.distance / 56));
      indicator.style.transform = `translateY(${pull.distance - 24}px)`;
    }
  }, { passive: true });

  const endPull = event => {
    if (!pull || event.pointerId !== pull.id) return;
    const { active, distance } = pull;
    pull = null;
    const indicator = document.querySelector('#pull-indicator');
    if (indicator) {
      indicator.classList.remove('ready');
      indicator.style.opacity = '';
      indicator.style.transform = '';
    }
    if (active && distance >= 64) onPullRefresh();
  };
  document.addEventListener('pointerup', endPull, { passive: true });
  document.addEventListener('pointercancel', endPull, { passive: true });
}
