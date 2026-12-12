import { initSync, execute } from '../web/wasm/proyecta_ensayo_web.js';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { runSuite } from './support/runner.mjs';

const run = (command, library, args) => JSON.parse(execute(JSON.stringify({ command, library, args })));
function importChart() {
  const imported = run('import_mobile_songs', { songs: [], setlists: [] }, {
    filename: 'test.cho',
    content: '{title: Paridad}\n{key: C}\n[C]Hola [G/B]mundo',
  });
  assert.equal(imported.library.songs.length, 1);
  return imported.library;
}

await runSuite('Paridad musical WASM/Rust', [
  {
    name: 'Contrato musical: acordes y límites de transposición y repertorio',
    async fn() {
      const library = importChart();
      const { id } = library.songs[0];
      assert.equal(run('mobile_rehearsal_view', library, { id, semitones: 2 }).result.slides[0].chordsBody, '[D]Hola [A/C#]mundo');
      for (const semitones of [-13, 13, 30]) {
        assert.ok(run('mobile_rehearsal_view', library, { id, semitones }).error, String(semitones));
      }
      assert.ok(run('save_mobile_setlist', library, {
        setlist: { id: '00000000-0000-4000-8000-000000000001', name: '', date: '', entries: [] },
      }).error);
    },
  },
  {
    name: 'Adaptadores WASM y Rust nativo: todos los tonos soportados y valores fuera de rango',
    async fn() {
      const library = importChart();
      const { id } = library.songs[0];
      const semitoneValues = [...Array.from({ length: 27 }, (_, i) => i - 13), 30];
      const requests = semitoneValues.map((semitones) => ({
        command: 'mobile_rehearsal_view', library, args: { id, semitones },
      }));
      const binary = resolve('target/debug/examples/music_bridge' + (process.platform === 'win32' ? '.exe' : ''));
      const bridge = spawnSync(binary, {
        input: requests.map((r) => JSON.stringify(r)).join('\n') + '\n',
        encoding: 'utf8',
        timeout: 10000,
      });
      if (bridge.error) throw bridge.error;
      assert.equal(bridge.status, 0, bridge.stderr);
      const native = bridge.stdout.trim().split(/\r?\n/).map((line) => JSON.parse(line));
      assert.equal(native.length, requests.length);
      requests.forEach((request, index) => {
        assert.deepEqual(run(request.command, library, request.args), native[index], String(request.args.semitones));
      });
    },
  },
], {
  async setup() {
    initSync({ module: await Bun.file(new URL('../web/wasm/proyecta_ensayo_web_bg.wasm', import.meta.url)).arrayBuffer() });
  },
});
