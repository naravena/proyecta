// @ts-check
import { chromium } from 'playwright';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { access, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { runSuite, withCleanup } from '../../ensayo/tests/support/runner.mjs';
import { startPlaywrightDiagnostics } from '../../ensayo/tests/support/diagnostics.mjs';

const testsDir = dirname(fileURLToPath(import.meta.url));
const desktopExe =
  process.env.PROYECTA_DESKTOP_BIN ||
  resolve(
    testsDir,
    '../../../target/debug/proyecta-desktop' + (process.platform === 'win32' ? '.exe' : ''),
  );

async function findFreePort() {
  const server = createServer();
  await new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      done(undefined);
    });
  });
  const address = server.address();
  await new Promise((done, reject) => server.close((error) => error ? reject(error) : done(undefined)));
  if (!address || typeof address === 'string') {
    throw new Error('No se pudo asignar un puerto CDP libre');
  }
  return address.port;
}

/**
 * Espera la raíz renderizada de cada ventana. Las tres comparten el mismo index.html.
 * @param {import('playwright').Browser} browser
 * @param {'operator' | 'projector' | 'stage'} viewName
 * @param {() => Promise<string>} [describeFailure]
 */
async function waitForView(browser, viewName, describeFailure) {
  const selector = { operator: '.v0-shell', projector: '.projector-view', stage: '.stage-view' }[viewName];
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    for (const context of browser.contexts()) {
      for (const page of context.pages()) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) break;
        const visible = await Promise.race([
          page.locator(selector).isVisible().catch(() => false),
          new Promise((done) => setTimeout(() => done(false), Math.min(1000, remaining))),
        ]);
        if (visible) return page;
      }
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  const extra = describeFailure ? await describeFailure().catch(() => '') : '';
  throw new Error(`No apareció la ventana WebView2 para la vista "${viewName}"${extra ? ` (${extra})` : ''}`);
}

/**
 * Arranca el ejecutable real de Proyecta Desktop con un directorio de datos aislado
 * (`PROYECTA_DATA_DIR`) y puerto CDP para automatizar WebView2 sin tocar datos del usuario.
 *
 * @param {string} dataDir
 * @param {string} wv2Dir
 * @param {string} caseName
 */
async function launchDesktop(dataDir, wv2Dir, caseName) {
  const cdpPort = await findFreePort();
  const child = spawn(desktopExe, [], {
    env: {
      ...process.env,
      PROYECTA_DATA_DIR: dataDir,
      WEBVIEW2_USER_DATA_FOLDER: wv2Dir,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${cdpPort}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderr = '';
  child.stdout.resume();
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + String(chunk)).slice(-4000);
  });
  const closed = new Promise((done) => child.once('close', done));
  /** @type {Error | undefined} */
  let spawnError;
  child.once('error', (error) => { spawnError = error; });

  /** @type {import('playwright').Browser | undefined} */
  let browser;
  /** @type {Awaited<ReturnType<typeof startPlaywrightDiagnostics>> | undefined} */
  let finishDiagnostics;
  /** @type {string[]} */
  const pageErrors = [];
  let stopped = false;

  /** @param {import('playwright').Page} page */
  function trackPage(page) {
    page.on('pageerror', (error) => {
      if (pageErrors.length < 10) pageErrors.push(error.message);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error' && pageErrors.length < 10) pageErrors.push(msg.text());
    });
  }

  async function describeFailure() {
    const pages = browser?.contexts().flatMap((context) => context.pages()) ?? [];
    const urls = pages.map((page) => page.url()).join(', ') || 'sin páginas';
    const toasts = [];
    for (const page of pages) {
      const text = await Promise.race([
        page.locator('.toast').allTextContents().catch(() => []),
        new Promise((done) => setTimeout(() => done([]), 300)),
      ]);
      for (const item of text) {
        if (item.trim()) toasts.push(item.trim());
      }
    }
    return [
      `pages=[${urls}]`,
      toasts.length ? `toast=${JSON.stringify(toasts)}` : '',
      pageErrors.length ? `console=${JSON.stringify(pageErrors)}` : '',
      stderr.trim() ? `stderr=${JSON.stringify(stderr.trim().slice(-400))}` : '',
    ].filter(Boolean).join('; ');
  }

  /** @param {boolean} [failed] */
  async function stop(failed = false) {
    if (stopped) return;
    stopped = true;
    await withCleanup(async (defer) => {
      defer(async () => {
        if (child.exitCode === null && child.signalCode === null && !spawnError) {
          if (process.platform === 'win32' && child.pid) {
            try {
              execFileSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
            } catch { /* Process may have exited already. */ }
          }
          if (child.exitCode === null && child.signalCode === null) child.kill();
        }
        await Promise.race([
          closed,
          new Promise((_, reject) => {
            setTimeout(() => reject(new Error('Desktop no liberó el proceso CDP')), 5000).unref();
          }),
        ]);
      });
      defer(() => browser?.close());
      await finishDiagnostics?.(failed);
      if (child.exitCode === null && child.signalCode === null && !spawnError && browser) {
        const mainPage = browser.contexts()[0]?.pages()[0];
        if (mainPage && !mainPage.isClosed()) {
          await Promise.race([
            mainPage.evaluate(() => {
              const tauri = Reflect.get(window, '__TAURI__');
              return tauri?.window?.getCurrentWindow?.().close();
            }).catch(() => undefined),
            new Promise((done) => setTimeout(done, 1500)),
          ]);
          await Promise.race([
            closed,
            new Promise((done) => setTimeout(done, 3000)),
          ]);
        }
      }
    });
  }

  try {
    const deadline = Date.now() + 45000;
    let lastCdpError;
    while (Date.now() < deadline) {
      if (spawnError) throw spawnError;
      if (child.exitCode !== null) {
        throw new Error(`proyecta-desktop terminó prematuramente (${child.exitCode}): ${stderr.trim()}`);
      }
      try {
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`, { timeout: 1500 });
        break;
      } catch (error) {
        lastCdpError = error;
        await new Promise((done) => setTimeout(done, 200));
      }
    }
    if (!browser) {
      throw new Error(`No se pudo conectar por CDP a WebView2: ${stderr.trim()}`, { cause: lastCdpError });
    }
    const context = browser.contexts()[0];
    if (context) {
      for (const page of context.pages()) trackPage(page);
      context.on('page', trackPage);
      finishDiagnostics = await startPlaywrightDiagnostics(context, 'desktop-e2e', caseName);
    }
    const operator = await waitForView(browser, 'operator', describeFailure);
    await access(join(dataDir, 'songbook.sqlite3'));
    operator.on('dialog', (dialog) => dialog.accept());
    return { browser, operator, stop, describeFailure, closed };
  } catch (error) {
    await withCleanup(async (defer) => {
      defer(() => stop(true));
      throw error;
    });
    throw error;
  }
}

/**
 * @param {string} caseName
 * @param {(helpers: {
 *   dataDir: string,
 *   startApp: () => Promise<Awaited<ReturnType<typeof launchDesktop>>>,
 * }) => Promise<void>} fn
 */
async function withDesktopCase(caseName, fn) {
  await withCleanup(async (defer) => {
    const root = await mkdtemp(join(tmpdir(), 'proyecta-desktop-e2e-'));
    defer(async () => {
      // WebView2 processes may release their profile after the Tauri parent exits.
      const deadline = Date.now() + 10000;
      for (;;) {
        try {
          await rm(root, { recursive: true, force: true });
          break;
        } catch (error) {
          if (!['EBUSY', 'EPERM', 'ENOTEMPTY'].includes((/** @type {NodeJS.ErrnoException} */ (error)).code ?? '') || Date.now() >= deadline) throw error;
          await new Promise((done) => setTimeout(done, 150));
        }
      }
    });
    const dataDir = join(root, 'data');
    let sessionNumber = 0;
    let failed = true;
    await fn({
      dataDir,
      startApp: async () => {
        sessionNumber++;
        const session = await launchDesktop(dataDir, join(root, `wv2-${sessionNumber}`), `${caseName}-${sessionNumber}`);
        defer(() => session.stop(failed));
        return session;
      },
    });
    failed = false;
  });
}

/**
 * @param {import('playwright').Page} operator
 * @param {string} title
 * @param {string} lyrics
 */
async function createSongAndAddTwice(operator, title, lyrics) {
  await operator.locator('.v0-sidebar [data-action="tab-library"]').click();
  await operator.locator('[data-action="new-song"]').click();
  await operator.locator('#song-title').fill(title);
  await operator.locator('#song-lyrics').fill(lyrics);
  await operator.locator('#save-song').click();
  await operator.locator('.song-card', { hasText: title }).waitFor();

  for (let i = 0; i < 2; i++) {
    await operator.locator('.v0-sidebar [data-action="tab-library"]').click();
    await operator
      .locator('.song-card', { hasText: title })
      .locator('[data-action="add-song"]')
      .click();
  }
  await operator.locator('.service-card').nth(1).waitFor();
}

const require = createRequire(import.meta.url);

/**
 * Seed only the isolated test database after the normal Rust initialization.
 * @param {import('playwright').Page} page
 * @param {string} command
 * @param {Record<string, unknown>} [args]
 */
function desktopInvoke(page, command, args = {}) {
  return page.evaluate(({ command, args }) => {
    const tauri = Reflect.get(window, "__TAURI__");
    return tauri.core.invoke(command, args);
  }, { command, args });
}

/** @param {string} dataDir */
function seedBible(dataDir) {
  const { Database } = require('bun:sqlite');
  const db = new Database(join(dataDir, 'bible.sqlite3'), { create: false });
  try {
    db.transaction(() => {
      db.run('INSERT INTO translations VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
        'synthetic', 'Ficticia', 'Edición sintética', 'es', '', '', '',
        JSON.stringify({books:3, chapters:4, verses:22, missingChapters:['John.4'], verseGaps:[]}),
      ]);
      db.run('INSERT INTO translations VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
        'alternate', 'Alterna', 'Edición alterna', 'es', '', '', '',
        JSON.stringify({books:1, chapters:1, verses:1, missingChapters:[], verseGaps:[]}),
      ]);
      db.run("INSERT INTO books VALUES ('synthetic','John','Juan',0), ('synthetic','Acts','Hechos',1), ('synthetic','Gen','Genesis',2), ('alternate','John','Juan',0)");
      const insert = db.prepare('INSERT INTO verses VALUES (?,?,?,?,?,?)');
      insert.run('synthetic','John',3,1,'John.3.1','Primero');
      insert.run('synthetic','John',3,3,'John.3.3','Palabra de prueba '.repeat(60));
      insert.run('synthetic','John',3,7,'John.3.7','Tercero');
      insert.run('synthetic','John',5,4,'John.5.4','Capítulo posterior');
      insert.run('synthetic','Acts',2,9,'Acts.2.9','Libro posterior');
      for (let number = 1; number <= 17; number++) {
        insert.run('synthetic','Gen',1,number,`Gen.1.${number}`,`Versículo sintético ${number}`);
      }
      insert.run('alternate','John',3,1,'John.3.1','Vista previa distinta');
    })();
  } finally { db.close(); }
}

const clipId = 'a4d3bab7-42cb-4e15-88f9-3c9860dcab81';

/** @param {string} dataDir */
async function seedMedia(dataDir, withFailures = false) {
  const mediaDir = join(dataDir, 'media');
  const mediaPath = join(mediaDir, 'blue-tone.mp4');
  await mkdir(mediaDir, { recursive: true });
  await copyFile(join(testsDir, 'fixtures', 'blue-tone.mp4'), mediaPath);
  const entry = (/** @type {string} */ id, /** @type {string} */ title, /** @type {string} */ path) =>
    ({ id, kind: 'video', title, mediaPath: path, slides: [{ id, body: title }] });
  const service = [entry(clipId, 'Clip sintético', mediaPath)];
  if (withFailures) {
    const unreadable = join(mediaDir, 'unreadable.mp4');
    await writeFile(unreadable, 'Not a video');
    service.push(entry('215c9afd-abd0-41bd-a176-f44d4ed88b06', 'Clip incompatible', unreadable));
    service.push(entry('27fc0a68-f8bd-4616-b123-40ef2f508110', 'Clip ausente', join(mediaDir, 'missing.mp4')));
  }
  await writeFile(join(dataDir, 'library.json'), JSON.stringify({ service, preview: { entryId: clipId, slideIndex: 0 } }));
}

const smokeOnly = process.argv.includes('--cdp-smoke');
const checkPhysicalOutput = process.argv.includes('--physical-output');
const suiteName = smokeOnly ? 'Proyecta Desktop CDP smoke'
  : checkPhysicalOutput ? 'Proyecta Desktop: salida física' : 'Proyecta Desktop E2E Windows';
await runSuite(suiteName, smokeOnly ? [{
  name: 'Desktop: el operador responde por CDP con WebView2',
  fn: (caseName) => withDesktopCase(caseName, async ({ startApp }) => {
    if (process.env.PROYECTA_CDP_REQUIRE_MEDIUM === '1') {
      const groups = execFileSync('whoami.exe', ['/groups', '/fo', 'csv', '/nh'], { encoding: 'utf8' });
      assert.match(groups, /"S-1-16-8192"/, 'El proceso del smoke no tiene integridad Medium');
      console.log('[INFO] Integridad Medium verificada (S-1-16-8192)');
    }
    await startApp();
  }),
}] : checkPhysicalOutput ? [{
  name: 'Pantallas: abrir una salida asignada, respetar negro y cubrir su viewport',
  fn: (caseName) => withDesktopCase(caseName, async ({ dataDir, startApp }) => {
    await seedMedia(dataDir);
    const { operator, browser } = await startApp();
    const context = browser.contexts()[0];
    const panel = await desktopInvoke(operator, 'display_panel');
    const main = await operator.evaluate(async () => {
      const tauri = Reflect.get(window, '__TAURI__');
      return (await tauri.window.currentMonitor()).position;
    });
    const target = panel.monitors.find((/** @type {{id: string | null, duplicated: boolean, recoverable: boolean, x: number, y: number}} */ display) =>
      display.id && !display.duplicated && display.recoverable && (display.x !== main.x || display.y !== main.y));
    assert.ok(target, 'Se requiere un segundo monitor con identificación inequívoca');
    await desktopInvoke(operator, 'change_displays', { request: { action: 'assign', id: target.id, role: 'public' } });
    await desktopInvoke(operator, 'add_custom_text', { draft: { title: 'Prueba física', body: 'Texto sintético' } });
    await desktopInvoke(operator, 'change_displays', { request: { action: 'autoOpen', id: target.id, enabled: false } });
    const selection = (await desktopInvoke(operator, 'get_snapshot')).preview;
    await desktopInvoke(operator, 'project_slide', { id: selection.entryId, slideIndex: selection.slideIndex });
    assert.equal(context.pages().length, 1, 'La salida desactivada queda cerrada');
    await desktopInvoke(operator, 'change_displays', { request: { action: 'autoOpen', id: target.id, enabled: true } });
    await desktopInvoke(operator, 'set_blank', { blank: true });
    const opened = context.waitForEvent('page', { timeout: 5000 });
    await desktopInvoke(operator, 'go_live');
    const output = await opened;
    await output.locator('.projector-view.blackout').waitFor();
    await desktopInvoke(operator, 'set_blank', { blank: false });
    const canvas = output.locator('.configured-output');
    await canvas.waitFor();
    assert.match(await canvas.innerText(), /Texto sintético/);
    const geometry = await canvas.evaluate(node => ({
      width: innerWidth * devicePixelRatio,
      height: innerHeight * devicePixelRatio,
      left: node.getBoundingClientRect().left,
      right: node.getBoundingClientRect().right,
      viewport: innerWidth,
    }));
    assert.ok(Math.abs(geometry.width - target.width) <= 1, JSON.stringify(geometry));
    assert.ok(Math.abs(geometry.height - target.height) <= 1, JSON.stringify(geometry));
    assert.equal(geometry.left, 0);
    assert.equal(geometry.right, geometry.viewport);
    const closed = output.waitForEvent('close', { timeout: 5000 });
    await operator.keyboard.press('Escape');
    await closed;
    await operator.locator('.live-card [data-action="toggle-projector"]', { hasText: 'Abrir' }).waitFor();

    const doubleClickOpened = context.waitForEvent('page', { timeout: 5000 });
    await operator.locator('[data-action="select-slide"]').first().dblclick({ delay: 120 });
    const doubleClickOutput = await doubleClickOpened;
    await doubleClickOutput.locator('.configured-output').filter({ hasText: 'Texto sintético' }).waitFor();
    const doubleClickClosed = doubleClickOutput.waitForEvent('close', { timeout: 5000 });
    await operator.keyboard.press('Escape');
    await doubleClickClosed;

    await desktopInvoke(operator, 'change_displays', { request: { action: 'assign', id: target.id, role: null } });
    await desktopInvoke(operator, 'toggle_projector');
    const legacy = await waitForView(browser, 'projector');
    await desktopInvoke(operator, 'change_displays', { request: { action: 'assign', id: target.id, role: 'public' } });
    await desktopInvoke(operator, 'select_preview', { id: clipId, slideIndex: 0 });
    const openedAgain = context.waitForEvent('page', { timeout: 5000 });
    await desktopInvoke(operator, 'go_live');
    const configured = await openedAgain;
    const controls = operator.locator('[data-media-controls]');
    await controls.locator('[data-media-command="pause"]').click();
    await controls.locator('[data-media-control="volume"]').fill('0');
    await controls.locator('[data-media-command="play"]').click();
    await controls.locator('[data-media-control="seek"]').fill('0.8');
    await controls.locator('[data-media-command="pause"]').click();
    for (const [page, muted] of /** @type {const} */ ([[legacy, false], [configured, true]])) {
      await page.waitForFunction(expectedMuted => {
        const video = document.querySelector('video');
        return video && video.muted === expectedMuted && video.paused
          && video.currentTime >= 0.65 && video.currentTime < 1.6;
      }, muted, { timeout: 5000 });
    }
  }),
}] : [
  {
    name: 'Crear canción, añadirla dos veces al servicio, persistir y reabrir tras reinicio real',
    fn: (caseName) =>
      withDesktopCase(caseName, async ({ dataDir, startApp }) => {
        const firstRun = await startApp();
        await createSongAndAddTwice(
          firstRun.operator,
          'Canto E2E',
          'Primera estrofa\n\nCoro final',
        );
        assert.equal(await firstRun.operator.locator('.service-card').count(), 2);
        await access(join(dataDir, 'library.json'));
        await access(join(dataDir, 'songbook.sqlite3'));
        await firstRun.stop();

        const secondRun = await startApp();
        assert.equal(await secondRun.operator.locator('.service-card').count(), 2);
        await secondRun.operator.locator('.service-card', { hasText: 'Canto E2E' }).first().waitFor();
        await secondRun.operator.locator('.v0-sidebar [data-action="tab-library"]').click();
        await secondRun.operator.locator('.song-card', { hasText: 'Canto E2E' }).waitFor();
      }),
  },

  {
    name: 'Proyectar al directo, navegar con teclado y apagar/restaurar pantalla negra sin perder posición',
    fn: (caseName) =>
      withDesktopCase(caseName, async ({ startApp }) => {
        const app = await startApp();
        const { operator, browser, describeFailure } = app;

        await operator.locator('.v0-sidebar [data-action="tab-library"]').click();
        await operator.locator('[data-action="new-song"]').click();
        await operator.locator('#song-title').fill('Navegación directa');
        await operator.locator('#song-lyrics').fill('Diapo uno\n\nDiapo dos');
        await operator.locator('#save-song').click();
        await operator
          .locator('.song-card', { hasText: 'Navegación directa' })
          .locator('[data-action="add-song"]')
          .click();

        await operator.locator('.service-card').first().locator('.service-title').click();
        const secondSlide = operator.locator('.slide-chip', { hasText: 'Diapo dos' });
        await secondSlide.dblclick({ delay: 120 });
        await operator.waitForFunction(async () => (await Reflect.get(window, '__TAURI__').core.invoke('get_snapshot')).live?.slideIndex === 1);
        assert.equal(await operator.locator('.slide-chip.is-live').count(), 0);
        assert.equal((await desktopInvoke(operator, 'get_snapshot')).live.slideIndex, 1);
        await operator.locator('.slide-chip', { hasText: 'Diapo uno' }).click();
        await operator.locator('.live-card [data-action="toggle-projector"]').click();
        const projector = await waitForView(browser, 'projector', describeFailure);

        await operator.locator('.preview-card [data-action="go-live"]').click();
        await projector.locator('.projector-content').filter({ hasText: 'Diapo uno' }).waitFor();

        await operator.bringToFront();
        await operator.locator('[data-action="edit-theme"]').click();
        await operator.locator('#theme-font-list option[value="Consolas"]').waitFor({ state: 'attached' });
        const fontOption = operator.locator('#theme-font-list option').evaluateAll(options =>
          options.map(option => option.getAttribute('value')).find(value => value && value === 'Consolas'),
        );
        assert.equal(await fontOption, 'Consolas');
        await operator.locator('#theme-font').fill('Consolas');
        assert.match(await operator.locator('#theme-font-sample').evaluate(node => getComputedStyle(node).fontFamily), /Consolas/);
        await operator.locator('#theme-size').fill('120');
        await operator.locator('#save-theme').click();
        await operator.locator('#save-theme').waitFor({ state: 'detached' });
        await projector.waitForFunction(() => {
          const content = document.querySelector('.projector-content');
          return content && getComputedStyle(content).fontSize === '120px';
        });
        assert.match(await projector.locator('.projector-content').evaluate(node => getComputedStyle(node).fontFamily), /Consolas/);
        assert.equal(await operator.locator('.preview-card .stage-virtual-frame').evaluate(node => getComputedStyle(node).fontSize), '120px');

        await operator.locator('[data-action="edit-theme"]').click();
        await operator.locator('#theme-auto').check();
        await operator.locator('#save-theme').click();
        await projector.locator('html[data-projection-auto]').waitFor();
        const autoSize = await projector.locator('.projector-content').evaluate(node => ({
          actual: parseFloat(getComputedStyle(node).fontSize),
          expected: Math.min(120, innerWidth * .05, innerHeight * .08),
        }));
        assert.ok(Math.abs(autoSize.actual - autoSize.expected) < 1, JSON.stringify(autoSize));

        await operator.locator('.slide-chip', { hasText: 'Diapo dos' }).click();
        await operator.locator('.preview-card .stage-aspect-box', { hasText: 'Diapo dos' }).waitFor();
        await operator.locator('.slide-chip.is-live', { hasText: 'Diapo uno' }).waitFor();
        assert.match(await projector.locator('.projector-content').innerText(), /Diapo uno/);

        await operator.keyboard.press('ArrowRight');
        await projector.locator('.projector-content').filter({ hasText: 'Diapo dos' }).waitFor();

        await operator.keyboard.press('ArrowLeft');
        await projector.locator('.projector-content').filter({ hasText: 'Diapo uno' }).waitFor();

        await operator.locator('[data-action="blank"]').click();
        await projector.locator('.projector-view.blackout').waitFor();
        assert.equal(await projector.locator('.projector-content').count(), 0);
        await operator.locator('.slide-chip', { hasText: 'Diapo uno' }).click();
        const blackSnapshot = await desktopInvoke(operator, 'go_live');
        assert.equal(blackSnapshot.blankMode, 'black');

        await operator.locator('[data-action="blank"]').click();
        await projector.locator('.projector-content').filter({ hasText: 'Diapo uno' }).waitFor();

        await projector.bringToFront();
        try {
          await projector.keyboard.press('Escape');
        } catch (error) {
          // The keydown can close the projector before CDP sends keyup.
          if (!projector.isClosed()) throw error;
        }
        await operator
          .locator('.live-card [data-action="toggle-projector"]')
          .filter({ hasText: 'Abrir' })
          .waitFor();

        await operator.locator('.live-card [data-action="toggle-projector"]').click();
        const reopened = await waitForView(browser, 'projector', describeFailure);
        await reopened.locator('.projector-content', { hasText: 'Diapo uno' }).waitFor();
        await operator.bringToFront();
        await operator.locator('[data-action="edit-service-metadata"]').click();
        await operator.locator('#service-name').focus();
        await operator.keyboard.press('Escape');
        await operator.locator('#service-name').waitFor({ state: 'detached', timeout: 5000 });
        assert.match(await reopened.locator('.projector-content').innerText(), /Diapo uno/);

        await operator.keyboard.press('Escape');
        await operator.locator('.live-card [data-action="toggle-projector"]', { hasText: 'Abrir' }).waitFor();
        assert.equal(await operator.locator('.service-card').count(), 1);
        assert.equal(await operator.locator('.state-badge.is-live').count(), 0);
        assert.match(await operator.locator('.live-card .stage-aspect-box').innerText(), /Diapo uno/);
      }),
  },

  {
    name: 'Notas privadas e indicación privada aparecen en Escenario y nunca en Proyección',
    fn: (caseName) =>
      withDesktopCase(caseName, async ({ startApp }) => {
        const app = await startApp();
        const { operator, browser, describeFailure } = app;

        await operator.locator('.v0-sidebar [data-action="tab-library"]').click();
        await operator.locator('[data-action="new-song"]').click();
        await operator.locator('#song-title').fill('Privacidad escenario');
        await operator.locator('#song-lyrics').fill('Letra pública');
        await operator.locator('#save-song').click();
        await operator
          .locator('.song-card', { hasText: 'Privacidad escenario' })
          .locator('[data-action="add-song"]')
          .click();

        await operator.locator('.service-card').first().locator('[data-action="edit-notes"]').click();
        await operator.locator('#entry-notes').fill('Nota secreta de ensayo');
        await operator.locator('#save-notes').click();
        await operator.locator('#save-notes').waitFor({ state: 'hidden' });
        assert.equal((await desktopInvoke(operator, 'get_snapshot')).service[0].notes, 'Nota secreta de ensayo');

        await operator.locator('.service-card').first().locator('.service-title').click();
        await operator.locator('.preview-card [data-action="go-live"]').click();

        await operator.locator('.live-card [data-action="toggle-projector"]').click();
        const projector = await waitForView(browser, 'projector', describeFailure);

        await operator.locator('.live-card [data-action="open-stage"]').click();
        const stage = await waitForView(browser, 'stage', describeFailure);
        await projector.evaluate(async () => {
          const tauri = Reflect.get(window, "__TAURI__");
          /** @type {unknown[]} */
          const deliveries = [];
          Reflect.set(window, "qaOutputDeliveries", deliveries);
          for (const event of ["output-state", "engine-state"]) {
            await tauri.event.listen(event, (/** @type {{payload: unknown}} */ { payload }) => deliveries.push(payload));
          }
        });
        await operator.bringToFront();

        await operator.locator('[data-action="stage-cue"]').click();
        await operator.locator('#alert-text').fill('Repetir el puente');
        await operator.locator('#send-alert').click();
        await operator.locator('.alerts-card').getByText('Repetir el puente', { exact: true }).waitFor();

        await stage.bringToFront();
        const stagePayload = await desktopInvoke(stage, 'get_snapshot');
        assert.equal(stagePayload.service[0]?.notes, 'Nota secreta de ensayo');
        assert.equal(stagePayload.alert?.text, 'Repetir el puente');
        await stage.locator('.stage-notes').filter({ hasText: 'Nota secreta de ensayo' }).waitFor();
        await stage.locator('.alert-banner').filter({ hasText: 'Repetir el puente' }).waitFor();
        await stage.locator('.stage-current-text').filter({ hasText: 'Letra pública' }).waitFor();

        await projector.locator('.projector-content').filter({ hasText: 'Letra pública' }).waitFor();
        assert.equal(await projector.locator('.alert-banner').count(), 0);
        const projectorText = (await projector.locator('.projector-view').textContent()) || '';
        assert(!projectorText.includes('Nota secreta de ensayo'));
        assert(!projectorText.includes('Repetir el puente'));
        await projector.waitForFunction(() => Reflect.get(window, "qaOutputDeliveries").length > 0);
        /** @type {unknown[]} */
        const deliveries = await projector.evaluate(() => Reflect.get(window, "qaOutputDeliveries"));
        assert(deliveries.every(frame => frame === null), 'La notificación pública no debe llevar un snapshot');
        const payload = JSON.stringify(await desktopInvoke(projector, 'get_snapshot'));
        assert(!payload.includes('Nota secreta de ensayo'));
        assert(!payload.includes('Repetir el puente'));
        await assert.rejects(() => desktopInvoke(projector, 'get_lan_status'));
      }),
  },
  {
    name: 'Biblia: vista previa, doble clic, rangos, fragmentos y lectura aislada en WebView2',
    fn: (caseName) =>
      withDesktopCase(caseName, async ({ dataDir, startApp }) => {
        const {operator} = await startApp();
        await desktopInvoke(operator, 'bible_query', {request:{action:'editions'}});
        seedBible(dataDir);
        await operator.locator('[data-action="tab-bible"]').click();
        await operator.locator('#bible-edition').selectOption('synthetic');
        const verse = (/** @type {string} */ id) => operator.locator(`[data-verse="${id}"]`);
        const first = verse('John.3.1');
        const second = verse('John.3.3');
        const last = verse('John.3.7');
        await second.waitFor();
        const verseOverflows = await second.evaluate(node => node.scrollWidth > node.clientWidth + 1);
        assert.equal(verseOverflows, false, 'Long verses must wrap within their row');
        const live = operator.locator('.bible-navigation [role="status"]');
        const snapshot = () => desktopInvoke(operator, 'get_snapshot');
        await first.click();
        await last.click({modifiers:['Shift']});
        assert.equal(await operator.locator('[data-verse][aria-pressed="true"]').count(), 3);
        await second.click({modifiers:['Control']});
        assert.equal(await operator.locator('[data-verse][aria-pressed="true"]').count(), 2);
        assert.equal((await snapshot()).live, null);

        await second.dblclick();
        await second.and(operator.locator('.is-projected')).waitFor();
        assert.match((await live.textContent()) || '', /Juan 3:3/);
        const firstFragment = (await snapshot()).live;
        await operator.locator('.bible-navigation [data-action="next-live"]').click();
        assert.equal((await snapshot()).live.slideIndex, firstFragment.slideIndex + 1);
        await operator.locator('#bible-text').fill('sin buscar todavía');
        await operator.keyboard.press('ArrowRight');
        assert.equal((await snapshot()).live.slideIndex, firstFragment.slideIndex + 1);
        assert.equal(await operator.locator('#bible-text').inputValue(), 'sin buscar todavía');
        await operator.locator('#bible-text').fill('');

        await first.click();
        await second.click({modifiers:['Shift']});
        await operator.locator('[data-action="bible-read"]').click();
        await live.filter({hasText:'Juan 3:1'}).waitFor();
        await operator.locator('[data-action="bible-next"]').click();
        await live.filter({hasText:'Juan 3:3'}).waitFor();
        await operator.locator('[data-action="bible-next"]').click();
        assert.match((await live.textContent()) || '', /Juan 3:3/);

        await last.click();
        await operator.locator('[data-action="bible-read"]').click();
        await live.filter({hasText:'Juan 3:7'}).waitFor();
        await operator.locator('[data-action="bible-next"]').click();
        await live.filter({hasText:'Juan 5:4'}).waitFor();
        await operator.locator('[data-action="bible-next"]').click();
        await live.filter({hasText:'Hechos 2:9'}).waitFor();
        await operator.locator('#bible-edition').selectOption('alternate');
        await verse('John.3.1').click();
        assert.match((await live.textContent()) || '', /Hechos 2:9/);
        await operator.keyboard.press('Enter');
        await live.filter({hasText:'Juan 3:1 · Alterna'}).waitFor();
        const bibleSnap = await snapshot();
        const bibleSlide = bibleSnap.bibleLive?.slides?.[bibleSnap.live?.slideIndex ?? 0];
        assert(bibleSlide?.body && !bibleSlide.body.includes('Juan 3:1'), 'El cuerpo bíblico no debe duplicar la referencia');
        assert.equal(bibleSlide?.label, 'Juan 3:1 · Alterna');
        assert.equal(bibleSnap.service.length, 0);

        await operator.locator('#bible-edition').selectOption('synthetic');
        await second.waitFor();
        await operator.locator('#bible-text').fill('Gn 1:1-17');
        await operator.locator('#bible-text').press('Enter');
        await verse('Gen.1.17').waitFor({ timeout: 5000 });
        assert.equal(await operator.locator('[data-verse]').count(), 17);
        await operator.locator('#bible-book').selectOption('Gen');
        await operator.locator('#bible-verse').selectOption('Gen.1.17');
        await verse('Gen.1.17').and(operator.locator('[aria-pressed="true"]')).waitFor();
        assert.match((await live.textContent()) || '', /Juan 3:1 · Alterna/);
        await verse('Gen.1.1').dblclick();
        await verse('Gen.1.1').and(operator.locator('.is-projected')).waitFor();
        for (let number = 2; number <= 17; number++) {
          if (number % 2 === 0) await operator.keyboard.press('ArrowRight');
          else await operator.locator('[data-action="bible-next"]').click();
          const current = verse(`Gen.1.${number}`);
          await current.and(operator.locator('.is-projected[aria-pressed="true"]')).waitFor();
        }
        await operator.keyboard.press('ArrowLeft');
        await verse('Gen.1.16').and(operator.locator('.is-projected[aria-pressed="true"]')).waitFor();
        await operator.locator('[data-action="bible-prev"]').click();
        await verse('Gen.1.15').and(operator.locator('.is-projected[aria-pressed="true"]')).waitFor();
        assert.equal((await snapshot()).service.length, 0);
      }),
  },
  {
    name: 'Multimedia: cargar un MP4 sintético en WebView2 sin sustituir el servicio',
    fn: (caseName) =>
      withDesktopCase(caseName, async ({ dataDir, startApp }) => {
        await seedMedia(dataDir, true);
        const { operator, browser, describeFailure } = await startApp();
        await operator.waitForFunction(() => {
          const preview = document.querySelector('.preview-card video');
          return preview instanceof HTMLVideoElement && preview.videoWidth === 64 && preview.muted && preview.paused;
        });
        await operator.locator('.live-card [data-action="toggle-projector"]').click();
        const projector = await waitForView(browser, 'projector', describeFailure);
        await operator.locator('.preview-card [data-action="go-live"]').click();
        await projector.waitForFunction(() => {
          const video = document.querySelector('video');
          return video && (video.readyState >= HTMLMediaElement.HAVE_METADATA || video.error);
        }, null, { timeout: 5000 });
        const video = projector.locator('video');
        const playback = await video.evaluate(node => {
          if (!(node instanceof HTMLVideoElement)) throw new Error('Expected local video');
          return { error: node.error?.message, width: node.videoWidth, height: node.videoHeight };
        });
        assert.deepEqual(playback, { error: undefined, width: 64, height: 48 });
        await assert.rejects(() => desktopInvoke(projector, 'control_media', {entry:clipId, action:{action:'stop'}}));
        const controls = operator.locator('[data-media-controls]');
        await controls.locator('[data-media-command="pause"]').click();
        await projector.waitForFunction(() => document.querySelector('video')?.paused);
        await controls.locator('[data-media-command="stop"]').click();
        await projector.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 1) < .1);
        await controls.locator('[data-media-control="volume"]').fill('0');
        await controls.locator('[data-media-control="fit"]').selectOption('cover');
        await controls.locator('[data-media-command="play"]').click();
        await projector.waitForFunction(() => {
          const video = document.querySelector('video');
          return video && !video.paused && video.volume === 0 && getComputedStyle(video).objectFit === 'cover';
        });
        await controls.locator('[data-media-control="seek"]').fill('1');
        await projector.waitForFunction(() => document.querySelector('video')?.ended);
        await controls.locator('[data-media-status]', {hasText: 'Finalizado'}).waitFor();
        const snap = await desktopInvoke(operator, 'get_snapshot');
        assert.equal(snap.service[0].id, clipId);
        assert.equal(snap.live.entryId, clipId);
        await operator.locator('.service-card', {hasText: 'Clip incompatible'}).locator('.service-title').click();
        await operator.locator('.preview-card .media-error', {hasText: 'No se pudo reproducir'}).waitFor();
        await operator.locator('.service-card', {hasText: 'Clip ausente'}).locator('.service-title').click();
        await operator.locator('.preview-card [role="status"]', {hasText: 'No se encuentra el archivo'}).waitFor();
        assert.equal((await desktopInvoke(operator, 'get_snapshot')).live.entryId, clipId);
      }),
  },
  {
    name: 'Perfiles: proteger una bóveda con Windows, bloquear y volver a abrir',
    fn: (caseName) =>
      withDesktopCase(caseName, async ({ dataDir, startApp }) => {
        const firstRun = await startApp();
        const { operator } = firstRun;
        await operator.locator('[data-action="shared-library"]').click();
        const ws = operator.locator('.shared-workspace');
        await ws.getByRole('button', {name:'Bloquear perfiles'}).waitFor();
        await ws.getByRole('button', {name:'Bloquear perfiles'}).click();
        await ws.getByRole('button', {name:'Desbloquear con Windows'}).waitFor();
        assert.equal(await ws.getByLabel('Clave local', {exact:false}).count(), 0);
        assert.equal((await desktopInvoke(operator, 'shared_action', {request:{action:'status'}})).unlocked, false);
        assert.ok((await readFile(join(dataDir, 'profiles.windows-key'))).length > 32);
        await ws.locator('[data-shared="close"]').click();
        await operator.locator('.v0-sidebar [data-action="tab-library"]').click();
        await operator.locator('.song-list').waitFor();
        await firstRun.stop();
        const restarted = (await startApp()).operator;
        await restarted.locator('[data-action="shared-library"]').click();
        const reopened = restarted.locator('.shared-workspace');
        await reopened.getByRole('button', {name:'Bloquear perfiles'}).waitFor();
        assert.deepEqual((await desktopInvoke(restarted, 'shared_action', {request:{action:'status'}})).profiles, []);
      }),
  },
  {
    name: 'Operador: mantener barras visibles y redimensionar paneles sin scroll global',
    fn: (caseName) =>
      withDesktopCase(caseName, async ({ dataDir, startApp }) => {
        await mkdir(dataDir, { recursive: true });
        const service = Array.from({length:18}, (_, index) => {
          const id = crypto.randomUUID();
          return {id, kind:'custom-text', title:`Elemento sintético ${index + 1}`, slides:[{id, body:'Texto local'}]};
        });
        await writeFile(join(dataDir, 'library.json'), JSON.stringify({service}));
        const {operator} = await startApp();
        await operator.setViewportSize({width:860, height:625});
        const dimensions = await operator.evaluate(() => ({
          width: document.documentElement.scrollWidth,
          height: document.documentElement.scrollHeight,
          viewportWidth: innerWidth, viewportHeight: innerHeight,
          dockBottom: document.querySelector('.v0-control-dock')?.getBoundingClientRect().bottom ?? Infinity,
        }));
        assert.equal(dimensions.width, dimensions.viewportWidth);
        assert.equal(dimensions.height, dimensions.viewportHeight, 'The viewport must not scroll globally');
        assert.ok(dimensions.dockBottom <= dimensions.viewportHeight);
        assert.equal(await operator.locator('[data-action="lan-toggle"]').count(), 1);
        const list = operator.locator('.service-list');
        await list.hover();
        await operator.mouse.wheel(0, 320);
        await operator.waitForFunction(() => (document.querySelector('.service-list')?.scrollTop ?? 0) > 0);
        assert.equal(await operator.evaluate(() => scrollY), 0);
        const row = await list.evaluate(node => {
          node.scrollTop = 320;
          const listRect = node.getBoundingClientRect();
          const pane = node.closest('.v0-main')?.getBoundingClientRect();
          const top = Math.max(listRect.top, pane?.top ?? 0);
          const bottom = Math.min(listRect.bottom, pane?.bottom ?? innerHeight);
          const title = [...node.querySelectorAll('.service-title')].find(item => {
            const rect = item.getBoundingClientRect();
            return rect.top >= top + 8 && rect.bottom <= bottom - 8;
          });
          return {id:title?.closest('.service-card')?.getAttribute('data-id'), scrollTop:node.scrollTop};
        });
        assert.ok(row.id && row.scrollTop > 0, JSON.stringify(row));
        const card = operator.locator(`.service-card[data-id="${row.id}"]`);
        await card.locator('.service-title').click();
        await card.and(operator.locator('.selected')).waitFor();
        assert.equal(await list.evaluate(node => node.scrollTop), row.scrollTop);
        await operator.setViewportSize({width:640, height:600});
        assert.equal(await operator.evaluate(() => document.documentElement.scrollWidth), 640);
        assert.equal(await operator.evaluate(() => document.documentElement.scrollHeight), 600);
        await operator.getByRole('button', {name:'Guardar', exact:true}).waitFor();
        await operator.setViewportSize({width:1280, height:760});
        const splitter = operator.getByRole('separator', {name:'Redimensionar panel de proyección'});
        await splitter.waitFor();
        const width = Number(await splitter.getAttribute('aria-valuenow'));
        await splitter.press('ArrowLeft');
        assert.ok(Number(await splitter.getAttribute('aria-valuenow')) > width);
        assert.equal(await operator.locator('.live-card .stage-aspect-box').innerText(), 'La salida está en espera');
      }),
  },
  {
    name: 'Pantallas: configuración y radar flotante nativos sin iniciar captura',
    fn: (caseName) =>
      withDesktopCase(caseName, async ({ startApp }) => {
        const {operator, browser} = await startApp();
        await operator.locator('[data-action="display-manager"]').click();
        const panel = operator.locator('.screen-panel');
        await panel.locator('.screen-workspace-grid').waitFor();
        const monitor = panel.locator('[data-monitor]').first();
        await monitor.click();
        assert.equal(await monitor.getAttribute('aria-pressed'), 'true');
        assert.equal(await panel.locator('[data-assign="role"]').isVisible(), true);
        await panel.getByText('Perfiles de salida').waitFor();
        assert.equal(await panel.locator('[data-capture="fps-mode"] option[value="auto"]').count(), 1);
        assert.equal(await panel.locator('[data-capture="fps-mode"] option[value="custom"]').count(), 1);
        await panel.locator('[data-mode="radar"]').click();
        await panel.locator('.screen-mode').filter({hasText:'Radar de cursor'}).waitFor();
        assert.equal(await panel.locator('img').count(), 0);
        assert.equal(await panel.locator('canvas').count(), 0);

        const context = browser.contexts()[0];
        const opened = context.waitForEvent('page');
        await panel.locator('[data-screen="float"]').click();
        const radar = await opened;
        await radar.locator('#floating-radar [data-monitor]').first().waitFor();
        assert.equal(await radar.locator('[data-mode="radar"]').getAttribute('aria-pressed'), 'true');
        assert.equal(await radar.locator('img').count(), 0);
        await assert.rejects(() => desktopInvoke(radar, 'get_snapshot'));
        await radar.close();
        await panel.locator('[data-screen="close"]').click();
        assert.equal(await panel.count(), 0);
      }),
  },
  {
    name: 'Pantallas: captura real DXGI con canvas, telemetría FPS y liberación al volver a radar',
    fn: (caseName) =>
      withDesktopCase(caseName, async ({ startApp }) => {
        const {operator} = await startApp();
        await operator.locator('[data-action="display-manager"]').click();
        const panel = operator.locator('.screen-panel');
        await panel.locator('.screen-workspace-grid').waitFor();
        await panel.locator('[data-mode="capture"]').click();
        await panel.locator('[data-capture="fps-mode"]').selectOption('custom');
        await panel.locator('[data-capture="custom-fps"]').fill('30');
        await panel.locator('[data-capture="custom-fps"]').dispatchEvent('change');
        await panel.locator('.screen-tile canvas').first().waitFor();
        await panel.waitForFunction(() => {
          const text = document.querySelector('.screen-capture-telemetry')?.textContent || '';
          return text.includes('Solicitado:') && text.includes('Efectivo:');
        });
        const telemetry = (await panel.locator('.screen-capture-telemetry').textContent()) || '';
        assert(telemetry.includes('30 FPS'), `Se esperaba telemetría con 30 FPS solicitados: ${telemetry}`);
        assert.equal(await panel.locator('.screen-tile img').count(), 0);

        await panel.locator('[data-mode="radar"]').click();
        await panel.locator('.screen-mode').filter({hasText:'Radar de cursor'}).waitFor();
        assert.equal(await panel.locator('.screen-tile canvas').count(), 0);
        await panel.locator('[data-screen="close"]').click();
      }),
  },
  {
    name: 'Servicio: texto completo, modos persistentes, edición contextual y preview proporcional',
    fn: (caseName) =>
      withDesktopCase(caseName, async ({ startApp }) => {
        const firstRun = await startApp();
        let {operator} = firstRun;
        const longLyrics = ['Línea 1 completa', 'Línea 2 completa', 'Línea 3 completa', 'Línea 4 completa', 'Línea 5 visible', 'Línea 6 final'].join('\n');
        await operator.locator('.v0-sidebar [data-action="tab-library"]').click();
        await operator.locator('[data-action="new-song"]').click();
        await operator.locator('#song-title').fill('Canto Largo');
        await operator.locator('#song-lyrics').fill(longLyrics);
        await operator.locator('#save-song').click();
        await operator.locator('.song-card', { hasText: 'Canto Largo' }).locator('[data-action="add-song"]').click();

        const listBtn = operator.locator('[data-action="slide-view-mode"][data-mode="list"]');
        assert.equal(await listBtn.getAttribute('aria-pressed'), 'true');
        const chipBody = operator.locator('.slide-strip.is-mode-list .slide-chip-body').first();
        await chipBody.waitFor();
        assert((await chipBody.textContent())?.includes('Línea 6 final'), 'La vista Lista debe mostrar las 6 líneas completas');
        const clamp = await chipBody.evaluate((el) => {
          const style = getComputedStyle(el);
          return style.webkitLineClamp || String(Reflect.get(style, 'lineClamp') || 'none');
        });
        assert.equal(clamp, 'none');

        await operator.locator('[data-action="slide-view-mode"][data-mode="compact"]').click();
        await operator.locator('.slide-strip.is-mode-compact [data-action="toggle-compact-slide"]').first().click();
        await operator.locator('.slide-strip.is-mode-compact .slide-chip-body').filter({hasText:'Línea 6 final'}).waitFor();

        await operator.locator('[data-action="slide-view-mode"][data-mode="grid"]').click();
        await operator.locator('.slide-strip.is-mode-grid').waitFor();

        await operator.locator('[data-action="edit-slide"]').first().click();
        await operator.locator('#quick-slide-body').fill('Corrección solo en este servicio');
        await operator.locator('input[name="quick-slide-scope"][value="service"]').check();
        await operator.locator('#save-quick-slide').click();
        const afterLocalEdit = await desktopInvoke(operator, 'get_snapshot');
        assert.equal(afterLocalEdit.service[0].slides[0].body, 'Corrección solo en este servicio');
        /** @type {{ title: string; slides: { body: string }[] }[]} */
        const songsList = afterLocalEdit.songs || [];
        const librarySong = songsList.find((s) => s.title === 'Canto Largo');
        assert(librarySong && !librarySong.slides[0].body.includes('Corrección solo en este servicio'));

        await operator.locator('.stage-aspect-box .stage-virtual-frame').first().waitFor();
        const previewSelect = operator.locator('.preview-card [data-action="select-preview-target"]');
        if (await previewSelect.count()) {
          await previewSelect.selectOption('auto');
        }

        await operator.reload();
        await operator.locator('.slide-strip.is-mode-grid').waitFor();
        assert.equal(await operator.locator('[data-action="slide-view-mode"][data-mode="grid"]').getAttribute('aria-pressed'), 'true');
      }),
  },
  {
    name: 'Temas reutilizables, escenario sin duplicación y cierre completo del operador',
    fn: (caseName) => withDesktopCase(caseName, async ({ startApp, dataDir }) => {
      const firstId = '51000000-0000-4000-8000-000000000001';
      const secondId = '51000000-0000-4000-8000-000000000002';
      await mkdir(dataDir, {recursive:true});
      await writeFile(join(dataDir, 'library.json'), JSON.stringify({
        service: [firstId, secondId].map((id, i) => ({id, title:'Tema ' + (i + 1), kind:'song', slides:[{id, body:'Letra sintética', chordsBody:'C G\nLetra sintética'}]})),
        preview:{entryId:firstId,slideIndex:0}, live:{entryId:firstId,slideIndex:0},
      }));
      const session = await startApp();
      const {operator,browser,describeFailure} = session;
      assert.equal(await operator.locator('.state-badge.is-live').count(), 0);
      await operator.locator('[data-action="edit-theme"]').click();
      await operator.locator('#theme-text').fill('#aabbcc');
      assert.equal(await operator.locator('#theme-font-sample').evaluate(node => getComputedStyle(node).color), 'rgb(170, 187, 204)');
      await operator.locator('[data-modal-cancel]').click();
      assert.equal((await desktopInvoke(operator,'get_snapshot')).theme.textColor, '#ffffff');
      await operator.locator('[data-action="edit-theme"]').click();
      await operator.locator('#theme-scope').selectOption('entry');
      await operator.locator('#theme-font').fill('Consolas');
      await operator.locator('#theme-italic').check();
      await operator.locator('#theme-bold').uncheck();
      await operator.locator('#theme-size').fill('80');
      await operator.locator('#theme-text').fill('#aabbcc');
      await operator.locator('#theme-margin').fill('8');
      await operator.locator('#theme-line').fill('150');
      await operator.locator('#theme-vertical').selectOption('top');
      await operator.locator('#theme-name').fill('Reutilizable');
      await operator.locator('#save-theme').click();
      await operator.locator('#save-theme').waitFor({state:'detached'});
      await operator.locator('.live-card [data-action="toggle-projector"]').click();
      const projector = await waitForView(browser,'projector',describeFailure);
      await operator.locator('.slide-chip.is-live').waitFor();
      await projector.waitForFunction(() => { const node = document.querySelector('.projector-content'); return node && getComputedStyle(node).fontSize === '80px'; });
      assert.equal(await projector.locator('.projector-content').evaluate(node => getComputedStyle(node).color), 'rgb(170, 187, 204)');
      assert.equal(await projector.locator('.projector-content').evaluate(node => getComputedStyle(node).fontStyle), 'italic');
      assert.equal(await projector.locator('.projector-view').evaluate(node => getComputedStyle(node).justifyContent), 'flex-start');
      await operator.bringToFront();
      await operator.locator('.service-card').nth(1).locator('.service-title').click();
      await operator.locator('[data-action="edit-theme"]').click();
      await operator.locator('#theme-scope').selectOption('entry');
      await operator.locator('#theme-preset').selectOption('Reutilizable');
      await operator.locator('#theme-size').fill('60');
      await operator.locator('#save-theme').click();
      await operator.locator('#save-theme').waitFor({state:'detached'});
      const snapshot = await desktopInvoke(operator,'get_snapshot');
      assert.equal(snapshot.service[0].theme.fontSizePx,80);
      assert.equal(snapshot.service[1].theme.fontSizePx,60);
      assert.equal(snapshot.themePresets.Reutilizable.fontSizePx,80);
      assert.equal(await projector.locator('.projector-content').evaluate(node => getComputedStyle(node).fontSize),'80px');
      await operator.locator('.live-card [data-action="open-stage"]').click();
      const stage = await waitForView(browser,'stage',describeFailure);
      await stage.locator('.stage-current-text').filter({hasText:'C G'}).waitFor();
      assert.equal((await stage.locator('.stage-current-text').innerText()).split('Letra sintética').length - 1, 1);
      assert.equal(await stage.locator('.stage-chords').count(),0);
      await operator.bringToFront();
      await operator.locator('[data-action="edit-stage"]').click();
      await operator.locator('#stage-chords').uncheck();
      await operator.locator('#stage-next').uncheck();
      await operator.locator('#stage-notes').uncheck();
      await operator.locator('#theme-size').fill('50');
      await operator.locator('#theme-text').fill('#ffeeaa');
      await operator.locator('#save-theme').click();
      await operator.locator('#save-theme').waitFor({state:'detached'});
      await stage.waitForFunction(() => !document.querySelector('.stage-current-text')?.textContent?.includes('C G') && !document.querySelector('.stage-next'));
      assert.equal(await stage.locator('.stage-current-text').evaluate(node => getComputedStyle(node).fontSize),'50px');
      assert.equal(await stage.locator('.stage-current-text').evaluate(node => getComputedStyle(node).color),'rgb(255, 238, 170)');
      // Native close must end the process without the harness killing it.
      await operator.evaluate(() => { void Reflect.get(window,'__TAURI__').window.getCurrentWindow().close(); });
      await Promise.race([session.closed, new Promise((_,reject) => setTimeout(() => reject(new Error('Operador dejó salidas abiertas')),10000))]);
      assert(projector.isClosed()); assert(stage.isClosed());
      const restarted = await startApp();
      assert.equal(await restarted.operator.locator('.state-badge.is-live').count(),0);
      const restored = await desktopInvoke(restarted.operator,'get_snapshot');
      assert.equal(restored.themePresets.Reutilizable.fontSizePx,80);
      assert.equal(restored.service[1].theme.fontSizePx,60);
      assert.equal(restored.stageSettings.showChords,false);
      assert.equal(restored.stageSettings.theme.fontSizePx,50);
    }),
  },
  {
    name: 'Biblioteca compartida: espacio integrado en siete secciones y cierre limpio',
    fn: (caseName) =>
      withDesktopCase(caseName, async ({ startApp }) => {
        const {operator} = await startApp();
        await operator.locator('[data-action="shared-library"]').click();
        const ws = operator.locator('.shared-workspace');
        await ws.waitFor();
        assert.equal(await ws.locator('[data-shared-nav]').count(), 7);
        assert.equal(await ws.locator('[data-shared="save"]').isVisible(), false);
        await ws.locator('[data-shared-nav="library"]').click();
        await ws.locator('[data-shared-nav="library"].active').waitFor();
        await ws.locator('[data-shared="close"]').click();
        assert.equal(await ws.count(), 0);
      }),
  },
], {
  async setup() {
    // Older and release binaries ignore PROYECTA_DATA_DIR. Reject before spawning them.
    const binary = await readFile(desktopExe);
    if (!binary.includes('PROYECTA_DATA_DIR') && !binary.includes(Buffer.from('PROYECTA_DATA_DIR', 'utf16le'))) {
      throw new Error('Desktop E2E necesita el binario debug actual: cargo build -p proyecta-desktop --locked');
    }
  },
});
