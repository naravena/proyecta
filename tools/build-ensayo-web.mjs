import { mkdir } from 'node:fs/promises';
const run = async args => {
  const code = await Bun.spawn(args, {stdout:'inherit', stderr:'inherit'}).exited;
  if (code) throw new Error(`Build failed (${code}): ${args[0]}`);
};
await run(['cargo','build','-p','proyecta-ensayo-web','--target','wasm32-unknown-unknown','--release','--locked']);
await mkdir('apps/ensayo/web/wasm',{recursive:true});
await run([process.env.WASM_BINDGEN || 'wasm-bindgen','target/wasm32-unknown-unknown/release/proyecta_ensayo_web.wasm','--target','web','--out-dir','apps/ensayo/web/wasm']);
