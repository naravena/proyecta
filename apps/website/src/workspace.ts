import { docUrl, esc, link, list } from './view';

const sections = {
  overview: ['/admin', 'Resumen'],
  docs: ['/admin/docs', 'Documentación'],
  cases: ['/admin/qa', 'Casos de prueba'],
  trace: ['/admin/traceability', 'Trazabilidad'],
  runs: ['/admin/actions', 'Ejecuciones'],
  reports: ['/admin/reports', 'Informes'],
  roadmap: ['/admin/roadmap', 'Roadmap'],
} as const;

export interface WorkspacePage {
  section?: keyof typeof sections;
  trail?: { label: string; href: string }[];
  current?: string;
  tree?: string;
  aside?: string;
  query?: string;
}

export function workspace(title: string, content: string, page: WorkspacePage = {}) {
  const section = page.section && sections[page.section];
  const crumbs = [
    ...(page.section !== 'overview' ? [{ label: 'Resumen', href: sections.overview[0] }] : []),
    ...(section && page.current ? [{ label: section[1], href: section[0] }] : []),
    ...(page.trail ?? []),
  ];
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Proyecta</title><link rel="stylesheet" href="/assets/workspace.css"><script defer src="/assets/workspace.js"></script></head>
<body class="workspace">
<a class="skip" href="#contenido">Saltar al contenido</a>
<header class="workspace-bar">
  <button class="tool sidebar-toggle" type="button" aria-controls="workspace-sidebar" aria-expanded="true" hidden>
    <span aria-hidden="true">☰</span><span class="sr-only">Barra lateral</span>
  </button>
  <a class="wordmark" href="/admin"><span aria-hidden="true">P</span> Proyecta</a>
  <form class="global-search" role="search" action="/admin/search">
    <label class="sr-only" for="global-q">Buscar documentos y escenarios</label>
    <input id="global-q" type="search" name="q" value="${esc(page.query)}" placeholder="Buscar documentos y escenarios" maxlength="120" required>
    <button class="tool" type="submit">Buscar</button>
  </form>
  <label class="theme" hidden><span class="sr-only">Tema</span><select id="theme" aria-label="Tema">
    <option value="auto">Sistema</option><option value="light">Claro</option><option value="dark">Oscuro</option>
  </select></label>
  <form method="post" action="/admin/logout"><button class="tool" type="submit">Cerrar sesión</button></form>
</header>
<div class="workspace-frame">
  <aside id="workspace-sidebar" class="workspace-sidebar" aria-label="Barra lateral">
    <nav aria-label="Secciones"><ul class="section-nav">${Object.entries(sections).map(([key, [href, label]]) =>
      `<li><a href="${href}"${key === page.section ? ` aria-current="${page.current ? 'location' : 'page'}"` : ''}>${label}</a></li>`).join('')}</ul></nav>
    ${page.tree ?? ''}
    <div class="sidebar-settings" hidden><label for="sidebar-width">Ancho de la barra</label>
      <input id="sidebar-width" type="range" min="200" max="360" step="8" value="248">
    </div>
  </aside>
  <main id="contenido" tabindex="-1">
    <nav class="crumbs" aria-label="Ruta de navegación"><ol>${crumbs.map(crumb => `<li>${link(crumb.href, crumb.label)}</li>`).join('')}
      <li aria-current="page">${esc(page.current ?? section?.[1] ?? title)}</li></ol></nav>
    <div class="workspace-content${page.aside ? ' with-outline' : ''}">
      <div class="primary"><h1>${esc(title)}</h1>${content}</div>
      ${page.aside ? `<aside class="outline" aria-label="Índice del documento"><details open><summary>En este documento</summary>${page.aside}</details></aside>` : ''}
    </div>
  </main>
</div></body></html>`;
}

interface Branch {
  directories: Map<string, Branch>;
  files: { name: string; path: string }[];
}

export function documentTree(paths: string[], current: string, sha: string) {
  const root: Branch = { directories: new Map(), files: [] };
  for (const path of paths) {
    const parts = path.split('/');
    const name = parts.pop()!;
    let parent = root;
    for (const part of parts) {
      if (!parent.directories.has(part)) parent.directories.set(part, { directories: new Map(), files: [] });
      parent = parent.directories.get(part)!;
    }
    parent.files.push({ name, path });
  }
  function render(branch: Branch, prefix = ''): string {
    return list([
      ...branch.files.map(({ name, path }) => `<a href="${esc(docUrl(path, sha))}"${path === current ? ' aria-current="page"' : ''}>${esc(name)}</a>`),
      ...[...branch.directories].map(([name, child]) => {
        const directory = prefix + name + '/';
        return `<details${current.startsWith(directory) || !prefix ? ' open' : ''}><summary>${esc(name)}</summary>${render(child, directory)}</details>`;
      }),
    ]);
  }
  return `<nav class="document-tree" aria-label="Árbol de documentación"><h2>Archivos</h2>${render(root)}</nav>`;
}

export function neighbours(items: { href: string; label: string }[], index: number) {
  const previous = items[index - 1];
  const next = items[index + 1];
  if (!previous && !next) return '';
  return `<nav class="neighbours" aria-label="Anterior y siguiente">
    ${previous ? `<a rel="prev" href="${esc(previous.href)}"><small>← Anterior</small>${esc(previous.label)}</a>` : '<span></span>'}
    ${next ? `<a rel="next" href="${esc(next.href)}"><small>Siguiente →</small>${esc(next.label)}</a>` : ''}</nav>`;
}

export function gherkin(source: string) {
  return `<pre class="source"><code>${source.split('\n').map(line => {
    const match = /^(\s*)(\s*#.*|\|.*|(?:Dado|Dada|Dados|Dadas|Cuando|Entonces|Ejemplos:|Y|Pero)(?=\s|$))(.*)$/.exec(line);
    if (!match) return esc(line);
    const [, indent, token, rest] = match;
    const type = token.startsWith('#') ? 'comment' : token.startsWith('|') ? 'literal' : 'keyword';
    return esc(indent) + `<span class="syntax-${type}">${esc(token)}</span>` + esc(rest);
  }).join('\n')}</code></pre>`;
}
