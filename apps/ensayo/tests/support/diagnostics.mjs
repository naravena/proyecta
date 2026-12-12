// @ts-check
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { slugify } from './runner.mjs';

/** @param {() => unknown} action */
async function collect(action) {
  try {
    await action();
    return true;
  } catch {
    // No publicar errores del recolector: pueden incluir contenido de la página.
    console.warn('[WARN] No se pudo completar un diagnóstico Playwright');
    return false;
  }
}

/**
 * Inicia la traza antes de las acciones; devuelve una parada idempotente.
 * @param {import('playwright').BrowserContext} context
 * @param {string} suiteSlug
 * @param {string} caseName
 */
export async function startPlaywrightDiagnostics(context, suiteSlug, caseName) {
  const artifactsDir = process.env.PROYECTA_TEST_ARTIFACTS_DIR;
  if (!artifactsDir) return async (/** @type {boolean} */ _failed) => {};

  const tracingStarted = await collect(() => context.tracing.start({ screenshots: true, snapshots: true }));
  let stopped = false;
  return async (/** @type {boolean} */ failed) => {
    if (stopped) return;
    stopped = true;
    const baseName = `${slugify(suiteSlug)}-${slugify(caseName)}`;
    const canWrite = failed && await collect(() => mkdir(artifactsDir, { recursive: true }));
    if (canWrite) {
      await collect(async () => {
        for (const [index, page] of context.pages().entries()) {
          const path = join(artifactsDir, `${baseName}-page${index + 1}.png`);
          await collect(() => page.screenshot({ path, fullPage: true }));
        }
      });
    }
    if (tracingStarted) {
      await collect(() => context.tracing.stop(canWrite
        ? { path: join(artifactsDir, `${baseName}-trace.zip`) }
        : undefined));
    }
  };
}

/**
 * @param {import('playwright').BrowserContext} context
 * @param {string} suiteSlug
 * @param {string} caseName
 * @param {() => Promise<void>} fn
 */
export async function withPlaywrightDiagnostics(context, suiteSlug, caseName, fn) {
  const stop = await startPlaywrightDiagnostics(context, suiteSlug, caseName);
  try {
    await fn();
  } catch (error) {
    await stop(true);
    throw error;
  }
  await stop(false);
}
