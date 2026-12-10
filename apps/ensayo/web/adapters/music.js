let engine;
export async function music(command, library, args = {}) {
  engine ??= import('../wasm/proyecta_ensayo_web.js').then(async module => {
    await module.default();
    return module;
  });
  const result = JSON.parse((await engine).execute(JSON.stringify({command, library, args})));
  if (result.error) throw new Error(result.error);
  return result;
}
