import { mkdir, copyFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const run = async args => {
  const code = await Bun.spawn(args, {stdout:'inherit', stderr:'inherit'}).exited;
  if (code) throw new Error(`Build failed (${code}): ${args[0]}`);
};
await run(['cargo','build','-p','proyecta-ensayo-web','--target','wasm32-unknown-unknown','--release','--locked']);
await mkdir('apps/ensayo/web/wasm',{recursive:true});
await run([process.env.WASM_BINDGEN || 'wasm-bindgen','target/wasm32-unknown-unknown/release/proyecta_ensayo_web.wasm','--target','web','--out-dir','apps/ensayo/web/wasm']);
await copyFile('apps/ensayo/src-tauri/icons/icon.png','apps/ensayo/web/icon.png');
await mkdir('apps/ensayo/web/assets',{recursive:true});
await copyFile('apps/website/public/assets/site.css','apps/ensayo/web/assets/site.css');
const root='apps/ensayo/web';
const assets=[];
for await(const path of new Bun.Glob('**/*').scan(root)) if(/\.(js|css|html|wasm|png|webmanifest)$/.test(path) && !['sw.js','public-assets.js'].includes(path)) assets.push('./'+path.replaceAll('\\','/'));
assets.sort();
const hash=createHash('sha256');
for(const path of assets) {hash.update(path);hash.update(new Uint8Array(await Bun.file(root+'/'+path).arrayBuffer()));}
await writeFile(root+'/public-assets.js',`self.PUBLIC_CACHE=${JSON.stringify('ensayo-public-'+hash.digest('hex').slice(0,20))};\nself.PUBLIC_ASSETS=${JSON.stringify(assets)};\n`);

if (Bun.argv.includes('--serve')) {
  const publicPaths = new Set(assets.map(path => path.slice(1)));
  publicPaths.add('/sw.js');
  publicPaths.add('/public-assets.js');
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 4173,
    fetch(request) {
      const {pathname} = new URL(request.url);
      const path = pathname === '/' ? '/index.html' : pathname;
      if (!publicPaths.has(path)) return new Response(null, {status: 404});
      return new Response(Bun.file(root + path), {headers: {'Cache-Control': 'no-cache'}});
    },
  });
  console.log(server.url.href);
}
