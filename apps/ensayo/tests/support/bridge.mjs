// @ts-check
import { spawn } from 'node:child_process';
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
    /** @type {Error | undefined} */
    let failure;
    /** @param {Error} error */
    function fail(error) {
      failure ??= error;
      for (const job of pending.splice(0)) job.reject(failure);
    }
    proc.on('error', fail);
    proc.stdin.on('error', fail);
    const closed = new Promise((done) => {
      proc.once('close', (code, signal) => {
        if (code !== 0 || pending.length) {
          fail(new Error(`${label} bridge closed: ${code ?? signal}`));
        }
        done(undefined);
      });
    });
    createInterface({ input: proc.stdout }).on('line', (line) => {
      const job = pending.shift();
      if (!job) return;
      let result;
      try {
        result = JSON.parse(line);
      } catch {
        const error = new Error(`${label} bridge sent invalid JSON`);
        job.reject(error);
        fail(error);
        return;
      }
      if (result.error) {
        console.error(`[${label}] ${job.label}: ${result.error}`);
        job.reject(new Error(result.error));
      } else {
        job.resolve(result.result);
      }
    });
    return { proc, closed, failure: () => failure };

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
      const message = JSON.stringify(payload) + '\n';
      const failure = child.failure();
      if (failure) return reject(failure);
      if (child.proc.stdin.writableEnded) return reject(new Error(`${label} bridge is closed`));
      pending.push({ resolve, reject, label: jobLabel });
      child.proc.stdin.write(message);
    });
  }

  async function close() {
    if (!child.proc.stdin.writableEnded) child.proc.stdin.end();
    await child.closed;
    const failure = child.failure();
    if (failure) throw failure;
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
