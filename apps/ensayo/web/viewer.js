import { state } from './state.js';
import { esc } from './format.js';
import { button, empty } from './components.js';
import { hasTauri } from './commands.js';

function nextStageContent(snapshot) {
  const cursor = snapshot.live;
  if (!cursor) return { text: 'Sin proyección activa en directo' };
  const index = snapshot.service.findIndex(item => item.id === cursor.entryId);
  const entry = index >= 0 ? snapshot.service[index] : null;
  if (!entry) return { text: 'Sin siguiente elemento' };
  if (cursor.slideIndex + 1 < entry.slides.length) return { entry, slide: entry.slides[cursor.slideIndex + 1] };
  const nextEntry = snapshot.service[index + 1];
  return nextEntry ? { entry: nextEntry, slide: nextEntry.slides[0] } : { text: 'Fin del servicio' };
}

// Keep a chord attached to its lyric fragment while allowing wrapping at words.
// Supports the ChordPro form and the aligned // chord lines used by the core.
function stageChartMarkup(chart) {
  const rows = chart.replace(/\r\n?/g, '\n').split('\n');
  const output = [];
  const word = (chord, lyric) => {
    const parts = lyric.match(/\s*\S+\s*|\s+/gu) || [''];
    return parts.map((part, index) => {
      const name = index === 0 ? chord : '';
      return `<span class="stage-word">${name ? `<b class="stage-chord">${esc(name)}</b>` : '<span class="stage-chord-spacer" aria-hidden="true">&nbsp;</span>'}<span class="stage-lyric">${esc(part) || '&nbsp;'}</span></span>`;
    }).join('');
  };
  for (let i = 0; i < rows.length; i++) {
    const line = rows[i];
    let content = '';
    if (/^\s*\/\//.test(line) && i + 1 < rows.length && !/^\s*\/\//.test(rows[i + 1])) {
      const chords = line.replace(/^\s*\/\//, '');
      const lyrics = rows[++i];
      const positions = [...chords.matchAll(/\S+/g)];
      if (!positions.length) { output.push(`<div class="stage-chart-line">${word('', lyrics)}</div>`); continue; }
      if (positions[0].index > 0) content += word('', lyrics.slice(0, positions[0].index));
      positions.forEach((match, index) => {
        const end = positions[index + 1]?.index ?? lyrics.length;
        content += word(match[0], lyrics.slice(match.index, end));
      });
    } else {
      let pending = '';
      for (const part of line.split(/(\[[^\]\n]+\])/g)) {
        if (/^\[[^\]\n]+\]$/.test(part)) { if (pending) content += word(pending, ''); pending = part.slice(1, -1); }
        else if (part) { content += word(pending, part); pending = ''; }
      }
      if (pending) content += word(pending, '');
    }
    output.push(`<div class="stage-chart-line">${content || '&nbsp;'}</div>`);
  }
  return output.join('');
}

function stageSlideMarkup(slide, fallback, generalChords = '') {
  const chart = slide?.chordsBody?.trim();
  const hasChords = chart && (/\[[A-G]|\[(?:Do|Re|Mi|Fa|Sol|La|Si)/.test(chart) || /^\s*\/\//m.test(chart));
  return hasChords
    ? `<div class="viewer-stage-chords" aria-label="Letra y acordes">${stageChartMarkup(chart)}</div>`
    : `${generalChords ? `<p class="viewer-general-chords">${esc(generalChords)}</p>` : ''}<div class="viewer-stage-lyrics">${esc(slide?.body || fallback)}</div>`;
}

function activeAlertFor(snapshot, output) {
  const alert = snapshot.alert;
  if (!alert) return null;
  if (output === 'projector' && (alert.destination === 'projector' || alert.destination === 'both')) return alert.text;
  if (output === 'stage' && (alert.destination === 'stage' || alert.destination === 'both')) return alert.text;
  return null;
}

function projectorCanvas(snapshot, entry, slide) {
  const isBlank = snapshot.blankMode === 'black';
  const theme = snapshot.theme || {};
  const bg = isBlank ? '#050609' : (theme.backgroundColor || '#050609');
  const fg = isBlank ? '#cac4d0' : (theme.textColor || '#ffffff');
  const align = theme.alignment || 'center';
  const alertText = activeAlertFor(snapshot, 'projector');

  return `<div class="viewer-projector-canvas ${isBlank ? 'is-blank' : ''}" style="--projector-bg:${esc(bg)};--projector-fg:${esc(fg)};text-align:${esc(align)}">
    ${alertText ? `<div class="viewer-alert-banner" role="status">${esc(alertText)}</div>` : ''}
    <div class="viewer-projector-body">${esc(isBlank ? 'Pantalla negra activa' : (slide?.body || 'Esperando proyección principal'))}</div>
  </div>`;
}

function stageCanvas(snapshot, entry, slide) {
  const alertText = activeAlertFor(snapshot, 'stage');
  const next = nextStageContent(snapshot);
  return `<div class="viewer-stage-canvas">
    ${alertText ? `<div class="viewer-alert-banner" role="status">${esc(alertText)}</div>` : ''}
    <section class="viewer-stage-section">
      <p class="eyebrow">Ahora${slide?.label ? ` · ${esc(slide.label)}` : ''}${entry?.key ? ` · ${esc(entry.key)}` : ''}</p>
      <div class="viewer-stage-current">${stageSlideMarkup(slide, 'Esperando la proyección', entry?.chords)}</div>
    </section>
    <section class="viewer-stage-box viewer-stage-next">
      <p class="eyebrow">Siguiente${next.slide?.label ? ` · ${esc(next.slide.label)}` : ''}${next.entry && next.entry !== entry ? ` · ${esc(next.entry.title)}` : ''}</p>
      ${stageSlideMarkup(next.slide, next.text || next.entry?.title || 'Fin del servicio', next.entry?.chords)}
    </section>
    ${snapshot.role === 'stage' && entry?.notes ? `<aside class="viewer-stage-box"><p class="eyebrow">Notas de escenario</p><p class="viewer-stage-notes">${esc(entry.notes)}</p></aside>` : ''}
  </div>`;
}

export function viewerMarkup() {
  const session = state.lanSession;
  if (!session?.connected) {
    const action = hasTauri
      ? `${button('scan-qr', 'Escanear QR de Proyección', 'qr', 'primary')}<button type="button" class="button" data-tab="connect">Ir a Conectar</button>`
      : `<button type="button" class="button" data-tab="connect">Ir a Conectar</button>`;
    return `<section class="viewer-view">
      <h1>Visor de proyecciones</h1>
      ${empty(
        'Mira las proyecciones en tiempo real',
        'Escanea el código QR de Proyección / Escenario o Control en Proyecta Windows para ver en tu pantalla la proyección principal o de escenario en modo solo lectura.',
        action,
      )}
    </section>`;
  }

  if (state.viewer.loading && !state.viewer.snapshot) {
    return `<section class="viewer-view"><h1>Visor de proyecciones</h1><div class="panel" role="status" aria-busy="true">Conectando con la proyección de ${esc(session.hostLabel)}…</div></section>`;
  }

  const snapshot = state.viewer.snapshot;
  if (!snapshot) {
    return `<section class="viewer-view">
      <h1>Visor de proyecciones</h1>
      <div class="connection-error" role="alert">${esc(state.viewer.error || 'No se pudo obtener la proyección actual.')}</div>
      <div class="page-actions">${button('viewer-refresh', 'Reintentar', 'reset', 'primary')}${hasTauri ? button('scan-qr', 'Escanear nuevo QR', 'qr') : '<button type="button" class="button" data-tab="connect">Ir a Conectar</button>'}</div>
    </section>`;
  }

  const outputs = snapshot.outputs?.length
    ? snapshot.outputs
    : [{ id: 'projector', label: 'Principal', description: 'Proyección del auditorio' }, { id: 'stage', label: 'Escenario', description: 'Retorno con acordes' }];
  const selectedOutput = outputs.some(out => out.id === state.viewer.output) ? state.viewer.output : outputs[0].id;
  const outputMeta = outputs.find(out => out.id === selectedOutput) || outputs[0];
  const cursor = snapshot.live;
  const liveEntry = cursor ? snapshot.service.find(item => item.id === cursor.entryId) : null;
  const liveSlide = liveEntry?.slides?.[cursor?.slideIndex ?? -1] || null;
  const isClean = Boolean(state.viewer.clean);
  const connectionStatus = `<span class="lan-live-status viewer-connection-status" data-lan-status data-state="${state.viewer.connectionState === 'reconnecting' ? 'reconnecting' : 'connected'}" role="status">${state.viewer.connectionState === 'reconnecting' ? (state.viewer.failures >= 2 ? 'Conexión interrumpida · contenido posiblemente desactualizado' : 'Reconectando · contenido posiblemente desactualizado') : 'Conectado'}</span>`;

  const outputCanvas = selectedOutput === 'stage'
    ? stageCanvas(snapshot, liveEntry, liveSlide)
    : projectorCanvas(snapshot, liveEntry, liveSlide);

  if (isClean) {
    return `<section class="viewer-clean-screen" aria-label="Visor en pantalla limpia">
      <div class="viewer-clean-toolbar">
        <span class="viewer-readonly-pill">${esc(outputMeta.label)} ${connectionStatus}</span>
        <button type="button" class="button tonal" data-action="viewer-clean">Mostrar controles</button>
      </div>
      <div class="viewer-clean-content">${outputCanvas}</div>
    </section>`;
  }

  return `<section class="viewer-view">
    <div class="viewer-header">
      <div>
        <p class="eyebrow">Visor · Solo lectura</p>
        <div class="viewer-title-line"><h1>${esc(snapshot.serviceName || 'Proyección en vivo')}</h1>${connectionStatus}</div>
      </div>
      <div class="viewer-header-actions">
        <button type="button" class="button tonal" data-action="viewer-clean">Pantalla limpia</button>
        <button type="button" class="button" data-action="disconnect-lan">Desconectar</button>
      </div>
    </div>

    ${state.viewer.error && state.viewer.connectionState !== 'reconnecting' ? `<p class="connection-error" role="alert">${esc(state.viewer.error)}</p>` : ''}

    <div class="viewer-layout">
      <div class="viewer-primary">
        <div class="filter-chips viewer-output-chips" role="group" aria-label="Seleccionar salida de proyección">
          ${outputs.map(out => `<button type="button" data-viewer-output="${esc(out.id)}" aria-pressed="${selectedOutput === out.id}">${esc(out.label)}</button>`).join('')}
        </div>
        <p class="helper viewer-output-hint">${esc(outputMeta.description)}${liveEntry ? ` · ${esc(liveEntry.title)}` : ''}</p>
        ${outputCanvas}
      </div>

      <aside class="viewer-supporting" aria-label="Información de proyección">
        <details class="panel viewer-info-panel"><summary>Información y canciones offline</summary>
          <h2>Salida activa: ${esc(outputMeta.label)}</h2>
          <p class="helper">Equipo: ${esc(snapshot.hostLabel)}. Modo monitor de <strong>solo lectura</strong>. No altera lo que está proyectando el ordenador principal.</p>
          ${snapshot.role === 'stage' && hasTauri ? `<div class="page-actions"><button type="button" class="button primary" data-action="download-lan-session" data-connection>Descargar canciones offline</button></div>` : ''}
        </details>

        <details class="panel viewer-order-panel"><summary>Orden actual</summary>

          ${snapshot.service.length
            ? `<ol class="viewer-service-ol">${snapshot.service.map(entry => {
                const isLive = cursor?.entryId === entry.id;
                return `<li class="${isLive ? 'is-live' : ''}"><span>${esc(entry.title)}</span>${isLive ? '<strong>En directo</strong>' : ''}</li>`;
              }).join('')}</ol>`
            : '<p class="helper">Sin elementos en el servicio actual.</p>'}
        </details>
      </aside>
    </div>
  </section>`;
}
