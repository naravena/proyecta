import { GitHub, github, isCiRun, isDoc, type Artifact } from './github';
import { readSnapshot, reports, scenarios } from './qa';
import { docUrl, esc, layout, link, list, markdown, releasesView, roadmapHeadings, runUrl, short, sourceUrl, table } from './view';

import { documentTree, gherkin, neighbours, workspace } from './workspace';

const notice = (message: string) => `<p class="notice">${esc(message)}</p>`;
const date = (value: string | null) => esc(value?.replace('T', ' ').replace(/\.\d+Z$|Z$/, ' UTC') ?? '—');
const text = (value: string | null) => esc(value ?? '—');
function duration(start: string, end: string | null) {
  const ms = end ? Date.parse(end) - Date.parse(start) : NaN;
  return Number.isFinite(ms) && ms >= 0 ? `${Math.round(ms / 1000)} s` : '—';
}

export async function published(client: GitHub) {
  const [releases, commits] = await Promise.allSettled([client.releases(), client.commits()]);
  let roadmap = notice('La hoja de ruta no está disponible ahora.');
  if (commits.status === 'fulfilled' && commits.value.length) {
    try {
      const blocks = roadmapHeadings(await client.file('docs/ROADMAP.md', commits.value[0].sha));
      if (blocks.length) roadmap = list(blocks.map(block => `${esc(block.title)} · ${esc(block.status)}`));
    } catch { /* No utilizar una fuente privada como alternativa. */ }
  }
  return layout('Novedades', `<h2>Versiones publicadas</h2>${releases.status === 'fulfilled'
    ? releasesView(releases.value) : notice('GitHub Releases no está disponible ahora.')}<p>${link(github + '/releases', 'Ver en GitHub')}</p><h2 id="roadmap">Hoja de ruta</h2>${roadmap}<p>Las entregas describen líneas de trabajo, no fechas de publicación.</p>`);
}

export async function dashboard(client: GitHub) {
  const [commits, releases, runs] = await Promise.all([client.commits(), client.releases(), client.runs()]);
  const sha = commits[0].sha;
  const [traceability, roadmap] = await Promise.all([
    client.file('docs/qa/TRACEABILITY.md', sha), client.file('docs/ROADMAP.md', sha),
  ]);
  const coverage = /^\*\*Escenarios funcionales[^\n]*\*\* (.+)$/m.exec(traceability)?.[1];
  const pending = roadmapHeadings(roadmap).filter(block => block.status === 'Pendiente');
  return workspace('Estado del proyecto', `
  <dl class="overview-facts">
    <div><dt>Rama</dt><dd>main</dd></div>
    <div><dt>Commit actual</dt><dd>${link(`${github}/commit/${sha}`, short(sha))}</dd></div>
    <div><dt>Head actualizado</dt><dd>${date(commits[0].commit.committer.date)}</dd></div>
    <div><dt>Última ejecución</dt><dd>${runs.length ? link(runUrl(runs[0].id), runs[0].conclusion ?? runs[0].status) : 'Sin ejecuciones'}</dd></div>
  </dl>
  <div class="page-links">${link('/admin/churches', 'Iglesias y soporte')} ${link(docUrl('docs/STATUS.md'), 'Estado vigente')} ${link('/admin/roadmap', 'Roadmap')} ${link(docUrl('docs/STAGING.md'), 'Aceptación física')}</div>
  <h2>Últimas ejecuciones</h2>${runTable(runs.slice(0, 10))}
  <h2>Funciones pendientes</h2>${pending.length ? list(pending.map(block => esc(block.title))) : notice('Consulta el estado de cada entrega en la hoja de ruta.')}
  <h2>Commits en main</h2>${list(commits.map(c => `${link(`${github}/commit/${c.sha}`, short(c.sha))} · ${date(c.commit.committer.date)} · ${esc(c.commit.message.split('\n')[0])}`))}
  <h2>Versiones publicadas</h2>${releasesView(releases)}
  <h2>Calidad</h2>${coverage ? `<p>Cobertura de automatización: ${esc(coverage)}</p>` : ''}<p>${link('/admin/qa', 'Cobertura de automatización y escenarios') } · ${link('/admin/reports', 'Informes de pruebas')}</p>`, { section: 'overview' });
}

function runTable(runs: Awaited<ReturnType<GitHub['runs']>>) {
  return runs.length ? table(['Workflow', 'Commit', 'Fecha', 'Resultado'], runs.map(run => [
    link(runUrl(run.id), run.name), esc(short(run.head_sha)), date(run.created_at), esc(run.conclusion ?? run.status),
  ])) : notice('No hay ejecuciones para estos filtros.');
}

function documentItems(docs: string[], sha: string) {
  return docs.map(path => ({ href: docUrl(path, sha), label: path }));
}

export async function documentation(client: GitHub, query: URLSearchParams, section: 'docs' | 'trace' | 'roadmap' = 'docs') {
  const sha = query.get('sha') ?? (await client.commits())[0]?.sha;
  if (!sha || !/^[a-f0-9]{40}$/.test(sha)) return null;
  const paths = await client.documents(sha);
  const docs = paths.filter(isDoc);
  const path = section === 'trace' ? 'docs/qa/TRACEABILITY.md'
    : section === 'roadmap' ? 'docs/ROADMAP.md' : query.get('doc') ?? 'docs/STATUS.md';
  if (!docs.includes(path)) return null;
  if (query.get('q')?.trim()) return search(client, query, { sha, paths });
  const article = markdown(await client.file(path, sha), path, sha, new Set(docs));
  const filename = path.split('/').pop()!;
  const related = section === 'trace' ? `<div class="page-links">${link('/admin/qa', 'Casos de prueba')} ${link(docUrl('docs/qa/TECHNICAL.md', sha), 'Inventario técnico')}</div>` : '';
  return workspace(filename, `<div class="page-meta"><code>${esc(path)}</code> · ${link(sourceUrl(path, sha), 'GitHub · ' + short(sha))}
    · ${link(docUrl(path, sha), 'Enlace a esta revisión')}</div>${related}
    <article class="markdown">${article.html}</article>${neighbours(documentItems(docs, sha), docs.indexOf(path))}`, {
    section, current: filename, tree: documentTree(docs, path, sha), aside: article.index,
  });
}

async function loadCases(client: GitHub, sha: string, paths: string[]) {
  const files = paths.filter(path => path.endsWith('.feature'));
  const all: ReturnType<typeof scenarios> = [];
  for (let offset = 0; offset < files.length; offset += 5) {
    all.push(...(await Promise.all(files.slice(offset, offset + 5).map(async file =>
      scenarios(await client.file(file, sha), file.split('/').pop()!.replace('.feature', ''))))).flat());
  }
  return all;
}

const searchKey = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es');

const matchesCase = (item: ReturnType<typeof scenarios>[number], needle: string) =>
  searchKey(`${item.id} ${item.domain} ${item.title} ${item.body}`).includes(needle);

export async function search(client: GitHub, query: URLSearchParams, revision?: { sha: string; paths: string[] }) {
  const q = (query.get('q') ?? '').trim().slice(0, 120);
  if (!q) return workspace('Búsqueda', notice('Escribe un término para buscar documentos o escenarios.'));
  const requestedSha = query.get('sha');
  const sha = revision?.sha ?? (requestedSha && /^[a-f0-9]{40}$/.test(requestedSha) ? requestedSha : (await client.commits())[0].sha);
  const paths = revision?.paths ?? await client.documents(sha);
  const docs = paths.filter(isDoc);
  const needle = searchKey(q);
  const named = docs.filter(path => searchKey(path).includes(needle));
  const remaining = docs.filter(path => !named.includes(path));
  // Leave room for feature requests and metadata in the Pages subrequest budget.
  const pageSize = Math.max(1, 48 - paths.filter(path => path.endsWith('.feature')).length);
  const last = Math.max(1, Math.ceil(remaining.length / pageSize));
  const requested = Number(query.get('page'));
  const page = Number.isSafeInteger(requested) ? Math.min(last, Math.max(1, requested)) : 1;
  const bodyMatches: string[] = [];
  const slice = remaining.slice((page - 1) * pageSize, page * pageSize);
  for (let offset = 0; offset < slice.length; offset += 5) {
    const found = await Promise.all(slice.slice(offset, offset + 5).map(async path =>
      searchKey(await client.file(path, sha)).includes(needle) ? path : null));
    bodyMatches.push(...found.filter(path => path !== null));
  }
  const caseMatches = (await loadCases(client, sha, paths)).filter(item => matchesCase(item, needle));
  const docsFound = [...named, ...bodyMatches].sort();
  const searchPage = (n: number) => '/admin/search?' + new URLSearchParams({ q, page: String(n), sha });
  return workspace('Búsqueda', `<p>Resultados para <strong>${esc(q)}</strong> · ${short(sha)}</p>
    <h2>Documentos</h2>${docsFound.length ? list(documentItems(docsFound, sha).map(item => link(item.href, item.label))) : notice('Sin coincidencias en este lote.')}
    <nav class="page-links" aria-label="Páginas de búsqueda documental">
      ${page > 1 ? link(searchPage(page - 1), '← Lote anterior') : ''}<span>Lote ${page} de ${last} de contenido Markdown</span>
      ${page < last ? link(searchPage(page + 1), 'Lote siguiente →') : ''}</nav>
    <h2>Casos de prueba</h2>${caseMatches.length ? list(caseMatches.map(item =>
      link('/admin/qa?' + new URLSearchParams({ id: item.id, sha }), `${item.id} · ${item.title}`))) : notice('Sin escenarios coincidentes.')}`, { query: q });
}

export async function quality(client: GitHub, query: URLSearchParams) {
  const sha = query.get('sha') ?? (await client.commits())[0].sha;
  if (!/^[a-f0-9]{40}$/.test(sha)) return null;
  const all = await loadCases(client, sha, await client.documents(sha));
  const caseUrl = (id: string) => '/admin/qa?' + new URLSearchParams({ id, sha });
  const selected = all.find(item => item.id === query.get('id'));
  if (query.has('id') && !selected) return null;
  if (selected) {
    const refs = selected.refs.map(ref => link(sourceUrl(ref.split(' :: ')[0], sha), ref));
    return workspace(selected.title, `<div class="page-meta"><code>${esc(selected.id)}</code> · ${[selected.domain, selected.priority, selected.level, selected.status].map(esc).join(' · ')}</div>
      <h2>Escenario</h2>${gherkin(selected.body)}
      <h2>Referencias</h2>${list([link(sourceUrl(`docs/qa/features/${selected.domain}.feature`, sha), 'Escenario en GitHub'),
        link('/admin/traceability?' + new URLSearchParams({ sha }), 'Matriz de trazabilidad'), ...refs])}
      ${neighbours(all.map(item => ({ href: caseUrl(item.id), label: item.id + ' · ' + item.title })), all.indexOf(selected))}`,
      { section: 'cases', current: selected.id });
  }
  const filters = [['domain', 'Dominio'], ['priority', 'Prioridad'], ['level', 'Nivel'], ['status', 'Estado']] as const;
  const q = (query.get('q') ?? '').slice(0, 120);
  const needle = searchKey(q);
  const filtered = all.filter(s => filters.every(([key]) => !query.get(key) || query.get(key) === s[key]) &&
    matchesCase(s, needle));
  const totals = [...new Set(all.map(s => s.status))].sort().map(status =>
    `${status}: ${all.filter(s => s.status === status).length}`).join(' · ');
  return workspace('Casos de prueba', `
  <p>${link('/admin/traceability?' + new URLSearchParams({ sha }), 'Matriz de trazabilidad')} · ${link(docUrl('docs/qa/TECHNICAL.md', sha), 'Inventario técnico')} · ${link(docUrl('docs/MINIMUM-TESTS.md', sha), 'Pruebas físicas')}</p>
  <h2>Cobertura de automatización</h2><p>${esc(totals)}. Estos recuentos no son cobertura de código ni resultados de ejecución. La aceptación física se registra por separado.</p>
  <p>Cobertura de código: no se presupone a partir de JUnit. ${link('/admin/actions', 'Consultar resultados y omisiones de CI')}.</p>
  <form class="filters"><input type="hidden" name="sha" value="${sha}"><label>Buscar ID, pasos o título<input type="search" name="q" maxlength="120" value="${esc(q)}"></label>${filters.map(([key, label]) => `<label>${label}<select name="${key}"><option value="">Todos</option>${[...new Set(all.map(s => s[key]))].sort().map(value => `<option value="${esc(value)}"${query.get(key) === value ? ' selected' : ''}>${esc(value)}</option>`).join('')}</select></label>`).join('')}<button class="pill">Filtrar</button></form>
  <p>${filtered.length} de ${all.length} escenarios · ${short(sha)}</p>${table(['Escenario', 'Dominio', 'Prioridad', 'Nivel', 'Estado'], filtered.map(s => [link(caseUrl(s.id), `${s.id} · ${s.title}`), ...[s.domain, s.priority, s.level, s.status].map(esc)]))}`, { section: 'cases' });
}

export async function history(client: GitHub, query: URLSearchParams) {
  const runs = await client.runs();
  const workflow = query.get('workflow') ?? '';
  const commit = query.get('commit') ?? '';
  const filtered = runs.filter(r => (!workflow || r.name === workflow) && r.head_sha.startsWith(commit.toLowerCase()));
  let trend = '';
  if (query.get('view') === 'tendencias') {
    const artifacts = (await client.snapshotArtifacts()).slice(0, 10);
    const snapshots = [];
    for (let offset = 0; offset < artifacts.length; offset += 4) {
      snapshots.push(...await Promise.allSettled(artifacts.slice(offset, offset + 4).map(artifact => readSnapshot(client, artifact))));
    }
    const rows = snapshots.flatMap(result => result.status === 'fulfilled' ? result.value.reports.map(report => {
      const t = report.totals;
      return [link(runUrl(result.value.run.id), result.value.run.name), date(result.value.generatedAt), esc(short(result.value.run.head_sha)), esc(report.file ?? report.artifact),
        t ? esc(`${t.correctos} / ${t.fallidos + t.errores} / ${t.omitidos} · ${t.segundos.toFixed(2)} s`) : 'Sin JUnit disponible'];
    }) : []);
    trend = `<h2>Tendencia reciente por informe</h2><p>Compara el mismo informe y entorno. No se agregan reintentos, navegadores distintos ni resultados omitidos como éxitos.</p>${rows.length ? table(['Workflow', 'Snapshot', 'Commit', 'Informe', 'Correctos / fallidos / omitidos'], rows) : notice('Aún no hay snapshots con informes disponibles.')}`;
  }
  return workspace('Ejecuciones', `<p>${link('/admin/reports', 'Ver informes')} · ${link('/admin/actions?view=tendencias', 'Ver tendencias de ejecución')}</p>${trend}
  <form class="filters"><label>Commit<input name="commit" value="${esc(commit)}" maxlength="40"></label><label>Workflow<select name="workflow"><option value="">Todos</option>${[...new Set(runs.map(r => r.name))].map(name => `<option${workflow === name ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></label><button class="pill">Filtrar</button></form>${runTable(filtered)}`, { section: 'runs' });
}

export async function runDetail(client: GitHub, id: number, evidence: boolean) {
  const run = await client.run(id);
  if (!isCiRun(run)) return null;
  const [jobs, artifacts] = await Promise.all([client.jobs(id, run.run_attempt), client.artifacts(id)]);
  const rows = jobs.map(job => [`<details><summary>${esc(job.name)}</summary>${list((job.steps ?? []).map(step => `${esc(step.name)} · ${text(step.conclusion)}`))}</details>`, text(job.conclusion ?? job.status), date(job.started_at), duration(job.started_at, job.completed_at)]);
  return workspace(run.name, `<p>Commit ${link(`${github}/commit/${run.head_sha}`, short(run.head_sha))} · intento ${run.run_attempt} · ${date(run.updated_at)} · ${esc(run.conclusion ?? run.status)}</p>
  <h2>Jobs y entornos</h2>${table(['Job', 'Resultado', 'Inicio', 'Duración'], rows)}
  <h2>Informes y evidencias</h2><p>Si una suite (Rust, Bun, Python, API, Playwright, E2E Desktop, Chromium o WebKit) no publica JUnit en esta ejecución, solo se muestra el resultado del job o del paso. Consulta la ${link(docUrl('docs/TESTING.md'), 'estrategia QA')}.</p>
  ${artifacts.length ? list(artifacts.map(a => a.expired ? `${esc(a.name)} · caducado` : `${link(`${runUrl(id)}/report/${a.id}`, a.name)} · caduca ${date(a.expires_at)}${evidence ? ` · ${link(`${runUrl(id)}/artifact/${a.id}`, 'Descargar evidencias')}` : ''}`)) : notice('No hay artefactos autorizados disponibles para esta ejecución.')}`, { section: 'runs', current: '#' + id });
}

export async function reportIndex(client: GitHub, query: URLSearchParams) {
  const sources = (await client.runs()).filter(run => run.status === 'completed');
  const requested = Number(query.get('page'));
  const last = Math.max(1, Math.ceil(sources.length / 5));
  const page = Number.isSafeInteger(requested) ? Math.min(last, Math.max(1, requested)) : 1;
  const recent = sources.slice((page - 1) * 5, page * 5);
  const available = await Promise.all(recent.map(async run => ({ run, artifacts: await client.artifacts(run.id) })));
  const rows = available.flatMap(({ run, artifacts }) => artifacts.map(artifact => [
    artifact.expired ? esc(artifact.name) : link(`${runUrl(run.id)}/report/${artifact.id}`, artifact.name),
    link(runUrl(run.id), `${run.name} #${run.id}`), esc(short(run.head_sha)),
    artifact.expired ? 'Caducado' : 'Disponible', date(artifact.expires_at),
  ]));
  return workspace('Informes', `<div class="page-links">${link('/admin/actions?view=tendencias', 'Tendencias de pruebas')}</div>
    ${rows.length ? table(['Informe', 'Ejecución', 'Commit', 'Disponibilidad', 'Caducidad'], rows)
      : notice('No hay informes autorizados en este lote de ejecuciones.') }
    <nav class="page-links" aria-label="Páginas de informes">
      ${page > 1 ? link('/admin/reports?page=' + (page - 1), '← Anterior') : ''}<span>Lote ${page} de ${last}</span>
      ${page < last ? link('/admin/reports?page=' + (page + 1), 'Siguiente →') : ''}</nav>`, { section: 'reports' });
}

export async function selectedArtifact(client: GitHub, id: number, artifactId: number) {
  if (!isCiRun(await client.run(id))) return;
  return (await client.artifacts(id)).find(artifact => artifact.id === artifactId);
}

export async function reportDetail(client: GitHub, id: number, artifact: Artifact) {
  const data = await reports(client, artifact);
  const sections = data.map(file => `<section class="report"><h2>${esc(file.name)}</h2><p>${esc(Object.entries(file.totals).map(([key, value]) => `${key}: ${key === 'segundos' ? value.toFixed(2) : value}`).join(' · '))}</p>${table(['Prueba', 'Grupo', 'Resultado', 'Duración', 'Diagnóstico'], file.tests.map(test => [
    esc(test.name), esc(test.group), esc(test.result), esc(test.duration.toFixed(3) + ' s'), test.diagnostic ? `<details><summary>Ver error</summary><pre>${esc(test.diagnostic)}</pre></details>` : '—',
  ]))}</section>`).join('');
  return workspace(artifact.name, `<div class="page-links">${link(runUrl(id), 'Ver ejecución')} ${link(`${runUrl(id)}/report/${artifact.id}?format=json`, 'Exportar JSON')}</div>${sections || notice('Este artefacto no contiene informes JUnit.')}`,
    { section: 'reports', trail: [{ label: 'Ejecución #' + id, href: runUrl(id) }], current: artifact.name });
}
