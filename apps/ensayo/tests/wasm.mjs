import { initSync, execute, history_query, history_stats, history_normalize_part } from '../web/wasm/proyecta_ensayo_web.js';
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
  {
    name: 'Historial y estadísticas S7.6 en WASM: zonas DST, desconocidos y agregación determinista',
    async fn() {
      assert.equal(history_normalize_part('voz principal'), 'voz principal');
      assert.equal(history_normalize_part('  Piano  '), 'teclado');
      assert.equal(history_normalize_part('Bateria'), 'batería');
      const records = [
        {
          id: '11111111-1111-4111-8111-111111111111',
          eventId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          eventName: 'Culto DST',
          eventKind: 'service',
          timezone: 'America/New_York',
          songId: 's1',
          revision: 1,
          songTitle: 'Canto Uno',
          improvised: false,
          plannedKey: 'G',
          performedKey: null,
          keyChanges: ['A'],
          performedAt: '2026-03-08T02:30:00Z',
          participants: [
            { personId: 'p1', displayName: 'Ana', part: 'Voz' },
            { personId: 'p2', displayName: 'Luis', part: 'Guitarra' },
          ],
          singers: [{ personId: 'p1', displayName: 'Ana' }],
          voided: false,
          pending: false,
        },
        {
          id: '22222222-2222-4222-8222-222222222222',
          eventId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          eventName: 'Culto DST',
          eventKind: 'service',
          timezone: 'America/New_York',
          songId: 's1',
          revision: 1,
          songTitle: 'Canto Uno',
          improvised: true,
          performedKey: 'D',
          keyChanges: [],
          performedAt: '2026-03-08T03:00:00Z',
          participants: [{ personId: 'p1', displayName: 'Ana', part: 'Voz' }],
          singers: [{ personId: 'p1', displayName: 'Ana' }],
          voided: true,
          pending: false,
        },
      ];
      const page = JSON.parse(history_query(JSON.stringify(records), JSON.stringify({ status: 'active-only' })));
      assert.equal(page.items.length, 1);
      assert.equal(page.items[0].id, '11111111-1111-4111-8111-111111111111');
      const stats = JSON.parse(history_stats(
        JSON.stringify(records),
        JSON.stringify([{ id: 's1', title: 'Canto Uno', deleted: false }, { id: 's2', title: 'Nunca Tocada', deleted: false }]),
        JSON.stringify([]),
        JSON.stringify({}),
        '2026-03-10',
      ));
      assert.equal(stats.calendarDays[0].date, '2026-03-07');
      assert.equal(stats.songUsage[0].lastLocalDate, '2026-03-07');
      assert.equal(stats.totalConfirmed, 1);
      assert.equal(stats.distinctSongsPerformed, 1);
      assert.equal(stats.neverPerformed.length, 1);
      assert.equal(stats.neverPerformed[0].songId, 's2');
      assert.deepEqual(stats.instrumentParticipation.map((i) => [i.displayPart, i.performanceCount]), [['Guitarra', 1], ['Voz', 1]]);
      assert.equal(stats.singerKeyHistories[0].unknownCount, 1);
      assert.equal(stats.singerKeyHistories[0].modalKey, null);
      for (const [timezone, performedAt, expected] of [
        ['Asia/Kathmandu', '2026-03-08T19:00:00Z', '2026-03-09'],
        ['America/Santiago', '2026-01-05T03:30:00Z', '2026-01-05'],
        ['America/Santiago', '2026-07-05T03:30:00Z', '2026-07-04'],
      ]) {
        const [record] = records;
        const input = JSON.stringify([{ ...record, timezone, performedAt }]);
        const filtered = JSON.parse(history_query(input, JSON.stringify({
          fromLocalDate: expected, toLocalDate: expected,
        })));
        assert.equal(filtered.totalMatched, 1, timezone + ': ' + performedAt);
        const summary = JSON.parse(history_stats(input, '[]', '[]', '{}', expected));
        assert.equal(summary.calendarDays[0].date, expected);
      }
    },
  },
], {
  async setup() {
    initSync({ module: await Bun.file(new URL('../web/wasm/proyecta_ensayo_web_bg.wasm', import.meta.url)).arrayBuffer() });
  },
});
