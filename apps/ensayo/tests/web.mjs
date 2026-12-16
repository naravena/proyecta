// @ts-check
import { chromium, webkit } from 'playwright';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { runSuite, withCleanup } from './support/runner.mjs';
import { withPlaywrightDiagnostics } from './support/diagnostics.mjs';
import { startPwaServer } from './support/server.mjs';

const ensayoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const webRoot = resolve(ensayoRoot, 'web');
/**
 * Crea un contexto Playwright con `localStorage` bloqueado para verificar que la PWA
 * opera exclusivamente con IndexedDB/WebCrypto y Service Worker.
 *
 * @param {import('playwright').Browser} browser
 */
async function createIsolatedPwaContext(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage blocked', 'SecurityError');
      },
    }),
  );
  return context;
}

/**
 * @param {import('playwright').BrowserType} engine
 * @returns {import('./support/runner.mjs').TestCase[]}
 */
function casesForEngine(engine) {
  const engineName = engine.name();
  return [
    {
      name: `${engineName}: lector adapta la barra de transposición a móvil y tablet`,
      fn: async () => {
        await withCleanup(async (defer) => {
          const server = await startPwaServer(webRoot, () => 0);
          defer(() => server.close());
          const browser = await engine.launch();
          defer(() => browser.close());
          const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
          await page.goto(server.baseUrl);
          await page.waitForFunction(() => !document.querySelector('.startup'));
          await page.evaluate(async () => {
            const { state } = await import('/state.js');
            const { readerMarkup } = await import('/reader.js');
            const { shell } = await import('/shell.js');
            const song = { id: 'test', title: 'Canción', key: 'C', slides: [{ body: 'Letra' }] };
            state.library = { songs: [song], setlists: [] };
            const app = document.querySelector('#app');
            if (!app) throw new Error('Falta la aplicación');
            app.innerHTML = shell(readerMarkup(song, { id: song.id, semitones: 0 }), { reading: true });
          });
          for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1200, height: 900 }]) {
            await page.setViewportSize(viewport);
            for (const theme of ['light', 'dark']) {
              await page.locator('html').evaluate((element, value) => { element.dataset.theme = value; }, theme);
              const bar = page.locator('.reader-thumbbar');
              assert.equal(await bar.count(), 1);
              assert.equal(await page.locator('[data-action="transpose-up"]').count(), 1);
              assert.equal(await page.locator('[data-action="transpose-down"]').count(), 1);
              const bounds = await bar.boundingBox();
              assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= viewport.width && bounds.y >= 0 && bounds.y + bounds.height <= viewport.height);
              const nav = await page.locator('.bottom-nav').boundingBox();
              assert.ok(bounds && nav && (bounds.y + bounds.height <= nav.y || bounds.x >= nav.x + nav.width));
              assert.equal(await bar.evaluate(element => getComputedStyle(element).position), 'fixed');
            }
          }
        });
      },
    },
    {
      name: `${engineName}: conexión web y aviso de actualización respetan el diseño`,
      fn: async () => {
        await withCleanup(async (defer) => {
          const server = await startPwaServer(webRoot, () => 0);
          defer(() => server.close());
          const browser = await engine.launch();
          defer(() => browser.close());
          const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
          await page.goto(server.baseUrl);
          await page.waitForFunction(() => !document.querySelector('.startup'));
          const markup = await page.evaluate(async () => (await import('/connection-view.js')).connectionMarkup());
          await page.evaluate((html) => { const app = document.querySelector('#app'); if (!app) throw new Error('Falta la aplicación'); app.innerHTML = html; }, markup);
          assert.equal(await page.locator('.connections .panel .page-actions [data-action="import"]').count(), 1);
          assert.equal(await page.locator('.connections .panel .page-actions [data-action="export"]').count(), 1);
          assert.equal(await page.getByText('sin repertorios', { exact: false }).count(), 1);
          const colors = await page.evaluate(() => {
            document.documentElement.dataset.theme = 'dark';
            const notice = document.createElement('p'); notice.id = 'pwa-update'; document.body.append(notice);
            const styles = getComputedStyle(notice);
            const root = getComputedStyle(document.documentElement);
            return [styles.backgroundColor, styles.color, root.getPropertyValue('--color-surface-container').trim(), root.getPropertyValue('--color-on-surface').trim()];
          });
          assert.deepEqual(colors, ['rgb(33, 31, 38)', 'rgb(230, 224, 233)', '#211f26', '#e6e0e9']);
        });
      },
    },
    {
      name: `${engineName}: PWA offline, IndexedDB, bóveda cifrada y actualización de Service Worker`,
      fn: async (caseName) => {
        await withCleanup(async (defer) => {
          let assetVersion = 0;
          const server = await startPwaServer(webRoot, () => assetVersion);
          defer(() => server.close());
          const browser = await engine.launch();
          defer(() => browser.close());
          const context = await createIsolatedPwaContext(browser);
          /** @type {string[]} */
          const errors = [];
          defer(() => context.close());
          await withPlaywrightDiagnostics(context, 'ensayo-pwa', caseName, async () => {
            let page = await context.newPage();
            page.on('pageerror', (error) => errors.push(String(error)));

            await page.goto(server.baseUrl);
            await page.waitForFunction(() => !document.querySelector('.startup'));
            await page.evaluate(() => navigator.serviceWorker.ready);
            await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

            const result = await page.evaluate(async () => {
              const { invoke } = await import('/adapters/web.js');
              const imported = await invoke('import_mobile_songs', {
                filename: 'uno.cho',
                content: '{title: Prueba web}\n{key: C}\n[C]Hola [G/B]mundo',
              });
              const song = imported.library.songs[0];
              const transposed = await invoke('mobile_rehearsal_view', {
                id: song.id,
                semitones: 2,
              });
              await invoke('save_mobile_setlist', {
                setlist: {
                  id: crypto.randomUUID(),
                  name: 'Ensayo',
                  date: '',
                  entries: [{ id: crypto.randomUUID(), songId: song.id, semitones: 2 }],
                },
              });
              return { key: transposed.key, songs: imported.library.songs.length };
            });
            assert.deepEqual(result, { key: 'D', songs: 1 });

            await page.reload();
            assert.equal(
              await page.evaluate(async () => {
                const { invoke } = await import('/adapters/web.js');
                return (await invoke('get_mobile_library')).setlists.length;
              }),
              1,
            );

            await context.setOffline(true);
            await page.reload();
            await page.waitForFunction(() =>
              Boolean(document.querySelector('#app')?.textContent?.includes('Prueba web')),
            );
            assert.equal(
              await page.evaluate(async () => {
                const { invoke } = await import('/adapters/web.js');
                return (await invoke('get_mobile_library')).songs.length;
              }),
              1,
            );
            await context.setOffline(false);

            await page.evaluate(async () => {
              const { dispatch } = await import('/adapters/collaboration.js');
              await dispatch({ action: 'unlock', phrase: 'clave-local-de-prueba' });
              await dispatch({ action: 'lock' });
            });
            await page.reload();
            assert.equal(
              await page.evaluate(async () => {
                const { dispatch } = await import('/adapters/collaboration.js');
                await dispatch({ action: 'unlock', phrase: 'clave-local-de-prueba' });
                return (await dispatch({ action: 'status' })).unlocked;
              }),
              true,
            );

            const queued = crypto.randomUUID();
            await page.evaluate(async (id) => {
              const store = await import('/adapters/storage.js');
              await store.update('update-canary', () => ({
                pending: [{ id }],
                drafts: { preserved: true },
                cursor: 'old',
              }));
            }, queued);

            assetVersion++;
            await page.evaluate(async () => {
              const reg = await navigator.serviceWorker.getRegistration();
              await reg?.update();
            });
            await page.waitForFunction(async () =>
              Boolean((await navigator.serviceWorker.getRegistration())?.waiting),
            );
            assert.equal(
              await page.evaluate(() => navigator.serviceWorker.controller?.state),
              'activated',
            );

            await page.close();
            page = await context.newPage();
            page.on('pageerror', (error) => errors.push(String(error)));
            await page.goto(server.baseUrl);
            await page.evaluate(() => navigator.serviceWorker.ready);

            assert.equal(
              await page.evaluate(async () => {
                const store = await import('/adapters/storage.js');
                return (await store.read('update-canary')).pending[0].id;
              }),
              queued,
            );
            assert.equal(
              await page.evaluate(async () => {
                const store = await import('/adapters/storage.js');
                try {
                  await store.update('update-canary', (/** @type {any} */ value) => {
                    value.pending = [];
                    throw new DOMException('Simulated quota', 'QuotaExceededError');
                  });
                } catch {}
                return (await store.read('update-canary')).pending.length;
              }),
              1,
            );
            assert.deepEqual(errors, []);
            });
        });
      },
    },

    {
      name: `${engineName}: Sincronización API, aislamiento multi-iglesia, ACK perdido, 403/401 y exclusión de caché SW`,
      fn: async (caseName) => {
        await withCleanup(async (defer) => {
          const server = await startPwaServer(webRoot, () => 0);
          defer(() => server.close());
          const browser = await engine.launch();
          defer(() => browser.close());
          const context = await createIsolatedPwaContext(browser);
          /** @type {string[]} */
          const errors = [];
          defer(() => context.close());
          await withPlaywrightDiagnostics(context, 'ensayo-pwa', caseName, async () => {
            // Playwright no intercepta peticiones servidas por un Service Worker;
            // la prueba de transporte usa página sin SW.
            await context.route('**/pwa.js', (route) =>
              route.fulfill({ contentType: 'text/javascript', body: '' }),
            );
            const page = await context.newPage();
            page.on('pageerror', (error) => errors.push(String(error)));
            await page.goto(server.baseUrl);
            await page.evaluate(async () => {
              for (const reg of await navigator.serviceWorker.getRegistrations()) {
                await reg.unregister();
              }
            });
            await page.reload();
            await page.evaluate(async () => {
              const { dispatch } = await import('/adapters/collaboration.js');
              await dispatch({ action: 'unlock', phrase: 'clave-local-de-prueba' });
            });

            const user = crypto.randomUUID();
            const workspace = crypto.randomUUID();
            const band = crypto.randomUUID();
            const otherUser = crypto.randomUUID();
            const otherWorkspace = crypto.randomUUID();
            const session = 'a'.repeat(64);
            const received = new Map();
            const songId = crypto.randomUUID();
            const officialSong = {
              id: songId,
              title: 'Oficial Iglesia',
              author: 'Autor',
              slides: [{ id: crypto.randomUUID(), body: 'Letra oficial' }],
              chords: '[C]Letra oficial',
              key: 'C',
            };
            const bandOperation = crypto.randomUUID();
            let groupCreateRequests = 0;
            let rejectWrite = false;
            let forbidWrite = false;
            let revoked = false;
            let loseAck = false;
            let pushes = 0;

            await context.route('https://sync.example/v1/**', async (route) => {
              const request = route.request();
              const url = new URL(request.url());
              const headers = {
                'Access-Control-Allow-Origin': server.origin,
                'Access-Control-Allow-Headers': 'authorization,content-type,idempotency-key',
                'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
                'Access-Control-Max-Age': '600',
              };
              if (request.method() === 'OPTIONS') {
                return route.fulfill({ status: 204, headers });
              }
              /** @type {any} */
              let body = {};
              let status = 200;
              if (url.pathname.endsWith('/invitations/accept')) {
                body =
                  request.postDataJSON().token === 'second'
                    ? {
                        userId: otherUser,
                        workspaceId: otherWorkspace,
                        workspaceName: 'Iglesia Dos',
                        session: 'b'.repeat(64),
                      }
                    : {
                        userId: user,
                        workspaceId: workspace,
                        workspaceName: 'Iglesia Uno',
                        session,
                      };
              } else if (url.pathname.endsWith('/admin/login')) {
                body = {
                  userId: user,
                  workspaceId: workspace,
                  workspaceName: 'Iglesia Uno',
                  displayName: 'Propietario',
                  session,
                };
              } else if (revoked) {
                status = 401;
              } else if (url.pathname.endsWith('/profile')) {
                body =
                  request.headers().authorization === `Bearer ${'b'.repeat(64)}`
                    ? {
                        userId: otherUser,
                        workspaceId: otherWorkspace,
                        workspaceName: 'Iglesia Dos',
                      }
                    : {
                        userId: user,
                        workspaceId: workspace,
                        workspaceName: 'Iglesia Uno',
                      };
              } else if (url.pathname.endsWith('/bands') && request.method() === 'POST') {
                assert.equal(request.headers()['idempotency-key'], bandOperation);
                assert.equal(request.postDataJSON().name, 'Grupo');
                groupCreateRequests++;
                body = { bandId: band };
              } else if (url.pathname.endsWith('/bands')) {
                body = { bands: [{ id: band, name: 'Banda' }] };
              } else if (url.pathname.endsWith('/operations')) {
                pushes++;
                const { operations } = request.postDataJSON();
                if (forbidWrite) status = 403;
                else if (rejectWrite) status = 409;
                else {
                  body = {
                    results: operations.map((/** @type {any} */ op) => {
                      received.set(op.id, op);
                      return { entityId: op.entityId, version: 1 };
                    }),
                  };
                  if (loseAck) {
                    loseAck = false;
                    return route.abort('failed');
                  }
                }
              } else {
                body = {
                  documents: [
                    {
                      entityType: 'song',
                      document: {
                        id: songId,
                        version: 1,
                        revision: 1,
                        deleted: false,
                        song: officialSong,
                      },
                    },
                  ],
                  cursor: 'cursor',
                  complete: true,
                };
              }
              return route.fulfill({
                status,
                headers,
                contentType: 'application/json',
                body: JSON.stringify(body),
              });
            });

            const profileId = await page.evaluate(async () => {
              const { dispatch } = await import('/adapters/collaboration.js');
              const state = await dispatch({
                action: 'link',
                base: 'https://sync.example/v1',
                token: 'invitation',
                name: 'Persona',
                label: 'Browser',
              });
              const id = state.profiles[0].id;
              await dispatch({ action: 'bands', id });
              await dispatch({ action: 'activate', id, band: null });
              return id;
            });

            await page.waitForFunction(async () => {
              const { dispatch } = await import('/adapters/collaboration.js');
              return !(await dispatch({ action: 'status' })).active.connection.includes('Esperando');
            });

            const status = await page.evaluate(async () => {
              const { dispatch } = await import('/adapters/collaboration.js');
              await dispatch({ action: 'reconnect' });
              return (await dispatch({ action: 'status' })).active.connection;
            });
            assert.equal(status, 'Sincronizado');

            await context.setOffline(true);
            assert.deepEqual(
              await page.evaluate(async () => {
                const { dispatch } = await import('/adapters/collaboration.js');
                return (await dispatch({ action: 'documents', kind: 'song', after: '' })).map(
                  (/** @type {any} */ row) => row.document.id,
                );
              }),
              [songId],
            );
            assert.ok(
              await page.evaluate(async (id) => {
                const { invoke } = await import('/adapters/web.js');
                return (await invoke('get_mobile_library')).songs.some(
                  (/** @type {any} */ s) => s.id === id,
                );
              }, songId),
            );
            await context.setOffline(false);

            await page.evaluate(
              async ({ id, operation }) => {
                const { dispatch } = await import('/adapters/collaboration.js');
                await dispatch({
                  action: 'account',
                  id,
                  operation: { kind: 'createBand', name: 'Grupo', operation },
                });
              },
              { id: profileId, operation: bandOperation },
            );
            assert.equal(groupCreateRequests, 1);

            rejectWrite = true;
            const pendingId = await page.evaluate(async () => {
              const { dispatch } = await import('/adapters/collaboration.js');
              const state = await dispatch({ action: 'status' });
              const operation = {
                id: crypto.randomUUID(),
                entityId: crypto.randomUUID(),
                action: 'song.propose',
                baseVersion: 0,
                document: { title: 'Durable' },
              };
              await dispatch({
                action: 'queue',
                scope: state.active.scope,
                operation,
                draft: operation.document,
              });
              return operation.id;
            });
            await page.waitForFunction(async () => {
              const { dispatch } = await import('/adapters/collaboration.js');
              const s = await dispatch({ action: 'status' });
              return s.active?.connection?.includes('Conflicto');
            });
            assert.equal(
              await page.evaluate(async () => {
                const { dispatch } = await import('/adapters/collaboration.js');
                return (await dispatch({ action: 'status' })).active.pending.length;
              }),
              1,
            );

            await page.reload();
            await page.evaluate(async (id) => {
              const { dispatch } = await import('/adapters/collaboration.js');
              await dispatch({ action: 'unlock', phrase: 'clave-local-de-prueba' });
              await dispatch({ action: 'activate', id, band: null });
            }, profileId);
            assert.equal(
              await page.evaluate(async () => {
                const { dispatch } = await import('/adapters/collaboration.js');
                return (await dispatch({ action: 'status' })).active.pending.length;
              }),
              1,
            );

            await page.evaluate(
              async ({ id, band }) => {
                const { dispatch } = await import('/adapters/collaboration.js');
                await dispatch({ action: 'activate', id, band });
              },
              { id: profileId, band },
            );
            assert.equal(
              await page.evaluate(async () => {
                const { dispatch } = await import('/adapters/collaboration.js');
                return (await dispatch({ action: 'status' })).active.pending.length;
              }),
              0,
            );

            assert.equal(
              await page.evaluate(async () => {
                const { dispatch } = await import('/adapters/collaboration.js');
                const state = await dispatch({
                  action: 'link',
                  base: 'https://sync.example/v1',
                  token: 'second',
                  name: 'Otra iglesia',
                  label: 'Browser',
                });
                const id = state.profiles.find(
                  (/** @type {any} */ p) => p.displayName === 'Otra iglesia',
                ).id;
                return (await dispatch({ action: 'activate', id, band: null })).active.pending.length;
              }),
              0,
            );

            await page.evaluate(async (id) => {
              const { dispatch } = await import('/adapters/collaboration.js');
              await dispatch({ action: 'activate', id, band: null });
            }, profileId);
            await page.waitForFunction(async () => {
              const { dispatch } = await import('/adapters/collaboration.js');
              return (await dispatch({ action: 'status' })).active?.connection?.includes('Conflicto');
            });

            rejectWrite = false;
            loseAck = true;
            await page.evaluate(async () => {
              const { dispatch } = await import('/adapters/collaboration.js');
              await dispatch({ action: 'reconnect' });
            });
            assert.equal(
              await page.evaluate(async () => {
                const { dispatch } = await import('/adapters/collaboration.js');
                return (await dispatch({ action: 'status' })).active.pending.length;
              }),
              1,
            );

            await page.evaluate(async () => {
              const { dispatch } = await import('/adapters/collaboration.js');
              await dispatch({ action: 'reconnect' });
            });
            await page.waitForFunction(async () => {
              const { dispatch } = await import('/adapters/collaboration.js');
              return (await dispatch({ action: 'status' })).active.pending.length === 0;
            });
            assert.equal(received.size, 1);
            assert.ok(received.has(pendingId));
            assert.ok(pushes >= 3);
            assert.equal(
              await page.evaluate(async () => {
                const { dispatch } = await import('/adapters/collaboration.js');
                return (await dispatch({ action: 'drafts', after: '' })).length;
              }),
              1,
            );

            forbidWrite = true;
            await page.evaluate(async () => {
              const { dispatch } = await import('/adapters/collaboration.js');
              const state = await dispatch({ action: 'status' });
              const op = {
                id: crypto.randomUUID(),
                entityId: crypto.randomUUID(),
                action: 'song.propose',
                baseVersion: 0,
                document: { title: 'Needs permission' },
              };
              await dispatch({
                action: 'queue',
                scope: state.active.scope,
                operation: op,
                draft: op.document,
              });
            });
            await page.waitForFunction(async () => {
              const { dispatch } = await import('/adapters/collaboration.js');
              return (await dispatch({ action: 'status' })).active?.connection?.includes(
                'Requiere permiso',
              );
            });
            assert.notEqual(
              await page.evaluate(async () => {
                const { dispatch } = await import('/adapters/collaboration.js');
                return (await dispatch({ action: 'status' })).active.stopped;
              }),
              true,
            );

            await page.evaluate(async () => {
              const { dispatch } = await import('/adapters/collaboration.js');
              const next = await dispatch({
                action: 'adminLogin',
                base: 'https://sync.example/v1',
                workspaceName: 'Iglesia Uno',
                password: 'synthetic owner password',
                label: 'PWA',
              });
              if (
                !next.profiles.some(
                  (/** @type {any} */ p) =>
                    p.workspaceName === 'Iglesia Uno' && p.displayName === 'Propietario',
                )
              ) {
                throw new Error('adminLogin missing');
              }
            });

            forbidWrite = false;
            await page.evaluate(async () => {
              const { dispatch } = await import('/adapters/collaboration.js');
              await dispatch({ action: 'reconnect' });
            });
            await page.waitForFunction(async () => {
              const { dispatch } = await import('/adapters/collaboration.js');
              return (await dispatch({ action: 'status' })).active.pending.length === 0;
            });

            revoked = true;
            await page.evaluate(async () => {
              const { dispatch } = await import('/adapters/collaboration.js');
              await dispatch({ action: 'reconnect' });
            });
            assert.equal(
              await page.evaluate(async () => {
                const { dispatch } = await import('/adapters/collaboration.js');
                return (await dispatch({ action: 'status' })).active.stopped;
              }),
              true,
            );

            const cached = await page.evaluate(async () => {
              const urls = [];
              for (const name of await caches.keys()) {
                for (const req of await (await caches.open(name)).keys()) {
                  urls.push(req.url);
                }
              }
              return urls;
            });
            assert.ok(cached.every((url) => !url.includes('sync.example')));
            assert.deepEqual(errors, []);
            });
        });
      },
    },
  ];
}

const chromiumCases = casesForEngine(chromium);
const webkitCases = casesForEngine(webkit);
await runSuite('Ensayo PWA (Chromium + WebKit)', chromiumCases.flatMap((testCase, index) => [
  testCase,
  webkitCases[index],
]), {
  concurrency: Number(process.env.PROYECTA_PWA_WORKERS ?? 2),
});
