import { expect, test } from 'bun:test';
import { handleAdmin } from '../functions/admin/[[path]]';
import { passwordHash } from '../../website/src/auth';

test('el estilo del backoffice se incluye en la web compilada', async () => {
  expect(await Bun.file('apps/ensayo/web/assets/site.css').text()).toBe(await Bun.file('apps/website/public/assets/site.css').text());
});

test('Pages habilita el rechazo seguro de redirecciones', async () => {
  expect(await Bun.file('apps/ensayo/wrangler.toml').text()).toContain('fetch_redirect_error');
});

test('backoffice de Ensayo exige sesión y restringe las rutas', async () => {
  const env = { ADMIN_USER: 'owner', ADMIN_PASSWORD_HASH: await passwordHash('a'.repeat(48)), SESSION_SECRET: 'b'.repeat(64),
    PLATFORM_ADMIN_TOKEN: 'c'.repeat(64), PLATFORM_API_BASE: 'https://api.example/v1',
    PLATFORM_WEB_USER:'support', PLATFORM_WEB_PASSWORD_HASH:await passwordHash('d'.repeat(48)), PLATFORM_WEB_SESSION_SECRET:'e'.repeat(64) };
  const request = (path: string, init?: RequestInit) => new Request('https://ensayo.example' + path, init);
  const unauth = await handleAdmin(request('/admin/churches'), env);
  expect(unauth.status).toBe(200);
  expect(await unauth.text()).toContain('/admin/churches/devices/login');
  const login = await handleAdmin(request('/admin/churches/devices/login', { method: 'POST', headers: { origin: 'https://ensayo.example', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ user: 'support', password: 'd'.repeat(48) }) }), env);
  expect(login.status).toBe(303);
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  const fetcher = async (_url: string | URL | Request, init?: RequestInit) => {
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ' + env.PLATFORM_ADMIN_TOKEN);
    return Response.json({ total: 1, workspaces: [{ id: '1', name: 'Iglesia', status: 'active', members: [] }] });
  };
  const page = await handleAdmin(request('/admin/churches', { headers: { cookie } }), env, fetcher as typeof fetch);
  expect(await page.text()).toContain('Iglesia');
  expect(page.headers.get('cache-control')).toContain('no-store');
  expect((await handleAdmin(request('/admin/docs', { headers: { cookie } }), env)).status).toBe(404);
  expect((await handleAdmin(request('/admin/churches/devices/unknown', { headers: { cookie } }), env)).status).toBe(404);
});

test('service worker no intercepta rutas administrativas', async () => {
  const sw = await Bun.file('apps/ensayo/web/sw.js').text();
  let fetchHandler: (event: unknown) => void = () => { throw new Error('No fetch handler'); };
  const self = { registration: { scope: 'https://ensayo.example/' }, PUBLIC_ASSETS: ['./index.html'], addEventListener(type: string, handler: (event: unknown) => void) { if (type === 'fetch') fetchHandler = handler; } };
  new Function('self', 'importScripts', sw)(self, () => {});
  for (const path of ['/admin', '/admin/', '/admin/churches', '/admin/churches/devices?userId=synthetic', '/admin/actions/101/artifact/202']) {
    let intercepted = false;
    fetchHandler({ request: { method: 'GET', url: 'https://ensayo.example' + path, mode: 'navigate', headers: new Headers() }, respondWith() { intercepted = true; } });
    expect(intercepted).toBe(false);
  }
});
