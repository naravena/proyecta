import { state } from './state.js';
import { esc } from './format.js';
import { button, empty } from './components.js';
import { hasTauri } from './commands.js';

function nextSlideText(snapshot) {
  const cursor = snapshot.live;
  if (!cursor) return 'Sin proyección activa en directo';
  const index = snapshot.service.findIndex(item => item.id === cursor.entryId);
  const entry = index >= 0 ? snapshot.service[index] : null;
  if (!entry) return 'Sin siguiente elemento';
  if (cursor.slideIndex + 1 < entry.slides.length) {
    const next = entry.slides[cursor.slideIndex + 1];
    return `${next.label ? `${next.label} · ` : ''}${next.body}`;
  }
  const nextEntry = snapshot.service[index + 1];
  if (nextEntry) {
    return `${nextEntry.title}${nextEntry.slides[0]?.body ? ` — ${nextEntry.slides[0].body}` : ''}`;
  }
  return 'Fin del servicio';
}

export function remoteMarkup() {
  const session = state.lanSession;
  if (!session?.connected || !['remote','director'].includes(session.role)) {
    const isStage = session?.connected && session.role === 'stage';
    const action = hasTauri
      ? `${isStage ? '' : button('scan-qr', 'Escanear QR de Control', 'qr', 'primary')}<button type="button" class="button" data-tab="connect">Ir a Conectar</button>`
      : `<button type="button" class="button" data-tab="connect">Ir a Conectar</button>`;
    return `<section class="remote-view">
      <h1>Control en vivo</h1>
      ${empty(
        isStage ? 'Sesión en modo solo lectura' : 'Controla Proyecta Windows',
        isStage
          ? `Estás conectado a ${session.hostLabel} con el QR de Escenario. Para manejar diapositivas y pantalla negra, escanea el QR de Control.`
          : 'Escanea el código QR de Control en Proyecta Windows para pasar diapositivas, enviar elementos y controlar la pantalla desde aquí.',
        action,
      )}
    </section>`;
  }

  if (state.remote.loading && !state.remote.snapshot) {
    return `<section class="remote-view"><h1>Control en vivo</h1><div class="panel" role="status" aria-busy="true">Conectando con ${esc(session.hostLabel)}…</div></section>`;
  }

  const snapshot = state.remote.snapshot;
  if (!snapshot) {
    return `<section class="remote-view">
      <h1>Control en vivo</h1>
      <div class="connection-error" role="alert">${esc(state.remote.error || 'No se pudo obtener el estado actual de Proyecta.')}</div>
      <div class="page-actions">${button('remote-refresh', 'Reintentar', 'reset', 'primary')}${hasTauri ? button('scan-qr', 'Escanear nuevo QR', 'qr') : '<button type="button" class="button" data-tab="connect">Ir a Conectar</button>'}</div>
    </section>`;
  }

  const cursor = snapshot.live;
  const liveEntry = cursor ? snapshot.service.find(item => item.id === cursor.entryId) : null;
  const liveSlide = liveEntry?.slides?.[cursor?.slideIndex ?? -1] || null;
  const isBlank = snapshot.blankMode === 'black';
  const totalSlides = liveEntry?.slides?.length ?? 0;
  const director = session.role === 'director';
  const offline = ['reconnecting', 'expired'].includes(state.remote.connectionState);
  const canNavigate = !offline && (!director || snapshot.directorReady);
  const statusLabel = state.remote.connectionState === 'expired'
    ? 'Sesión caducada · escanea un nuevo QR'
    : state.remote.connectionState === 'reconnecting'
      ? (state.remote.failures >= 2 ? 'Conexión interrumpida · contenido posiblemente desactualizado' : 'Reconectando · contenido posiblemente desactualizado')
      : 'Conectado';
  const future = liveEntry?.slides.slice((cursor?.slideIndex ?? -1)+1) || [];
  let repeatIndex=cursor?.slideIndex ?? 0;
  while (repeatIndex>0 && liveSlide?.label && liveEntry.slides[repeatIndex-1].label===liveSlide.label) repeatIndex--;

  return `<section class="remote-view">
    <div class="remote-header">
      <div>
        <p class="eyebrow">${isBlank ? 'Pantalla negra' : 'En vivo'} · ${esc(snapshot.hostLabel)}${director && snapshot.lastNavigator ? ` · Último salto: ${snapshot.lastNavigator === 'director' ? 'director' : 'operador'}` : ''}</p>
        <h1>${esc(snapshot.serviceName || 'Proyecta Windows')}</h1>
      </div>
      <div class="remote-header-actions">
        <button type="button" class="button" data-action="disconnect-lan">Desconectar</button>
      </div>
    </div>

    <p class="lan-live-status" data-lan-status data-state="${esc(state.remote.connectionState || 'connected')}" role="status">${statusLabel}</p>

    ${state.remote.error && state.remote.connectionState !== 'reconnecting' ? `<p class="connection-error" role="alert">${esc(state.remote.error)}</p>` : ''}
    ${director && !offline && !snapshot.directorReady ? '<p>Mando en pausa. Si el operador lo ha reactivado, vuelve a conectar.</p><button class="button" type="button" data-action="director-reconnect">Volver a conectar dirección</button>' : ''}

    <fieldset class="remote-layout" ${!canNavigate ? 'disabled' : ''}>
      <div class="remote-primary">
        <section class="remote-stage-card ${isBlank ? 'is-blank' : ''}" aria-label="Diapositiva en proyección">
          <div class="remote-stage-meta">
            <span>${esc(liveEntry?.title || 'Sin elemento en directo')}</span>
            <span>${liveSlide ? `${liveSlide.label ? `${esc(liveSlide.label)} · ` : ''}${cursor.slideIndex + 1} / ${totalSlides}` : 'En espera'}</span>
          </div>
          <div class="remote-stage-screen">${esc(director ? (liveSlide?.chordsBody || liveSlide?.body || 'Sin diapositiva en directo') : isBlank ? 'Pantalla negra activa' : (liveSlide?.body || 'Sin diapositiva en directo'))}</div>
          <div class="remote-next-strip"><strong>Siguiente:</strong> <span>${esc(nextSlideText(snapshot))}</span></div>
        </section>

        ${snapshot.alert && !director ? `<div class="remote-active-alert" role="status">
          <div><strong>Aviso en pantalla:</strong> ${esc(snapshot.alert.text)}</div>
          <button type="button" class="button danger-text" data-action="remote-clear-alert">Quitar aviso</button>
        </div>` : ''}

        <div class="remote-controls-dock" aria-label="Controles de proyección">
          <button type="button" class="button tonal remote-step" data-action="remote-prev" ${!cursor ? 'disabled' : ''}>← Anterior</button>
          <button type="button" class="button primary remote-step" data-action="remote-next" ${!cursor ? 'disabled' : ''}>Siguiente →</button>
          ${director ? (cursor ? `<button type="button" class="button" data-remote-slide="${repeatIndex}" data-entry-id="${esc(cursor.entryId)}">Repetir sección</button>` : '') : `<button type="button" class="button ${isBlank ? 'primary' : ''}" data-action="remote-toggle-blank">${isBlank ? 'Restaurar imagen' : 'Pantalla negra'}</button>
          <button type="button" class="button" data-action="remote-go-live" ${!snapshot.preview ? 'disabled' : ''}>Enviar previa</button>`}
        </div>
        ${director && liveSlide ? `<section class="panel" id="director-edit" data-revision="${esc(snapshot.revision)}">
          ${liveEntry.kind === 'song' ? `<label for="director-chart">Acordes de esta diapositiva (ChordPro)</label>
          <textarea class="field" id="director-chart">${esc(liveSlide.chordsBody || liveSlide.body)}</textarea>
          <label for="director-key">Nuevo tono (opcional)</label><input class="field" id="director-key" placeholder="${esc(liveEntry.key || '')}">
          <button type="button" class="button" data-action="director-music">Aplicar en salidas musicales</button>` : ''}
          ${future.length>1 ? `<label for="director-next">Colocar como siguiente</label>
          <select class="field" id="director-next">${future.map((slide,i)=>`<option value="${esc(slide.id)}">${esc(slide.label || `Sección ${cursor.slideIndex+i+2}`)}</option>`).join('')}</select>
          <button type="button" class="button" data-action="director-reorder">Cambiar orden futuro</button>` : ''}
        </section>` : ''}
      </div>

      <aside class="remote-supporting" aria-label="Orden del servicio y avisos">
        <section class="panel remote-service-panel">
          <h2>Elementos del servicio</h2>
          ${snapshot.service.length
            ? `<div class="remote-service-list">${snapshot.service.map((entry, idx) => {
                const isLiveEntry = cursor?.entryId === entry.id;
                return `<div class="remote-entry ${isLiveEntry ? 'is-live' : ''}">
                  <button type="button" class="remote-entry-button" data-remote-entry="${esc(entry.id)}" ${isLiveEntry ? 'aria-current="true"' : ''}>
                    <span class="remote-entry-num">${idx + 1}</span>
                    <span class="remote-entry-info"><strong>${esc(entry.title)}</strong><span>${entry.slides.length} ${entry.slides.length === 1 ? 'diapositiva' : 'diapositivas'}${entry.key ? ` · ${esc(entry.key)}` : ''}</span></span>
                    <span class="remote-entry-badge">${isLiveEntry ? 'En vivo' : 'Enviar'}</span>
                  </button>
                  ${isLiveEntry && entry.slides.length > 1 ? `<div class="remote-slide-chips" aria-label="Diapositivas de ${esc(entry.title)}">${entry.slides.map((slide, sIdx) => `<button type="button" class="remote-slide-chip" data-remote-slide="${sIdx}" data-entry-id="${esc(entry.id)}" aria-pressed="${cursor.slideIndex === sIdx}">${esc(slide.label || String(sIdx + 1))}</button>`).join('')}</div>` : ''}
                </div>`;
              }).join('')}</div>`
            : '<p class="helper">El servicio está vacío en Proyecta Windows.</p>'}
        </section>

        ${director ? '' : `<details class="panel remote-alert-details">
          <summary>Enviar aviso a pantalla</summary>
          <form id="remote-alert-form">
            <label for="remote-alert-text">Mensaje</label>
            <input id="remote-alert-text" name="text" class="field" maxlength="180" required placeholder="Aviso breve en pantalla" />
            <label for="remote-alert-dest">Destino</label>
            <select id="remote-alert-dest" name="destination" class="field">
              <option value="projector">Proyector</option>
              <option value="stage">Solo escenario</option>
              <option value="both">Ambos</option>
            </select>
            <div class="page-actions">
              <button type="submit" class="button primary">Enviar aviso</button>
            </div>
          </form>
        </details>`}
      </aside>
    </fieldset>
  </section>`;
}
