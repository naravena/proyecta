const root = document.documentElement;
const sidebar = document.querySelector('#workspace-sidebar');
const toggle = document.querySelector('.sidebar-toggle');
const width = document.querySelector('#sidebar-width');
const theme = document.querySelector('#theme');
const narrow = matchMedia('(max-width: 720px)');
const prefix = 'proyecta-workspace:';

function preference(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(prefix + key);
    localStorage.setItem(prefix + key, value);
  } catch {
    // All controls remain usable if storage is unavailable.
  }
}

function showSidebar(open) {
  sidebar.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
}

function sidebarPreference() {
  const view = narrow.matches ? 'mobile' : 'desktop';
  const stored = preference(view);
  showSidebar(stored == null ? !narrow.matches : stored === 'open');
}

function setWidth(value) {
  width.value = value;
  document.body.style.setProperty('--sidebar-width', width.value + 'px');
}

function setTheme(value) {
  theme.value = ['auto', 'light', 'dark'].includes(value) ? value : 'auto';
  root.dataset.theme = theme.value;
}

toggle.hidden = false;
width.closest('.sidebar-settings').hidden = false;
theme.closest('label').hidden = false;
sidebarPreference();
setWidth(preference('width') ?? width.value);
setTheme(preference('theme'));

toggle.addEventListener('click', () => {
  const open = sidebar.hidden;
  showSidebar(open);
  preference(narrow.matches ? 'mobile' : 'desktop', open ? 'open' : 'closed');
});
sidebar.addEventListener('keydown', event => {
  if (event.key === 'Escape' && narrow.matches) {
    showSidebar(false);
    preference('mobile', 'closed');
    toggle.focus();
  }
});
narrow.addEventListener('change', sidebarPreference);
width.addEventListener('input', () => {
  setWidth(width.value);
  preference('width', width.value);
});
theme.addEventListener('change', () => {
  setTheme(theme.value);
  preference('theme', theme.value);
});
sidebar.addEventListener('click', event => {
  if (narrow.matches && event.target instanceof Element && event.target.closest('a')) {
    preference('mobile', 'closed');
  }
});

const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
const normalized = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es');
function compare(a, b) {
  const numberWithUnit = /^(-?\d+(?:\.\d+)?)\s*(s|ms|%)?$/;
  const left = numberWithUnit.exec(a);
  const right = numberWithUnit.exec(b);
  return left && right && left[2] === right[2] ? Number(left[1]) - Number(right[1]) : collator.compare(a, b);
}

for (const table of document.querySelectorAll('[data-sort-table], .markdown table')) {
  const body = table.tBodies[0];
  const headers = Array.from(table.tHead?.rows[0]?.cells ?? []);
  if (!body || !headers.length) continue;
  let tools = table.parentElement.previousElementSibling;
  if (!tools?.matches('.table-tools')) {
    tools = document.createElement('div');
    tools.className = 'table-tools';
    const label = document.createElement('label');
    label.textContent = 'Filtrar tabla ';
    const input = document.createElement('input');
    input.type = 'search';
    input.dataset.tableFilter = '';
    label.append(input);
    const count = document.createElement('span');
    count.dataset.tableCount = '';
    count.setAttribute('role', 'status');
    tools.append(label, count);
    table.before(tools);
  }
  const input = tools.querySelector('[data-table-filter]');
  const count = tools.querySelector('[data-table-count]');
  const rows = [...body.rows];
  function filter() {
    const term = normalized(input.value.trim());
    let visible = 0;
    for (const row of rows) {
      row.hidden = !normalized(row.textContent).includes(term);
      if (!row.hidden) visible++;
    }
    count.textContent = visible + ' de ' + rows.length + ' filas';
  }
  input.addEventListener('input', filter);
  tools.hidden = false;
  filter();
  headers.forEach((head, column) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = head.textContent.trim();
    button.setAttribute('aria-label', 'Ordenar por ' + button.textContent);
    head.scope = 'col';
    head.replaceChildren(button);
    button.addEventListener('click', () => {
      const ascending = head.getAttribute('aria-sort') !== 'ascending';
      for (const sibling of headers) sibling.removeAttribute('aria-sort');
      head.setAttribute('aria-sort', ascending ? 'ascending' : 'descending');
      const value = row => {
        const cell = row.cells[column];
        return (cell?.querySelector('summary')?.textContent ?? cell?.textContent ?? '').trim();
      };
      const sorted = rows.slice().sort((a, b) => (ascending ? 1 : -1) * compare(value(a), value(b)));
      // Header focus is preserved; only body rows move.
      body.append(...sorted);
    });
  });
}
