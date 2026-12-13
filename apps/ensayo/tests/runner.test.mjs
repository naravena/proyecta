import { expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withCleanup } from './support/runner.mjs';
import { withPlaywrightDiagnostics } from './support/diagnostics.mjs';

const runner = new URL('./support/runner.mjs', import.meta.url).href;
for (const [label, cases, hooks, exit, expected] of [
  ['empty', '[]', '{}', 1, ['tests="1" failures="1" skipped="0"', 'no contiene casos']],
  ['all skipped', '[{name:"cancelled",skip:"unavailable"}]', '{}', 1,
    ['tests="2" failures="1" skipped="1"', '<skipped message="unavailable"']],
  ['pass', '[{name:"good",fn:async()=>{}}]', '{}', 0,
    ['tests="1" failures="0" skipped="0"', 'name="good"']],
  ['mixed', '[{name:"good",fn:async()=>{}},{name:"skip",skip:"not applicable"},' +
    '{name:"bad",fn:async()=>{throw new Error("primary <&>")}}]', '{}', 1,
    ['tests="3" failures="1" skipped="1"', '<failure message="primary &lt;&amp;&gt;"', '<skipped']],
  ['parallel', '[{name:"first",fn:()=>gate.promise},{name:"second",fn:async()=>{gate.resolve();throw new Error("worker cause")}}]',
    '{concurrency:2,teardown:async()=>{}}', 1, ['tests="2" failures="1" skipped="0"', 'worker cause']],
  ['hooks', '[{name:"blocked",fn:async()=>{throw new Error("must not run")}}]',
    '{setup:async()=>{throw new Error("setup cause")}, teardown:async()=>{throw new Error("teardown cause")}}',
    1, ['tests="3" failures="2" skipped="1"', 'setup cause', 'teardown cause', '<skipped']],
]) {
  test(`runner exit and JUnit: ${label}`, async () => {
    await withCleanup(async (defer) => {
      const dir = await mkdtemp(join(tmpdir(), 'proyecta-runner-'));
      defer(() => rm(dir, { recursive: true, force: true }));
      const junit = join(dir, 'result.xml');
      const command = `import { runSuite } from ${JSON.stringify(runner)}; const gate = Promise.withResolvers(); await runSuite("synthetic", ${cases}, ${hooks});`;
      const child = Bun.spawn([process.execPath, '-e', command], {
        env: { ...process.env, PROYECTA_JUNIT_PATH: junit },
        timeout: 5000,
        stdout: 'ignore',
        stderr: 'pipe',
      });
      const stderr = await new Response(child.stderr).text();
      expect(await child.exited).toBe(exit);
      expect(stderr.includes('[FAIL]')).toBe(exit !== 0);
      const xml = await readFile(junit, 'utf8');
      for (const fragment of expected) expect(xml).toContain(fragment);
      expect(xml).not.toContain('must not run');
      if (label === 'parallel') expect(xml.indexOf('name="first"')).toBeLessThan(xml.indexOf('name="second"'));
    });
  });
}

test('cleanup continues in reverse order and preserves both failures', async () => {
  const calls = [];
  const original = new Error('test cause');
  const teardown = new Error('teardown cause');
  try {
    await withCleanup(async (defer) => {
      defer(() => calls.push('release'));
      defer(() => { calls.push('close'); throw teardown; });
      throw original;
    });
    throw new Error('Expected cleanup to reject');
  } catch (error) {
    expect(error.cause).toBe(original);
    expect(error.errors).toEqual([original, teardown]);
  }
  expect(calls).toEqual(['close', 'release']);
});

test('artifact write failure preserves the original error and stops tracing', async () => {
  await withCleanup(async (defer) => {
    const dir = await mkdtemp(join(tmpdir(), 'proyecta-diagnostics-'));
    defer(() => rm(dir, { recursive: true, force: true }));
    const file = join(dir, 'not-a-directory');
    await writeFile(file, '');
    const previous = process.env.PROYECTA_TEST_ARTIFACTS_DIR;
    defer(() => {
      if (previous === undefined) delete process.env.PROYECTA_TEST_ARTIFACTS_DIR;
      else process.env.PROYECTA_TEST_ARTIFACTS_DIR = previous;
    });
    process.env.PROYECTA_TEST_ARTIFACTS_DIR = join(file, 'artifacts');
    const original = new Error('original');
    const calls = [];
    const context = {
      tracing: {
        async start() { calls.push('start'); },
        async stop(options) { calls.push(options ?? 'discard'); },
      },
    };
    await expect(withPlaywrightDiagnostics(context, 'test', 'case', async () => {
      calls.push('execute');
      throw original;
    })).rejects.toBe(original);
    expect(calls).toEqual(['start', 'execute', 'discard']);
  });
});
