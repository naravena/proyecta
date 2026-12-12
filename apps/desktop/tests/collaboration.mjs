// @ts-check
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { runSuite } from '../../ensayo/tests/support/runner.mjs';
import { withPlaywrightDiagnostics } from '../../ensayo/tests/support/diagnostics.mjs';
import { startRustBridge } from '../../ensayo/tests/support/bridge.mjs';

const testsDir = dirname(fileURLToPath(import.meta.url));
const desktopWebDir = resolve(testsDir, '../web');
const bridgeBin = resolve(
  testsDir,
  '../../../target/debug/examples/collaboration_bridge' +
    (process.platform === 'win32' ? '.exe' : ''),
);

const server = createServer(async (req, res) => {
  if (req.url === '/') {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(
      '<html lang="es"><body><script type="module">import {openCollaboration} from "/collaboration.js"; window.openShared=()=>openCollaboration(window.native,()=>{});</script></body></html>',
    );
    return;
  }
  if (req.url !== '/collaboration.js') {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('content-type', 'text/javascript; charset=utf-8');
  res.end(await readFile(resolve(desktopWebDir, 'collaboration.js')));
});

await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
const address = server.address();
if (!address || typeof address === 'string') {
  throw new Error('Unexpected collaboration server address');
}
const baseUrl = `http://127.0.0.1:${address.port}/`;
const browser = await chromium.launch({ headless: true });

try {
  await runSuite('UI compartida de colaboración (Desktop/Ensayo)', [
    {
      name: 'Primer arranque sin iglesias y parseo de código de invitación',
      fn: async (caseName) => {
        const context = await browser.newContext();
        try {
          await withPlaywrightDiagnostics(context, 'collaboration-ui', caseName, async () => {
          const firstRun = await context.newPage();
          /** @type {any[]} */
          const requests = [];
          await firstRun.exposeFunction('native', (/** @type {any} */ _, /** @type {any} */ { request }) => {
            requests.push(request);
            return { unlocked: true, profiles: [], active: null };
          });
          await firstRun.goto(baseUrl);
          await firstRun.waitForFunction(() => Boolean(/** @type {any} */ (window).openShared));
          await firstRun.evaluate(() => /** @type {any} */ (window).openShared());
          await firstRun.getByText('No hay iglesias vinculadas.', { exact: false }).waitFor();
          assert.equal(
            await firstRun.getByRole('button', { name: 'Abrir perfil y banda' }).count(),
            0,
          );
          assert.equal(
            await firstRun.getByRole('button', { name: 'Actualizar bandas' }).count(),
            0,
          );
          await firstRun
            .getByLabel('Código de invitación o dispositivo')
            .fill(`https://api.invalid/v1#${'a'.repeat(64)}`);
          await firstRun.getByLabel('Nombre visible', { exact: true }).fill('Synthetic');
          await firstRun.getByRole('button', { name: 'Vincular', exact: true }).click();
          assert.deepEqual(
            requests.find((r) => r.action === 'link'),
            {
              action: 'link',
              base: 'https://api.invalid/v1',
              token: 'a'.repeat(64),
              name: 'Synthetic',
              label: 'Proyecta',
            },
          );
          });
        } finally {
          await context.close();
        }
      },
    },

    {
      name: 'Bóveda Rust/SQLite real, tono personal aislado, propuestas XSS, confirmaciones y móvil/tablet',
      fn: async (caseName) => {
        const temporary = await mkdtemp(resolve(tmpdir(), 'proyecta-shared-ui-'));
        const bridge = startRustBridge(bridgeBin, [temporary], {
          rawRequest: true,
          label: 'Collaboration',
        });
        const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
        try {
          await withPlaywrightDiagnostics(context, 'collaboration-ui', caseName, async () => {
          const page = await context.newPage();
          /** @type {string[]} */
          const errors = [];
          page.on('pageerror', (e) => errors.push(String(e)));
          page.on('dialog', (d) => d.accept());
          await page.exposeFunction('native', (/** @type {any} */ _, /** @type {any} */ { request }) =>
            bridge.invoke(request),
          );
          await page.goto(baseUrl);
          await page.waitForFunction(() => Boolean(/** @type {any} */ (window).openShared));
          await page.evaluate(() => /** @type {any} */ (window).openShared());

          await page.getByLabel('Clave local', { exact: true }).fill('synthetic local phrase');
          await page.getByRole('button', { name: 'Desbloquear / crear almacén' }).click();
          assert.equal(
            await page
              .getByLabel('Perfil', { exact: true })
              .locator('option:checked')
              .textContent(),
            'Synthetic · Iglesia Sintética',
          );
          await page.getByLabel('Banda', { exact: true }).selectOption({ label: 'Synthetic band' });
          await page.getByRole('button', { name: 'Abrir perfil y banda' }).click();
          await page.getByRole('button', { name: 'Leer / tonalidad personal' }).click();
          await page
            .getByLabel('Tono personal, no modifica el tono global')
            .selectOption('2');
          await page.waitForFunction(() =>
            [...document.querySelectorAll('pre')].some((p) => p.textContent?.includes('[D]Texto')),
          );
          await page.getByRole('button', { name: 'Guardar solo mi tono' }).click();
          assert.equal((await bridge.invoke({ action: 'status' })).active.pending.length, 0);

          await page.getByRole('button', { name: 'Nueva propuesta', exact: true }).click();
          await page
            .getByLabel('Título', { exact: true })
            .fill('<img src=x onerror=alert(1)>');
          await page.getByLabel('Letra y acordes ChordPro').fill('[C]Texto');
          await page.getByRole('button', { name: 'Guardar borrador sin enviar' }).click();
          await page.getByRole('button', { name: 'Enviar propuesta', exact: true }).click();
          await page
            .getByRole('button', { name: 'Confirmar interpretación real', exact: true })
            .click();
          await page
            .getByLabel('Synthetic · instrumento/parte (vacío para no participar)')
            .fill('Voz');
          await page
            .getByRole('button', { name: 'Confirmar explícitamente', exact: true })
            .click();
          await page.getByRole('button', { name: 'Nueva propuesta', exact: true }).waitFor();

          const status = await bridge.invoke({ action: 'status' });
          assert.equal(status.active.pending[0].action, 'song.propose');
          assert.equal(
            status.active.pending[0].document.song.title,
            '<img src=x onerror=alert(1)>',
          );
          const drafts = await bridge.invoke({ action: 'drafts', after: '' });
          assert(drafts.some((/** @type {any} */ d) => d.draft.participants?.[0]?.part === 'Voz'));
          assert.equal(await page.locator('img').count(), 0);
          assert.equal(await page.evaluate(() => localStorage.length), 0);
          assert.deepEqual(errors, []);

          await page.setViewportSize({ width: 1024, height: 768 });
          await page.getByRole('button', { name: 'Bloquear perfiles' }).click();
          });
        } finally {
          await context.close();
          await bridge.close();
          assert(resolve(temporary).startsWith(resolve(tmpdir()) + requireSeparator()));
          await rm(temporary, { recursive: true, force: true });
        }
      },
    },
  ]);
} finally {
  await browser.close();
  await new Promise((done) => server.close(() => done(undefined)));
}

function requireSeparator() {
  return process.platform === 'win32' ? '\\' : '/';
}
