export const available = Boolean(window.__TAURI__?.core?.invoke);
export const invoke = (command, args, options) => window.__TAURI__.core.invoke(command, args, options);
