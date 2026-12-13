import { expect, test } from 'bun:test';
import { strToU8, zipSync } from 'fflate';
import { hasSession, passwordHash, startSession } from '../src/auth';
import { GitHub } from '../src/github';
import { report, scenarios, snapshot } from '../src/qa';
import { handle } from '../src/server';
import { markdown } from '../src/view';

const origin = 'https://website.example.test';
const secret = 'ae'.repeat(32);
const password = 'ab'.repeat(24);
const env = { ADMIN_USER: 'admin', ADMIN_PASSWORD_HASH: await passwordHash(password), SESSION_SECRET: secret, WEBSITE_GITHUB_TOKEN: 'synthetic-only' };
const sha = 'a'.repeat(40);
const run = { id: 101, name: 'Core tests', path: '.github/workflows/core-tests.yml', head_sha: sha, head_branch: 'main', event: 'push',
  status: 'completed', conclusion: 'failure', run_attempt: 1, created_at: '2026-01-01T12:00:00Z', updated_at: '2026-01-01T12:02:00Z' };
const artifact = { id: 202, name: 'desktop-test-results', expired: false, size_in_bytes: 500, expires_at: '2026-01-14T12:00:00Z' };
const xml = '<testsuites><testsuite><testcase name="pass" time="1.25"/><testcase name="skip"><skipped/></testcase><testcase name="fail"><failure message="private diagnostic"/></testcase><testcase name="error"><error>setup</error></testcase></testsuite></testsuites>';
const feature = `# language: es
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

function fixture(nextSha = sha, markedText = 'DOCUMENTO PRIVADO', calls: string[] = []) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const key = url.pathname.replace('/repos/naravena/proyecta', '');
    calls.push(key);
    if (url.hostname.endsWith('.blob.core.windows.net')) {
      expect(new Headers(init?.headers).get('Authorization')).toBeNull();
      return new Response(new Uint8Array(zipSync({ 'desktop.xml': strToU8(xml) })));
    }
    if (key === '/commits') return Response.json([{ sha: nextSha, commit: { message: 'Test', committer: { date: '2026-01-01' } } }]);
    if (key.startsWith('/git/trees/')) return Response.json({ tree: [
      { type: 'blob', path: 'docs/STATUS.md' }, { type: 'blob', path: 'docs/qa/features/proyeccion.feature' },
    ] });
    if (key === '/contents/docs/STATUS.md' && url.searchParams.get('ref') === nextSha) return new Response('# ' + markedText);
    if (key === '/contents/docs/qa/features/proyeccion.feature') return new Response(feature);
    if (key === '/contents/docs/ROADMAP.md') {
      expect(new Headers(init?.headers).get('Authorization')).toBeNull();
      return new Response('### 1. Control LAN\n\n**Pendiente.**\n\nNOTA PRIVADA\n');
    }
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
async function request(path: string, cookie?: string, fetcher = fixture()) {
  return handle(new Request(origin + path, { headers: cookie ? { Cookie: cookie } : {} }), env, fetcher);
}
const signedCookie = async () => (await startSession(env)).split(';')[0];
function post(path: string, body: Record<string, string>, ip: string, site = origin, cookie = '') {
  return handle(new Request(origin + path, { method: 'POST', headers: { Origin: site, Cookie: cookie, 'CF-Connecting-IP': ip },
    body: new URLSearchParams(body) }), env);
}

test('Bloquea páginas y URLs privadas antes de consultar GitHub', async () => {
  const calls: string[] = [];
  for (const [path, status] of [
    ['/admin', 303], ['/admin/docs?doc=AGENTS.md', 303], ['/admin/qa?id=QA-PRO-001', 303], ['/admin/actions/101', 303],
    ['/admin/actions/101/report/202?format=json', 401], ['/admin/actions/101/artifact/202', 401], ['/admin/api/docs', 401],
  ] as const) {
    const response = await request(path, undefined, fixture(sha, 'privado', calls));
    expect(response.status).toBe(status);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  }
  expect(calls).toEqual([]);
});

test('Valida credenciales, caducidad, cierre y límite de intentos en servidor', async () => {
  expect((await post('/admin/login', { user: 'admin', password }, 'test-other-origin', 'https://other.invalid')).status).toBe(403);
  const login = await post('/admin/login', { user: 'admin', password, next: '//other.invalid' }, 'test-login');
  expect(login.status).toBe(303);
  expect(login.headers.get('Location')).toBe('/admin');
  const cookie = login.headers.get('Set-Cookie')!;
  expect(cookie).toMatch(/Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=14400/);
  const tok = cookie.split(';')[0];
  const logout = await post('/admin/logout', {}, 'test-login', origin, tok);
  expect(logout.headers.get('Set-Cookie')).toContain('Max-Age=0');
  expect(await hasSession(new Request(origin, { headers: { Cookie: tok } }), env, Date.now() + 14_401_000)).toBe(false);
  expect(await hasSession(new Request(origin, { headers: { Cookie: tok + 'bad' } }), env)).toBe(false);
  for (let attempt = 0; attempt < 5; attempt++) {
    expect((await post('/admin/login', { user: 'admin', password: 'cd'.repeat(24) }, 'test-rate')).status).toBe(401);
  }
  expect((await post('/admin/login', { user: 'admin', password }, 'test-rate')).status).toBe(429);
});

test('Consulta Markdown y Gherkin del commit integrado sin incluirlos en el área pública', async () => {
  const cookie = await signedCookie();
  expect(await (await request('/admin/docs', cookie)).text()).toContain('DOCUMENTO PRIVADO');
  const updated = await request('/admin/docs', cookie, fixture('b'.repeat(40), 'NUEVO COMMIT'));
  expect(await updated.text()).toContain('NUEVO COMMIT');
  const qa = await request('/admin/qa?status=automatizada&level=componente&priority=P0&domain=proyeccion&q=QA-PRO', cookie);
  expect(await qa.text()).toContain('1 de 1 escenarios');
  expect(await (await request('/admin/qa?id=QA-PRO-001', cookie)).text()).toContain('Ejemplos:');
  const news = await (await request('/novedades')).text();
  expect(news).toContain('Control LAN');
  expect(news).toContain('Versión pública');
  expect(news).not.toMatch(/NOTA PRIVADA|Borrador privado|DOCUMENTO PRIVADO/);
});

test('Conserva estados JUnit y exporta solo el artefacto autorizado', async () => {
  const cookie = await signedCookie();
  const response = await request('/admin/actions/101/report/202?format=json', cookie);
  expect(response.status).toBe(200);
  expect(response.headers.get('Content-Disposition')).toBe('attachment; filename="qa-202.json"');
  expect(await response.json()).toMatchObject({ reports: [{ totals: { correctos: 1, fallidos: 1, errores: 1, omitidos: 1, segundos: 1.25 } }] });
  expect((await request('/admin/actions/101/report/203', cookie)).status).toBe(410);
  expect((await request('/admin/actions/101/report/204', cookie)).status).toBe(404);
  expect((await request('/admin/actions/101/artifact/202', cookie)).status).toBe(403);
  const exported = await handle(new Request(origin + '/admin/actions/101/artifact/202', { headers: { Cookie: cookie } }),
    { ...env, ALLOW_QA_EVIDENCE: 'true' }, fixture());
  expect(exported.headers.get('Content-Type')).toBe('application/zip');
});

test('Genera snapshot compacto atribuible sin duplicar diagnósticos', async () => {
  const result = await snapshot(new GitHub('synthetic-only', fixture()), run, '2026-01-01T12:04:00Z');
  expect(result.run.head_sha).toBe(sha);
  expect(result.jobs[0].name).toBe('Windows');
  expect(result.reports[0].totals?.errores).toBe(1);
  expect(result.reports[1].unavailable).toBe(true);
  expect(JSON.stringify(result)).not.toContain('private diagnostic');
});

test('Sanea Markdown y conserva anclas, pasos y enlaces a código', () => {
  const rendered = markdown('# Ámbito\n# Ámbito\n<script>alert(1)</script>\n[Guía](TESTING.md#ci)\n[x](javascript:alert(1))',
    'docs/STATUS.md', sha, new Set(['docs/TESTING.md']));
  expect(rendered.index).toContain('#ámbito-1');
  expect(rendered.html).toContain('/admin/docs?doc=docs%2FTESTING.md');
  expect(rendered.html).not.toMatch(/<script|javascript:/i);
  expect(scenarios(feature.replaceAll('\n', '\r\n'), 'proyeccion')[0].body).toContain('| sí |');
  expect(() => report('<!DOCTYPE anything><testsuites/>')).toThrow();
});
