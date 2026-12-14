// UI state only; parsing, indexing, references and slides belong to Rust.
let editions = [], books = [], rows = [], recent = [], compared = [];
let edition = '', book = '', chapter = '', term = '', other = '', revision = 0, compareRevision = 0;
let chapterLoad = Promise.resolve();
const selected = new Set();
let anchor = '', activeVerse = '', reading = null, projected = null;
const query = (call, action, args = {}) => call('bible_query', {request:{action,...args}});
const caption = v => `${v.book} ${v.chapter}:${v.number}`;

function reset() {
  revision++;
  rows = [];
  compared = [];
  selected.clear();
  anchor = activeVerse = '';
}

export async function loadBible(call, prefer) {
  const [available, history] = await Promise.all([query(call,'editions'),query(call,'history')]);
  editions = available;
  recent = history;
  if (prefer || !editions.some(item=>item.id===edition)) {
    edition = prefer || editions[0]?.id || '';
    other = '';
    term = '';
    await loadBooks(call);
  }
}

async function loadBooks(call) {
  reset();
  const current = revision;
  const result = edition ? await query(call,'books',{id:edition}) : [];
  if (current !== revision) return;
  books = result;
  book = books[0]?.id || '';
  chapter = books[0]?.chapters[0] || '';
  await loadChapter(call);
}

async function loadChapter(call) {
  reset();
  const current = revision;
  const run = (async () => {
    const result = book && chapter ? await query(call,'chapter',{id:edition,book,chapter:Number(chapter)}) : [];
    if (current === revision) rows = result;
  })();
  chapterLoad = run;
  await run;
}

export async function changeBible(call, name, value) {
  if (name === 'edition') {
    edition = value;
    if (other === edition) other = '';
    term = '';
    await loadBooks(call);
  } else if (name === 'book') {
    book = value;
    chapter = books.find(b=>b.id===book)?.chapters[0] || '';
    term = '';
    await loadChapter(call);
  } else if (name === 'chapter') {
    chapter = value;
    term = '';
    await loadChapter(call);
  } else if (name === 'verse') {
    await chapterLoad;
    if (value) await pickVerse(call, value);
  } else if (name === 'compare') {
    other = value;
    await compare(call);
  }
}

async function compare(call) {
  const current = ++compareRevision;
  const result = other && selected.size ? await query(call,'compare',{id:other,verses:[...selected]}) : [];
  if (current === compareRevision) compared = result;
}

export async function pickVerse(call, id, {shiftKey, ctrlKey, metaKey} = {}) {
  const index = rows.findIndex(verse => verse.id === id);
  if (index < 0) return;
  const start = rows.findIndex(verse => verse.id === anchor);
  if (shiftKey && start >= 0) {
    selected.clear();
    for (const verse of rows.slice(Math.min(start, index), Math.max(start, index) + 1).slice(0, 200)) {
      selected.add(verse.id);
    }
  } else {
    if (!ctrlKey && !metaKey) selected.clear();
    if (selected.has(id)) selected.delete(id);
    else if (selected.size < 200) selected.add(id);
    anchor = id;
  }
  activeVerse = id;
  await compare(call);
}

export async function navigateBible(call, delta, liveId) {
  if (reading && reading.entry === liveId) {
    const follow = edition === reading.translation && activeVerse === reading.verse && selected.size === 1;
    reading = await call('bible_reading', {delta});
    projected = reading;
    if (reading?.translation !== edition) return null;
    if (follow && !rows.some(verse => verse.id === reading.verse)) {
      const current = revision;
      const [verse] = await query(call, 'selection', {id:edition, verses:[reading.verse]});
      if (current !== revision) return null;
      book = verse.bookId;
      chapter = verse.chapter;
      term = '';
      await loadChapter(call);
    }
    if (follow) await pickVerse(call, reading.verse);
    return reading.verse;
  }
  if (!rows.length) return null;
  const index = rows.findIndex(verse => verse.id === activeVerse);
  let target = rows[index < 0 ? (delta > 0 ? 0 : rows.length - 1) : index + delta];
  if (!target && !term && rows[index]) {
    const current = revision;
    target = await query(call, 'neighbor', {id:edition, verse:rows[index].id, forward:delta > 0});
    if (current !== revision || !target) return null;
    book = target.bookId;
    chapter = target.chapter;
    await loadChapter(call);
  }
  if (!target) return null;
  await pickVerse(call, target.id);
  return target.id;
}

function projectedEdition(liveId) {
  if (reading?.entry === liveId) return reading?.translation;
  if (projected?.entry === liveId) return projected?.translation;
  return null;
}

export function paintBibleSelection(esc, live, liveId) {
  const preview = document.querySelector('.bible-preview');
  if (preview) preview.outerHTML = renderBiblePreview(esc);
  const picker = document.querySelector('#bible-verse');
  if (picker) picker.value = selected.size === 1 ? [...selected][0] : '';
  for (const button of document.querySelectorAll('[data-verse]')) {
    button.setAttribute('aria-pressed', selected.has(button.dataset.verse));
    button.classList.toggle('is-projected', button.dataset.reference === live && button.dataset.edition === projectedEdition(liveId));
  }
}

export async function actBible(call, action, id) {
  if (action === 'bible-stop') {
    reading = await call('bible_reading', {stop:true});
  } else if (action === 'bible-search') {
    term = document.querySelector('#bible-text')?.value.trim() || '';
    if (!term) return loadChapter(call);
    reset();
    const current = revision;
    const result = await query(call,'search',{id:edition,text:term});
    if (current === revision) rows = result;
  } else if (action === 'bible-delete') {
    if (!confirm('¿Eliminar esta traducción local? Los servicios conservan sus diapositivas.')) return;
    await query(call,'delete',{id:edition});
    await loadBible(call);
  } else if (action === 'bible-history') {
    const item = recent[Number(id)];
    if (!item) return;
    edition = item.translation;
    if (other === edition) other = '';
    term = '';
    await loadBooks(call);
    rows = await query(call,'selection',{id:edition,verses:item.verses});
    item.verses.forEach(verse=>selected.add(verse));
    await compare(call);
  } else if (['bible-add', 'bible-project', 'bible-read'].includes(action)) {
    const verses = rows.filter(v=>selected.has(v.id)).map(v=>v.id);
    if (!verses.length) return;
    if (action === 'bible-add') {
      await call('add_bible_selection', {translation:edition, verses, project:false});
    } else {
      reading = await call('bible_reading', {translation:edition, verses});
      projected = reading;
    }
    recent = await query(call,'history');
  }
}

function renderBiblePreview(esc) {
  const option = (id, title) => `<option value="${esc(id)}" ${id===other?'selected':''}>${esc(title)}</option>`;
  const picked = rows.filter(v=>selected.has(v.id));
  const disabled = picked.length ? '' : 'disabled';
  return `<div class="service-detail bible-preview"><h3>Vista previa</h3>
    <label for="bible-compare">Comparar traducción</label>
    <select class="field" id="bible-compare" data-bible-change="compare">${option('','Sin comparación')}${editions.filter(e=>e.id!==edition).map(e=>option(e.id,e.title)).join('')}</select>
    ${picked.map(v=>`<p><strong>${esc(caption(v))}</strong> ${esc(v.text)}</p>${other?`<p>${esc(compared.find(w=>w.id===v.id)?.text || 'No disponible en esta traducción')}</p>`:''}`).join('')}
    <button class="btn" data-action="bible-add" ${disabled}>Añadir al servicio</button>
    <button class="btn primary" data-action="bible-project" ${disabled}>Proyectar · Enter</button>
    <button class="btn" data-action="bible-read" ${disabled}>Iniciar lectura en directo</button>
  </div>`;
}

export function renderBiblePane(esc, legacy, live, liveId) {
  const t = editions.find(item=>item.id===edition);
  const option = (value,label,active) => `<option value="${esc(String(value))}" ${String(value)===String(active)?'selected':''}>${esc(String(label))}</option>`;
  const heading = '<div class="heading-row"><h1>Biblia sin conexión</h1><button class="btn" data-action="import-bible">Importar traducción</button></div>';
  if (!t) return heading + '<p>Importa un OSIS JSON local de una traducción que tengas derecho a usar.</p>' + legacy;
  const chapters = books.find(b=>b.id===book)?.chapters || [];
  const missing = t.integrity.missingChapters;
  const gaps = t.integrity.verseGaps;
  return heading + `<div class="bible-workspace-shell">
    <div class="bible-search">
      <div class="bible-control-group"><label for="bible-edition">Traducción</label><select class="field" id="bible-edition" data-bible-change="edition">${editions.map(e=>option(e.id,e.title,edition)).join('')}</select></div>
      <div class="bible-control-group"><label for="bible-book">Libro</label><select class="field" id="bible-book" data-bible-change="book">${books.map(b=>option(b.id,b.name,book)).join('')}</select></div>
      <div class="bible-control-group"><label for="bible-chapter">Capítulo</label><select class="field" id="bible-chapter" data-bible-change="chapter">${chapters.map(n=>option(n,n,chapter)).join('')}</select></div>
      <div class="bible-control-group"><label for="bible-verse">Versículo</label><select class="field" id="bible-verse" data-bible-change="verse" ${rows.length ? '' : 'disabled'}><option value="">Seleccionar</option>${rows.map(v=>option(v.id, term ? caption(v) : v.number, selected.size === 1 ? [...selected][0] : '')).join('')}</select></div>
      <div class="bible-control-group bible-search-grow"><label for="bible-text">Referencia o texto · Ctrl+F</label><div class="bible-reference-row"><input class="field" id="bible-text" value="${esc(term)}" placeholder="Jn 3:16-18" maxlength="200"><button class="btn" data-action="bible-search">Buscar</button></div></div>
      <details class="bible-integrity-details"><summary class="small-btn">Integridad y procedencia</summary>
        <div class="bible-integrity-body">
          <p>${esc(t.work)} · ${esc(t.language || 'Idioma no indicado')} · ${esc(t.version || 'Versión no indicada')}</p>
          <p>${esc(t.source)} ${esc(t.rights)}</p>
          <p>${t.integrity.books} libros · ${t.integrity.chapters} capítulos · ${t.integrity.verses} versículos</p>
          ${missing.length || gaps.length ? `<p role="status">Traducción incompleta: ${missing.length} capítulos ausentes y ${gaps.length} capítulos con huecos de versículos.</p>
          <p>${esc(missing.slice(0,12).join(', '))}${missing.length>12?'…':''}</p>` : ''}
          <button class="btn danger" data-action="bible-delete">Eliminar traducción</button>
        </div>
      </details>
    </div>
    <div class="bible-workspace-grid">
      <section class="bible-verses-pane" aria-label="Versículos y navegación">
        <div class="service-detail bible-navigation">
          <strong role="status">${live ? 'En directo: ' + esc(live) : 'Sin pasaje en directo'}</strong>
          <div class="bible-nav-buttons">
            <button class="btn" data-action="bible-prev">← Versículo anterior</button>
            <button class="btn" data-action="bible-next">Versículo siguiente →</button>
            ${reading && reading.entry === liveId ? '<button class="btn is-selected" data-action="bible-stop">Terminar modo lectura</button>' : '<span class="subheading">Las flechas navegan la vista previa</span>'}
            ${live ? '<button class="btn" data-action="prev-live">Fragmento anterior</button><button class="btn" data-action="next-live">Fragmento siguiente</button>' : ''}
          </div>
        </div>
        <div class="bible-verses-scroll">
          ${rows.length ? rows.map(v=>`
            <button type="button" class="bible-verse ${projectedEdition(liveId) === edition && live === caption(v)+' · '+t.work?'is-projected':''}" data-verse="${esc(v.id)}"
              data-reference="${esc(caption(v)+' · '+t.work)}" data-edition="${esc(edition)}" aria-pressed="${selected.has(v.id)}">
            <strong>${esc(caption(v))}</strong><span>${esc(v.text)}</span></button>`).join(''):'<div class="empty">No hay resultados.</div>'}
        </div>
      </section>
      <aside class="bible-preview-pane" aria-label="Vista previa y pasajes recientes">
        ${renderBiblePreview(esc)}
        ${recent.length?`<div class="service-detail bible-recent-card"><h3>Pasajes recientes</h3><div class="bible-recent-list">${recent.map((item,i)=>`<button class="small-btn" data-action="bible-history" data-id="${i}">${esc(item.label)}</button>`).join('')}</div></div>`:''}
        ${legacy}
      </aside>
    </div>
  </div>`;
}
