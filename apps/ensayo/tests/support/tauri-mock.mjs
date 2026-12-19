// @ts-check
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

/**
 * Instala el puente simulado `window.__TAURI__` en la página junto con contadores
 * deterministas en `window.__testSync` para esperar respuestas asíncronas sin `waitForTimeout`.
 *
 * @param {import('playwright').Page} page
 * @param {(command: string, args?: any) => Promise<any>} rustInvoke
 * @param {string} exportPath
 */
export async function installTauriTestHarness(page, rustInvoke, exportPath) {
  let exportWrites = 0;

  await page.exposeFunction('rustInvoke', rustInvoke);
  await page.exposeFunction('testSavePath', () => exportPath);
  await page.exposeFunction(
    'testWriteFile',
    /**
     * @param {number[]} bytes
     * @param {{ headers: { path: string } }} options
     */
    async (bytes, options) => {
      assert.equal(options.headers.path, encodeURIComponent(exportPath));
      await writeFile(exportPath, Buffer.from(bytes));
      exportWrites++;
    },
  );

  await page.addInitScript(() => {
    /** @type {any} */
    const win = window;
    win.__testSync = {
      pendingReaderCalls: 0,
      staleReaderCompleted: false,
      pendingCloudSyncs: 0,
      cloudSyncCompleted: false,
    };

    win.__TAURI__ = {
      core: {
        /**
         * @param {string} command
         * @param {any} args
         * @param {any} options
         */
        invoke: async (command, args, options) => {
          win.commandCounts ||= {};
          win.commandCounts[command] = (win.commandCounts[command] || 0) + 1;

          if (command === 'shared_action') {
            if (typeof win.mockSharedAction === 'function') {
              return win.mockSharedAction(args?.request);
            }
            return { unlocked: true, profiles: [], active: null };
          }
          if (command === 'get_lan_session') return win.mockLanSession || null;
          if (command === 'connect_lan_session' && typeof win.mockConnectLan === 'function') {
            return win.mockConnectLan(args);
          }
          if (command === 'get_lan_remote_state' && typeof win.mockLanRemote === 'function') {
            return win.mockLanRemote();
          }
          if (command === 'get_lan_viewer_state' && typeof win.mockLanViewer === 'function') {
            return win.mockLanViewer();
          }
          if (command === 'send_lan_control' && typeof win.mockLanControl === 'function') {
            return win.mockLanControl(args);
          }
          if (command === 'disconnect_lan_session') {
            win.mockLanSession = null;
            return null;
          }
          if (command === 'download_from_lan_session') {
            return win.rustInvoke('import_mobile_songs', {
              filename: 'lan.cho',
              content: '{title: Descarga LAN de prueba}\n{key: G}\n[G]Letra desde sesión LAN',
            });
          }
          if (command === 'sync_cloud') {
            win.lastSyncPush = args.push;
            if (win.failCloud) throw new Error('No se pudo completar la conexión con Turso');
          }
          if (command === 'download_mobile_songbook') {
            if (win.failLan) throw new Error('El enlace ha caducado');
            return win.rustInvoke('import_mobile_songs', {
              filename: 'wifi.cho',
              content:
                '{title: Descarga local de prueba}\n{key: F}\n[F]Letra recibida por red local',
            });
          }
          if (command === 'plugin:dialog|save') {
            return win.cancelExport ? null : win.testSavePath();
          }
          if (command === 'plugin:fs|write_text_file') {
            if (win.failWrite) {
              win.failWrite = false;
              throw new Error('Fallo de escritura de prueba');
            }
            return win.testWriteFile(Array.from(args), options);
          }
          if (command === 'get_cloud_status' && win.failStatus) {
            win.failStatus = false;
            throw new Error('Estado no disponible');
          }
          if (command === 'save_mobile_setlist' && win.failSetlistSave) {
            win.failSetlistSave = false;
            throw new Error('No se pudo guardar el repertorio (prueba)');
          }
          if (command === 'save_mobile_song') {
            win.lastSongSave = args;
            if (win.failStatusAfterSave) {
              win.failStatusAfterSave = false;
              win.failStatus = true;
            }
          }

          const isReader = command === 'mobile_rehearsal_view';
          const isSync = command === 'sync_cloud';
          const wasDelayedReader = isReader && Boolean(win.delayNextReader);
          if (isReader) win.__testSync.pendingReaderCalls++;
          if (isSync) {
            win.__testSync.pendingCloudSyncs++;
            win.__testSync.cloudSyncCompleted = false;
          }

          try {
            const result = await win.rustInvoke(command, args);
            if (wasDelayedReader) {
              win.delayNextReader = false;
              await new Promise((resolve) => setTimeout(resolve, 200));
            }
            if (isSync && win.cloudDelay) {
              await new Promise((resolve) => setTimeout(resolve, win.cloudDelay));
            }
            if (isReader && win.readerDelays?.[args.semitones]) {
              await new Promise((resolve) =>
                setTimeout(resolve, win.readerDelays[args.semitones]),
              );
            }
            return result;
          } finally {
            if (isReader) {
              win.__testSync.pendingReaderCalls--;
              if (wasDelayedReader) win.__testSync.staleReaderCompleted = true;
            }
            if (isSync) {
              win.__testSync.pendingCloudSyncs--;
              win.__testSync.cloudSyncCompleted = true;
            }
          }
        },
      },
    };
  });

  return {
    getExportWrites: () => exportWrites,
    resetExportWrites: () => {
      exportWrites = 0;
    },
  };
}
