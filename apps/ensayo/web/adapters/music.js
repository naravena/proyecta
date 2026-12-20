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
