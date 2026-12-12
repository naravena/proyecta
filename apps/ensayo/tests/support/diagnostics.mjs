// @ts-check
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { slugify } from './runner.mjs';

/**
 * Envuelve un caso Playwright capturando traza (`.zip`) y captura de pantalla (`.png`)
 * únicamente si el caso falla y `PROYECTA_TEST_ARTIFACTS_DIR` está definido.
 *
 * @param {import('playwright').BrowserContext} context
 * @param {string} suiteSlug
 * @param {string} caseName
 * @param {() => Promise<void>} fn
 */
export async function withPlaywrightDiagnostics(context, suiteSlug, caseName, fn) {
  const artifactsDir = process.env.PROYECTA_TEST_ARTIFACTS_DIR;
  if (!artifactsDir) {
    await fn();
    return;
  }

  let tracingStarted = false;
  try {
    await context.tracing.start({ screenshots: true, snapshots: true });
    tracingStarted = true;
  } catch {
    tracingStarted = false;
  }

  try {
    await fn();
    if (tracingStarted) {
      await context.tracing.stop().catch(() => {});
    }
  } catch (error) {
    await mkdir(artifactsDir, { recursive: true });
    const baseName = `${slugify(suiteSlug)}-${slugify(caseName)}`;

    const pages = context.pages();
    for (let i = 0; i < pages.length; i++) {
      const suffix = pages.length === 1 ? '' : `-page${i + 1}`;
      const shotPath = join(artifactsDir, `${baseName}${suffix}.png`);
      await pages[i].screenshot({ path: shotPath, fullPage: true }).catch(() => {});
    }

    if (tracingStarted) {
      const tracePath = join(artifactsDir, `${baseName}-trace.zip`);
      await context.tracing.stop({ path: tracePath }).catch(() => {});
    }
    throw error;
  }
}
