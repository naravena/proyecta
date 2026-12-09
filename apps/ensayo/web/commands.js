// Only this module knows the native transport. Keep command names/args unchanged.
const nativeInvoke = window.__TAURI__?.core?.invoke;
export const hasTauri = Boolean(nativeInvoke);

export async function invoke(command, args, options) {
  if (!nativeInvoke) throw new Error('El cancionero local necesita la aplicación Android.');
  try {
    return await nativeInvoke(command, args, options);
  } catch (error) {
    // Do not log arguments: connection forms can contain credentials.
    throw new Error(error instanceof Error ? error.message : String(error));
  }
}
