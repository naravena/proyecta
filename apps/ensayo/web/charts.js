import { esc } from './format.js';

// All text is escaped before it becomes HTML, including imported chord charts.

export function chartMarkup(chart) {
  return chart.split('\n').map(line => {
    if (!/\[[A-G]|\[(?:Do|Re|Mi|Fa|Sol|La|Si)/.test(line)) return `<div class="chart-line plain-line">${esc(line) || '&nbsp;'}</div>`;
    const segments = line.split(/(\[[^\]\n]+\])/g);
    let html = '';
    for (let i=0; i<segments.length; i++) {
      if (/^\[.+\]$/.test(segments[i])) { const chord = segments[i].slice(1,-1); const text = segments[i+1] && !segments[i+1].startsWith('[') ? segments[++i] : ''; html += `<span class="chord-unit"><b>${esc(chord)}</b><span>${esc(text) || '&nbsp;'}</span></span>`; }
      else if (segments[i]) html += `<span class="chord-unit"><b aria-hidden="true">&nbsp;</b><span>${esc(segments[i])}</span></span>`;
    }
    return `<div class="chart-line">${html}</div>`;
  }).join('');
}
