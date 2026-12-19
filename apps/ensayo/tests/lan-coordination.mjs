import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../web');
const server = createServer(async (req, res) => {
  if (req.url === '/') { res.end('<div id="app"></div><dialog id="modal"></dialog><div id="toast"></div><div id="activity"></div>'); return; }
  if (!/^\/(?:adapters\/)?[a-z-]+\.(js|css)$/.test(req.url)) { res.writeHead(404).end(); return; }
  try { res.setHeader('content-type', req.url.endsWith('.css') ? 'text/css' : 'text/javascript'); res.end(await readFile(resolve(root, req.url.slice(1)))); }
  catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({headless: true});
let failed = 0;
try {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.calls = [];
    window.__TAURI__ = { core: { invoke: (name, args) => new Promise((resolve, reject) => window.calls.push({name, args, resolve, reject})) } };
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  let evidenceDir;
  async function run(name, fn) {
    try { await fn(); console.log(`PASS ${name}`); }
    catch (e) {
      failed++;
      evidenceDir ||= await mkdtemp(resolve(tmpdir(), 'proyecta-regression-'));
      const image = resolve(evidenceDir, `fallo-${failed}.png`);
      await writeFile(resolve(evidenceDir, `fallo-${failed}.txt`), String(e.stack || e), 'utf8');
      await page.screenshot({path:image}).catch(()=>{});
      console.error(`FAIL ${name}: ${String(e.message).split('\n')[0]} · evidencia: ${image}`);
    }
  }
  await page.evaluate(async () => {
    window.m = await import('/connections.js'); window.s = (await import('/state.js')).state;
    window.reset = tab => { window.calls.length = 0; window.s.tab = tab; window.s.lanSession = { connected:true, role:'remote', hostLabel:'test' }; window.s.remote = {loading:false,pending:false,error:'',snapshot:{version:1,blankMode:'none',service:[]}}; window.s.viewer = {loading:false,error:'',snapshot:{version:1,blankMode:'none',service:[]}}; };
  });
  await run('un fallo aislado no muestra error', async () => {
    const result = await page.evaluate(async () => { reset('live'); s.remote.connectionState='connected'; const p=m.refreshRemoteState({quiet:true},()=>{}); calls[0].reject('fallo'); await p; return {error:s.remote.error,status:s.remote.connectionState}; });
    assert.deepEqual(result, {error:'', status:'connected'});
  });
  await run('una sola consulta por vista', async () => {
    const result = await page.evaluate(async () => { reset('viewer'); const a=m.refreshViewerState({quiet:true},()=>{}); const b=m.refreshViewerState({quiet:true},()=>{}); const count=calls.length; calls.forEach(c=>c.resolve({version:1,blankMode:'none',service:[]})); await Promise.all([a,b]); return count; });
    assert.equal(result, 1);
  });
  await run('respuesta anterior no modifica nueva sesión', async () => {
    const result = await page.evaluate(async () => { reset('live'); const p=m.refreshRemoteState({quiet:true},()=>{}); s.lanSession={connected:true,role:'remote',hostLabel:'nueva'}; s.remote={loading:false,pending:false,error:'',snapshot:{version:8,blankMode:'none',service:[]}}; calls[0].resolve({version:2,blankMode:'none',service:[]}); await p; return s.remote.snapshot.version; });
    assert.equal(result, 8);
  });
  await run('desconexión persistente y recuperación', async () => {
    const result = await page.evaluate(async () => {
      reset('live'); let renders=0; const render=()=>renders++;
      for (let i=0;i<2;i++) { const p=m.refreshRemoteState({quiet:true},render); calls.at(-1).reject('desconectado'); await p; }
      const disconnected={ error:s.remote.error, status:s.remote.connectionState, renders };
      const p=m.refreshRemoteState({quiet:true},render); calls.at(-1).resolve({version:1,blankMode:'none',service:[]}); await p;
      return { disconnected, recovered:{ error:s.remote.error,status:s.remote.connectionState,renders } };
    });
    assert.match(result.disconnected.error,/No se pudo conectar/);
    assert.equal(result.disconnected.status,'reconnecting');
    assert.equal(result.disconnected.renders,0, 'El estado de conexión no debe reconstruir la pantalla');
    assert.equal(result.recovered.status,'connected');
    assert.equal(result.recovered.error,'');
    assert.equal(result.recovered.renders,0);
  });
  await run('respuesta después de cambiar pestaña se descarta', async () => {
    const result = await page.evaluate(async () => { reset('viewer'); const p=m.refreshViewerState({quiet:true},()=>{}); s.tab='library'; calls[0].resolve({version:9,blankMode:'none',service:[]}); await p; return s.viewer.snapshot.version; });
    assert.equal(result,1);
  });
  await run('controles accesibles al final del servicio', async () => {
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(async () => {
      const link=document.createElement('link'); link.rel='stylesheet'; link.href='/styles.css'; document.head.append(link); await new Promise((resolve,reject)=>{link.onload=resolve; link.onerror=reject;});
      const {remoteMarkup}=await import('/remote.js'); const {shell}=await import('/shell.js');
      reset('live'); s.remote.snapshot={version:1,hostLabel:'test',serviceName:'Ensayo',blankMode:'none',live:{entryId:'e0',slideIndex:0},preview:null,service:Array.from({length:20},(_,i)=>({id:`e${i}`,title:`Elemento ${i}`,slides:[{body:'Prueba'}]}))};
      document.querySelector('#app').innerHTML=shell(remoteMarkup());
      await new Promise(resolve => document.fonts.ready.then(resolve));
      const scroll=document.querySelector('#shell-scroll'); scroll.scrollTop=scroll.scrollHeight;
    });
    const result=await page.evaluate(() => { const dock=document.querySelector('.remote-controls-dock').getBoundingClientRect(); const nav=document.querySelector('.bottom-nav').getBoundingClientRect(); const last=document.querySelector('[data-remote-entry="e19"]').getBoundingClientRect(); return {dockTop:dock.top,dockBottom:dock.bottom,navTop:nav.top,lastTop:last.top,lastBottom:last.bottom,scroll:document.querySelector('#shell-scroll').scrollTop}; });
    assert(result.scroll > 0, 'El contenedor debe desplazarse');
    assert(result.dockTop >= 0 && result.dockBottom <= result.navTop, `barra fuera de pantalla: ${JSON.stringify(result)}`);
    assert(result.lastBottom <= result.dockTop && result.lastTop >= 0, `último elemento tapado: ${JSON.stringify(result)}`);
  });
  await run('lector tiene un único control de transporte', async () => {
    const result = await page.evaluate(async () => {
      const {readerMarkup}=await import('/reader.js');
      const song={id:'synthetic',title:'Canción de prueba',key:'C',slides:[]}; s.library={songs:[song],setlists:[]};
      const host=document.createElement('div'); host.innerHTML=readerMarkup(song,{id:song.id,semitones:0});
      return { down:host.querySelectorAll('[data-action="transpose-down"], [data-action="quick-transpose-down"]').length, up:host.querySelectorAll('[data-action="transpose-up"], [data-action="quick-transpose-up"]').length, reset:host.querySelectorAll('[data-action="reset-key"]').length };
    });
    assert.deepEqual(result,{down:1,up:1,reset:1});
  });
  await run('orden tardía no modifica la nueva sesión', async () => {
    const result=await page.evaluate(async () => { reset('live'); const p=m.sendRemoteCommand({type:'step_live',delta:1},()=>{}); s.lanSession={connected:true,role:'remote',hostLabel:'nueva'}; s.remote={loading:false,pending:false,error:'',snapshot:{version:8,blankMode:'none',service:[]}}; calls[0].resolve({version:2,blankMode:'none',service:[]}); await p; return s.remote.snapshot.version; });
    assert.equal(result,8);
  });
  await run('navegación móvil mantiene etiquetas completas', async () => {
    await page.setViewportSize({width:360,height:800});
    const result=await page.evaluate(async () => { const {shell}=await import('/shell.js'); s.reader=null; s.tab='library'; document.querySelector('#app').innerHTML=shell(''); return [...document.querySelectorAll('.bottom-nav button span')].map(e=>({label:e.textContent,height:e.getBoundingClientRect().height,line:parseFloat(getComputedStyle(e).lineHeight),width:e.getBoundingClientRect().width,scroll:e.scrollWidth})); });
    assert.equal(result.length,5);
    for (const label of result) assert(label.height <= label.line + 1 && label.scroll <= label.width + 1, JSON.stringify(label));
  });
  await run('visor limpio permite alcanzar contenido largo', async () => {
    await page.setViewportSize({width:360,height:640});
    const result=await page.evaluate(async () => { const {shell}=await import('/shell.js'); s.reader=null; s.tab='viewer'; s.viewer.clean=true; s.lanSession={connected:true,role:'stage'}; document.querySelector('#app').innerHTML=shell('<div class="viewer-clean-screen"><div style="height:1500px">Letra de prueba</div><button id="end">Final</button></div>'); const el=document.querySelector('#content'); el.scrollTop=el.scrollHeight; return {height:el.clientHeight,total:el.scrollHeight,scroll:el.scrollTop}; });
    assert(result.total > result.height && result.scroll > 0, JSON.stringify(result));
  });
  await run('herramientas de canciones caben en una fila', async () => {
    await page.setViewportSize({width:390,height:844});
    const result=await page.evaluate(async () => { const {shell}=await import('/shell.js'); const {libraryMarkup}=await import('/catalog.js'); s.reader=null; s.tab='library'; document.querySelector('#app').innerHTML=shell(libraryMarkup('Prueba')); return [...document.querySelectorAll('.catalog .filter-chips button, .catalog-actions button')].map(e=>({label:e.textContent.trim(),top:e.getBoundingClientRect().top})); });
    assert.equal(result.length,4); assert(result.every(x=>Math.abs(x.top-result[0].top)<2),JSON.stringify(result));
  });
  await run('contenido conservado se identifica como desactualizado', async () => {
    const result=await page.evaluate(async () => { const {remoteMarkup}=await import('/remote.js'); reset('live'); s.remote.connectionState='reconnecting'; const host=document.createElement('div'); host.innerHTML=remoteMarkup(); return host.textContent; });
    assert.match(result,/desactualizad/i);
  });
  await run('Conectar presenta primero el estado local', async () => {
    const result=await page.evaluate(async () => { const {connectionMarkup}=await import('/connection-view.js'); s.connectFilter='all'; const host=document.createElement('div'); host.innerHTML=connectionMarkup(); const status=host.querySelector('#connection-state'); const form=host.querySelector('#cloud-form'); return Boolean(status.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING); });
    assert.equal(result,true);
  });
  await run('visor limpio amplía la letra sin alterar salida', async () => {
    const result=await page.evaluate(() => { const host=document.createElement('div'); host.innerHTML='<div class="viewer-view"><div class="viewer-stage-current">Prueba</div></div><div class="viewer-clean-screen"><div class="viewer-clean-content"><div class="viewer-stage-current">Prueba</div></div></div>'; document.body.append(host); const values=[...host.querySelectorAll('.viewer-stage-current')].map(e=>parseFloat(getComputedStyle(e).fontSize)); host.remove(); return values; });
    assert(result[1] > result[0], JSON.stringify(result));
  });
  await run('respuesta anterior no reaparece tras cambiar y volver', async () => {
    const result=await page.evaluate(async () => { const {navigate}=await import('/navigation.js'); reset('live'); const p=m.refreshRemoteState({quiet:true},()=>{}); navigate('library',()=>{}); navigate('live',()=>{}); calls[0].resolve({version:9,blankMode:'none',service:[]}); await p; return s.remote.snapshot.version; });
    assert.equal(result,1);
  });
  await run('actualizar estado conserva borrador y panel abierto', async () => {
    const result=await page.evaluate(async () => { const {connectionMarkup}=await import('/connection-view.js'); s.connectFilter='all'; document.querySelector('#app').innerHTML=connectionMarkup(); document.querySelector('#cloud-url').value='borrador'; document.querySelector('.connection-details').open=true; m.updateConnectionUI(); return {draft:document.querySelector('#cloud-url').value,open:document.querySelector('.connection-details').open}; });
    assert.deepEqual(result,{draft:'borrador',open:true});
  });
  await run('controles y último elemento accesibles en horizontal', async () => {
    await page.setViewportSize({width:740,height:360});
    const result=await page.evaluate(async () => { const {remoteMarkup}=await import('/remote.js'); const {shell}=await import('/shell.js'); reset('live'); s.remote.snapshot={version:1,hostLabel:'test',serviceName:'Ensayo',blankMode:'none',live:{entryId:'e0',slideIndex:0},preview:null,service:Array.from({length:20},(_,i)=>({id:`e${i}`,title:`Elemento ${i}`,slides:[{body:'Prueba'}]}))}; document.querySelector('#app').innerHTML=shell(remoteMarkup()); const scroll=document.querySelector('#shell-scroll'); const lastNode=document.querySelector('[data-remote-entry="e19"]'); lastNode.scrollIntoView({block:'end'}); const dock=document.querySelector('.remote-controls-dock').getBoundingClientRect(); const nav=document.querySelector('.bottom-nav').getBoundingClientRect(); const last=document.querySelector('[data-remote-entry="e19"]').getBoundingClientRect(); return {dockTop:dock.top,dockBottom:dock.bottom,navRight:nav.right,dockLeft:dock.left,lastTop:last.top,lastBottom:last.bottom,scroll:scroll.scrollTop}; });
    assert(result.scroll > 0 && result.dockTop >= 0 && result.dockBottom <= 360 && result.dockLeft >= result.navRight && result.lastTop >= 0 && result.lastBottom <= result.dockTop, JSON.stringify(result));
  });
  await run('navegación accesible con texto ampliado y ventana estrecha', async () => {
    await page.setViewportSize({width:320,height:740});
    const result=await page.evaluate(async () => { const {shell}=await import('/shell.js'); s.reader=null; s.tab='library'; document.documentElement.style.fontSize='200%'; document.querySelector('#app').innerHTML=shell(''); const nav=document.querySelector('.bottom-nav'); const items=[...nav.querySelectorAll('button')]; const last=items.at(-1); last.scrollIntoView({block:'nearest',inline:'end'}); return {width:document.documentElement.scrollWidth, viewport:innerWidth, count:items.length, lastRight:last.getBoundingClientRect().right, navRight:nav.getBoundingClientRect().right, names:items.map(x=>x.textContent.trim())}; });
    assert.equal(result.count,5); assert(result.width <= result.viewport,JSON.stringify(result)); assert(result.lastRight <= result.navRight + 1,JSON.stringify(result));
    await page.evaluate(()=>document.documentElement.style.fontSize='');
  });
  await run('actualización diferida se aplica al terminar de editar', async () => {
    const result=await page.evaluate(async () => { reset('live'); document.querySelector('#app').innerHTML='<form id="remote-alert-form"><input id="typing"></form>'; document.querySelector('#typing').focus(); let renders=0; const render=()=>renders++; let p=m.refreshRemoteState({quiet:true},render); calls.at(-1).resolve({version:2,blankMode:'none',service:[]}); await p; document.querySelector('#typing').blur(); p=m.refreshRemoteState({quiet:true},render); calls.at(-1).resolve({version:2,blankMode:'none',service:[]}); await p; return renders; });
    assert.equal(result,1);
  });
  await run('nueva sesión consulta sin esperar petición anterior', async () => {
    const result=await page.evaluate(async () => { reset('live'); const a=m.refreshRemoteState({quiet:true},()=>{}); s.lanSession={connected:true,role:'remote',hostLabel:'nueva'}; s.remote={loading:false,pending:false,error:'',snapshot:{version:8,blankMode:'none',service:[]}}; const b=m.refreshRemoteState({quiet:true},()=>{}); const count=calls.length; calls.forEach(c=>c.resolve({version:9,blankMode:'none',service:[]})); await Promise.all([a,b]); return count; });
    assert.equal(result,2);
  });
  await run('reconexión no introduce avisos que desplazan contenido', async () => {
    const result=await page.evaluate(async () => { const {remoteMarkup}=await import('/remote.js'); reset('live'); s.remote.connectionState='reconnecting'; s.remote.failures=2; s.remote.error='No se pudo conectar'; const host=document.createElement('div'); host.innerHTML=remoteMarkup(); return {banner:host.querySelectorAll('.connection-error').length,text:host.querySelector('[data-lan-status]')?.textContent}; });
    assert.equal(result.banner,0); assert.match(result.text,/interrumpida/);
  });
  await run('fallo de orden no vuelve a enviarla automáticamente', async () => {
    const result=await page.evaluate(async () => { reset('live'); const p=m.sendRemoteCommand({type:'step_live',delta:1},()=>{}); calls[0].reject('fallo'); await p; const poll=m.refreshRemoteState({quiet:true},()=>{}); calls.at(-1).resolve({version:1,blankMode:'none',service:[]}); await poll; return calls.map(c=>c.name); });
    assert.deepEqual(result,['send_lan_control','get_lan_remote_state']);
  });
  await run('visor escenario muestra letra con acordes una sola vez y siguiente con acordes', async () => {
    const result = await page.evaluate(async () => {
      const {viewerMarkup}=await import('/viewer.js'); reset('viewer'); s.lanSession={connected:true,role:'stage'};
      s.viewer={output:'stage',clean:false,snapshot:{role:'stage',serviceName:'Ensayo',hostLabel:'test',version:1,blankMode:'none',live:{entryId:'e1',slideIndex:0},service:[{id:'e1',title:'Prueba',notes:'',key:'C',slides:[{label:'Verso',body:'Una luz brillante',chordsBody:'// C       G\nUna luz brillante'},{label:'Coro',body:'Siguiente parte',chordsBody:'[Am]Siguiente [F]parte'}]}]}};
      const el=document.createElement('div'); el.innerHTML=viewerMarkup(); const current=el.querySelector('.viewer-stage-current'); const next=el.querySelector('.viewer-stage-next'); return {lyric:[...current.querySelectorAll('.stage-lyric')].map(e=>e.textContent).join(''),duplicate:[...el.querySelectorAll('.viewer-stage-current')].length, chords:el.querySelectorAll('.viewer-stage-current .stage-chord').length,nextChords:el.querySelectorAll('.viewer-stage-next .stage-chord').length};
    });
    assert.equal(result.lyric,'Una luz brillante',JSON.stringify(result)); assert.equal(result.duplicate,1); assert(result.chords >= 2,JSON.stringify(result)); assert(result.nextChords >= 2,JSON.stringify(result));
  });
  await run('visor escenario ajusta acordes a pantalla estrecha', async () => {
    await page.setViewportSize({width:320,height:740});
    const result=await page.evaluate(async () => { const {viewerMarkup}=await import('/viewer.js'); const {shell}=await import('/shell.js'); s.tab='viewer'; s.viewer.output='stage'; s.viewer.snapshot.service[0].slides[0].chordsBody='[C]Una frase de prueba suficientemente larga para que ocupe varias líneas [G]sin perder la alineación de los acordes con la letra'; document.querySelector('#app').innerHTML=shell(viewerMarkup()); const el=document.querySelector('.viewer-stage-current .viewer-stage-chords') || document.querySelector('.viewer-stage-chords'); return {width:el.clientWidth,scroll:el.scrollWidth}; });
    assert(result.scroll <= result.width+1,JSON.stringify(result));
  });
  await run('visor conserva acordes generales sin duplicar la letra', async () => {
    const result=await page.evaluate(async () => { const {viewerMarkup}=await import('/viewer.js'); reset('viewer'); s.lanSession={connected:true,role:'stage'}; s.viewer={output:'stage',clean:false,snapshot:{role:'stage',serviceName:'Ensayo',hostLabel:'test',version:1,blankMode:'none',live:{entryId:'e1',slideIndex:0},service:[{id:'e1',title:'Prueba',chords:'C G Am',notes:'',slides:[{body:'Letra sencilla',chordsBody:''}]}]}}; const el=document.createElement('div'); el.innerHTML=viewerMarkup(); return {text:el.querySelector('.viewer-stage-current').textContent,chords:el.querySelector('.viewer-stage-current .viewer-general-chords')?.textContent}; });
    assert.match(result.chords || '',/C G Am/); assert.equal(result.text.split('Letra sencilla').length-1,1);
  });
  await run('visor conserva privacidad y escapa texto recibido', async () => {
    const result=await page.evaluate(async () => { const {viewerMarkup}=await import('/viewer.js'); s.lanSession.role='remote'; s.viewer.snapshot.role='remote'; const entry=s.viewer.snapshot.service[0]; entry.notes='NOTA PRIVADA'; entry.slides[0].chordsBody='[C]<img src=x onerror=alert(1)>letra'; const el=document.createElement('div'); el.innerHTML=viewerMarkup(); return {img:el.querySelectorAll('img').length,notes:el.textContent.includes('NOTA PRIVADA'),text:[...el.querySelectorAll('.stage-lyric')].map(e=>e.textContent).join('').includes('<img src=x onerror=alert(1)>')}; });
    assert.deepEqual(result,{img:0,notes:false,text:true});
  });
  await run('acordes permanecen alineados al ajustar la letra', async () => {
    await page.setViewportSize({width:320,height:740});
    const result=await page.evaluate(async () => { const {viewerMarkup}=await import('/viewer.js'); const {shell}=await import('/shell.js'); reset('viewer'); s.lanSession={connected:true,role:'stage'}; s.viewer={output:'stage',clean:true,snapshot:{role:'stage',hostLabel:'test',version:1,blankMode:'none',live:{entryId:'e1',slideIndex:0},service:[{id:'e1',title:'Prueba',slides:[{body:'Prueba',chordsBody:'[C]Una frase de prueba larga para envolver [G]varias palabras sin perder la alineación'},{body:'Siguiente',chordsBody:'[Am]Siguiente'}]}]}}; document.querySelector('#app').innerHTML=shell(viewerMarkup()); return [...document.querySelectorAll('.viewer-stage-current .stage-chord')].map(e=>{ const a=e.getBoundingClientRect(), b=e.nextElementSibling.getBoundingClientRect(); return {chordLeft:a.left, lyricLeft:b.left, chordBottom:a.bottom, lyricTop:b.top}; }); });
    assert(result.length >= 2); for (const pair of result) assert(Math.abs(pair.chordLeft-pair.lyricLeft)<1 && pair.chordBottom <= pair.lyricTop+1,JSON.stringify(pair));
  });
  await run('pantalla limpia mantiene actual y siguiente compactas', async () => {
    const result=await page.evaluate(() => { const current=document.querySelector('.viewer-stage-current').getBoundingClientRect(); const next=document.querySelector('.viewer-stage-next').getBoundingClientRect(); const nav=document.querySelectorAll('.bottom-nav, .topbar').length; const exit=!!document.querySelector('[data-action="viewer-clean"]'); return {currentBottom:current.bottom,nextTop:next.top,nav,exit}; });
    assert.equal(result.nav,0); assert(result.exit); assert(result.nextTop-result.currentBottom < 64,JSON.stringify(result));
  });
  await run('pantalla limpia activa y restaura barras Android sin enviar órdenes', async () => {
    const result=await page.evaluate(async () => { const native=await import('/native.js'); const seen=[]; window.ProyectaAndroidBridge={setViewerFullscreen: value => seen.push(value)}; const before=calls.length; native.setViewerFullscreen(true); native.setViewerFullscreen(false); delete window.ProyectaAndroidBridge; return {seen,additionalCalls:calls.length-before}; });
    assert.deepEqual(result,{seen:[true,false],additionalCalls:0});
  });
  await run('siguiente canción incluye sus acordes y no revela notas privadas', async () => {
    const result=await page.evaluate(async () => { const {viewerMarkup}=await import('/viewer.js'); reset('viewer'); s.lanSession={connected:true,role:'remote'}; s.viewer={output:'stage',clean:false,snapshot:{role:'remote',hostLabel:'test',version:1,blankMode:'none',live:{entryId:'e1',slideIndex:0},service:[{id:'e1',title:'Uno',slides:[{body:'Actual',chordsBody:''}]},{id:'e2',title:'Dos',notes:'privado',slides:[{label:'Coro',body:'Siguiente canción',chordsBody:'[Am]Siguiente [F]canción'}]}]}}; const el=document.createElement('div'); el.innerHTML=viewerMarkup(); const next=el.querySelector('.viewer-stage-next'); return {chords:[...next.querySelectorAll('.stage-chord')].map(e=>e.textContent),lyrics:[...next.querySelectorAll('.stage-lyric')].map(e=>e.textContent).join(''),title:next.textContent.includes('Dos'),private:el.textContent.includes('privado')}; });
    assert.deepEqual(result,{chords:['Am','F'],lyrics:'Siguiente canción',title:true,private:false});
  });
  await run('visor adapta letra larga sin desbordar en vertical y horizontal', async () => {
    for (const viewport of [{width:320,height:740},{width:740,height:360}]) {
      await page.setViewportSize(viewport);
      const result=await page.evaluate(async () => { const {viewerMarkup}=await import('/viewer.js'); const {shell}=await import('/shell.js'); s.tab='viewer'; s.viewer.output='stage'; s.viewer.clean=true; s.viewer.snapshot.service[0].slides[0].chordsBody='[C]Supercalifragilisticoextraordinariamentelargo con palabras adicionales que deben ajustarse [G]correctamente'; document.querySelector('#app').innerHTML=shell(viewerMarkup()); const el=document.querySelector('.viewer-stage-chords'); return {width:el.clientWidth,scroll:el.scrollWidth,page:document.documentElement.scrollWidth,viewport:innerWidth}; });
      assert(result.scroll <= result.width+1 && result.page <= result.viewport+1,JSON.stringify({viewport,...result}));
    }
  });
  if (failed) process.exitCode = 1;
  console.log(`Resumen: ${31-failed} PASS, ${failed} FAIL`);
} finally { await browser.close(); await new Promise(r=>server.close(r)); }
