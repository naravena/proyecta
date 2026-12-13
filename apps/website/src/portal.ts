import { GitHub, github, isCiRun, isDoc, type Artifact } from './github';
import { readSnapshot, reports, scenarios } from './qa';
import { docUrl, esc, layout, link, list, markdown, releasesView, roadmapHeadings, runUrl, short, sourceUrl, table } from './view';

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
  return layout('Estado del proyecto', `
  <p>${link(docUrl('docs/STATUS.md'), 'Estado vigente') } · ${link(docUrl('docs/ROADMAP.md'), 'Funciones pendientes')} · ${link(docUrl('docs/STAGING.md'), 'Aceptación física')}</p>
  <h2>Funciones pendientes</h2>${pending.length ? list(pending.map(block => esc(block.title))) : notice('Consulta el estado de cada entrega en la hoja de ruta.')}
  <h2>Commits en main</h2>${list(commits.map(c => `${link(`${github}/commit/${c.sha}`, short(c.sha))} · ${date(c.commit.committer.date)} · ${esc(c.commit.message.split('\n')[0])}`))}
  <h2>Versiones publicadas</h2>${releasesView(releases)}
  <h2>Últimas ejecuciones</h2>${runTable(runs.slice(0, 10))}
  <h2>Calidad</h2>${coverage ? `<p>Cobertura de automatización: ${esc(coverage)}</p>` : ''}<p>${link('/admin/qa', 'Cobertura de automatización y escenarios') } · ${link('/admin/actions?view=tendencias', 'Métricas de ejecución por workflow')}</p>`, true);
}

function runTable(runs: Awaited<ReturnType<GitHub['runs']>>) {
  return runs.length ? table(['Workflow', 'Commit', 'Fecha', 'Resultado'], runs.map(run => [
    link(runUrl(run.id), run.name), esc(short(run.head_sha)), date(run.created_at), esc(run.conclusion ?? run.status),
  ])) : notice('No hay ejecuciones para estos filtros.');
}

export async function documentation(client: GitHub, query: URLSearchParams) {
  const sha = query.get('sha') ?? (await client.commits())[0]?.sha;
  if (!sha || !/^[a-f0-9]{40}$/.test(sha)) return null;
  const docs = (await client.documents(sha)).filter(isDoc);
  const path = query.get('doc') ?? 'docs/STATUS.md';
  if (!docs.includes(path)) return null;
  const source = await client.file(path, sha);
  const article = markdown(source, path, sha, new Set(docs));
  const q = (query.get('q') ?? '').trim().slice(0, 100);
  const needle = q.toLocaleLowerCase('es');
  const matches: string[] = [];
  if (needle) {
    for (let offset = 0; offset < docs.length && offset < 42; offset += 5) {
      const batch = await Promise.all(docs.slice(offset, Math.min(offset + 5, 42)).map(async file => {
        if (file.toLowerCase().includes(needle)) return file;
        const body = file === path ? source : await client.file(file, sha);
        return body.toLocaleLowerCase('es').includes(needle) ? file : null;
      }));
      matches.push(...batch.filter(file => file !== null));
    }
  }
  const docList = (paths: string[]) => list(paths.map(file => link(docUrl(file, sha), file)));
  return layout('Documentación', `<form class="filters"><input type="hidden" name="sha" value="${sha}"><input type="hidden" name="doc" value="${esc(path)}"><label>Buscar en Markdown<input type="search" name="q" value="${esc(q)}" maxlength="100"></label><button class="pill">Buscar</button></form>
  ${q ? `<h2>Resultados de búsqueda</h2>${matches.length ? docList(matches) : notice('Sin coincidencias.')}${docs.length > 42 ? '<p>Se consultaron los primeros 42 documentos.</p>' : ''}` : ''}
  <div class="doc-layout"><aside aria-label="Documentos"><h2>Documentos</h2>${docList(docs)}</aside><article><p class="label">${esc(path)} · ${link(sourceUrl(path, sha), short(sha))}</p><details open><summary>Índice</summary>${article.index}</details><div class="scroll">${article.html}</div></article></div>`, true);
}

export async function quality(client: GitHub, query: URLSearchParams) {
  const sha = (await client.commits())[0].sha;
  const files = (await client.documents(sha)).filter(path => path.endsWith('.feature'));
  const all: ReturnType<typeof scenarios> = [];
  for (let offset = 0; offset < files.length; offset += 5) {
    all.push(...(await Promise.all(files.slice(offset, offset + 5).map(async file =>
      scenarios(await client.file(file, sha), file.split('/').pop()!.replace('.feature', ''))))).flat());
  }
  const selected = all.find(item => item.id === query.get('id'));
  if (query.has('id') && !selected) return null;
  if (selected) {
    const refs = selected.refs.map(ref => link(sourceUrl(ref.split(' :: ')[0], sha), ref));
    return layout(selected.id, `<p>${link('/admin/qa', '← Catálogo')}</p><h2>${esc(selected.title)}</h2><p>${[selected.domain, selected.priority, selected.level, selected.status].map(esc).join(' · ')}</p><pre>${esc(selected.body)}</pre><h2>Referencias</h2>${list([link(sourceUrl(`docs/qa/features/${selected.domain}.feature`, sha), 'Escenario en GitHub'), ...refs])}`, true);
  }
  const filters = [['domain', 'Dominio'], ['priority', 'Prioridad'], ['level', 'Nivel'], ['status', 'Estado']] as const;
  const q = (query.get('q') ?? '').slice(0, 120);
  const filtered = all.filter(s => filters.every(([key]) => !query.get(key) || query.get(key) === s[key]) &&
    `${s.id} ${s.title} ${s.body}`.toLocaleLowerCase('es').includes(q.toLocaleLowerCase('es')));
  const totals = [...new Set(all.map(s => s.status))].sort().map(status =>
    `${status}: ${all.filter(s => s.status === status).length}`).join(' · ');
  return layout('Quality Center', `
  <p>${link(docUrl('docs/qa/TRACEABILITY.md', sha), 'Matriz de trazabilidad')} · ${link(docUrl('docs/qa/TECHNICAL.md', sha), 'Inventario técnico')} · ${link(docUrl('docs/MINIMUM-TESTS.md', sha), 'Pruebas físicas')}</p>
  <h2>Cobertura de automatización</h2><p>${esc(totals)}. Estos recuentos no son cobertura de código ni resultados de ejecución. La aceptación física se registra por separado.</p>
  <p>Cobertura de código: no se presupone a partir de JUnit. ${link('/admin/actions', 'Consultar resultados y omisiones de CI')}.</p>
  <form class="filters"><label>Buscar ID, pasos o título<input type="search" name="q" maxlength="120" value="${esc(q)}"></label>${filters.map(([key, label]) => `<label>${label}<select name="${key}"><option value="">Todos</option>${[...new Set(all.map(s => s[key]))].sort().map(value => `<option value="${esc(value)}"${query.get(key) === value ? ' selected' : ''}>${esc(value)}</option>`).join('')}</select></label>`).join('')}<button class="pill">Filtrar</button></form>
  <p>${filtered.length} de ${all.length} escenarios · ${short(sha)}</p>${table(['Escenario', 'Dominio', 'Prioridad', 'Nivel', 'Estado'], filtered.map(s => [link(`/admin/qa?id=${s.id}`, `${s.id} · ${s.title}`), ...[s.domain, s.priority, s.level, s.status].map(esc)]))}`, true);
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
  return layout('GitHub Actions', `<p>${link('/admin/actions?view=tendencias', 'Ver tendencias de ejecución')}</p>${trend}
  <form class="filters"><label>Commit<input name="commit" value="${esc(commit)}" maxlength="40"></label><label>Workflow<select name="workflow"><option value="">Todos</option>${[...new Set(runs.map(r => r.name))].map(name => `<option${workflow === name ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></label><button class="pill">Filtrar</button></form>${runTable(filtered)}`, true);
}

export async function runDetail(client: GitHub, id: number, evidence: boolean) {
  const run = await client.run(id);
  if (!isCiRun(run)) return null;
  const [jobs, artifacts] = await Promise.all([client.jobs(id, run.run_attempt), client.artifacts(id)]);
  const rows = jobs.map(job => [`<details><summary>${esc(job.name)}</summary>${list((job.steps ?? []).map(step => `${esc(step.name)} · ${text(step.conclusion)}`))}</details>`, text(job.conclusion ?? job.status), date(job.started_at), duration(job.started_at, job.completed_at)]);
  return layout(run.name, `<p>Commit ${link(`${github}/commit/${run.head_sha}`, short(run.head_sha))} · intento ${run.run_attempt} · ${date(run.updated_at)} · ${esc(run.conclusion ?? run.status)}</p>
  <h2>Jobs y entornos</h2>${table(['Job', 'Resultado', 'Inicio', 'Duración'], rows)}
  <h2>Informes y evidencias</h2><p>Si una suite (Rust, Bun, Python, API, Playwright, E2E Desktop, Chromium o WebKit) no publica JUnit en esta ejecución, solo se muestra el resultado del job o del paso. Consulta la ${link(docUrl('docs/TESTING.md'), 'estrategia QA')}.</p>
  ${artifacts.length ? list(artifacts.map(a => a.expired ? `${esc(a.name)} · caducado` : `${link(`${runUrl(id)}/report/${a.id}`, a.name)} · caduca ${date(a.expires_at)}${evidence ? ` · ${link(`${runUrl(id)}/artifact/${a.id}`, 'Descargar evidencias')}` : ''}`)) : notice('No hay artefactos autorizados disponibles para esta ejecución.')}`, true);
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
  return layout(artifact.name, `<p>${link(runUrl(id), '← Ejecución')} · ${link(`${runUrl(id)}/report/${artifact.id}?format=json`, 'Exportar JSON')}</p>${sections || notice('Este artefacto no contiene informes JUnit.')}`, true);
}
