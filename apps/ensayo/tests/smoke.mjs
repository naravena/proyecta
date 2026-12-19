// @ts-check
import { chromium } from 'playwright';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { runSuite, withCleanup } from './support/runner.mjs';
import { withPlaywrightDiagnostics } from './support/diagnostics.mjs';
import { startRustBridge } from './support/bridge.mjs';
import { startSmokeServer } from './support/server.mjs';
import { installTauriTestHarness } from './support/tauri-mock.mjs';
import { ShellPage } from './support/pages/ShellPage.mjs';
import { CatalogPage } from './support/pages/CatalogPage.mjs';
import { ReaderPage } from './support/pages/ReaderPage.mjs';
import { SetlistsPage } from './support/pages/SetlistsPage.mjs';
import { ConnectionsPage } from './support/pages/ConnectionsPage.mjs';

const ensayoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const webRoot = resolve(ensayoRoot, 'web');
const bridgeBin = resolve(
  ensayoRoot,
  '../../target/debug/examples/browser_bridge' + (process.platform === 'win32' ? '.exe' : ''),
);

/** @type {Awaited<ReturnType<typeof startSmokeServer>> | undefined} */
let server;
/** @type {import('playwright').Browser | undefined} */
let browser;

/**
 * Crea un entorno limpio y aislado (SQLite temporal + puente Rust + contexto Playwright)
 * para garantizar casos de prueba repetibles y atómicos.
 *
 * @param {string} caseName
 * @param {(ctx: {
 *   page: import('playwright').Page,
 *   bridge: ReturnType<typeof startRustBridge>,
 *   harness: Awaited<ReturnType<typeof installTauriTestHarness>>,
 *   exportPath: string,
 *   shell: ShellPage,
 *   catalog: CatalogPage,
 *   reader: ReaderPage,
 *   setlists: SetlistsPage,
 *   connections: ConnectionsPage,
 * }) => Promise<void>} body
 * @param {{ viewport?: { width: number, height: number } }} [options]
 */
async function withIsolatedApp(caseName, body, options = {}) {
  await withCleanup(async (defer) => {
    if (!server || !browser) throw new Error('Entorno de suite no inicializado');
    const baseUrl = server.baseUrl;
    const temporary = await mkdtemp(resolve(tmpdir(), 'proyecta-smoke-'));
    defer(() => rm(temporary, { recursive: true, force: true }));
    const exportPath = resolve(temporary, 'export.json');
    const bridge = startRustBridge(bridgeBin, [resolve(temporary, 'library.sqlite3')]);
    defer(bridge.close);
    const context = await browser.newContext({
      viewport: options.viewport || { width: 390, height: 844 },
      deviceScaleFactor: 1,
    });
    defer(() => context.close());

    await withPlaywrightDiagnostics(context, 'ensayo-smoke', caseName, async () => {
      const page = await context.newPage();
      /** @type {string[]} */
      const errors = [];
      page.on('pageerror', (error) => errors.push(String(error)));

      const harness = await installTauriTestHarness(page, bridge.invoke, exportPath);
      await page.goto(baseUrl);
      await body({
        page,
        bridge,
        harness,
        exportPath,
        shell: new ShellPage(page),
        catalog: new CatalogPage(page),
        reader: new ReaderPage(page),
        setlists: new SetlistsPage(page),
        connections: new ConnectionsPage(page),
      });
      assert.deepEqual(errors, []);
    });
  });
}

  await runSuite('Ensayo Smoke UI + Rust/SQLite', [
    {
      name: 'Servidor estático, tema persistente y diseño responsive (200% texto / 48px)',
      fn: (name) =>
        withIsolatedApp(name, async ({ page, shell, catalog, connections }) => {
          for (const path of [
            '/../Cargo.toml',
            '/state.js?not-allowed',
            '/tokens.css/extra',
            '/src-tauri/src/lib.rs',
          ]) {
            const response = await page.request.get(new URL(path, page.url()).href);
            assert.equal(response.status(), 404);
          }

          await shell.toggleToDark();
          assert.equal(await shell.theme(), 'dark');
          await page.reload();
          await page.getByRole('button', { name: 'Activar tema claro' }).waitFor();
          assert.equal(await shell.theme(), 'dark');
          await shell.toggleToLight();

          await page.setViewportSize({ width: 1200, height: 917 });
          assert.equal(await shell.navFlexDirection(), 'column');
          await shell.goToSetlists();
          assert.equal(await page.locator('[aria-current="page"]').textContent(), 'Repertorios');
          await shell.goToSongs();
          await page.setViewportSize({ width: 390, height: 844 });
          assert.equal(await shell.navFlexDirection(), 'row');

          await catalog.addSampleSong();
          for (const viewport of [
            { width: 360, height: 740 },
            { width: 800, height: 1000 },
          ]) {
            await page.setViewportSize(viewport);
            assert(
              await page.evaluate(
                () => document.documentElement.scrollWidth <= window.innerWidth,
              ),
              'Unexpected horizontal overflow',
            );
          }

          await page.setViewportSize({ width: 390, height: 844 });
          if (process.env.SCREENSHOT_PATH) {
            await page.screenshot({ path: process.env.SCREENSHOT_PATH, fullPage: true });
          }

          for (const viewport of [
            { width: 360, height: 740 },
            { width: 740, height: 360 },
            { width: 1200, height: 917 },
          ]) {
            await page.setViewportSize(viewport);
            for (const dark of [false, true]) {
              await shell.ensureTheme(dark);
              await shell.assertLargeTextLayoutAndTargets();
            }
          }

          await shell.ensureTheme(false);
          await shell.goToConnect();
          for (const viewport of [
            { width: 360, height: 740 },
            { width: 740, height: 360 },
            { width: 1200, height: 917 },
          ]) {
            await page.setViewportSize(viewport);
            for (const dark of [false, true]) {
              await shell.ensureTheme(dark);
              await page.evaluate(() => {
                document.documentElement.style.fontSize = '200%';
              });
              assert(
                await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
                'Connection layout overflow',
              );
              await page.evaluate(() => {
                document.documentElement.style.fontSize = '';
              });
              if (process.env.REVIEW_SCREENSHOTS) {
                await page.screenshot({
                  path: resolve(
                    process.env.REVIEW_SCREENSHOTS,
                    `connect-${viewport.width}-${dark ? 'dark' : 'light'}.png`,
                  ),
                  fullPage: true,
                });
              }
            }
          }
          void connections;
        }),
    },

    {
      name: 'Catálogo inicial: canción de ejemplo, historial atrás/adelante y descarte de respuesta tardía',
      fn: (name) =>
        withIsolatedApp(name, async ({ page, bridge, shell, catalog, reader }) => {
          await catalog.addSampleSong();
          await catalog.openSong(/^Una luz en el camino/);
          await reader.waitLoaded();
          assert.equal(await reader.currentKey(), 'C');

          await reader.openAddToSetlist();
          await page.getByText('Aún no tienes repertorios.', { exact: false }).waitFor();
          await shell.cancelModal();
          assert.equal((await bridge.invoke('get_mobile_library')).setlists.length, 0);

          await shell.toggleToDark();
          await page.getByRole('button', { name: 'Activar tema claro' }).waitFor();
          await reader.waitLoaded();
          assert.equal(await reader.currentKey(), 'C');
          await shell.toggleToLight();

          await shell.goBack();
          await page.getByRole('heading', { name: 'Tus canciones', exact: true }).waitFor();
          await page.goForward();
          await reader.waitLoaded();

          await reader.transposeUp();
          await reader.waitForKey('C#');
          assert.equal((await bridge.invoke('get_mobile_library')).songs[0].key, 'C');
          await shell.goBack();

          await page.evaluate(() => {
            /** @type {any} */ (window).delayNextReader = true;
            /** @type {any} */ (window).__testSync.staleReaderCompleted = false;
          });
          await catalog.openSong(/^Una luz en el camino/);
          await shell.goToConnect();
          await page.waitForFunction(
            () => /** @type {any} */ (window).__testSync.staleReaderCompleted === true,
          );
          assert.equal(await page.locator('.reader').count(), 0);
          await page.getByRole('heading', { name: 'Conecta tu cancionero', exact: true }).waitFor();
          assert.equal(await page.getByRole('button',{name:'Sincronizar cancionero'}).count(),1);
        }),
    },

    {
      name: 'Catálogo: creación, bloqueo de doble envío, XSS, búsqueda y validación de formulario',
      fn: (name) =>
        withIsolatedApp(name, async ({ page, bridge, shell, catalog }) => {
          await catalog.addSampleSong();
          await catalog.openNewSongForm();
          await page.getByLabel('Título', { exact: true }).fill('Ánimo <img src=x onerror=alert(1)>');
          await page.getByLabel('Tono', { exact: true }).fill('D');
          await page.getByLabel('Letra con acordes', { exact: true }).fill('[D]Palabras [G]para ensayar');
          await page.locator('#song-form').evaluate((form) => {
            /** @type {HTMLFormElement} */ (form).requestSubmit();
            /** @type {HTMLFormElement} */ (form).requestSubmit();
          });
          await page.getByRole('button', { name: /^Ánimo/ }).waitFor();
          assert.equal(
            await page.evaluate(() => /** @type {any} */ (window).commandCounts.save_mobile_song),
            1,
            'Duplicate submit wrote twice',
          );
          assert.equal(await page.locator('.song-list img').count(), 0);

          await catalog.search('animo');
          assert.equal(await page.locator('.song-card').count(), 1);
          await catalog.search('sin resultado improbable');
          await page.getByRole('heading', { name: 'Sin coincidencias' }).waitFor();
          await catalog.search('');

          const beforeValidation = await bridge.invoke('get_mobile_library');
          await catalog.openNewSongForm();
          await catalog.saveSong();
          assert.equal(
            await page.getByLabel('Título', { exact: true }).getAttribute('aria-invalid'),
            'true',
          );
          await page.getByLabel('Título', { exact: true }).fill('Prueba fase dos');
          await page.getByLabel('Letra con acordes', { exact: true }).fill('{title: Sin letra}');
          await catalog.saveSong();
          await page.locator('#song-form #form-error').filter({ hasText: /letra|vacía|contenido/i }).waitFor();
          assert.equal(
            await page.getByLabel('Título', { exact: true }).inputValue(),
            'Prueba fase dos',
          );
          assert.deepEqual(await bridge.invoke('get_mobile_library'), beforeValidation);

          await page.getByLabel('Artista', { exact: true }).fill('Artista ágil');
          await page.getByLabel('Autor', { exact: true }).fill('Autor propio');
          await page.getByLabel('Tono', { exact: true }).fill('F');
          await page.getByLabel('BPM', { exact: true }).fill('95');
          await page.getByLabel('Compás', { exact: true }).fill('6/8');
          await page.getByLabel('Letra con acordes', { exact: true }).fill('[F]Canción para probar');
          await page.getByLabel('Acordes generales (opcional)', { exact: true }).fill('F C Dm');
          await page.getByLabel('Notas para ensayar', { exact: true }).fill('Conservar estas notas');
          await page.evaluate(() => {
            /** @type {any} */ (window).failStatusAfterSave = true;
          });
          await catalog.saveSong();
          await page.locator('#toast').filter({ hasText: /guardado local está confirmado/ }).waitFor();

          const afterCreate = await bridge.invoke('get_mobile_library');
          const created = afterCreate.songs.find((/** @type {any} */ song) => song.title === 'Prueba fase dos');
          assert.equal(created.artist, 'Artista ágil');
          assert.equal(created.author, 'Autor propio');
          assert.equal(created.chords, 'F C Dm');
          assert.equal(created.bpm, 95);
          assert.equal(created.timeSignature, '6/8');
          assert.deepEqual(afterCreate.setlists, beforeValidation.setlists);
          assert.deepEqual(
            afterCreate.songs.filter((/** @type {any} */ song) => song.id !== created.id),
            beforeValidation.songs,
          );

          await catalog.openSongActions('Prueba fase dos');
          await catalog.openEditSong();
          await page.getByLabel('Notas para ensayar', { exact: true }).fill('Notas editadas');
          await page.evaluate(async () => {
            const { state } = await import('/state.js');
            state.cloudStatus.versions[state.editingSongId] = 99;
          });
          await catalog.saveSong();
          await page.getByRole('button', { name: 'Acciones de Prueba fase dos', exact: true }).waitFor();
          assert.equal(
            (await bridge.invoke('get_mobile_library')).songs.find((/** @type {any} */ song) => song.id === created.id).notes,
            'Notas editadas',
          );
          assert.equal(
            await page.evaluate(() => /** @type {any} */ (window).lastSongSave.draft.id),
            created.id,
          );
          assert.equal(
            await page.evaluate(() => /** @type {any} */ (window).lastSongSave.baseCloudVersion),
            0,
          );

          // Diálogo responsivo en editor con texto al 200% y viewport reducido + Escape.
          for (const viewport of [
            { width: 390, height: 844 },
            { width: 1200, height: 917 },
            { width: 740, height: 360 },
          ]) {
            await page.setViewportSize(viewport);
            for (const dark of [false, true]) {
              await shell.ensureTheme(dark);
              await catalog.openSongActions('Prueba fase dos');
              await catalog.openEditSong();
              await page.evaluate(() => {
                document.documentElement.style.fontSize = '200%';
              });
              assert(
                await page
                  .locator('#song-form')
                  .evaluate((form) => form.scrollWidth <= form.clientWidth),
              );
              await page.getByRole('button', { name: 'Guardar canción', exact: true }).scrollIntoViewIfNeeded();
              await page.getByLabel('Notas para ensayar', { exact: true }).fill('Cambio que no se guardará');
              await page.evaluate(() => {
                document.documentElement.style.fontSize = '';
              });
              await page.locator('#modal').evaluate((dialog) => {
                dialog.scrollTop = 0;
              });
              await shell.pressEscape();
              assert.equal(
                (await bridge.invoke('get_mobile_library')).songs.find((/** @type {any} */ song) => song.id === created.id).notes,
                'Notas editadas',
              );
            }
          }
        }),
    },

    {
      name: 'Lector: transposición fuera de orden, formato legado //, sin inferencia de tono, fuente y notas',
      fn: (name) =>
        withIsolatedApp(name, async ({ page, bridge, shell, catalog, reader }) => {
          await catalog.addSampleSong();
          const legacy = await readFile(
            resolve(ensayoRoot, 'tests/fixtures/songbook-comments.json'),
            'utf8',
          );
          await bridge.invoke('import_mobile_songs', { filename: 'comentarios.json', content: legacy });
          await bridge.invoke('import_mobile_songs', {
            filename: 'sin-tono.cho',
            content:
              '{title: Sin tonalidad de prueba}\n{comment: Estrofa}\n[Cmaj7]Una [D/F#]voz [Solm7/Si]para cantar\n<img src=x onerror=alert(1)>',
          });
          await page.reload();

          for (const search of ['majo solis', 'quiero verte', 'AL MIRARTE A TI']) {
            await catalog.search(search);
            assert.equal(await page.locator('.song-card').count(), 1);
          }
          await catalog.search('');

          await catalog.openSong(/^AL MIRARTE A TÍ/);
          await reader.waitForKey('B');
          const originalChart = await reader.chartText();
          assert(
            await page.locator('.plain-line').evaluateAll((lines) =>
              lines.every(
                (line) =>
                  getComputedStyle(line).whiteSpace === 'pre' &&
                  getComputedStyle(line).fontFamily.includes('monospace'),
              ),
            ),
            'Legacy chord rows must preserve spaces in monospace',
          );
          await reader.transposeUp();
          await reader.waitForKey('C');
          const raisedChart = await reader.chartText();
          assert.notEqual(raisedChart, originalChart);
          assert.match(raisedChart || '', /F\s+Am\s+G/);
          assert.match(raisedChart || '', /Quiero verte, conocer Tu voluntad/);
          await reader.transposeDown();
          await reader.waitForKey('B');
          assert.equal(await reader.chartText(), originalChart);
          await reader.transposeDown();
          await reader.waitForKey('A#');
          assert.match((await reader.chartText()) || '', /D#\s+Gm\s+F/);
          assert.equal(
            (await bridge.invoke('get_mobile_library')).songs.find(
              (/** @type {any} */ song) => song.title === 'AL MIRARTE A TÍ',
            ).key,
            'B',
          );

          await catalog.openEditSong();
          assert.equal(await page.locator('dialog').getAttribute('aria-labelledby'), 'dialog-title');
          await page.setViewportSize({ width: 390, height: 400 });
          assert(
            await page.locator('dialog').evaluate((dialog) => {
              const box = dialog.getBoundingClientRect();
              return box.top >= 0 && box.bottom <= innerHeight;
            }),
            'Dialog does not fit reduced viewport',
          );
          await page.getByLabel('Notas para ensayar').fill('Borrador no guardado');
          await shell.pressEscape();
          assert.equal(await page.locator('dialog[open]').count(), 0);
          assert.notEqual(
            (await bridge.invoke('get_mobile_library')).songs.find(
              (/** @type {any} */ song) => song.title === 'AL MIRARTE A TÍ',
            ).notes,
            'Borrador no guardado',
          );
          await page.setViewportSize({ width: 390, height: 844 });
          await shell.goBack();

          // Canción de ejemplo: tamaño de fuente, respuestas fuera de orden, acordes y notas.
          await catalog.openSong(/^Una luz en el camino/);
          await reader.waitLoaded();
          const beforeSize = await reader.chartFontSize();
          await reader.increaseFont();
          await page.waitForFunction(
            (size) =>
              parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector('.song-content .chart'))).fontSize) >
              size,
            beforeSize,
          );
          await reader.decreaseFont();
          await page.waitForFunction(
            (size) =>
              parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector('.song-content .chart'))).fontSize) ===
              size,
            beforeSize,
          );

          const readerOriginal = await bridge.invoke('get_mobile_library');
          const originalLyrics = readerOriginal.songs
            .find((/** @type {any} */ song) => song.title === 'Una luz en el camino')
            .slides.map((/** @type {any} */ slide) => slide.body);

          await page.evaluate(() => {
            /** @type {any} */ (window).readerDelays = { 1: 300, 2: 20 };
          });
          await reader.transposeUp();
          await reader.transposeUp();
          await reader.waitForKey('D');
          await page.waitForFunction(
            () => /** @type {any} */ (window).__testSync.pendingReaderCalls === 0,
          );
          assert.equal(await reader.currentKey(), 'D');
          assert.match((await page.locator('.reader-original').textContent()) || '', /Original: C/);
          assert.equal(await page.locator('.transpose small').last().textContent(), '+2 st');
          await page.evaluate(() => {
            /** @type {any} */ (window).readerDelays = {};
          });

          await reader.resetKey();
          await reader.waitForKey('C');
          await reader.transposeDown();
          await reader.waitForKey('B');

          await reader.toggleChords();
          await page.waitForFunction(
            () => document.querySelector('[role="switch"]')?.getAttribute('aria-checked') === 'false',
          );
          assert.equal(await page.locator('.song-content .chart').count(), 0);
          assert.deepEqual(await page.locator('.song-content .lyrics').allTextContents(), originalLyrics);
          await reader.toggleChords();
          await page.waitForFunction(
            () => document.querySelector('[role="switch"]')?.getAttribute('aria-checked') === 'true',
          );

          await catalog.openEditSong();
          await page.getByLabel('Notas para ensayar', { exact: true }).fill('No guardar');
          await shell.pressEscape();
          await reader.waitForKey('B');
          assert.deepEqual(await bridge.invoke('get_mobile_library'), readerOriginal);

          await catalog.openEditSong();
          await page.getByLabel('Notas para ensayar', { exact: true }).fill('Nota de ensayo conservada');
          await catalog.saveSong();
          await reader.waitForKey('B');
          await page.locator('.song-notes').filter({ hasText: 'Nota de ensayo conservada' }).waitFor();
          const afterNotes = await bridge.invoke('get_mobile_library');
          assert.equal(
            afterNotes.songs.find((/** @type {any} */ song) => song.title === 'Una luz en el camino').key,
            'C',
          );
          assert.deepEqual(
            afterNotes.songs
              .find((/** @type {any} */ song) => song.title === 'Una luz en el camino')
              .slides.map((/** @type {any} */ slide) => slide.body),
            originalLyrics,
          );
          await shell.goBack();

          // Sin tonalidad: sin inferencia + acordes extendidos/bajos/solfeo + XSS.
          await catalog.openSong(/^Sin tonalidad de prueba/);
          await reader.waitForKey('Sin tonalidad');
          await reader.transposeUp();
          await page.waitForFunction(
            () => document.querySelector('.transpose small:last-child')?.textContent === '+1 st',
          );
          assert.equal(await reader.currentKey(), 'Sin tonalidad');
          assert.match((await page.locator('.reader-original').textContent()) || '', /No se deduce/);
          assert.equal(await page.locator('.song-content img').count(), 0);
          const unknownOriginal = (await bridge.invoke('get_mobile_library')).songs.find(
            (/** @type {any} */ song) => song.title === 'Sin tonalidad de prueba',
          );
          const expectedUnknown = await bridge.invoke('mobile_rehearsal_view', {
            id: unknownOriginal.id,
            semitones: 1,
          });
          for (const chord of ['C#maj7', 'D#/G', 'Sol#m7/Do']) {
            assert(expectedUnknown.slides[0].chordsBody.includes(chord));
            assert(((await reader.chartText()) || '').includes(chord));
          }
          assert.equal(
            (await bridge.invoke('get_mobile_library')).songs.find(
              (/** @type {any} */ song) => song.id === unknownOriginal.id,
            ).key,
            '',
          );
        }),
    },

    {
      name: 'Repertorios: repeticiones por UUID, tonos independientes, reinicio real de SQLite y borrado',
      fn: (name) =>
        withIsolatedApp(name, async ({ page, bridge, shell, catalog, reader, setlists }) => {
          await catalog.addSampleSong();
          await bridge.invoke('import_mobile_songs', {
            filename: 'segunda.cho',
            content: '{title: Segunda canción}\n{key: D}\n[D]Verso de prueba',
          });
          await page.reload();

          const initial = await bridge.invoke('get_mobile_library');
          const rehearsalSong = initial.songs.find((/** @type {any} */ s) => s.title === 'Una luz en el camino');
          const secondSong = initial.songs.find((/** @type {any} */ s) => s.title === 'Segunda canción');

          await shell.goToSetlists();
          await setlists.openCreateForm();
          await page.getByLabel('Nombre', { exact: true }).fill('Borrador descartado');
          await setlists.addSong(rehearsalSong.id);
          await shell.cancelModal();
          assert.deepEqual(await bridge.invoke('get_mobile_library'), initial);

          await setlists.openCreateForm();
          await page.getByLabel('Nombre', { exact: true }).fill('Fase cuatro');
          await page.getByLabel('Fecha', { exact: true }).fill('2026-12-20');
          await setlists.addSong(rehearsalSong.id);
          await setlists.addSong(rehearsalSong.id);
          assert.equal(await page.locator('.setlist-entry').count(), 2);
          await setlists.save();

          await setlists.openSetlist(/^Fase cuatro/);
          await setlists.openFirstEntryInReader();
          await reader.waitForKey('C');
          await reader.transposeUp();
          await reader.waitForKey('C#');
          await reader.saveKeyInSetlist();
          await reader.transposeUp();
          await reader.waitForKey('D');

          let phaseSet = (await bridge.invoke('get_mobile_library')).setlists[0];
          assert.deepEqual(
            phaseSet.entries.map((/** @type {any} */ item) => item.semitones),
            [1, 0],
          );

          // Lectura no guardada y panel lateral de tablet.
          await page.setViewportSize({ width: 1200, height: 917 });
          await page.locator('.reader-setlist').waitFor({ state: 'visible' });
          assert.match((await page.locator('.reader-saved').textContent()) || '', /lectura actual no está guardada/);
          await page.locator('[data-reader-entry]').nth(1).click();
          await reader.waitForKey('C');
          await page.locator('[data-reader-entry]').first().click();
          await reader.waitForKey('C#');
          await reader.transposeUp();
          await reader.waitForKey('D');
          await page.setViewportSize({ width: 390, height: 844 });

          // Añadir aparición original (desmarcado) y bloqueado doble submit + reintento tras fallo.
          await reader.openAddToSetlist();
          assert.equal(
            await page.getByLabel('Repertorio de destino', { exact: true }).inputValue(),
            phaseSet.id,
          );
          await page.getByLabel(/Guardar el transporte actual/).uncheck();
          await page.locator('#add-to-setlist-form').evaluate((form) => {
            /** @type {HTMLFormElement} */ (form).requestSubmit();
            /** @type {HTMLFormElement} */ (form).requestSubmit();
          });
          await page.locator('#toast').filter({ hasText: 'Nueva aparición añadida' }).waitFor();
          phaseSet = (await bridge.invoke('get_mobile_library')).setlists[0];
          assert.deepEqual(
            phaseSet.entries.map((/** @type {any} */ item) => item.semitones),
            [1, 0, 0],
          );

          await reader.openAddToSetlist();
          await page.evaluate(() => {
            /** @type {any} */ (window).failSetlistSave = true;
          });
          await page.getByRole('button', { name: 'Añadir canción al repertorio', exact: true }).click();
          await page.locator('#modal #form-error').filter({ hasText: 'No se pudo guardar' }).waitFor();
          assert.equal(
            (await bridge.invoke('get_mobile_library')).setlists[0].entries.length,
            3,
          );
          await page.getByRole('button', { name: 'Añadir canción al repertorio', exact: true }).click();
          await page.locator('#toast').filter({ hasText: 'Nueva aparición añadida' }).waitFor();
          phaseSet = (await bridge.invoke('get_mobile_library')).setlists[0];
          assert.deepEqual(
            phaseSet.entries.map((/** @type {any} */ item) => item.semitones),
            [1, 0, 0, 2],
          );
          assert.equal(new Set(phaseSet.entries.map((/** @type {any} */ item) => item.id)).size, 4);
          assert.deepEqual((await bridge.invoke('get_mobile_library')).songs, initial.songs);

          // Navegación entre apariciones en tablet y bordes 1/4 y 4/4.
          await page.setViewportSize({ width: 1200, height: 917 });
          await page.locator(`[data-reader-entry="${phaseSet.entries[3].id}"]`).click();
          await page.waitForFunction(
            () => document.querySelector('.set-navigation span')?.textContent === '4 / 4',
          );
          assert(await page.getByRole('button', { name: 'Siguiente ›', exact: true }).isDisabled());
          await page.locator(`[data-reader-entry="${phaseSet.entries[0].id}"]`).click();
          await page.waitForFunction(
            () => document.querySelector('.set-navigation span')?.textContent === '1 / 4',
          );
          assert(await page.getByRole('button', { name: '‹ Anterior', exact: true }).isDisabled());
          await reader.goNext();
          await page.waitForFunction(
            () => document.querySelector('.set-navigation span')?.textContent === '2 / 4',
          );

          // Reordenar y eliminar por UUID sin guardar antes de confirmar.
          await shell.goToSetlists();
          await setlists.openSetlist(/^Fase cuatro/);
          const fourthId = phaseSet.entries[3].id;
          const removedId = phaseSet.entries[1].id;
          await setlists.moveEntry(fourthId, -1);
          await setlists.moveEntry(fourthId, -1);
          await setlists.removeEntry(removedId);
          assert.equal(
            (await bridge.invoke('get_mobile_library')).setlists[0].entries.length,
            4,
            'Draft changed storage before Save',
          );
          await setlists.save();
          await page.getByRole('button', { name: /^Fase cuatro/ }).waitFor();
          const afterOrdering = await bridge.invoke('get_mobile_library');
          const ordered = afterOrdering.setlists[0];
          assert.deepEqual(ordered.entries, [
            phaseSet.entries[0],
            phaseSet.entries[3],
            phaseSet.entries[2],
          ]);

          // Reinicio real del proceso Rust/SQLite.
          await page.goto('about:blank');
          await bridge.invoke('get_mobile_library');
          assert.equal(bridge.pendingCount(), 0);
          await bridge.restart();
          assert.deepEqual(await bridge.invoke('get_mobile_library'), afterOrdering);

          await page.goto(server?.baseUrl ?? assert.fail('Servidor no iniciado'));
          await shell.goToSetlists();
          await setlists.openSetlist(/^Fase cuatro/);
          assert.equal(await page.getByLabel('Fecha', { exact: true }).inputValue(), '2026-12-20');
          assert.deepEqual(
            await setlists.entryIds(),
            ordered.entries.map((/** @type {any} */ entry) => entry.id),
          );
          await shell.cancelModal();

          // Añadir segunda canción desde acciones del catálogo + filtro "En repertorios".
          await shell.goToSongs();
          await catalog.filterInSetlists();
          assert.equal(await page.locator('.song-card').count(), 1);
          await catalog.filterAll();
          await catalog.openSongActions(secondSong.title);
          await page.getByRole('button', { name: 'Añadir a repertorio', exact: true }).click();
          await page.getByLabel('Repertorio de destino', { exact: true }).selectOption(phaseSet.id);
          await page.getByRole('button', { name: 'Añadir canción al repertorio', exact: true }).click();
          await page.locator('#toast').filter({ hasText: 'Nueva aparición añadida' }).waitFor();
          const afterCatalogAdd = await bridge.invoke('get_mobile_library');
          assert.equal(afterCatalogAdd.setlists[0].entries.at(-1).semitones, 0);

          // Responsividad formulario de repertorio al 200% y borrado de canción limpia referencias.
          await shell.goToSetlists();
          await setlists.openSetlist(/^Fase cuatro/);
          await page.evaluate(() => {
            document.documentElement.style.fontSize = '200%';
          });
          assert(
            await page
              .locator('#setlist-form')
              .evaluate((form) => form.scrollWidth <= form.clientWidth),
            'Setlist form overflow',
          );
          await page.evaluate(() => {
            document.documentElement.style.fontSize = '';
          });
          await shell.pressEscape();

          await shell.goToSongs();
          await catalog.openSongActions(rehearsalSong.title);
          await catalog.openDeleteSong();
          await shell.confirmModalDelete();
          const afterSongDeletion = await bridge.invoke('get_mobile_library');
          assert.equal(afterSongDeletion.songs.length, 1);
          assert.equal(afterSongDeletion.setlists[0].entries.length, 1);

          // Cancelar eliminación de repertorio conserva borrador; confirmar elimina solo repertorio.
          await shell.goToSetlists();
          await setlists.openSetlist(/^Fase cuatro/);
          await page.getByLabel('Nombre', { exact: true }).fill('Borrador antes de eliminar');
          await setlists.openDelete();
          await shell.cancelModal();
          assert.equal(
            await page.getByLabel('Nombre', { exact: true }).inputValue(),
            'Borrador antes de eliminar',
          );
          assert.deepEqual(await bridge.invoke('get_mobile_library'), afterSongDeletion);
          await setlists.openDelete();
          await shell.confirmModalDelete();
          const afterSetlistDeletion = await bridge.invoke('get_mobile_library');
          assert.deepEqual(afterSetlistDeletion.songs, afterSongDeletion.songs);
          assert.equal(afterSetlistDeletion.setlists.length, 0);
        }),
    },

    {
      name: 'Importación y exportación: JSON (cancelar/error/éxito), duplicados, JSON roto, sourceMetadata y ChordPro',
      fn: (name) =>
        withIsolatedApp(name, async ({ page, bridge, harness, exportPath, shell, catalog }) => {
          await catalog.addSampleSong();
          const beforeExport = await bridge.invoke('get_mobile_library');
          const sample = beforeExport.songs[0];

          await catalog.openExportAll();
          await page.getByText('No incluye repertorios.', { exact: true }).waitFor();
          await page.evaluate(() => {
            /** @type {any} */ (window).cancelExport = true;
          });
          await catalog.clickSaveJson();
          await page.locator('#file-status').filter({ hasText: 'cancelada' }).waitFor();
          assert.equal(harness.getExportWrites(), 0);

          await page.evaluate(() => {
            /** @type {any} */ (window).cancelExport = false;
            /** @type {any} */ (window).failWrite = true;
          });
          await catalog.clickSaveJson();
          await page.locator('#modal #form-error').filter({ hasText: 'Fallo de escritura' }).waitFor();
          assert.equal(harness.getExportWrites(), 0);

          await catalog.clickSaveJson();
          await page.locator('#file-status').filter({ hasText: 'exportadas' }).waitFor();
          const exported = JSON.parse(await readFile(exportPath, 'utf8'));
          assert.deepEqual(exported.songs, beforeExport.songs);
          assert.equal(exported.setlists, undefined);
          assert.equal('token' in exported, false);
          await withCleanup(async (defer) => {
            const restored = startRustBridge(bridgeBin, [resolve(dirname(exportPath), 'restored.sqlite3')]);
            defer(restored.close);
            const { summary } = await restored.invoke('import_mobile_songs', {
              filename: 'restored.json',
              content: JSON.stringify(exported),
            });
            assert.equal(summary.imported, beforeExport.songs.length);
            const library = await restored.invoke('get_mobile_library');
            assert.deepEqual(library.songs, beforeExport.songs);
            assert.deepEqual(library.setlists, []);
          });
          assert.deepEqual(await bridge.invoke('get_mobile_library'), beforeExport);
          await shell.cancelModal();

          await catalog.openSongActions(sample.title);
          await catalog.openExportSingle();
          await catalog.clickSaveJson();
          await page.locator('#file-status').filter({ hasText: 'exportadas' }).waitFor();
          const individual = JSON.parse(await readFile(exportPath, 'utf8'));
          assert.deepEqual(individual.songs, beforeExport.songs);
          await shell.cancelModal();

          await catalog.openImport();
          await catalog.uploadImportFile('duplicados.json', JSON.stringify(exported));
          await page.locator('#toast').filter({ hasText: /0 canciones añadidas/ }).waitFor();
          assert.deepEqual(await bridge.invoke('get_mobile_library'), beforeExport);

          await catalog.openImport();
          await catalog.uploadImportFile('roto.json', '{ mal formado');
          await page.locator('#modal #form-error').filter({ hasText: 'JSON' }).waitFor();
          assert.deepEqual(await bridge.invoke('get_mobile_library'), beforeExport);

          const newSong = {
            ...sample,
            id: '22222222-2222-4222-8222-222222222222',
            title: 'Importada con metadatos',
            sourceId: 'origen-prueba',
            sourceMetadata: { custom: 'no perder' },
          };
          await catalog.uploadImportFile('nueva.json', JSON.stringify({ songs: [newSong] }));
          await page.locator('#toast').filter({ hasText: /1 canciones añadidas/ }).waitFor();
          assert.equal(
            (await bridge.invoke('get_mobile_library')).songs.find(
              (/** @type {any} */ song) => song.id === newSong.id,
            ).sourceMetadata.custom,
            'no perder',
          );

          await catalog.openSongActions('Importada con metadatos');
          await catalog.openEditSong();
          await page.getByLabel('Notas para ensayar', { exact: true }).fill('Cambio limitado');
          await catalog.saveSong();
          await page.getByRole('button', { name: 'Acciones de Importada con metadatos', exact: true }).waitFor();
          const editedImport = (await bridge.invoke('get_mobile_library')).songs.find(
            (/** @type {any} */ song) => song.id === newSong.id,
          );
          assert.equal(editedImport.sourceMetadata.custom, 'no perder');
          assert.equal(editedImport.sourceId, 'origen-prueba');

          await catalog.openSongActions('Importada con metadatos');
          await catalog.openDeleteSong();
          await shell.cancelModal();
          assert.equal(
            (await bridge.invoke('get_mobile_library')).songs.length,
            beforeExport.songs.length + 1,
          );
          await catalog.openSongActions('Importada con metadatos');
          await catalog.openDeleteSong();
          await shell.confirmModalDelete();
          await page.getByRole('button', { name: `Acciones de ${sample.title}`, exact: true }).waitFor();
          assert.deepEqual(await bridge.invoke('get_mobile_library'), beforeExport);

          await catalog.openImport();
          await catalog.uploadImportFile(
            'nueva.cho',
            '{title: ChordPro importada}\n{key: G}\n[G]Letra de prueba',
          );
          await page.locator('#toast').filter({ hasText: /1 canciones añadidas/ }).waitFor();
          assert.equal(
            (await bridge.invoke('get_mobile_library')).songs.find(
              (/** @type {any} */ song) => song.title === 'ChordPro importada',
            ).key,
            'G',
          );
          await catalog.openSongActions('ChordPro importada');
          await catalog.openDeleteSong();
          await shell.confirmModalDelete();
          await page.getByRole('button', { name: `Acciones de ${sample.title}`, exact: true }).waitFor();
          assert.deepEqual(await bridge.invoke('get_mobile_library'), beforeExport);
        }),
    },

    {
      name: 'Nube Turso y LAN: validación URL, conflictos (edición/borrado), doble clic, solo consulta y pull tardío',
      fn: (name) =>
        withIsolatedApp(name, async ({ page, bridge, shell, catalog, connections }) => {
          await catalog.addSampleSong();
          await shell.goToConnect();
          await page.getByRole('heading', { name: 'Cancionero compartido · Turso' }).waitFor();
          assert.equal(
            await page.locator('#cloud-url').inputValue(),
            'libsql://proyecta-dev-naravena.aws-eu-west-1.turso.io',
          );
          assert.equal(await page.locator('#cloud-token').getAttribute('type'), 'password');
          await page.locator('#cloud-url').fill('https://example.com');
          await page.locator('#cloud-form').evaluate((form) => {
            /** @type {HTMLFormElement} */ (form).noValidate = true;
          });
          await connections.saveAndDownload();
          await page.locator('#form-error').filter({ hasText: 'turso.io' }).waitFor();
          assert.equal((await bridge.invoke('get_cloud_status')).configured, false);

          // Conflicto de edición sembrado en SQLite real.
          const seeded = await bridge.invoke('test_seed_cloud_conflict', {});
          const conflictId = seeded.status.conflicts[0].id;
          const localConflict = seeded.library.songs.find((/** @type {any} */ song) => song.id === conflictId);
          await page.reload();
          await shell.goToConnect();
          await page.getByText('Configuración Turso guardada', { exact: true }).waitFor();
          assert.equal(await page.locator('#cloud-token').getAttribute('value'), null);
          assert.equal(await page.locator('#cloud-token').inputValue(), '');
          assert.match(
            (await page.locator('#connection-state').textContent()) || '',
            /no demuestra conectividad/,
          );

          await connections.reviewConflict();
          await connections.deferConflict();
          assert.deepEqual(await bridge.invoke('get_mobile_library'), seeded.library);

          await connections.reviewConflict();
          await connections.chooseGroupVersion();
          await page.getByText(/Descartarás tus cambios locales/).waitFor();
          await shell.cancelModal();
          assert.equal((await bridge.invoke('get_cloud_status')).conflicts.length, 1);

          await connections.reviewConflict();
          await connections.chooseKeepLocal();
          await connections.confirmKeepLocal();
          await page.locator('#connection-state').filter({ hasText: '0 conflictos' }).waitFor();
          assert.equal(
            (await bridge.invoke('get_mobile_library')).songs.find(
              (/** @type {any} */ song) => song.id === conflictId,
            ).notes,
            localConflict.notes,
          );
          assert.equal((await bridge.invoke('get_cloud_status')).pending, 1);

          const beforeCloudError = await bridge.invoke('get_mobile_library');
          await page.evaluate(() => {
            /** @type {any} */ (window).failCloud = true;
          });
          await connections.syncChanges();
          await page.locator('.connection-error').filter({ hasText: 'Revisa la red' }).waitFor();
          assert.deepEqual(await bridge.invoke('get_mobile_library'), beforeCloudError);
          assert.equal((await bridge.invoke('get_cloud_status')).pending, 1);

          await page.evaluate(() => {
            /** @type {any} */ (window).failCloud = false;
            /** @type {any} */ (window).cloudDelay = 200;
          });
          const syncCount = await page.evaluate(
            () => /** @type {any} */ (window).commandCounts.sync_cloud || 0,
          );
          await page.locator('[data-action="cloud-sync"]').evaluate((button) => {
            /** @type {HTMLButtonElement} */ (button).click();
            /** @type {HTMLButtonElement} */ (button).click();
          });
          await page.waitForFunction(
            () =>
              /** @type {HTMLButtonElement | null} */ (document.querySelector('[data-action="cloud-sync"]'))
                ?.disabled === false,
          );
          assert.equal(
            await page.evaluate(() => /** @type {any} */ (window).commandCounts.sync_cloud),
            syncCount + 1,
          );
          assert.equal((await bridge.invoke('get_cloud_status')).pending, 0);

          await page.evaluate(() => {
            /** @type {any} */ (window).cloudDelay = 0;
          });
          await page.locator('[name="writeEnabled"]').uncheck();
          await connections.saveAndDownload();
          await page.waitForFunction(() =>
            document.querySelector('#connection-state')?.textContent?.includes('Solo consulta'),
          );
          assert.equal((await bridge.invoke('get_cloud_status')).writeEnabled, false);
          await connections.refreshFromTurso();
          assert.equal(
            await page.evaluate(() => /** @type {any} */ (window).lastSyncPush),
            false,
          );
          await connections.disconnect();
          await page.getByText('Turso sin configurar', { exact: true }).waitFor();
          assert.deepEqual(await bridge.invoke('get_mobile_library'), beforeCloudError);
          assert.equal((await bridge.invoke('get_cloud_status')).configured, false);

          // Conflicto con borrado remoto.
          const deletionSeed = await bridge.invoke('test_seed_cloud_conflict', { remoteDeleted: true });
          const deletedConflict = deletionSeed.status.conflicts[0].id;
          await page.reload();
          await shell.goToConnect();
          await connections.reviewConflict();
          await connections.chooseGroupVersion();
          await page.getByText(/se eliminará esta canción local y sus apariciones/).waitFor();
          await connections.confirmDiscardAndUseGroup();
          await page.locator('#connection-state').filter({ hasText: '0 conflictos' }).waitFor();
          assert.deepEqual(
            (await bridge.invoke('get_mobile_library')).songs,
            deletionSeed.library.songs.filter((/** @type {any} */ song) => song.id !== deletedConflict),
          );
          assert.deepEqual(
            (await bridge.invoke('get_mobile_library')).setlists,
            deletionSeed.library.setlists.map((/** @type {any} */ setlist) => ({
              ...setlist,
              entries: setlist.entries.filter(
                (/** @type {any} */ entry) => entry.songId !== deletedConflict,
              ),
            })),
          );

          // Descarga LAN segura (fallo + éxito sin dejar enlace en DOM) + pull tardío.
          await page.locator('[name="writeEnabled"]').uncheck();
          await connections.saveAndDownload();
          await page.waitForFunction(() =>
            document.querySelector('#connection-state')?.textContent?.includes('Solo consulta'),
          );
          const beforeWifi = await bridge.invoke('get_mobile_library');
          const lanLink = await page.evaluate(
            () => `http://192.168.1.3:8080/?role=stage&key=${crypto.randomUUID().replaceAll('-', '')}`,
          );
          await page.evaluate(() => {
            /** @type {any} */ (window).failLan = true;
          });
          await connections.downloadFromLan(lanLink);
          await page.locator('#lan-state').filter({ hasText: 'caducado' }).waitFor();
          assert.deepEqual(await bridge.invoke('get_mobile_library'), beforeWifi);

          await page.evaluate(() => {
            /** @type {any} */ (window).failLan = false;
          });
          await connections.downloadFromLan(lanLink);
          await page.locator('#lan-state').filter({ hasText: '1 canción añadida' }).waitFor();
          const afterWifi = await bridge.invoke('get_mobile_library');
          assert.deepEqual(
            afterWifi.songs.filter((/** @type {any} */ song) => song.title !== 'Descarga local de prueba'),
            beforeWifi.songs,
          );
          assert.deepEqual(afterWifi.setlists, beforeWifi.setlists);
          assert.equal(await page.locator('#lan-url').inputValue(), '');
          assert.equal((await page.content()).includes(lanLink), false);

          // Un pull tardío en segundo plano no debe sobrescribir una edición guardada después.
          await page.evaluate(async () => {
            /** @type {any} */ (window).cloudDelay = 400;
            const { syncCloud } = await import('/connections.js');
            void syncCloud(false, true, () => {});
          });
          await shell.goToSongs();
          await catalog.openSongActions('Descarga local de prueba');
          await catalog.openEditSong();
          await page.getByLabel('Notas para ensayar', { exact: true }).fill('Edición posterior al pull');
          await catalog.saveSong();
          await page.getByRole('button', { name: 'Acciones de Descarga local de prueba', exact: true }).waitFor();
          await page.waitForFunction(
            () => /** @type {any} */ (window).__testSync.cloudSyncCompleted === true,
          );
          assert.equal(
            await page.evaluate(async () => {
              const { state } = await import('/state.js');
              return state.library.songs.find((/** @type {any} */ song) => song.title === 'Descarga local de prueba')?.notes;
            }),
            'Edición posterior al pull',
          );
          await catalog.openSong(/^Descarga local de prueba/);
          await page.locator('.song-notes').filter({ hasText: 'Edición posterior al pull' }).waitFor();
          assert.equal(
            (await bridge.invoke('get_mobile_library')).songs.find(
              (/** @type {any} */ song) => song.title === 'Descarga local de prueba',
            ).notes,
            'Edición posterior al pull',
          );
        }),
    },

    {
      name: 'Perfiles de iglesia: acceso directo en Conectar y actualización de canciones',
      fn: (name) =>
        withIsolatedApp(name, async ({ page, shell }) => {
          const profileId = 'cee12d71-5fee-435d-ac73-c46035ddbec1';
          const memberId = 'a35dff07-88ee-45a3-b7ef-02a208c1c151';
          await page.evaluate(
            ({ profileId, memberId }) => {
              /** @type {any} */ const win = window;
              let linked = false;
              let synced = false;
              const baseInvoke = win.__TAURI__.core.invoke;
              win.mockSharedAction = async (/** @type {any} */ request) => {
                if (request.action === 'openDeviceProfiles') {
                  return { unlocked: true, profiles: linked ? [{ id: profileId, userId: memberId, displayName: 'Elena', workspaceName: 'Atelier', bands: [] }] : [], active: null };
                }
                if (request.action === 'invitationProfiles') {
                  return { profiles: [{ userId: memberId, displayName: 'Elena' }] };
                }
                if (request.action === 'link') {
                  linked = true;
                  return {
                    unlocked: true,
                    linkedProfileId: profileId,
                    profiles: [{ id: profileId, userId: memberId, displayName: 'Elena', workspaceName: 'Atelier', bands: [] }],
                    active: null,
                  };
                }
                if (request.action === 'activate') {
                  synced = true;
                  return {
                    unlocked: true,
                    profiles: [{ id: profileId, userId: memberId, displayName: 'Elena', workspaceName: 'Atelier', bands: [] }],
                    active: { id: profileId, scope: 'scope', connection: 'Sincronizado', phase: 'complete', availableSongs: 1, pending: [] },
                  };
                }
                if (request.action === 'documents' || request.action === 'drafts') return [];
                return {
                  unlocked: true,
                  profiles: linked ? [{ id: profileId, userId: memberId, displayName: 'Elena', workspaceName: 'Atelier', bands: [] }] : [],
                  active: synced ? { id: profileId, scope: 'scope', connection: 'Sincronizado', phase: 'complete', availableSongs: 1, pending: [] } : null,
                };
              };
              win.__TAURI__.core.invoke = async (/** @type {string} */ command, /** @type {any} */ args, /** @type {any} */ options) => {
                if (command === 'get_mobile_library') {
                  const lib = await baseInvoke(command, args, options);
                  if (synced) {
                    return {
                      ...lib,
                      songs: [
                        ...lib.songs,
                        { id: '99999999-9999-4999-8999-999999999999', title: 'Canción de Atelier', artist: 'Atelier', author: '', key: 'G', bpm: 78, timeSignature: '4/4', chords: '', notes: '', slides: [{ id: 's1', body: 'Letra nube', chordsBody: '[G]Letra nube' }] },
                      ],
                    };
                  }
                  return lib;
                }
                if (command === 'plugin:barcode-scanner|scan') {
                  return { content: 'proyecta://invite?invite=' + 'd'.repeat(64) };
                }
                return baseInvoke(command, args, options);
              };
            },
            { profileId, memberId },
          );
          await page.evaluate(() => {
            /** @type {any} */ (window).__PROYECTA_RECEIVE_LAN_URL__?.('https://proyecta-ensayo.pages.dev/#' + 'c'.repeat(64));
          });
          await page.locator('dialog.shared-dialog .shared-header').getByRole('button', { name: 'Cerrar', exact: true }).waitFor();
          await page.locator('.shared-profile-choices').getByRole('button', { name: 'Elena', exact: true }).waitFor();
          await page.locator('dialog.shared-dialog').getByRole('button', { name: 'Escanear QR de invitación', exact: true }).click();
          await page.locator('.shared-profile-choices').getByRole('button', { name: 'Elena', exact: true }).waitFor();
          await page.locator('dialog.shared-dialog .shared-header').getByRole('button', { name: 'Cerrar', exact: true }).click();
          await page.getByRole('heading', { name: 'Iglesia y perfil en la nube', exact: true }).waitFor();
          await page.locator('#shared-cloud-state').getByRole('button', { name: 'Escanear QR de invitación', exact: true }).click();
          await page.locator('.shared-profile-choices').getByRole('button', { name: 'Elena', exact: true }).waitFor();
          await page.locator('dialog.shared-dialog .shared-header').getByRole('button', { name: 'Cerrar', exact: true }).click();
          await page.getByRole('button', { name: 'Añadir perfil de mi iglesia', exact: true }).click();
          await page.getByLabel('Código de invitación o dispositivo').fill('c'.repeat(64));
          await page.getByRole('button', { name: 'Consultar perfiles de la iglesia' }).click();
          await page.getByLabel('Perfil existente').selectOption(memberId);
          await page.getByRole('button', { name: 'Vincular' }).click();
          await page.getByText('1 canciones disponibles', { exact: false }).waitFor();
          await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
          await page.locator('#shared-cloud-state').filter({ hasText: 'Elena · Atelier' }).waitFor();
          await shell.goToSongs();
          await page.getByRole('button', { name: /^Canción de Atelier/ }).waitFor();
        }),
    },
  ], {
    async setup() {
      server = await startSmokeServer(webRoot);
      browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || undefined,
        headless: true,
        args: ['--no-sandbox'],
      });
    },
    async teardown() {
      await withCleanup(async (defer) => {
        defer(() => server?.close());
        defer(() => browser?.close());
      });
    },
  });
