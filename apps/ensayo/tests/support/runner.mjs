// @ts-check
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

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
 *   status: 'passed' | 'failed',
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
  const suiteTime = (totalMs / 1000).toFixed(3);
  const casesXml = results
    .map((r) => {
      const time = (r.durationMs / 1000).toFixed(3);
      const attrs = `name="${escapeXml(r.name)}" classname="${escapeXml(suiteName)}" time="${time}"`;
      if (r.status === 'passed') {
        return `    <testcase ${attrs} />`;
      }
      const message = escapeXml(r.errorMessage || 'Test failed');
      const details = escapeXml(r.errorDetails || r.errorMessage || '');
      return `    <testcase ${attrs}>\n      <failure message="${message}">${details}</failure>\n    </testcase>`;
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites tests="${results.length}" failures="${failures}" time="${suiteTime}">`,
    `  <testsuite name="${escapeXml(suiteName)}" tests="${results.length}" failures="${failures}" time="${suiteTime}">`,
    casesXml,
    '  </testsuite>',
    '</testsuites>',
    '',
  ].join('\n');
}

/**
 * Ejecuta una lista de casos de prueba de forma aislada y atómica.
 * Si `PROYECTA_JUNIT_PATH` o `PROYECTA_TEST_ARTIFACTS_DIR` están definidos, emite reporte JUnit XML.
 *
 * @typedef {{ name: string, fn: (caseName: string) => Promise<void> }} TestCase
 * @param {string} suiteName
 * @param {TestCase[]} cases
 */
export async function runSuite(suiteName, cases) {
  const suiteStart = performance.now();
  /** @type {CaseResult[]} */
  const results = [];
  let passed = 0;
  let failed = 0;

  console.log(`[INFO] Iniciando suite: ${suiteName} (${cases.length} casos)`);

  for (const testCase of cases) {
    const start = performance.now();
    try {
      await testCase.fn(testCase.name);
      passed++;
      const durationMs = Math.round(performance.now() - start);
      results.push({ name: testCase.name, status: 'passed', durationMs });
      console.log(`[PASS] ${testCase.name} (${durationMs} ms)`);
    } catch (error) {
      failed++;
      const durationMs = Math.round(performance.now() - start);
      const err = error instanceof Error ? error : new Error(String(error));
      results.push({
        name: testCase.name,
        status: 'failed',
        durationMs,
        errorMessage: err.message,
        errorDetails: err.stack || err.message,
      });
      console.error(`[FAIL] ${testCase.name} (${durationMs} ms)`);
      console.error(error);
    }
  }

  const totalMs = Math.round(performance.now() - suiteStart);
  console.log(
    `[INFO] Resumen ${suiteName}: ${passed} pasaron, ${failed} fallaron (${totalMs} ms)`,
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

  if (failed > 0) {
    process.exitCode = 1;
  }
}
