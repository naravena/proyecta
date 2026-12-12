import {chromium,webkit} from 'playwright';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('apps/ensayo/web');
let assetVersion=0;
export const server=Bun.serve({port:0,hostname:'127.0.0.1',async fetch(request){
  const path=decodeURIComponent(new URL(request.url).pathname);
  if(path==='/index.html')return Response.redirect(new URL('/',request.url),308);
  const filename=resolve(root,'.'+(path==='/'?'/index.html':path));
  if(filename!==root && !filename.startsWith(root+'\\') && !filename.startsWith(root+'/')) return new Response('',{status:404});
  const file=Bun.file(filename);
  if(!await file.exists())return new Response('',{status:404});
  if(path==='/public-assets.js')return new Response((await file.text())+`\nself.PUBLIC_CACHE+='-test-${assetVersion}';`,{headers:{'Content-Type':'text/javascript','Cache-Control':'no-store'}});
  const type={'.js':'text/javascript','.wasm':'application/wasm','.css':'text/css','.html':'text/html','.webmanifest':'application/manifest+json'}[extname(filename)];
  return new Response(file,{headers:{...(type?{'Content-Type':type}:{}),'Cache-Control':'no-cache'}});
}});
try {
for(const engine of [chromium,webkit]) {
  const browser=await engine.launch();
  try {
    const context=await browser.newContext({viewport:{width:390,height:844}});
    await context.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Storage blocked','SecurityError');}}));
    let page=await context.newPage();
    const errors=[];page.on('pageerror',error=>errors.push(String(error)));
    await page.goto(server.url.href);
    await page.waitForFunction(()=>!document.querySelector('.startup'));
    await page.evaluate(()=>navigator.serviceWorker.ready);
    await page.waitForFunction(()=>navigator.serviceWorker.controller);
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
    await page.reload();
    await page.waitForFunction(()=>document.querySelector('#app')?.textContent.includes('Prueba web'));
    assert.equal(await page.evaluate(async()=>(await (await import('/adapters/web.js')).invoke('get_mobile_library')).songs.length),1);
    await context.setOffline(false);
    await page.evaluate(async()=>{const {dispatch}=await import('/adapters/collaboration.js');await dispatch({action:'unlock',phrase:'clave-local-de-prueba'});await dispatch({action:'lock'});});
    await page.reload();
    assert.equal(await page.evaluate(async()=>{const {dispatch}=await import('/adapters/collaboration.js');await dispatch({action:'unlock',phrase:'clave-local-de-prueba'});return (await dispatch({action:'status'})).unlocked;}),true);
    const queued=crypto.randomUUID();
    await page.evaluate(async id=>{await (await import('/adapters/storage.js')).update('update-canary',()=>({pending:[{id}],drafts:{preserved:true},cursor:'old'}));},queued);
    assetVersion++;
    await page.evaluate(async()=>{await (await navigator.serviceWorker.getRegistration()).update();});
    await page.waitForFunction(async()=>Boolean((await navigator.serviceWorker.getRegistration())?.waiting));
    assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller.state),'activated');
    await page.close();page=await context.newPage();
    await page.goto(server.url.href);await page.evaluate(()=>navigator.serviceWorker.ready);
    assert.equal(await page.evaluate(async()=>(await (await import('/adapters/storage.js')).read('update-canary')).pending[0].id),queued);
    assert.equal(await page.evaluate(async()=>{
      const store=await import('/adapters/storage.js');
      try {await store.update('update-canary',value=>{value.pending=[];throw new DOMException('Simulated quota','QuotaExceededError');});} catch {}
      return (await store.read('update-canary')).pending.length;
    }),1);
    // Playwright routing cannot intercept requests owned by a Service Worker.
    // Offline startup was verified above; transport fixtures use a worker-free page.
    await context.route('**/pwa.js',route=>route.fulfill({contentType:'text/javascript',body:''}));
    await page.evaluate(async()=>{for(const r of await navigator.serviceWorker.getRegistrations())await r.unregister();});
    await page.reload();
    await page.evaluate(async()=>{await (await import('/adapters/collaboration.js')).dispatch({action:'unlock',phrase:'clave-local-de-prueba'});});
    const user=crypto.randomUUID(),workspace=crypto.randomUUID(),band=crypto.randomUUID();
    const otherUser=crypto.randomUUID(),otherWorkspace=crypto.randomUUID();
    const session='a'.repeat(64), received=new Map(), songId=crypto.randomUUID();
    const officialSong={id:songId,title:'Oficial Iglesia',author:'Autor',slides:[{id:crypto.randomUUID(),body:'Letra oficial'}],chords:'[C]Letra oficial',key:'C'};
    const bandOperation=crypto.randomUUID();let groupCreateRequests=0;let rejectWrite=false,forbidWrite=false,revoked=false,loseAck=false,pushes=0;
    await context.route('https://sync.example/v1/**',async route=>{
      const request=route.request(),url=new URL(request.url());
      const headers={'Access-Control-Allow-Origin':server.url.origin,'Access-Control-Allow-Headers':'authorization,content-type,idempotency-key','Access-Control-Allow-Methods':'GET,POST,DELETE,OPTIONS'};
      if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
      let body={},status=200;
      if(url.pathname.endsWith('/invitations/accept'))body=request.postDataJSON().token==='second' ? {userId:otherUser,workspaceId:otherWorkspace,workspaceName:'Iglesia Dos',session:'b'.repeat(64)} : {userId:user,workspaceId:workspace,workspaceName:'Iglesia Uno',session};
      else if(url.pathname.endsWith('/admin/login'))body={userId:user,workspaceId:workspace,workspaceName:'Iglesia Uno',displayName:'Propietario',session};
      else if(revoked)status=401;
      else if(url.pathname.endsWith('/profile'))body=request.headers().authorization===`Bearer ${'b'.repeat(64)}` ? {userId:otherUser,workspaceId:otherWorkspace,workspaceName:'Iglesia Dos'} : {userId:user,workspaceId:workspace,workspaceName:'Iglesia Uno'};
      else if(url.pathname.endsWith('/bands') && request.method()==='POST'){
        assert.equal(request.headers()['idempotency-key'],bandOperation);
        assert.equal(request.postDataJSON().name,'Grupo');
        groupCreateRequests++;
        body={bandId:band};
      } else if(url.pathname.endsWith('/bands'))body={bands:[{id:band,name:'Banda'}]};
      else if(url.pathname.endsWith('/operations')){
        pushes++;
        const {operations}=request.postDataJSON();
        if(forbidWrite)status=403;
        else if(rejectWrite)status=409;
        else {
          body={results:operations.map(op=>{received.set(op.id,op);return {entityId:op.entityId,version:1};})};
          if(loseAck){loseAck=false;return route.abort('failed');}
        }
      } else body={documents:[{entityType:'song',document:{id:songId,version:1,revision:1,deleted:false,song:officialSong}}],cursor:'cursor',complete:true};
      return route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});
    });
    const profileId=await page.evaluate(async()=>{
      const {dispatch}=await import('/adapters/collaboration.js');
      const state=await dispatch({action:'link',base:'https://sync.example/v1',token:'invitation',name:'Persona',label:'Browser'});
      const id=state.profiles[0].id;
      await dispatch({action:'bands',id});await dispatch({action:'activate',id,band:null});return id;
    });
    await page.waitForFunction(async()=>!(await (await import('/adapters/collaboration.js')).dispatch({action:'status'})).active.connection.includes('Esperando'));
    const status = await page.evaluate(async()=>{
      const {dispatch}=await import('/adapters/collaboration.js');
      await dispatch({action:'reconnect'});
      return (await dispatch({action:'status'})).active.connection;
    });
    assert.equal(status,'Sincronizado');
    await context.setOffline(true);
    assert.deepEqual(await page.evaluate(async()=>(await (await import('/adapters/collaboration.js')).dispatch({action:'documents',kind:'song',after:''})).map(row=>row.document.id)),[songId]);
    assert.ok(await page.evaluate(async id=>(await (await import('/adapters/web.js')).invoke('get_mobile_library')).songs.some(s=>s.id===id),songId));
    await context.setOffline(false);
    await page.evaluate(async ({id,operation})=>{
      const {dispatch}=await import('/adapters/collaboration.js');
      await dispatch({action:'account',id,operation:{kind:'createBand',name:'Grupo',operation}});
    },{id:profileId,operation:bandOperation});
    assert.equal(groupCreateRequests,1);
    rejectWrite=true;
    const pendingId=await page.evaluate(async()=>{
      const {dispatch}=await import('/adapters/collaboration.js');const state=await dispatch({action:'status'});
      const operation={id:crypto.randomUUID(),entityId:crypto.randomUUID(),action:'song.propose',baseVersion:0,document:{title:'Durable'}};
      await dispatch({action:'queue',scope:state.active.scope,operation,draft:operation.document});return operation.id;
    });
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(async()=>(await (await import('/adapters/collaboration.js')).dispatch({action:'status'})).active.pending.length),1);
    await page.reload();
    await page.evaluate(async id=>{const {dispatch}=await import('/adapters/collaboration.js');await dispatch({action:'unlock',phrase:'clave-local-de-prueba'});await dispatch({action:'activate',id,band:null});},profileId);
    assert.equal(await page.evaluate(async()=>(await (await import('/adapters/collaboration.js')).dispatch({action:'status'})).active.pending.length),1);
    await page.evaluate(async ({id,band})=>{const {dispatch}=await import('/adapters/collaboration.js');await dispatch({action:'activate',id,band});},{id:profileId,band});
    assert.equal(await page.evaluate(async()=>(await (await import('/adapters/collaboration.js')).dispatch({action:'status'})).active.pending.length),0);
    assert.equal(await page.evaluate(async()=>{
      const {dispatch}=await import('/adapters/collaboration.js');
      const state=await dispatch({action:'link',base:'https://sync.example/v1',token:'second',name:'Otra iglesia',label:'Browser'});
      const id=state.profiles.find(p=>p.displayName==='Otra iglesia').id;
      return (await dispatch({action:'activate',id,band:null})).active.pending.length;
    }),0);
    await page.evaluate(async id=>{const {dispatch}=await import('/adapters/collaboration.js');await dispatch({action:'activate',id,band:null});},profileId);
    await page.waitForTimeout(150);
    rejectWrite=false;
    loseAck=true;
    await page.evaluate(async()=>{await (await import('/adapters/collaboration.js')).dispatch({action:'reconnect'});});
    assert.equal(await page.evaluate(async()=>(await (await import('/adapters/collaboration.js')).dispatch({action:'status'})).active.pending.length),1);
    await page.waitForTimeout(1500);
    await page.evaluate(async()=>{await (await import('/adapters/collaboration.js')).dispatch({action:'reconnect'});});
    await page.waitForFunction(async()=>(await (await import('/adapters/collaboration.js')).dispatch({action:'status'})).active.pending.length===0);
    assert.equal(received.size,1);assert.ok(received.has(pendingId));
    assert.ok(pushes>=3);
    assert.equal(await page.evaluate(async()=>{const {dispatch}=await import('/adapters/collaboration.js');return (await dispatch({action:'drafts',after:''})).length;}),1);
    forbidWrite=true;
    await page.evaluate(async()=>{
      const {dispatch}=await import('/adapters/collaboration.js');const state=await dispatch({action:'status'});
      const op={id:crypto.randomUUID(),entityId:crypto.randomUUID(),action:'song.propose',baseVersion:0,document:{title:'Needs permission'}};
      await dispatch({action:'queue',scope:state.active.scope,operation:op,draft:op.document});
    });
    await page.waitForTimeout(150);
    // 403 must not permanently stop sync or block reconnect.
    assert.notEqual(await page.evaluate(async()=>(await (await import('/adapters/collaboration.js')).dispatch({action:'status'})).active.stopped),true);
    await page.evaluate(async()=>{
      const {dispatch}=await import('/adapters/collaboration.js');
      const next=await dispatch({action:'adminLogin',base:'https://sync.example/v1',workspaceName:'Iglesia Uno',password:'synthetic owner password',label:'PWA'});
      if(!next.profiles.some(p=>p.workspaceName==='Iglesia Uno' && p.displayName==='Propietario')) throw new Error('adminLogin missing');
    });
    forbidWrite=false;
    await page.evaluate(async()=>{await (await import('/adapters/collaboration.js')).dispatch({action:'reconnect'});});
    await page.waitForFunction(async()=>(await (await import('/adapters/collaboration.js')).dispatch({action:'status'})).active.pending.length===0);
    revoked=true;
    await page.evaluate(async()=>{await (await import('/adapters/collaboration.js')).dispatch({action:'reconnect'});});
    assert.equal(await page.evaluate(async()=>(await (await import('/adapters/collaboration.js')).dispatch({action:'status'})).active.stopped),true);
    const cached=await page.evaluate(async()=>{const urls=[];for(const name of await caches.keys())for(const req of await (await caches.open(name)).keys())urls.push(req.url);return urls;});
    assert.ok(cached.every(url=>!url.includes('sync.example')));
    assert.deepEqual(errors,[]);
    await context.close();
    console.log(`${engine.name()}: WASM/UI, IndexedDB reapertura, SW arranque offline y vault cifrado PASS`);
  } finally {await browser.close();}
}
} finally {server.stop(true);}
