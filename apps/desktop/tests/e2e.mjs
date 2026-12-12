// @ts-check
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { runSuite } from '../../ensayo/tests/support/runner.mjs';
import { withPlaywrightDiagnostics } from '../../ensayo/tests/support/diagnostics.mjs';

const testsDir = dirname(fileURLToPath(import.meta.url));
const desktopExe =
  process.env.PROYECTA_DESKTOP_BIN ||
  resolve(
    testsDir,
    '../../../target/debug/proyecta-desktop' + (process.platform === 'win32' ? '.exe' : ''),
  );

async function findFreePort() {
  const server = createServer();
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
  const address = server.address();
  await new Promise((done) => server.close(() => done(undefined)));
  if (!address || typeof address === 'string') {
    throw new Error('No se pudo asignar un puerto CDP libre');
  }
  return address.port;
}

/**
 * Busca una página abierta de WebView2 cuyo `body[data-view]` coincida con la vista pedida.
 *
 * @param {import('playwright').Browser} browser
 * @param {'operator' | 'projector' | 'stage'} viewName
 * @param {number} [timeoutMs]
 */
async function waitForView(browser, viewName, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const context of browser.contexts()) {
      for (const page of context.pages()) {
        try {
          const view = await page.evaluate(() => document.body?.dataset?.view || '');
          if (view === viewName) {
            await page.locator('#app').waitFor({ state: 'attached', timeout: 5000 });
            return page;
          }
        } catch {
          // La ventana puede estar navegando o inicializándose todavía.
        }
      }
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  throw new Error(`No apareció la ventana WebView2 para la vista "${viewName}"`);
}

/**
 * Arranca el ejecutable real de Proyecta Desktop con un directorio de datos aislado
 * (`PROYECTA_DATA_DIR`) y puerto CDP para automatizar WebView2 sin tocar datos del usuario.
 *
 * @param {string} dataDir
 * @param {string} wv2Dir
 */
async function launchDesktop(dataDir, wv2Dir) {
  await access(desktopExe);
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
  child.stderr.on('data', (chunk) => {
    stderr += String(chunk);
  });

  /** @type {import('playwright').Browser | null} */
  let browser = null;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `proyecta-desktop terminó prematuramente (${child.exitCode}): ${stderr.trim()}`,
      );
    }
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`);
      break;
    } catch {
      await new Promise((done) => setTimeout(done, 200));
    }
  }
  if (!browser) {
    child.kill();
    throw new Error(`No se pudo conectar por CDP a WebView2 en puerto ${cdpPort}: ${stderr}`);
  }

  const operator = await waitForView(browser, 'operator');
  await operator.locator('.v0-shell').waitFor({ state: 'visible', timeout: 15000 });
  operator.on('dialog', (dialog) => dialog.accept());

  async function stop() {
    await browser?.close().catch(() => {});
    if (child.exitCode === null && !child.killed) {
      child.kill();
      await Promise.race([
        once(child, 'exit'),
        new Promise((done) => setTimeout(done, 3000)),
      ]);
    }
  }

  return { browser, operator, stop };
}

/**
 * @param {string} caseName
 * @param {(helpers: {
 *   dataDir: string,
 *   wv2Dir: string,
 *   startApp: () => Promise<Awaited<ReturnType<typeof launchDesktop>>>,
 * }) => Promise<void>} fn
 */
async function withDesktopCase(caseName, fn) {
  const root = await mkdtemp(join(tmpdir(), 'proyecta-desktop-e2e-'));
  const dataDir = join(root, 'data');
  const wv2Dir = join(root, 'wv2');
  /** @type {Array<Awaited<ReturnType<typeof launchDesktop>>>} */
  const sessions = [];

  try {
    await fn({
      dataDir,
      wv2Dir,
      startApp: async () => {
        const session = await launchDesktop(dataDir, wv2Dir);
        sessions.push(session);
        return session;
      },
    });
  } catch (error) {
    const active = sessions.at(-1);
    const context = active?.browser.contexts()[0];
    if (context && process.env.PROYECTA_TEST_ARTIFACTS_DIR) {
      await withPlaywrightDiagnostics(context, 'desktop-e2e', caseName, async () => {
        throw error;
      }).catch(() => {});
    }
    throw error;
  } finally {
    for (const session of sessions.reverse()) {
      await session.stop();
    }
    await rm(root, { recursive: true, force: true });
  }
}

/**
 * @param {import('playwright').Page} operator
 * @param {string} title
 * @param {string} lyrics
 */
async function createSongAndAddTwice(operator, title, lyrics) {
  await operator.locator('[data-action="tab-library"]').click();
  await operator.locator('[data-action="new-song"]').click();
  await operator.locator('#song-title').fill(title);
  await operator.locator('#song-lyrics').fill(lyrics);
  await operator.locator('#save-song').click();
  await operator.locator('.song-card', { hasText: title }).waitFor();

  for (let i = 0; i < 2; i++) {
    await operator.locator('[data-action="tab-library"]').click();
    await operator
      .locator('.song-card', { hasText: title })
      .locator('[data-action="add-song"]')
      .click();
  }
  await operator.locator('.service-card').nth(1).waitFor();
}

await runSuite('Proyecta Desktop E2E Windows', [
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
        await secondRun.operator.locator('[data-action="tab-library"]').click();
        await secondRun.operator.locator('.song-card', { hasText: 'Canto E2E' }).waitFor();
      }),
  },

  {
    name: 'Proyectar al directo, navegar con teclado y apagar/restaurar pantalla negra sin perder posición',
    fn: (caseName) =>
      withDesktopCase(caseName, async ({ startApp }) => {
        const app = await startApp();
        const { operator, browser } = app;

        await operator.locator('[data-action="tab-library"]').click();
        await operator.locator('[data-action="new-song"]').click();
        await operator.locator('#song-title').fill('Navegación directa');
        await operator.locator('#song-lyrics').fill('Diapo uno\n\nDiapo dos');
        await operator.locator('#save-song').click();
        await operator
          .locator('.song-card', { hasText: 'Navegación directa' })
          .locator('[data-action="add-song"]')
          .click();

        await operator.locator('.service-card').first().click();
        await operator.locator('[data-action="toggle-projector"]').first().click();
        const projector = await waitForView(browser, 'projector');

        await operator.locator('[data-action="go-live"]').first().click();
        await projector.locator('.projector-content').filter({ hasText: 'Diapo uno' }).waitFor();

        await operator.bringToFront();
        await operator.keyboard.press('ArrowRight');
        await projector.locator('.projector-content').filter({ hasText: 'Diapo dos' }).waitFor();

        await operator.keyboard.press('ArrowLeft');
        await projector.locator('.projector-content').filter({ hasText: 'Diapo uno' }).waitFor();

        await operator.locator('[data-action="blank"]').click();
        await projector.locator('.projector-view.blackout').waitFor();
        assert.equal(await projector.locator('.projector-content').count(), 0);

        await operator.locator('[data-action="blank"]').click();
        await projector.locator('.projector-content').filter({ hasText: 'Diapo uno' }).waitFor();

        await projector.bringToFront();
        await projector.keyboard.press('Escape');
        await operator
          .locator('[data-action="toggle-projector"]')
          .first()
          .filter({ hasText: 'Abrir' })
          .waitFor();
      }),
  },

  {
    name: 'Notas privadas e indicación privada aparecen en Escenario y nunca en Proyección',
    fn: (caseName) =>
      withDesktopCase(caseName, async ({ startApp }) => {
        const app = await startApp();
        const { operator, browser } = app;

        await operator.locator('[data-action="tab-library"]').click();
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

        await operator.locator('.service-card').first().click();
        await operator.locator('[data-action="go-live"]').first().click();

        await operator.locator('[data-action="toggle-projector"]').first().click();
        const projector = await waitForView(browser, 'projector');

        await operator.locator('[data-action="open-stage"]').first().click();
        const stage = await waitForView(browser, 'stage');

        await operator.locator('[data-action="stage-cue"]').click();
        await operator.locator('#alert-text').fill('Repetir el puente');
        await operator.locator('#send-alert').click();

        await stage.locator('.stage-notes').filter({ hasText: 'Nota secreta de ensayo' }).waitFor();
        await stage.locator('.alert-banner').filter({ hasText: 'Repetir el puente' }).waitFor();
        await stage.locator('.stage-current-text').filter({ hasText: 'Letra pública' }).waitFor();

        await projector.locator('.projector-content').filter({ hasText: 'Letra pública' }).waitFor();
        assert.equal(await projector.locator('.alert-banner').count(), 0);
        const projectorText = (await projector.locator('.projector-view').textContent()) || '';
        assert(!projectorText.includes('Nota secreta de ensayo'));
        assert(!projectorText.includes('Repetir el puente'));
      }),
  },
]);
