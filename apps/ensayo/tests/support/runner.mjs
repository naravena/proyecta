// @ts-check
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { inspect } from 'node:util';

/**
 * Convierte un nombre arbitrario en un slug seguro para nombres de archivo.
 *
 * @param {string} value
 */
export function slugify(value) {
  return (
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'suite'
  );
}

/** @param {string} text */
function escapeXml(text) {
  return String(text)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * @typedef {{
 *   name: string,
 *   status: 'passed' | 'failed' | 'skipped',
 *   durationMs: number,
 *   errorMessage?: string,
 *   errorDetails?: string,
 * }} CaseResult
 */

/**
 * Genera un documento JUnit XML estándar a partir de los resultados de una suite.
 *
 * @param {string} suiteName
 * @param {CaseResult[]} results
 * @param {number} totalMs
 */
export function buildJunitXml(suiteName, results, totalMs) {
  const failures = results.filter((r) => r.status === 'failed').length;
  const skipped = results.filter((r) => r.status === 'skipped').length;
  const suiteTime = (totalMs / 1000).toFixed(3);
  const casesXml = results
    .map((r) => {
      const time = (r.durationMs / 1000).toFixed(3);
      const attrs = `name="${escapeXml(r.name)}" classname="${escapeXml(suiteName)}" time="${time}"`;
      if (r.status === 'passed') {
        return `    <testcase ${attrs} />`;
      }
      if (r.status === 'skipped') {
        return `    <testcase ${attrs}><skipped message="${escapeXml(r.errorMessage || 'Skipped')}" /></testcase>`;
      }
      const message = escapeXml(r.errorMessage || 'Test failed');
      const details = escapeXml(r.errorDetails || r.errorMessage || '');
      return `    <testcase ${attrs}>\n      <failure message="${message}">${details}</failure>\n    </testcase>`;
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites tests="${results.length}" failures="${failures}" skipped="${skipped}" time="${suiteTime}">`,
    `  <testsuite name="${escapeXml(suiteName)}" tests="${results.length}" failures="${failures}" skipped="${skipped}" time="${suiteTime}">`,
    casesXml,
    '  </testsuite>',
    '</testsuites>',
    '',
  ].join('\n');
}

/**
 * Libera recursos en orden inverso incluso si falla el setup, el caso o una liberación.
 * @template T
 * @param {(defer: (cleanup: () => unknown) => void) => Promise<T>} body
 */
export async function withCleanup(body) {
  /** @type {Array<() => unknown>} */
  const cleanups = [];
  /** @type {unknown[]} */
  const errors = [];
  let result;
  try {
    result = await body((cleanup) => cleanups.push(cleanup));
  } catch (error) {
    errors.push(error);
  }
  for (const cleanup of cleanups.reverse()) {
    try {
      await cleanup();
    } catch (error) {
      if (!errors.includes(error)) errors.push(error);
    }
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) {
    throw new AggregateError(errors, 'Fallaron varias operaciones del caso', { cause: errors[0] });
  }
  return result;
}

/**
 * Ejecuta la suite y registra errores de ciclo de vida además de los casos.
 * Usa exclusivamente datos sintéticos: los errores y trazas se publican en CI.
 *
 * @typedef {{ name: string } & ({fn: (caseName: string) => Promise<void>} | {skip: string})} TestCase
 * @param {string} suiteName
 * @param {TestCase[]} cases
 * @param {{setup?: () => Promise<void>, teardown?: () => Promise<void>, concurrency?: number}} [hooks]
 */
export async function runSuite(suiteName, cases, hooks = {}) {
  const concurrency = hooks.concurrency ?? 1;
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new Error('La concurrencia de pruebas debe ser un entero positivo');
  }
  const suiteStart = performance.now();
  /** @type {CaseResult[]} */
  const results = [];

  /**
   * @param {string} name
   * @param {() => Promise<void>} fn
   * @param {boolean} [reportPass]
   * @param {CaseResult[]} [destination]
   */
  async function attempt(name, fn, reportPass = true, destination = results) {
    const start = performance.now();
    try {
      await fn();
    } catch (error) {
      const durationMs = Math.round(performance.now() - start);
      const errorDetails = inspect(error, { depth: null, colors: false });
      destination.push({
        name, status: 'failed', durationMs,
        errorMessage: error instanceof Error ? error.message : String(error),
        errorDetails,
      });
      console.error(`[FAIL] ${name} (${durationMs} ms)\n${errorDetails}`);
      return false;
    }
    if (reportPass) {
      const durationMs = Math.round(performance.now() - start);
      destination.push({ name, status: 'passed', durationMs });
      console.log(`[PASS] ${name} (${durationMs} ms)`);
    }
    return true;
  }

  console.log(`[INFO] Iniciando suite: ${suiteName} (${cases.length} casos)`);
  const hasRunnable = cases.some((testCase) => 'fn' in testCase);
  if (!hasRunnable) {
    await attempt('[suite]', async () => { throw new Error('La suite no contiene casos ejecutables'); });
  }
  const ready = hasRunnable && (!hooks.setup || await attempt('[setup]', hooks.setup, false));
  const caseResults = cases.map(() => /** @type {CaseResult[]} */ ([]));
  let next = 0;
  async function worker() {
    while (next < cases.length) {
      const index = next++;
      const testCase = cases[index];
      const destination = caseResults[index];
      if ('skip' in testCase || !ready) {
        const reason = 'skip' in testCase ? testCase.skip : 'Falló el setup de la suite';
        destination.push({ name: testCase.name, status: 'skipped', durationMs: 0, errorMessage: reason });
        console.log(`[SKIP] ${testCase.name}: ${reason}`);
      } else {
        await attempt(testCase.name, () => testCase.fn(testCase.name), true, destination);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, cases.length) }, worker));
  for (const result of caseResults) results.push(...result);
  if (hooks.teardown) await attempt('[teardown]', hooks.teardown, false);

  const totalMs = Math.round(performance.now() - suiteStart);
  const passed = results.filter((r) => r.status === 'passed').length;
  const failed = results.filter((r) => r.status === 'failed').length;
  const skipped = results.length - passed - failed;
  if (failed > 0) process.exitCode = 1;
  console.log(
    `[INFO] Resumen ${suiteName}: ${passed} pasaron, ${failed} fallaron, ${skipped} omitidos (${totalMs} ms)`,
  );

  const junitPath =
    process.env.PROYECTA_JUNIT_PATH ||
    (process.env.PROYECTA_TEST_ARTIFACTS_DIR
      ? join(process.env.PROYECTA_TEST_ARTIFACTS_DIR, `${slugify(suiteName)}.junit.xml`)
      : '');
  if (junitPath) {
    await mkdir(dirname(junitPath), { recursive: true });
    await writeFile(junitPath, buildJunitXml(suiteName, results, totalMs), 'utf8');
    console.log(`[INFO] Reporte JUnit guardado en ${junitPath}`);
  }
}
