import { expect, test } from 'bun:test';
import { feature, fixture, run, sha } from './github-fixture';
import { hasSession, passwordHash, startSession } from '../src/auth';
import { GitHub } from '../src/github';
import { report, scenarios, snapshot } from '../src/qa';
import { handle } from '../src/server';
import { markdown } from '../src/view';

const origin = 'https://website.example.test';
const secret = 'ae'.repeat(32);
const password = 'ab'.repeat(24);
const env = { ADMIN_USER: 'admin', ADMIN_PASSWORD_HASH: await passwordHash(password), SESSION_SECRET: secret, WEBSITE_GITHUB_TOKEN: 'synthetic-only' };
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
    ['/admin', 303], ['/admin/search?q=privado', 303], ['/admin/traceability', 303], ['/admin/reports', 303], ['/admin/roadmap', 303], ['/admin/docs?doc=AGENTS.md', 303], ['/admin/qa?id=QA-PRO-001', 303], ['/admin/actions/101', 303],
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
  const news = await (await request('/novedades', undefined, fixture(sha, '', [], true))).text();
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

test('Navega y busca documentos y escenarios dentro del espacio privado', async () => {
  const cookie = await signedCookie();
  const search = await request('/admin/search?q=proyecci%C3%B3n', cookie, fixture(sha, 'Proyección'));
  expect(search.headers.get('Cache-Control')).toBe('private, no-store');
  const results = await search.text();
  expect(results).toContain('docs/STATUS.md');
  expect(results).toContain('QA-PRO-001');
  const docs = await (await request('/admin/docs', cookie)).text();
  expect(docs).toContain('Árbol de documentación');
  expect(docs).toContain('rel="next"');
  expect(docs).toContain('syntax-keyword');
  const scenario = await (await request('/admin/qa?id=QA-PRO-001', cookie)).text();
  expect(scenario).toContain('<span class="syntax-keyword">Dada</span>');
  expect(scenario).toContain('&lt;dato&gt;');
  expect(await (await request('/admin/traceability', cookie)).text()).toContain('QA-PRO-001');
  expect(await (await request('/admin/roadmap', cookie)).text()).toContain('NOTA PRIVADA');
  expect(await (await request('/admin/reports', cookie)).text()).toContain('/admin/actions/101/report/202');
  const landingNews = await (await request('/novedades', undefined, fixture(sha, '', [], true))).text();
  expect(landingNews).not.toContain('workspace.css');
  expect(landingNews).not.toContain('NOTA PRIVADA');
});

test('Backoffice privado consulta iglesias y entrega la clave temporal solo en la respuesta del reset', async () => {
  const cookie = await signedCookie();
  const ws = 'a4d1f232-7215-4eab-b687-7cb7f9199e11', user = 'be1c8b87-1d3e-4d94-970c-8d0d4375fa01';
  const supportPassword='cd'.repeat(24);
  const adminEnv = {...env, PLATFORM_API_BASE:'https://synthetic.example.test/v1', PLATFORM_ADMIN_TOKEN:'ef'.repeat(32),
    PLATFORM_WEB_USER:'support',PLATFORM_WEB_PASSWORD_HASH:await passwordHash(supportPassword),PLATFORM_WEB_SESSION_SECRET:'bd'.repeat(32)};
  const calls: string[] = [];
  const fake = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(String(input));
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ' + adminEnv.PLATFORM_ADMIN_TOKEN);
    if (String(input).endsWith('/platform/reset')) return Response.json({temporaryPassword:'123456789012345'});
    return Response.json({total:1,workspaces:[{id:ws,name:'Iglesia <sintética>',status:'active',members:[{userId:user,name:'Miembro <prueba>',role:'admin',status:'active'}]}]});
  }) as typeof fetch;
  const get = (cookieValue = '') => handle(new Request(origin+'/admin/churches',{headers:{Cookie:cookieValue}}),adminEnv,fake);
  expect((await get()).status).toBe(200);
  expect(await (await get(cookie)).text()).not.toContain('Iglesia &lt;sintética&gt;');
  expect(calls).toHaveLength(0);
  const support=await handle(new Request(origin+'/admin/churches/devices/login',{method:'POST',
    headers:{Origin:origin,Cookie:cookie},body:new URLSearchParams({user:'support',password:supportPassword})}),adminEnv,fake);
  expect(support.status).toBe(303);
  const page = await get(support.headers.get('Set-Cookie')!.split(';')[0]);const html=await page.text();
  expect(page.status).toBe(200);expect(html).toContain('Iglesia &lt;sintética&gt;');expect(html).toContain('Miembro &lt;prueba&gt;');expect(html).not.toContain(adminEnv.PLATFORM_ADMIN_TOKEN);
  const postReset = (site:string) => handle(new Request(origin+'/admin/churches/reset',{method:'POST',headers:{Origin:site,Cookie:cookie},body:new URLSearchParams({workspaceId:ws,userId:user,operationId:crypto.randomUUID()})}),adminEnv,fake);
  expect((await postReset('https://other.invalid')).status).toBe(403);
  const result=await postReset(origin);expect(result.status).toBe(405);expect(await result.text()).not.toContain('123456789012345');
  expect(calls.some(url=>url.endsWith('/platform/reset'))).toBe(false);
  expect(await (await get(cookie)).text()).not.toContain('123456789012345');
});

test('Soporte de dispositivos exige una sesión separada y una revocación confirmada',async()=>{
  const ws='a4d1f232-7215-4eab-b687-7cb7f9199e11',user='be1c8b87-1d3e-4d94-970c-8d0d4375fa01',device=crypto.randomUUID();
  const query='?'+new URLSearchParams({workspaceId:ws,userId:user});
  const path='/admin/churches/devices';
  const supportPassword='cd'.repeat(24);
  const supportEnv={...env,PLATFORM_API_BASE:'https://synthetic.example.test/v1',PLATFORM_ADMIN_TOKEN:'ef'.repeat(32),
    PLATFORM_WEB_USER:'support',PLATFORM_WEB_PASSWORD_HASH:await passwordHash(supportPassword),PLATFORM_WEB_SESSION_SECRET:'bd'.repeat(32)};
  const calls:string[]=[];
  const fake=(async(input:RequestInfo|URL,init?:RequestInit)=>{
    calls.push(`${init?.method ?? 'GET'} ${input}`);
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer '+supportEnv.PLATFORM_ADMIN_TOKEN);
    if(String(input).endsWith('/platform/reset')) return Response.json({temporaryPassword:'123456789012345'});
    if(init?.method==='POST' && String(input).endsWith('/members')) return Response.json({userId:user,displayName:'Integrante'});
    return Response.json({version:1,canRemove:true,canResetPassword:true,devices:[{id:device,label:'Portátil <privado>',active:true}]});
  }) as typeof fetch;
  const send=(destination:string,cookie:string,body?:Record<string,string>)=>handle(new Request(origin+destination,{
    method:body?'POST':'GET',headers:{Cookie:cookie,Origin:origin},body:body?new URLSearchParams(body):undefined,
  }),supportEnv,fake);
  const portal=await signedCookie();
  expect(await (await send(path+query,portal)).text()).not.toContain('Portátil');
  await send(path+'/revoke'+query,portal,{deviceId:device,confirm:'yes'});
  await send(path+'/reset'+query,portal,{operationId:crypto.randomUUID(),confirm:'yes'});
  expect(calls).toHaveLength(0);
  const login=await send(path+'/login'+query,portal,{user:'support',password:supportPassword});
  expect(login.status).toBe(303);
  const support=login.headers.get('Set-Cookie')!.split(';')[0];
  expect(support).toStartWith('__Host-proyecta_device_support=');
  expect((await send('/admin/docs',support)).status).toBe(303);
  for (const resource of ['/admin/actions/101/report/202?format=json', '/admin/actions/101/artifact/202']) {
    const denied = await send(resource, support);
    expect(denied.status).toBe(401);
    expect(denied.headers.get('Cache-Control')).toBe('private, no-store');
  }
  const churchSession = await handle(new Request(origin + '/admin/docs', {
    headers: { Authorization: 'Bearer synthetic-church-session' },
  }), supportEnv, fake);
  expect(churchSession.status).toBe(303);
  expect(calls).toHaveLength(0);
  const response=await send(path+query,support);
  const content=await response.text();
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  expect(content).toContain('Portátil &lt;privado&gt;');
  expect(content).not.toContain(supportEnv.PLATFORM_ADMIN_TOKEN);
  expect((await send(path+'/revoke'+query,support,{deviceId:device})).status).toBe(400);
  expect(calls).toHaveLength(1);
  expect((await send(path+'/revoke'+query,support,{deviceId:device,confirm:'yes'})).status).toBe(303);
  expect(calls[1]).toEndWith(`/workspaces/${ws}/members/${user}/devices/${device}`);
  expect(calls[1]).toStartWith('DELETE ');
  expect((await send(path+'/reset'+query,support,{operationId:crypto.randomUUID()})).status).toBe(400);
  const reset=await send(path+'/reset'+query,support,{operationId:crypto.randomUUID(),confirm:'yes'});
  expect(await reset.text()).toContain('123456789012345');
  expect(reset.headers.get('Cache-Control')).toContain('no-store');
  expect((await send(path+'/add'+query,support,{operationId:crypto.randomUUID(),displayName:'Integrante'})).status).toBe(303);
  expect((await send(path+'/rename'+query,support,{version:'1',displayName:'Integrante editado'})).status).toBe(303);
  expect((await send(path+'/remove'+query,support,{})).status).toBe(400);
  expect((await send(path+'/remove'+query,support,{confirm:'yes'})).status).toBe(303);
  expect(calls.slice(-3).map(call=>call.split(' ')[0])).toEqual(['POST','PATCH','DELETE']);
  const logout = await send(path + '/logout' + query, `${portal}; ${support}`, {});
  expect(logout.headers.get('Set-Cookie')).toMatch(/^__Host-proyecta_device_support=.+Max-Age=0/);
  expect(await hasSession(new Request(origin, { headers: { Cookie: portal } }), supportEnv)).toBe(true);
});
