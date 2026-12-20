// Suite TDD independiente: requiere implementar las vistas y el adaptador LAN web.
// El servidor LAN se intercepta en Playwright; no prueba HTTPS -> HTTP ni CORS real.
import { webkit, devices } from 'playwright';
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSuite, withCleanup } from './support/runner.mjs';
import { startPwaServer } from './support/server.mjs';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../web');
const key = '0123456789abcdef0123456789abcdef'; // Credencial sintética, nunca válida fuera de la prueba.
const host = 'http://192.168.10.20:8080';
const id = '11111111-1111-4111-8111-111111111111';

function snapshot() {
  return {
    version: 1, songs: [], serviceName: 'Ensayo de prueba', serviceDate: '',
    theme: {}, projectionHistory: [], bibleModules: [], preview: null,
    live: { entryId: id, slideIndex: 0 }, blankMode: 'none', alert: null,
    service: [{ id, kind: 'song', title: 'Canción sintética', key: 'C', chords: 'C G', notes: 'Nota privada de escenario',
      slides: [
        { id: '22222222-2222-4222-8222-222222222222', label: 'Verso', body: 'Primera línea', chordsBody: '[C]Primera [G]línea' },
        { id: '33333333-3333-4333-8333-333333333333', label: 'Coro', body: 'Segunda línea', chordsBody: '[F]Segunda línea' },
      ] }],
  };
}

async function scenario(role, callback) {
  await withCleanup(async (defer) => {
    const server = await startPwaServer(webRoot, () => 0);
    defer(() => server.close());
    const browser = await webkit.launch();
    defer(() => browser.close());
    const context = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
    defer(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(4000);
    const state = snapshot();
    const actions = [];
    const attempts = [];
    let disconnected = false;
    await page.route(`${host}/**`, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (disconnected) return route.abort('failed');
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (url.searchParams.get('role') !== role || url.searchParams.get('key') !== key) return route.fulfill({ status: 403, headers });
      if (url.pathname === '/api/action') {
        attempts.push(request.method());
        if (role !== 'remote') return route.fulfill({ status: 403, headers });
        const action = request.postDataJSON();
        actions.push(action);
        if (action.type === 'step_live') state.live.slideIndex = Math.max(0, Math.min(1, state.live.slideIndex + action.delta));
        if (action.type === 'set_blank') state.blankMode = action.blank ? 'black' : 'none';
        state.version++;
      } else if (url.pathname !== '/api/state') return route.fulfill({ status: 404, headers });
      const response = structuredClone(state);
      if (role === 'remote') response.service.forEach(entry => { entry.notes = ''; });
      return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(response) });
    });
    await page.goto(server.baseUrl);
    await page.waitForFunction(() => !document.querySelector('.startup'));
    await page.locator('[data-tab="connect"]').click();
    await page.locator('#lan-url').fill(`${host}/?role=${role}&key=${key}`);
    await page.locator('[data-action="connect-lan"]').click();
    await callback({ page, actions, attempts, disconnect: () => { disconnected = true; }, reconnect: () => { disconnected = false; } });
  });
}

const cases = [
  {
    name: 'iPhone WebKit: rechaza enlaces públicos o alterados sin enviar solicitudes',
    fn: async () => {
    await withCleanup(async (defer) => {
      const server = await startPwaServer(webRoot, () => 0); defer(() => server.close());
      const browser = await webkit.launch(); defer(() => browser.close());
      const page = await browser.newPage({ ...devices['iPhone 13'], serviceWorkers: 'block' });
      await page.goto(server.baseUrl);
      const result = await page.evaluate(async () => {
        const { connect } = await import('/lan-web.js');
        let requests = 0;
        window.fetch = async () => { requests++; throw new Error('No debe enviar solicitudes'); };
        const invalid = [
          'http://8.8.8.8/?role=remote&key=0123456789abcdef0123456789abcdef',
          'http://192.168.1.1/?role=stage&key=0123456789abcdef0123456789abcdef&key=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          'http://user:pass@192.168.1.1/?role=remote&key=0123456789abcdef0123456789abcdef',
          'http://192.168.1.1/?role=admin&key=0123456789abcdef0123456789abcdef',
        ];
        let rejected = 0;
        for (const url of invalid) { try { await connect(url); } catch { rejected++; } }
        return { rejected, requests };
      });
      assert.deepEqual(result, { rejected: 4, requests: 0 });
    });
  } },
  {
    name: 'iPhone WebKit: control avanza y restaura pantalla negra',
    fn: () => scenario('remote', async ({ page, actions }) => {
    await page.locator('[data-tab="live"]').click();
    await page.locator('.remote-stage-screen').filter({ hasText: 'Primera línea' }).waitFor();
    await page.locator('[data-action="remote-next"]').click();
    await page.locator('.remote-stage-screen').filter({ hasText: 'Segunda línea' }).waitFor();
    await page.locator('[data-action="remote-toggle-blank"]').click();
    await page.locator('.remote-stage-screen').filter({ hasText: 'Pantalla negra activa' }).waitFor();
    await page.locator('[data-action="remote-toggle-blank"]').click();
    await page.locator('.remote-stage-screen').filter({ hasText: 'Segunda línea' }).waitFor();
    assert.deepEqual(actions, [{ type: 'step_live', delta: 1 }, { type: 'set_blank', blank: true }, { type: 'set_blank', blank: false }]);
    assert.equal((await page.content()).includes(key), false, 'La clave no debe aparecer en el DOM');
    assert.equal((await page.content()).includes('Nota privada de escenario'), false);
  }) },
  {
    name: 'iPhone WebKit: visor escenario muestra acordes y no envía órdenes',
    fn: () => scenario('stage', async ({ page, actions, attempts }) => {
    await page.locator('[data-tab="viewer"]').click();
    await page.locator('[data-viewer-output="stage"]').click();
    const current = page.locator('.viewer-stage-current');
    await current.waitFor();
    assert.equal((await current.locator('.stage-lyric').allTextContents()).join(''), 'Primera línea');
    assert.ok(await current.locator('.stage-chord').count() >= 2);
    assert.equal((await page.locator('.viewer-stage-next .stage-lyric').allTextContents()).join(''), 'Segunda línea');
    assert.match(await page.locator('.viewer-stage-notes').innerText(), /Nota privada/);
    assert.equal(await page.locator('[data-action="remote-next"]').count(), 0);
    assert.deepEqual(actions, []);
    assert.deepEqual(attempts, []);
    assert.equal((await page.content()).includes(key), false);
  }) },
  {
    name: 'iPhone WebKit: visor no pierde contenido al cambiar orientación y tema',
    fn: () => scenario('stage', async ({ page }) => {
    await page.locator('[data-tab="viewer"]').click();
    await page.locator('[data-viewer-output="stage"]').click();
    for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(viewport);
      for (const theme of ['light', 'dark']) {
        await page.locator('html').evaluate((element, value) => { element.dataset.theme = value; }, theme);
        const dimensions = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, viewport: innerWidth }));
        assert.ok(dimensions.width <= dimensions.viewport + 1, JSON.stringify(dimensions));
        assert.match(await page.locator('.viewer-stage-current').innerText(), /Primera/);
      }
    }
  }) },
  {
    name: 'iPhone WebKit: conexión interrumpida informa y recupera',
    fn: () => scenario('remote', async ({ page, disconnect, reconnect, actions }) => {
    await page.locator('[data-tab="live"]').click();
    await page.locator('.remote-stage-screen').filter({ hasText: 'Primera línea' }).waitFor();
    disconnect();
    await page.locator('[data-lan-status]').filter({ hasText: /interrumpida|reconectando/i }).waitFor({ timeout: 15000 });
    await page.waitForFunction(() => Boolean(document.querySelector('fieldset.remote-layout')?.disabled));
    assert.equal(await page.locator('[data-action="remote-next"]').isDisabled(), true);
    // Local library remains usable while LAN is disconnected.
    await page.locator('[data-tab="library"]').click();
    await page.locator('#search').waitFor();
    await page.locator('[data-tab="live"]').click();
    reconnect();
    await page.locator('[data-lan-status]').filter({ hasText: /conectado/i }).waitFor({ timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('fieldset.remote-layout')?.disabled === false);
    assert.equal(await page.locator('[data-action="remote-next"]').isDisabled(), false);
    assert.deepEqual(actions, []);
    await page.locator('.remote-stage-screen').filter({ hasText: 'Primera línea' }).waitFor();
  }) },
  {
    name: 'iPhone WebKit: doble pulsación, respuesta fuera de orden y sesión caducada',
    fn: async () => {
    await withCleanup(async (defer) => {
      const server = await startPwaServer(webRoot, () => 0); defer(() => server.close());
      const browser = await webkit.launch(); defer(() => browser.close());
      const context = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); defer(() => context.close());
      const page = await context.newPage(); page.setDefaultTimeout(5000);
      const state = snapshot();
      let actionCount = 0;
      let expired = false;
      let releaseSlowPoll = null;
      let holdNextPoll = true;
      let pollCount = 0;
      await page.route(`${host}/**`, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' };
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        if (expired) {
          pollCount++;
          return route.fulfill({ status: 403, headers });
        }
        if (url.pathname === '/api/action') {
          actionCount++;
          await new Promise(resolve => setTimeout(resolve, 120));
          const body = request.postDataJSON();
          if (body.type === 'step_live') state.live.slideIndex = Math.min(1, state.live.slideIndex + body.delta);
          state.version++;
        } else if (url.pathname === '/api/state' && holdNextPoll && state.version === 1) {
          const isInitial = pollCount === 0;
          pollCount++;
          if (!isInitial) {
            holdNextPoll = false;
            const stale = structuredClone(state);
            await new Promise(resolve => { releaseSlowPoll = resolve; });
            stale.service.forEach(entry => { entry.notes = ''; });
            return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(stale) });
          }
        }
        const response = structuredClone(state);
        response.service.forEach(entry => { entry.notes = ''; });
        return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(response) });
      });
      await page.goto(server.baseUrl);
      await page.waitForFunction(() => !document.querySelector('.startup'));
      await page.locator('[data-tab="connect"]').click();
      await page.locator('#lan-url').fill(`${host}/?role=remote&key=${key}`);
      await page.locator('[data-action="connect-lan"]').click();
      await page.locator('.remote-stage-screen').filter({ hasText: 'Primera línea' }).waitFor();
      // Wait until the slow poll is held in flight, then double-click Next.
      await page.waitForFunction(() => true);
      await new Promise(resolve => setTimeout(resolve, 750));
      const nextBtn = page.locator('[data-action="remote-next"]');
      await nextBtn.evaluate(btn => { btn.click(); btn.click(); });
      await page.locator('.remote-stage-screen').filter({ hasText: 'Segunda línea' }).waitFor();
      assert.equal(actionCount, 1, 'La doble pulsación solo debe enviar una orden');
      if (releaseSlowPoll) releaseSlowPoll();
      await new Promise(resolve => setTimeout(resolve, 150));
      await page.locator('.remote-stage-screen').filter({ hasText: 'Segunda línea' }).waitFor();
      // Expire the session (403): controls disable and polling stops.
      pollCount = 0;
      expired = true;
      await page.locator('[data-lan-status]').filter({ hasText: /caducada/i }).waitFor({ timeout: 5000 });
      assert.equal(await page.locator('[data-action="remote-next"]').isDisabled(), true);
      const countAtExpire = pollCount;
      await new Promise(resolve => setTimeout(resolve, 1500));
      assert.equal(pollCount, countAtExpire, 'No debe seguir reconectando tras 403');
    });
  } },
];

await runSuite('Ensayo PWA LAN — aceptación TDD pendiente', cases, { concurrency: 1 });
