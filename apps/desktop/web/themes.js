export function themeStyle(theme) {
  return {
    backgroundColor: theme.backgroundColor, color: theme.textColor,
    fontFamily: `${JSON.stringify(theme.fontFamily)}, "Segoe UI", sans-serif`,
    fontSize: `${theme.fontSizePx}px`, textAlign: theme.alignment,
    fontWeight: theme.bold === false ? '400' : '700', fontStyle: theme.italic ? 'italic' : 'normal',
    lineHeight: String((theme.lineHeightPercent || 130) / 100),
    textShadow: theme.shadow === false ? 'none' : '0 2px 8px #000b',
    justifyContent: {top: 'flex-start', bottom: 'flex-end'}[theme.verticalAlignment] || 'safe center',
    padding: `${theme.marginPercent ?? 5}vw`,
  };
}

export function editTheme({overlay, openOperatorModal, closeOperatorModal, state, fonts, fontPickerMarkup, esc, call, stage = false}) {
  const entry = state.service.find(item => item.id === state.preview?.entryId);
  const settings = state.stageSettings;
  let theme = {...(stage ? settings.theme : state.theme)};
  const options = (values, selected) => values.map(([value, name]) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${name}</option>`).join('');
  openOperatorModal(`<div class="modal-backdrop"><section class="modal theme-editor">
    <h2>${stage ? 'Pantalla de escenario' : 'Tema de proyección'}</h2>
    ${stage ? '<p>La letra y los acordes comparten un único bloque. Las pantallas asignadas conservan su perfil en Pantallas.</p>' : `<div class="form-grid">
      <label>Aplicar a <select class="field" id="theme-scope"><option value="general">Tema general</option>${entry ? `<option value="entry">Solo ${esc(entry.title)} en este servicio</option>` : ''}</select></label>
      <label>Tema guardado <select class="field" id="theme-preset"><option value="">Personalizado</option>${Object.keys(state.themePresets || {}).map(name => `<option value="${esc(name)}">${esc(name)}</option>`).join('')}</select></label></div>`}
    <div class="form-grid">
      <label>Fondo <input id="theme-background" type="color" class="field color-field"></label>
      <label>Texto <input id="theme-text" type="color" class="field color-field"></label>
    </div>
    <div class="form-row"><label for="theme-font">Tipografía</label>${fontPickerMarkup('theme-font', theme.fontFamily, fonts)}</div>
    <div class="form-row"><label for="theme-size">Tamaño: <span id="theme-size-label"></span></label><input id="theme-size" type="range" min="24" max="120" step="2"></div>
    <div class="theme-options"><label><input id="theme-bold" type="checkbox"> Negrita</label><label><input id="theme-italic" type="checkbox"> Cursiva</label><label><input id="theme-shadow" type="checkbox"> Sombra</label><label><input id="theme-auto" type="checkbox"> Reducir en pantallas pequeñas</label></div>
    <div class="form-grid">
      <label>Alineación <select id="theme-align" class="field">${options([['left','Izquierda'],['center','Centro'],['right','Derecha']], theme.alignment)}</select></label>
      <label>Posición vertical <select id="theme-vertical" class="field">${options([['top','Arriba'],['center','Centro'],['bottom','Abajo']], theme.verticalAlignment)}</select></label>
      <label>Margen (%) <input id="theme-margin" class="field" type="number" min="0" max="20"></label>
      <label>Interlineado (%) <input id="theme-line" class="field" type="number" min="100" max="200"></label>
    </div>
    ${stage ? `<div class="theme-options"><label><input id="stage-chords" type="checkbox" ${settings.showChords ? 'checked' : ''}> Mostrar acordes junto a la letra</label><label><input id="stage-next" type="checkbox" ${settings.showNext ? 'checked' : ''}> Siguiente</label><label><input id="stage-notes" type="checkbox" ${settings.showNotes ? 'checked' : ''}> Notas privadas</label></div>` : '<label>Guardar también una copia para otras canciones (opcional)<input class="field" id="theme-name" maxlength="80" placeholder="Nombre del tema"></label>'}
    <div id="theme-font-sample" aria-label="Vista previa del tema"><span>Así se verá el texto<br>Una segunda línea</span></div><p id="theme-font-status" role="status"></p>
    <div class="modal-footer"><button class="btn" data-modal-cancel>Cancelar</button><button class="btn primary" id="save-theme">${stage ? 'Guardar escenario' : 'Guardar tema'}</button></div>
  </section></div>`);
  const field = id => overlay.querySelector('#' + id);
  const read = () => ({backgroundColor: field('theme-background').value, textColor: field('theme-text').value,
    fontFamily: field('theme-font').value.trim(), fontSizePx: Number(field('theme-size').value),
    autoFontSize: field('theme-auto').checked, alignment: field('theme-align').value,
    verticalAlignment: field('theme-vertical').value, marginPercent: Number(field('theme-margin').value),
    bold: field('theme-bold').checked, italic: field('theme-italic').checked, shadow: field('theme-shadow').checked,
    lineHeightPercent: Number(field('theme-line').value)});
  const preview = () => {
    theme = read();
    Object.assign(field('theme-font-sample').style, themeStyle(theme), {fontSize: `${theme.fontSizePx / 4}px`, padding: `${(theme.marginPercent ?? 5) / 2}%`});
    field('theme-size-label').textContent = `${theme.fontSizePx}px`;
    field('theme-font-status').textContent = fonts.some(font => font.toLowerCase() === theme.fontFamily.toLowerCase()) ? '' : 'Fuente no detectada en este equipo. Se usará una alternativa.';
  };
  const fill = value => {
    for (const [id, key] of Object.entries({'theme-background':'backgroundColor','theme-text':'textColor','theme-font':'fontFamily','theme-size':'fontSizePx','theme-align':'alignment','theme-vertical':'verticalAlignment','theme-margin':'marginPercent','theme-line':'lineHeightPercent'})) field(id).value = value[key];
    for (const [id, key] of Object.entries({'theme-auto':'autoFontSize','theme-bold':'bold','theme-italic':'italic','theme-shadow':'shadow'})) field(id).checked = value[key];
    preview();
  };
  fill(theme);
  overlay.querySelectorAll('input, select').forEach(input => {input.addEventListener('input', preview); input.addEventListener('change', preview);});
  field('theme-scope')?.addEventListener('change', () => fill(field('theme-scope').value === 'entry' ? entry.theme || state.theme : state.theme));
  field('theme-preset')?.addEventListener('change', () => { const preset = state.themePresets[field('theme-preset').value]; if (preset) fill(preset); });
  field('save-theme').addEventListener('click', async () => {
    if ([...overlay.querySelectorAll('input')].some(input => !input.reportValidity())) return;
    const button = field('save-theme'); button.disabled = true;
    try {
      if (stage) await call('update_stage_settings', {settings: {theme: read(), showChords: field('stage-chords').checked, showNext: field('stage-next').checked, showNotes: field('stage-notes').checked}});
      else await call('update_presentation_theme', {theme: read(), entryId: field('theme-scope').value === 'entry' ? entry.id : null, presetName: field('theme-name').value.trim() || null});
      closeOperatorModal();
    } catch { button.disabled = false; /* call reports the failure and leaves the draft intact. */ }
  });
}
