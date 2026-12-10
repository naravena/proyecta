// UI state only; parsing, indexing, references and slides belong to Rust.
let editions = [], books = [], rows = [], recent = [], compared = [];
let edition = '', book = '', chapter = '', term = '', other = '', revision = 0;
const selected = new Set();
const query = (call, action, args = {}) => call('bible_query', {request:{action,...args}});
const caption = v => `${v.book} ${v.chapter}:${v.number}`;

function reset() {
  revision++;
  rows = [];
  compared = [];
  selected.clear();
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
  books = edition ? await query(call,'books',{id:edition}) : [];
  book = books[0]?.id || '';
  chapter = books[0]?.chapters[0] || '';
  await loadChapter(call);
}

async function loadChapter(call) {
  reset();
  const current = revision;
  const result = book && chapter ? await query(call,'chapter',{id:edition,book,chapter:Number(chapter)}) : [];
  if (current === revision) rows = result;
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
    if (value.checked) {
      if (selected.size === 200) {value.checked=false; return;}
      selected.add(value.value);
    } else selected.delete(value.value);
    await compare(call);
  } else if (name === 'compare') {
    other = value;
    await compare(call);
  }
}

async function compare(call) {
  const current = ++revision;
  const result = other && selected.size ? await query(call,'compare',{id:other,verses:[...selected]}) : [];
  if (current === revision) compared = result;
}

export async function actBible(call, action, id) {
  if (action === 'bible-search') {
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
  } else if (action === 'bible-add' || action === 'bible-project') {
    const verses = rows.filter(v=>selected.has(v.id)).map(v=>v.id);
    if (!verses.length) return;
    await call('add_bible_selection',{translation:edition,verses,project:action==='bible-project'});
    recent = await query(call,'history');
  }
}

export function renderBiblePane(esc, legacy) {
  const t = editions.find(item=>item.id===edition);
  const option = (value,label,active) => `<option value="${esc(String(value))}" ${String(value)===String(active)?'selected':''}>${esc(String(label))}</option>`;
  const heading = '<div class="heading-row"><h1>Biblia sin conexión</h1><button class="btn" data-action="import-bible">Importar traducción</button></div>';
  if (!t) return heading + '<p>Importa un OSIS JSON local de una traducción que tengas derecho a usar.</p>' + legacy;
  const chapters = books.find(b=>b.id===book)?.chapters || [];
  const picked = rows.filter(v=>selected.has(v.id));
  const missing = t.integrity.missingChapters;
  const gaps = t.integrity.verseGaps;
  return heading + `
    <div class="bible-search">
      <label for="bible-edition">Traducción</label>
      <select class="field" id="bible-edition" data-bible-change="edition">${editions.map(e=>option(e.id,e.title,edition)).join('')}</select>
      <label for="bible-book">Libro</label>
      <select class="field" id="bible-book" data-bible-change="book">${books.map(b=>option(b.id,b.name,book)).join('')}</select>
      <label for="bible-chapter">Capítulo</label>
      <select class="field" id="bible-chapter" data-bible-change="chapter">${chapters.map(n=>option(n,n,chapter)).join('')}</select>
      <label for="bible-text">Referencia o texto · Ctrl+F</label>
      <div class="bible-reference-row"><input class="field" id="bible-text" value="${esc(term)}" placeholder="Jn 3:16-18" maxlength="200"><button class="btn" data-action="bible-search">Buscar</button></div>
      <details><summary>Integridad y procedencia</summary>
        <p>${esc(t.work)} · ${esc(t.language || 'Idioma no indicado')} · ${esc(t.version || 'Versión no indicada')}</p>
        <p>${esc(t.source)} ${esc(t.rights)}</p>
        <p>${t.integrity.books} libros · ${t.integrity.chapters} capítulos · ${t.integrity.verses} versículos</p>
        ${missing.length || gaps.length ? `<p role="status">Traducción incompleta: ${missing.length} capítulos ausentes y ${gaps.length} capítulos con huecos de versículos.</p>
        <p>${esc(missing.slice(0,12).join(', '))}${missing.length>12?'…':''}</p>` : ''}
        <button class="btn danger" data-action="bible-delete">Eliminar traducción</button>
      </details>
    </div>
    <div class="service-detail"><h3>Versículos</h3>${rows.length ? rows.map(v=>`
      <label class="bible-verse"><input type="checkbox" data-bible-change="verse" value="${esc(v.id)}" ${selected.has(v.id)?'checked':''}>
      <strong>${esc(caption(v))}</strong><span>${esc(v.text)}</span></label>`).join(''):'<p>No hay resultados.</p>'}</div>
    <div class="service-detail bible-preview"><h3>Vista previa</h3>
      <label for="bible-compare">Comparar traducción</label>
      <select class="field" id="bible-compare" data-bible-change="compare">${option('','Sin comparación',other)}${editions.filter(e=>e.id!==edition).map(e=>option(e.id,e.title,other)).join('')}</select>
      ${picked.map(v=>`<p><strong>${esc(caption(v))}</strong> ${esc(v.text)}</p>${other?`<p>${esc(compared.find(w=>w.id===v.id)?.text || 'No disponible en esta traducción')}</p>`:''}`).join('')}
      <button class="btn" data-action="bible-add" ${picked.length?'':'disabled'}>Añadir al servicio</button>
      <button class="btn primary" data-action="bible-project" ${picked.length?'':'disabled'}>Proyectar · Ctrl+Enter</button>
    </div>
    ${recent.length?`<div class="service-detail"><h3>Pasajes recientes</h3>${recent.map((item,i)=>`<button class="btn" data-action="bible-history" data-id="${i}">${esc(item.label)}</button>`).join('')}</div>`:''}
    ${legacy}
  `;
}
