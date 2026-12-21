let engine;
function loadEngine() {
  return engine ??= import('../wasm/proyecta_ensayo_web.js').then(async module => {
    await module.default();
    return module;
  });
}

export async function invitationQr(text) {
  return (await loadEngine()).invitation_qr(text);
}

export async function music(command, library, args = {}) {
  const result = JSON.parse((await loadEngine()).execute(JSON.stringify({command, library, args})));
  if (result.error) throw new Error(result.error);
  return result;
}

export async function backupPackWasm(request, password = null, salt = null, seed = null) {
  const wasm = await loadEngine();
  return wasm.backup_pack(
    JSON.stringify(request),
    password || null,
    salt ? new Uint8Array(salt) : null,
    seed ? new Uint8Array(seed) : null,
  );
}

export async function backupInspectWasm(bytes) {
  const wasm = await loadEngine();
  return JSON.parse(wasm.backup_inspect(new Uint8Array(bytes)));
}

export async function backupPreviewWasm(localState, bytes, password = null, categories = {}) {
  const wasm = await loadEngine();
  return JSON.parse(wasm.backup_preview(
    JSON.stringify(localState),
    new Uint8Array(bytes),
    password || null,
    JSON.stringify(categories),
  ));
}

export async function backupApplyWasm(localState, bytes, password = null, request = {}) {
  const wasm = await loadEngine();
  return JSON.parse(wasm.backup_apply(
    JSON.stringify(localState),
    new Uint8Array(bytes),
    password || null,
    JSON.stringify(request),
  ));
}

export async function backupPromoteDetachedWasm(localState, detachedId) {
  const wasm = await loadEngine();
  return JSON.parse(wasm.backup_promote_detached(JSON.stringify(localState), detachedId));
}

export async function backupRelinkDetachedWasm(localState, availableSongIds) {
  const wasm = await loadEngine();
  return JSON.parse(wasm.backup_relink_detached(JSON.stringify(localState), JSON.stringify(availableSongIds)));
}
