import { Marked } from 'marked';
import sanitize from 'sanitize-html';
import { github, releaseUrl, type Release } from './github';

export const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
export const link = (href: string, label: unknown) => `<a href="${esc(href)}">${esc(label)}</a>`;
export const docUrl = (path: string, sha?: string) => `/admin/docs?${new URLSearchParams(sha ? { doc: path, sha } : { doc: path })}`;
export const sourceUrl = (path: string, sha: string) => `${github}/blob/${sha}/${path.split('/').map(encodeURIComponent).join('/')}`;
export const runUrl = (id: number) => `/admin/actions/${id}`;
export const short = (sha: string) => sha.slice(0, 10);
export const table = (heads: string[], rows: string[][]) => `<div class="scroll" tabindex="0" role="region" aria-label="Tabla de datos"><table><thead><tr>${heads.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
export const list = (items: string[]) => `<ul>${items.map(item => `<li>${item}</li>`).join('')}</ul>`;

export function layout(title: string, content: string, admin = false, signedIn = admin) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} · Proyecta</title><link rel="stylesheet" href="/assets/site.css"></head><body class="wrap portal"><a class="skip" href="#contenido">Saltar al contenido</a><header class="portal-header"><a class="brand" href="/">Proyecta</a>${signedIn ? '<nav aria-label="Administración"><a href="/admin">Estado</a><a href="/admin/docs">Documentación</a><a href="/admin/qa">Quality Center</a><a href="/admin/actions">Actions</a></nav><form method="post" action="/admin/logout"><button class="pill">Cerrar sesión</button></form>' : '<nav aria-label="Principal"><a href="/#productos">Productos</a><a href="/#descargas">Descargas</a></nav>'}</header><main id="contenido"><h1>${esc(title)}</h1>${content}</main></body></html>`;
}

export function releasesView(releases: Release[]) {
  return releases.length ? list(releases.map(release => {
    const url = releaseUrl(release.tag_name);
    const assets = release.assets.filter(asset => /\.(exe|msi|apk|sha256|txt)$/i.test(asset.name));
    return link(url, release.name || release.tag_name) + ' · ' + esc(release.published_at.slice(0, 10)) +
      (release.prerelease ? ' · Prelanzamiento' : '') +
      (assets.length ? list(assets.map(asset => link(`${github}/releases/download/${encodeURIComponent(release.tag_name)}/${encodeURIComponent(asset.name)}`, asset.name))) : '');
  })) : '<p>No hay lanzamientos publicados en la fuente consultada.</p>';
}

export function markdown(source: string, path: string, sha: string, docs: Set<string>) {
  const anchors: { id: string; title: string }[] = [];
  const used = new Set<string>();
  const parser = new Marked({
    async: false,
    renderer: {
      heading(token) {
        const base = token.text.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-') || 'seccion';
        let id = base;
        for (let n = 1; used.has(id); n++) id = `${base}-${n}`;
        used.add(id);
        anchors.push({ id, title: token.text });
        return `<h${token.depth} id="${esc(id)}">${this.parser.parseInline(token.tokens)}</h${token.depth}>`;
      },
    },
  });
  const clean = sanitize(parser.parse(source, { async: false }), {
    allowedTags: [...sanitize.defaults.allowedTags, 'details', 'summary'],
    allowedAttributes: { a: ['href'], 'h1': ['id'], 'h2': ['id'], 'h3': ['id'], 'h4': ['id'], 'h5': ['id'], 'h6': ['id'] },
    allowedSchemes: ['https', 'http', 'mailto'],
    allowProtocolRelative: false,
    transformTags: { a(tag, attrs) {
      const href = attrs.href ?? '';
      if (!href || href.startsWith('#') || /^(https?:|mailto:)/i.test(href)) return { tagName: tag, attribs: attrs };
      if (/^[\w+.-]+:|^\/\/|\\/.test(href)) return { tagName: tag, attribs: {} };
      const target = new URL(href, `https://docs.invalid/${path}`);
      const file = target.pathname.slice(1).split('/').map(part => {
        try { return decodeURIComponent(part); } catch { return part; }
      }).join('/');
      const destination = docs.has(file) ? docUrl(file, sha) : file.startsWith('docs/qa/features/')
        ? '/admin/qa' : file.endsWith('/') ? `${github}/tree/${sha}/${file.split('/').map(encodeURIComponent).join('/')}`
          : sourceUrl(file, sha);
      return { tagName: tag, attribs: { href: destination + target.hash } };
    } },
  });
  return { html: clean, index: list(anchors.map(({ id, title }) => link('#' + id, title))) };
}

export function roadmapHeadings(source: string) {
  // Publicamos únicamente títulos revisados de estas secciones, nunca sus notas ni el documento.
  return [...source.matchAll(/^### ([1-8])\. (.{1,100})\r?\n\s*\*\*([^*]+)\*\*/gm)].map(([, id, title, status]) =>
    ({ id, title, status: /^Pendiente/i.test(status) ? 'Pendiente' :
      /implementad[oa]/i.test(status) ? 'Implementación disponible; en validación' : 'En seguimiento' }));
}
