// Only this module knows the native transport. Keep command names/args unchanged.
import { available, invoke as nativeInvoke } from './adapters/tauri.js';
export const hasTauri = available;

export async function invoke(command, args, options) {
  try {
    if (!hasTauri) return await (await import('./adapters/web.js')).invoke(command, args);
    return await nativeInvoke(command, args, options);
  } catch (error) {
    // Do not log arguments: connection forms can contain credentials.
    throw new Error(error instanceof Error ? error.message : String(error));
  }
}
