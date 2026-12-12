// @ts-check
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';

/**
 * Arranca un puente binario Rust por stdio (JSON por línea) con soporte para reinicio limpio en Windows.
 *
 * @param {string} binaryPath
 * @param {string[]} args
 * @param {{ rawRequest?: boolean, label?: string }} [options]
 */
export function startRustBridge(binaryPath, args, options = {}) {
  const { rawRequest = false, label = 'Rust' } = options;
  /** @type {Array<{ resolve: (value: any) => void, reject: (reason?: any) => void, label: string }>} */
  const pending = [];
  let child = spawnBridge();

  function spawnBridge() {
    const proc = spawn(binaryPath, args, { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: proc.stdout }).on('line', (line) => {
      const job = pending.shift();
      if (!job) return;
      const result = JSON.parse(line);
      if (result.error) {
        console.error(`[${label}] ${job.label}: ${result.error}`);
        job.reject(new Error(result.error));
      } else {
        job.resolve(result.result);
      }
    });
    proc.on('exit', (code) => {
      for (const job of pending.splice(0)) {
        job.reject(new Error(`${label} bridge exited: ${code}`));
      }
    });
    return proc;
  }

  /**
   * @param {any} commandOrPayload
   * @param {any} [commandArgs]
   * @returns {Promise<any>}
   */
  function invoke(commandOrPayload, commandArgs = {}) {
    return new Promise((resolve, reject) => {
      const payload = rawRequest
        ? commandOrPayload
        : { command: commandOrPayload, args: commandArgs };
      const jobLabel = rawRequest
        ? String(commandOrPayload?.action || 'request')
        : String(commandOrPayload);
      pending.push({ resolve, reject, label: jobLabel });
      child.stdin.write(JSON.stringify(payload) + '\n');
    });
  }

  async function close() {
    if (child.exitCode !== null || child.killed) return;
    const closed = once(child, 'close');
    child.stdin.end();
    await closed;
  }

  async function restart() {
    await close();
    child = spawnBridge();
  }

  return {
    invoke,
    restart,
    close,
    pendingCount: () => pending.length,
  };
}
