import {chromium,webkit} from 'playwright';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('apps/ensayo/web');
export const server=Bun.serve({port:0,hostname:'127.0.0.1',async fetch(request){
  const path=decodeURIComponent(new URL(request.url).pathname);
  const filename=resolve(root,'.'+(path==='/'?'/index.html':path));
  if(filename!==root && !filename.startsWith(root+'\\') && !filename.startsWith(root+'/')) return new Response('',{status:404});
  const file=Bun.file(filename);
  if(!await file.exists())return new Response('',{status:404});
  const type={'.js':'text/javascript','.wasm':'application/wasm','.css':'text/css','.html':'text/html','.webmanifest':'application/manifest+json'}[extname(filename)];
  return new Response(file,{headers:{...(type?{'Content-Type':type}:{}),'Cache-Control':'no-cache'}});
}});
try {
for(const engine of [chromium,webkit]) {
  const browser=await engine.launch();
  try {
    const context=await browser.newContext({viewport:{width:390,height:844}});
    const page=await context.newPage();
    const errors=[];page.on('pageerror',error=>errors.push(String(error)));
    await page.goto(server.url.href);
    await page.waitForFunction(()=>!document.querySelector('.startup'));
    const result=await page.evaluate(async()=>{
      const {invoke}=await import('/adapters/web.js');
      const imported=await invoke('import_mobile_songs',{filename:'uno.cho',content:'{title: Prueba web}\n{key: C}\n[C]Hola [G/B]mundo'});
      const song=imported.library.songs[0];
      const transposed=await invoke('mobile_rehearsal_view',{id:song.id,semitones:2});
      await invoke('save_mobile_setlist',{setlist:{id:crypto.randomUUID(),name:'Ensayo',date:'',entries:[{id:crypto.randomUUID(),songId:song.id,semitones:2}]}});
      return {key:transposed.key,songs:imported.library.songs.length};
    });
    assert.deepEqual(result,{key:'D',songs:1});
    await page.reload();
    assert.equal(await page.evaluate(async()=>(await (await import('/adapters/web.js')).invoke('get_mobile_library')).setlists.length),1);
    await context.setOffline(true);
    assert.equal(await page.evaluate(async()=>(await (await import('/adapters/web.js')).invoke('get_mobile_library')).songs.length),1);
    await context.setOffline(false);
    await page.evaluate(async()=>{const {dispatch}=await import('/adapters/collaboration.js');await dispatch({action:'unlock',phrase:'clave-local-de-prueba'});await dispatch({action:'lock'});});
    await page.reload();
    assert.equal(await page.evaluate(async()=>{const {dispatch}=await import('/adapters/collaboration.js');await dispatch({action:'unlock',phrase:'clave-local-de-prueba'});return (await dispatch({action:'status'})).unlocked;}),true);
    assert.deepEqual(errors,[]);
    await context.close();
    console.log(`${engine.name()}: WASM/UI, IndexedDB reapertura/offline y vault cifrado PASS`);
  } finally {await browser.close();}
}
} finally {server.stop(true);}
