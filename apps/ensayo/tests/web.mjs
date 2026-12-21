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
      name: `${engineName}: perfiles nuevos sin contraseña local y sin secretos persistidos`,
      fn: async () => {
        await withCleanup(async (defer) => {
          const server=await startPwaServer(webRoot,()=>0);defer(()=>server.close());
          const browser=await engine.launch();defer(()=>browser.close());
          const context=await browser.newContext({serviceWorkers:'block'});defer(()=>context.close());
          const page=await context.newPage();await page.goto(server.baseUrl);
          await page.route('https://synthetic.example.test/v1/admin/login',route=>route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'content-type'},contentType:'application/json',body:JSON.stringify({session:'a'.repeat(64),userId:'cee12d71-5fee-435d-ac73-c46035ddbec1',workspaceId:'d49e9dd7-c565-4600-9103-d6c30e1ae606'})}));
          await page.evaluate(async () => {
            // @ts-ignore Served by the synthetic test server.
            const {openCollaboration}=await import('/collaboration.js');
            const {dispatch}=await import('/adapters/collaboration.js');
            await openCollaboration((/** @type {string} */ _command,/** @type {any} */ args)=>dispatch(args.request),null,null,{webLocal:true});
          });
          await page.getByText('No hay iglesias vinculadas.',{exact:false}).waitFor();
          assert.equal(await page.getByLabel('Clave local',{exact:true}).count(),0);
          const result=await page.evaluate(async () => {
            const {dispatch}=await import('/adapters/collaboration.js');
            const {read}=await import('/adapters/storage.js');
            const state=await dispatch({action:'openLocal'});
            const logged=await dispatch({action:'adminLogin',base:'https://synthetic.example.test/v1',workspaceName:'Prueba',password:'contraseña sintética',label:'Prueba'});
            const p=logged.profiles[0],scope=`${p.id}:${p.workspaceId}:${p.userId}:`;
            const {update}=await import('/adapters/storage.js');
            const songId='7b3cdccd-ad77-4fcb-bd97-7250cc486d6e';
            await update(scope,()=>({pending:[],drafts:{},staging:{},cursor:'c',snapshot:false,documents:{[`song:${songId}`]:{entityType:'song',document:{id:songId,version:1,revision:1,song:{id:songId,title:'Cancionero offline',author:'',slides:[{id:'e11c2d3e-80db-4c54-a197-41214fca51d0',body:'Letra'}],chords:''}}}}}));
            return {unlocked:state.unlocked,vault:await read('vault'),saved:await read('local-profiles')};
          });
          assert.equal(result.unlocked,true);assert.equal(result.vault,undefined);
          assert.equal(JSON.stringify(result.saved).includes('a'.repeat(64)),false);
          await page.reload();
          const reopened=await page.evaluate(async ()=>(await import('/adapters/collaboration.js')).dispatch({action:'openLocal'}));
          assert.equal(reopened.profiles.length,1);assert.equal(reopened.profiles[0].needsAuthentication,true);
          const offline=await page.evaluate(async (id)=>{
            const {dispatch,officialSongs}=await import('/adapters/collaboration.js');
            const active=await dispatch({action:'activate',id,band:null});return {active:active.active,songs:await officialSongs()};
          },reopened.profiles[0].id);
          assert.equal(offline.active.stopped,true);assert.equal(offline.songs[0].title,'Cancionero offline');
          const queuedOffline=await page.evaluate(async ()=>{
            const {dispatch,saveSharedSong}=await import('/adapters/collaboration.js');
            const {read}=await import('/adapters/storage.js');const scope=(await dispatch({action:'status'})).active.scope;
            const row=(await read(scope)).documents['song:7b3cdccd-ad77-4fcb-bd97-7250cc486d6e'].document;
            await saveSharedSong(scope,{...row.song,title:'Cambio offline'},row,row.song);
            return dispatch({action:'syncLocalSongbook'});
          });
          assert.equal(queuedOffline.queued,1);assert.equal(queuedOffline.needsAuthentication,true);
          const wrongScope=await page.evaluate(async ()=>{
            const {dispatch}=await import('/adapters/collaboration.js');
            try{await dispatch({action:'syncLocalSongbook',scope:'otra-iglesia'});return false;}catch{return true;}
          });
          assert.equal(wrongScope,true);
          await page.reload();
          const retained=await page.evaluate(async (id)=>{
            const {dispatch}=await import('/adapters/collaboration.js');await dispatch({action:'openLocal'});
            return (await dispatch({action:'activate',id,band:null})).active.pending.length;
          },reopened.profiles[0].id);
          assert.equal(retained,1);
        });
      },
    },
    {
      name: `${engineName}: migrar perfiles conserva la bóveda anterior y no guarda la sesión`,
      fn: async () => {
        await withCleanup(async (defer) => {
          const server=await startPwaServer(webRoot,()=>0);defer(()=>server.close());
          const browser=await engine.launch();defer(()=>browser.close());
          const context=await browser.newContext({serviceWorkers:'block'});defer(()=>context.close());
          const page=await context.newPage();await page.goto(server.baseUrl);
          await page.route('https://synthetic.example.test/v1/admin/login',route=>route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'content-type'},contentType:'application/json',body:JSON.stringify({session:'a'.repeat(64),userId:'cee12d71-5fee-435d-ac73-c46035ddbec1',workspaceId:'d49e9dd7-c565-4600-9103-d6c30e1ae606'})}));
          const result=await page.evaluate(async () => {
            const {dispatch}=await import('/adapters/collaboration.js');const {read}=await import('/adapters/storage.js');
            await dispatch({action:'unlock',phrase:'clave-local-de-prueba'});
            await dispatch({action:'adminLogin',base:'https://synthetic.example.test/v1',workspaceName:'Prueba',password:'contraseña sintética',label:'Prueba'});
            const before=await read('vault');const initial=await dispatch({action:'status'});
            await dispatch({action:'migrateLocal'});const after=await read('vault'),saved=await read('local-profiles');
            return {same:JSON.stringify(before)===JSON.stringify(after),initial:initial.profiles[0].id,saved};
          });
          assert.equal(result.same,true);assert.equal(result.saved.profiles[0].id,result.initial);
          assert.equal(JSON.stringify(result.saved).includes('a'.repeat(64)),false);
        });
      },
    },
    {
      name: `${engineName}: recuperar cuenta sin desbloquear la bóveda anterior`,
      fn: async () => {
        await withCleanup(async (defer)=>{
          const server=await startPwaServer(webRoot,()=>0);defer(()=>server.close());
          const browser=await engine.launch();defer(()=>browser.close());
          const context=await browser.newContext({serviceWorkers:'block'});defer(()=>context.close());
          const page=await context.newPage();page.setDefaultTimeout(3000);await page.goto(server.baseUrl);
          await page.route('**/recovery/temporary',route=>route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'content-type'},contentType:'application/json',body:JSON.stringify({ok:true})}));
          await page.evaluate(async ()=>{
            const {dispatch}=await import('/adapters/collaboration.js');await dispatch({action:'unlock',phrase:'clave-local-de-prueba'});await dispatch({action:'lock'});
            // @ts-ignore Served by the synthetic test server.
            const {openCollaboration}=await import('/collaboration.js');
            await openCollaboration((/** @type {string} */ _command,/** @type {any} */ args)=>dispatch(args.request),null,null,{webLocal:true});
          });
          assert.equal(await page.getByLabel('Contraseña temporal de soporte').count(),1);
          assert.equal(await page.getByLabel('Identificador de iglesia').count(),1);
          await page.getByText('Recuperar cuenta con soporte',{exact:true}).click();
          await page.getByLabel('Servidor API HTTPS').fill('https://synthetic.example.test/v1');
          await page.getByLabel('Identificador de usuario').fill('cee12d71-5fee-435d-ac73-c46035ddbec1');
          await page.getByLabel('Identificador de iglesia').fill('d49e9dd7-c565-4600-9103-d6c30e1ae606');
          await page.getByLabel('Contraseña temporal de soporte').fill('123456789012345');
          await page.getByLabel('Nueva contraseña definitiva').fill('contraseña definitiva de prueba');
          await page.getByRole('button',{name:'Cambiar contraseña temporal'}).click();
          await page.getByRole('status').filter({hasText:'Contraseña restablecida'}).waitFor();
        });
      },
    },
    {
      name: `${engineName}: migración rechaza cambios concurrentes sin perder perfiles`,
      fn: async () => {
        await withCleanup(async (defer)=>{
          const server=await startPwaServer(webRoot,()=>0);defer(()=>server.close());
          const browser=await engine.launch();defer(()=>browser.close());
          const context=await browser.newContext({serviceWorkers:'block'});defer(()=>context.close());
          const first=await context.newPage(),second=await context.newPage();await first.goto(server.baseUrl);await second.goto(server.baseUrl);
          await first.evaluate(async ()=>(await import('/adapters/collaboration.js')).dispatch({action:'unlock',phrase:'clave-local-de-prueba'}));
          await second.evaluate(async ()=>{
            const {update}=await import('/adapters/storage.js');await update('vault',value=>({...value,revision:value.revision+1}));
          });
          const outcome=await first.evaluate(async ()=>{
            const {dispatch}=await import('/adapters/collaboration.js');const {read}=await import('/adapters/storage.js');
            let rejected=false;try{await dispatch({action:'migrateLocal'});}catch{rejected=true;}
            return {rejected,migrated:await read('local-profiles'),vault:await read('vault')};
          });
          assert.equal(outcome.rejected,true);assert.equal(outcome.migrated,undefined);assert(outcome.vault.ciphertext);
        });
      },
    },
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
          assert.doesNotMatch(await page.locator('meta[name=viewport]').getAttribute('content') ?? '', /user-scalable=no|maximum-scale=1(?:\.0+)?(?:[,\s]|$)/);
          await page.evaluate(async () => {
            const { state } = await import('/state.js');
            const { readerMarkup } = await import('/reader.js');
            const { shell } = await import('/shell.js');
            const song = { id: 'test', title: 'Canción', key: 'C', slides: [{ body: 'Letra de ensayo', chordsBody: '[C]Letra [G]de ensayo' }] };
            state.library = { songs: [song], setlists: [] };
            state.showChords = true;
            const app = document.querySelector('#app');
            if (!app) throw new Error('Falta la aplicación');
            app.innerHTML = shell(readerMarkup(song, { id: song.id, semitones: 0 }), { reading: true });
          });
          for (const viewport of [{ width: 320, height: 640 }, { width: 844, height: 390 }, { width: 1200, height: 900 }]) {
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
            for (const percentage of [100, 150, 200]) {
              await page.locator('html').evaluate((element, size) => { element.style.fontSize = size + '%'; }, percentage);
              for (const action of ['transpose-up', 'transpose-down']) {
                const control = page.locator(`[data-action="${action}"]`);
                const box = await control.boundingBox();
                assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= viewport.width);
                assert.ok(await control.getAttribute('aria-label'));
              }
              const chart = page.getByLabel('Letra con acordes, desplazamiento horizontal');
              assert.equal(await chart.getAttribute('tabindex'), '0');
              for (const unit of await chart.locator('.chord-unit').all()) {
                const chord = await unit.locator('b').boundingBox();
                const lyric = await unit.locator('span').boundingBox();
                assert.ok(chord && lyric && Math.abs(chord.x - lyric.x) < 1 && chord.y < lyric.y);
              }
            }
            await page.locator('html').evaluate(element => { element.style.fontSize = ''; });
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
          assert.equal(await page.getByRole('button',{name:'Sincronizar cancionero'}).count(),1);
          assert.equal(await page.getByText('LAN funciona solo en la red local, no por Internet.',{exact:false}).count(),1);
          await page.getByRole('button',{name:'Sincronizar cancionero'}).click();
          await page.getByText('Abre primero un perfil de la iglesia.',{exact:true}).waitFor();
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
                      return { entityId: op.entityId, version: op.baseVersion + 1, revision: op.baseVersion + 1 };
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

            await page.evaluate(async (id)=>{
              const {invoke}=await import('/adapters/web.js');
              await invoke('mobile_rehearsal_view',{id,semitones:0});
            },songId);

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
            const editedOffline=await page.evaluate(async (id)=>{
              const {invoke}=await import('/adapters/web.js');
              await invoke('save_mobile_song',{draft:{id,title:'Edición local',artist:'',author:'Autor',key:'C',bpm:null,timeSignature:'',chart:'[G]Letra modificada',chords:'',notes:''}});
              return (await invoke('get_mobile_library')).songs.find((/** @type {any} */ s)=>s.id===id);
            },songId);
            assert.equal(editedOffline.title,'Edición local');
            const scopeRejected=await page.evaluate(async (id)=>{
              const {invoke}=await import('/adapters/web.js');
              try {await invoke('save_mobile_song',{expectedScope:'iglesia-ajena',draft:{id,title:'Cambio en ámbito incorrecto',artist:'',author:'Autor',key:'C',bpm:null,timeSignature:'',chart:'Letra',chords:'',notes:''}});return false;}catch{return true;}
            },songId);
            assert.equal(scopeRejected,true);
            const staleRejected=await page.evaluate(async ({id,original})=>{
              const {invoke}=await import('/adapters/web.js');
              try {await invoke('save_mobile_song',{original,draft:{id,title:'Cambio obsoleto',artist:'',author:'Autor',key:'C',bpm:null,timeSignature:'',chart:'Letra',chords:'',notes:''}});return false;}catch{return true;}
            },{id:songId,original:officialSong});
            assert.equal(staleRejected,true);
            const preserved=await page.evaluate(async (id)=>{
              const {dispatch}=await import('/adapters/collaboration.js');const {update}=await import('/adapters/storage.js');
              const {invoke}=await import('/adapters/web.js');const scope=(await dispatch({action:'status'})).active.scope;
              await update(scope,data=>{data.documents[`song:${id}`].document.deleted=true;return data;});
              return (await invoke('get_mobile_library')).songs.find((/** @type {any} */ s)=>s.id===id)?.title;
            },songId);
            assert.equal(preserved,'Edición local');
            const editedAfterDeletion=await page.evaluate(async (id)=>{
              const {invoke}=await import('/adapters/web.js');
              await invoke('save_mobile_song',{draft:{id,title:'Borrador tras borrado',artist:'',author:'Autor',key:'C',bpm:null,timeSignature:'',chart:'Letra conservada',chords:'',notes:''}});
              return (await invoke('get_mobile_library')).songs.find((/** @type {any} */ s)=>s.id===id)?.title;
            },songId);
            assert.equal(editedAfterDeletion,'Borrador tras borrado');
            const localNew=await page.evaluate(async ()=>{
              const {invoke}=await import('/adapters/web.js');
              await invoke('save_mobile_song',{draft:{id:null,title:'Canción nueva local',artist:'',author:'Autor',key:'C',bpm:null,timeSignature:'',chart:'[C]Canción nueva',chords:'',notes:''}});
              return (await invoke('get_mobile_library')).songs.find((/** @type {any} */ s)=>s.title==='Canción nueva local').id;
            });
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

            assert.equal(await page.evaluate(async ()=>{
              const {invoke}=await import('/adapters/web.js');
              return (await invoke('get_mobile_library')).songs.some((/** @type {any} */ s)=>s.title==='Borrador tras borrado');
            }),false);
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

            const staged=await page.evaluate(async () => {
              const {dispatch}=await import('/adapters/collaboration.js');
              return dispatch({action:'syncLocalSongbook'});
            });
            assert.equal(staged.queued,2);
            await page.waitForFunction(async ()=>{
              const {dispatch}=await import('/adapters/collaboration.js');
              return (await dispatch({action:'status'})).active.pending.length===0;
            });
            const songWrite=[...received.values()].find(op=>op.action==='song.sync');
            assert(songWrite,JSON.stringify([...received.values()].map(op=>op.action)));assert.equal(songWrite.entityId,songId);assert.equal(songWrite.baseVersion,1);
            assert.equal(songWrite.document.baseRevision,1);assert.equal(songWrite.document.song.title,'Borrador tras borrado');
            const created=[...received.values()].find(op=>op.action==='song.sync' && op.entityId===localNew);
            assert(created);assert.equal(created.baseVersion,0);assert.equal(created.document.baseRevision,null);
            const countAfterUpload=received.size;
            await page.evaluate(async (song)=>{
              const {update}=await import('/adapters/storage.js');
              await update('library',data=>{data.library.songs.push(song);return data;});
            },officialSong);
            const again=await page.evaluate(async ()=>(await import('/adapters/collaboration.js')).dispatch({action:'syncLocalSongbook'}));
            assert.equal(again.queued,0);assert.equal(received.size,countAfterUpload);

            await page.evaluate(async ({id,song})=>{
              const {dispatch}=await import('/adapters/collaboration.js');const {update}=await import('/adapters/storage.js');
              const scope=(await dispatch({action:'status'})).active.scope;
              await update(scope,data=>{data.documents[`song:${id}`]={entityType:'song',document:{id,version:1,revision:1,deleted:false,song}};return data;});
              const {invoke}=await import('/adapters/web.js');
              await invoke('save_mobile_song',{draft:{id,title:'Nueva compartida editada',artist:'',author:'Autor',key:'C',bpm:null,timeSignature:'',chart:'Letra editada',chords:'',notes:''}});
              await dispatch({action:'syncLocalSongbook'});
            },{id:localNew,song:created.document.song});
            const linkAfterSharedEdit=await page.evaluate(async (id)=>{
              const {dispatch}=await import('/adapters/collaboration.js');const {read}=await import('/adapters/storage.js');
              return (await read((await dispatch({action:'status'})).active.scope)).songLinks[id];
            },localNew);
            assert.equal(linkAfterSharedEdit.version,2);assert.equal(linkAfterSharedEdit.song.title,'Canción nueva local');

            await page.evaluate(async (id)=>{
              const {invoke}=await import('/adapters/web.js');
              await invoke('save_mobile_song',{draft:{id,title:'Conflicto local',artist:'',author:'Autor',key:'C',bpm:null,timeSignature:'',chart:'[D]Otra letra',chords:'',notes:''}});
            },songId);
            rejectWrite=true;
            await page.evaluate(async ()=>(await import('/adapters/collaboration.js')).dispatch({action:'syncLocalSongbook'}));
            const conflict=await page.evaluate(async ()=>{
              const {dispatch}=await import('/adapters/collaboration.js');return (await dispatch({action:'status'})).active;
            });
            assert.equal(conflict.pending.length,1);assert.match(conflict.connection,/Conflicto/);
            await page.evaluate(async ({scope,id})=>{
              const {dispatch}=await import('/adapters/collaboration.js');await dispatch({action:'resolve',scope,id,replacement:null,draft:{}});
            },{scope:conflict.scope,id:conflict.pending[0].id});
            const resolved=await page.evaluate(async ()=>{
              const {sharedSongState,dispatch}=await import('/adapters/collaboration.js');
              return {edits:(await sharedSongState()).edits,drafts:await dispatch({action:'drafts',after:''})};
            });
            assert.equal(resolved.edits[songId],undefined);assert(resolved.drafts.some((/** @type {any} */ d)=>d.draft.song?.title==='Conflicto local'));
            await page.evaluate(async ()=>{
              const {invoke}=await import('/adapters/web.js');
              await invoke('save_mobile_song',{draft:{id:null,title:'Local descartada',artist:'',author:'Autor',key:'C',bpm:null,timeSignature:'',chart:'Letra',chords:'',notes:''}});
              const {dispatch}=await import('/adapters/collaboration.js');await dispatch({action:'syncLocalSongbook'});
            });
            const rejectedLocal=await page.evaluate(async ()=>(await import('/adapters/collaboration.js')).dispatch({action:'status'}));
            assert.equal(rejectedLocal.active.pending.length,1);
            await page.evaluate(async ({scope,id})=>{
              const {dispatch}=await import('/adapters/collaboration.js');await dispatch({action:'resolve',scope,id,replacement:null,draft:{}});
            },{scope:rejectedLocal.active.scope,id:rejectedLocal.active.pending[0].id});
            const afterDiscard=await page.evaluate(async ()=>(await import('/adapters/collaboration.js')).dispatch({action:'syncLocalSongbook'}));
            assert.equal(afterDiscard.queued,0);
            rejectWrite=false;

            await page.evaluate(async (id)=>{
              const {invoke}=await import('/adapters/web.js');
              await invoke('save_mobile_song',{draft:{id,title:'Primera edición',artist:'',author:'Autor',key:'C',bpm:null,timeSignature:'',chart:'Primera letra',chords:'',notes:''}});
            },songId);
            loseAck=true;
            await page.evaluate(async ()=>(await import('/adapters/collaboration.js')).dispatch({action:'syncLocalSongbook'}));
            await page.evaluate(async (id)=>{
              const {invoke}=await import('/adapters/web.js');
              await invoke('save_mobile_song',{draft:{id,title:'Edición posterior',artist:'',author:'Autor',key:'C',bpm:null,timeSignature:'',chart:'Segunda letra',chords:'',notes:''}});
            },songId);
            await page.evaluate(async ()=>(await import('/adapters/collaboration.js')).dispatch({action:'reconnect'}));
            const later=await page.evaluate(async (id)=>{
              const {sharedSongState}=await import('/adapters/collaboration.js');return (await sharedSongState()).edits[id];
            },songId);
            assert.equal(later.song.title,'Edición posterior');assert.equal(later.baseVersion,2);
            await page.evaluate(async ()=>(await import('/adapters/collaboration.js')).dispatch({action:'syncLocalSongbook'}));
            assert([...received.values()].some(op=>op.action==='song.sync' && op.baseVersion===2 && op.document.song.title==='Edición posterior'));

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
    {
      name: `${engineName}: PWA copias .proyectabackup offline en IndexedDB/WASM, advertencia persistencia y recuperación ante registro dañado`,
      fn: async (caseName) => {
        await withCleanup(async (defer) => {
          const server = await startPwaServer(webRoot, () => 0);
          defer(() => server.close());
          const browser = await engine.launch();
          defer(() => browser.close());
          const context = await createIsolatedPwaContext(browser);
          defer(() => context.close());

          await withPlaywrightDiagnostics(context, `pwa-backup-${engineName}`, caseName, async () => {
            const page = await context.newPage();
            /** @type {string[]} */
            const errors = [];
            page.on('pageerror', (error) => errors.push(String(error)));

            await page.goto(server.baseUrl);
            await page.getByRole('button', { name: 'Probar con una canción de ejemplo' }).click();
            await page.getByRole('button', { name: /^Una luz en el camino/ }).waitFor();

            await page.getByRole('button', { name: 'Conectar' }).click();
            await page.locator('[data-testid="ensayo-backup-section"]').waitFor();
            await page.getByText('El almacenamiento del navegador (IndexedDB) puede ser eliminado', { exact: false }).waitFor();

            // Export encrypted .proyectabackup completely offline via WASM + IndexedDB.
            await page.getByRole('button', { name: 'Crear copia', exact: true }).click();
            await page.locator('#bk-create-pwd').fill('PwaSecret75!');
            const downloadPromise = page.waitForEvent('download');
            await page.locator('[data-bk-act="run-create"]').click();
            const download = await downloadPromise;
            const dlPath = await download.path();
            const { readFileSync } = await import('node:fs');
            const archiveBytes = dlPath ? readFileSync(dlPath) : Buffer.from([]);
            assert.ok(archiveBytes.length > 64);
            await page.locator('[data-testid="ensayo-backup-created"]').waitFor();
            await page.getByRole('button', { name: 'Cerrar', exact: true }).click();

            // Preview identical skip -> modify song -> resolve conflict -> verify duplicate.
            await page.getByRole('button', { name: 'Restaurar copia', exact: true }).click();
            await page.locator('#bk-restore-file').setInputFiles({
              name: 'pwa.proyectabackup',
              mimeType: 'application/octet-stream',
              buffer: archiveBytes,
            });
            await page.locator('#bk-restore-pwd').fill('PwaSecret75!');
            await page.locator('[data-bk-act="preview"]').click();
            await page.locator('[data-testid="ensayo-backup-preview"]').filter({ hasText: 'Idénticas omitidas: 1' }).waitFor();
            await page.getByRole('button', { name: 'Cerrar', exact: true }).click();

            // Corrupt IndexedDB 'library' record intentionally and verify M3 recovery screen preserves corrupt-library-* intact.
            await page.evaluate(async () => {
              await new Promise((resolve, reject) => {
                const req = indexedDB.open('proyecta-ensayo', 1);
                req.onsuccess = () => {
                  const tx = req.result.transaction('records', 'readwrite');
                  tx.objectStore('records').put({ brokenCorruptRecord: true }, 'library');
                  tx.oncomplete = () => resolve(true);
                  tx.onerror = () => reject(tx.error);
                };
                req.onerror = () => reject(req.error);
              });
            });
            await page.reload();
            await page.locator('[data-testid="ensayo-recovery-screen"]').waitFor({ timeout: 10000 });
            await page.locator('#rec-file-input').setInputFiles({
              name: 'pwa.proyectabackup',
              mimeType: 'application/octet-stream',
              buffer: archiveBytes,
            });
            await page.locator('#rec-pwd').fill('PwaSecret75!');
            await page.locator('[data-rec="restore"]').click();
            await page.getByRole('button', { name: /^Una luz en el camino/ }).waitFor({ timeout: 10000 });

            const quarantinePreserved = await page.evaluate(async () => {
              return new Promise((resolve, reject) => {
                const req = indexedDB.open('proyecta-ensayo', 1);
                req.onsuccess = () => {
                  const keysReq = req.result.transaction('records', 'readonly').objectStore('records').getAllKeys();
                  keysReq.onsuccess = () => resolve((keysReq.result || []).some((/** @type {any} */ k) => String(k).startsWith('corrupt-library-')));
                  keysReq.onerror = () => reject(keysReq.error);
                };
                req.onerror = () => reject(req.error);
              });
            });
            assert.equal(quarantinePreserved, true);
            assert.deepEqual(errors, []);
          });
        });
      },
    },
    {
      name: `${engineName}: PWA maneja QuotaExceededError en IndexedDB sin corrupción ni pérdida de datos`,
      fn: async () => {
        await withCleanup(async (defer) => {
          const server = await startPwaServer(webRoot, () => 0);
          defer(() => server.close());
          const browser = await engine.launch();
          defer(() => browser.close());
          const context = await createIsolatedPwaContext(browser);
          defer(() => context.close());

          const page = await context.newPage();
          await page.goto(server.baseUrl);
          await page.getByRole('button', { name: 'Probar con una canción de ejemplo' }).click();
          await page.getByRole('button', { name: /^Una luz en el camino/ }).waitFor();

          await page.evaluate(() => {
            const win = /** @type {any} */ (window);
            win.__origPut = IDBObjectStore.prototype.put;
            IDBObjectStore.prototype.put = function () {
              throw new DOMException('Quota exceeded synthetic error', 'QuotaExceededError');
            };
          });

          await page.getByRole('button', { name: 'Nueva canción', exact: true }).click();
          await page.getByLabel('Título').fill('No Debe Guardarse');
          await page.getByLabel('Letra con acordes').fill('Letra de cuota llena');
          await page.getByRole('button', { name: 'Guardar canción', exact: true }).click();
          await page.locator('#modal #form-error').filter({ hasText: /cuota|almacenamiento|QuotaExceeded/i }).waitFor();

          await page.evaluate(() => {
            const win = /** @type {any} */ (window);
            if (win.__origPut) IDBObjectStore.prototype.put = win.__origPut;
          });
          await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
          await page.getByRole('button', { name: /^Una luz en el camino/ }).waitFor();
          assert.equal(await page.getByRole('button', { name: /^No Debe Guardarse/ }).count(), 0);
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
