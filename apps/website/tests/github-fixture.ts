import { strToU8, zipSync } from 'fflate';

export const sha = 'a'.repeat(40);
export const run = { id: 101, name: 'Core tests', path: '.github/workflows/core-tests.yml', head_sha: sha, head_branch: 'main', event: 'push',
  status: 'completed', conclusion: 'failure', run_attempt: 1, created_at: '2026-01-01T12:00:00Z', updated_at: '2026-01-01T12:02:00Z' };
const artifact = { id: 202, name: 'desktop-test-results', expired: false, size_in_bytes: 500, expires_at: '2026-01-14T12:00:00Z' };
const xml = '<testsuites><testsuite><testcase name="pass" time="1.25"/><testcase name="skip"><skipped/></testcase><testcase name="fail"><failure message="private diagnostic"/></testcase><testcase name="error"><error>setup</error></testcase></testsuite></testsuites>';
export const feature = `# language: es
Característica: Proyección
  @QA-PRO-001 @P0 @componente @automatizada
  Esquema del escenario: Función
    # Prueba: crates/core-engine/src/lib.rs :: test
    Dada una prueba <dato>
    Cuando ocurre
    Entonces termina

    Ejemplos:
      | dato |
      | sí |
`;

export function fixture(nextSha = sha, markedText = 'DOCUMENTO PRIVADO', calls: string[] = [], publicOnly = false) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const key = url.pathname.replace('/repos/naravena/proyecta', '');
    calls.push(key);
    if (publicOnly && new Headers(init?.headers).has('Authorization')) throw new Error('Public source received Authorization');
    if (url.hostname.endsWith('.blob.core.windows.net')) {
      if (new Headers(init?.headers).has('Authorization')) throw new Error('Authorization forwarded to archive host');
      return new Response(new Uint8Array(zipSync({ 'desktop.xml': strToU8(xml) })));
    }
    if (key === '/commits') return Response.json([{ sha: nextSha, commit: { message: 'Test', committer: { date: '2026-01-01' } } }]);
    if (key.startsWith('/git/trees/')) return Response.json({ tree: [
      { type: 'blob', path: 'docs/STATUS.md' }, { type: 'blob', path: 'docs/qa/features/proyeccion.feature' },
      { type: 'blob', path: 'docs/ROADMAP.md' }, { type: 'blob', path: 'docs/qa/TRACEABILITY.md' },
      { type: 'blob', path: 'docs/qa/TECHNICAL.md' },
    ] });
    if (key === '/contents/docs/STATUS.md' && url.searchParams.get('ref') === nextSha) return new Response('# ' + markedText + '\n\n## Estado técnico\n\n```ts\nconst ready = true;\n```');
    if (key === '/contents/docs/qa/features/proyeccion.feature') return new Response(feature);
    if (key === '/contents/docs/ROADMAP.md') {
      return new Response('### 1. Control LAN\n\n**Pendiente.**\n\nNOTA PRIVADA\n');
    }
    if (key === '/contents/docs/qa/TRACEABILITY.md') return new Response('# Matriz\n\n| ID | Resultado |\n| --- | --- |\n| QA-PRO-001 | Correcto |');
    if (key === '/contents/docs/qa/TECHNICAL.md') return new Response('# Inventario');
    if (key === '/actions/runs') return Response.json({ workflow_runs: [run] });
    if (key === '/releases') return Response.json([{ draft: true, name: 'Borrador privado' }, {
      draft: false, name: 'Versión pública', tag_name: 'synthetic-v1', published_at: '2026-01-01', assets: [],
    }]);
    if (key === '/actions/runs/101') return Response.json(run);
    if (key === '/actions/runs/101/attempts/1/jobs') return Response.json({ jobs: [{ id: 98, name: 'Windows', conclusion: 'failure' }] });
    if (key === '/actions/runs/101/artifacts') return Response.json({ artifacts: [artifact,
      { ...artifact, id: 203, expired: true }, { ...artifact, id: 204, name: 'unapproved' }] });
    if (key === '/actions/artifacts/202/zip') return new Response(null, { status: 302, headers: { Location: 'https://example.blob.core.windows.net/report' } });
    return new Response(null, { status: 404 });
  }) as typeof fetch;
}
