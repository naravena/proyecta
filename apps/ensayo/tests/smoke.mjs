import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const repo=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const temporary=await mkdtemp(resolve(tmpdir(),'proyecta-smoke-'));
const pending=[];
function startBridge() {
  const child=spawn(resolve(repo,'../../target/debug/examples/browser_bridge' + (process.platform === 'win32' ? '.exe' : '')),[resolve(temporary,'library.sqlite3')],{stdio:['pipe','pipe','inherit']});
  createInterface({input:child.stdout}).on('line',line=>{
    const request=pending.shift();const result=JSON.parse(line);
    if(result.error) console.error(`Rust command ${request.command}: ${result.error}`);
    if(result.error) request.reject(result.error); else request.resolve(result.result);
  });
  child.on('exit',code=>{for(const request of pending.splice(0))request.reject(`Rust bridge exited: ${code}`);});
  return child;
}
let bridge=startBridge();
function invoke(command,args={}) {return new Promise((resolve,reject)=>{pending.push({resolve,reject,command});bridge.stdin.write(JSON.stringify({command,args})+'\n');});}
const server=createServer(async(request,response)=>{
  const name=request.url==='/'?'index.html':request.url.slice(1);
  if(['adapters/tauri.js','pwa.js'].includes(name)) {response.setHeader('content-type','text/javascript');response.end(await readFile(resolve(repo,'web',name)));return;}
  if(!['index.html','collaboration.js','app.js','controller.js','state.js','commands.js','format.js','components.js','shell.js','feedback.js','navigation.js','screens.js','styles.css','tokens.css','components.css','screens.css','layout.css','catalog.css','catalog.js','song-form.js','song-files.js','reader.js','charts.js','reader.css','setlists.js','setlists.css','connection-view.js','connections.js','connections.css'].includes(name)){response.writeHead(404).end();return;}
  response.setHeader('content-type',name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html');
  try { response.end(await readFile(resolve(repo,'web',name))); }
  catch { response.writeHead(404).end(); }
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']});
try {
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1});
  const errors=[];page.on('pageerror',error=>errors.push(String(error)));
  await page.exposeFunction('rustInvoke',invoke);
  let exportWrites = 0;
  const exportPath = resolve(temporary, 'export.json');
  await page.exposeFunction('testSavePath', () => exportPath);
  await page.exposeFunction('testWriteFile', async (bytes, options) => {
    assert.equal(options.headers.path, encodeURIComponent(exportPath));
    await writeFile(exportPath, Buffer.from(bytes)); exportWrites++;
  });
  await page.addInitScript(()=>{window.__TAURI__={core:{invoke:async(command,args,options)=>{
    window.commandCounts ||= {};
    window.commandCounts[command] = (window.commandCounts[command] || 0) + 1;
    if (command === 'sync_cloud') {
      window.lastSyncPush = args.push;
      if (window.failCloud) throw new Error('No se pudo completar la conexión con Turso');
    }
    if (command === 'download_mobile_songbook') {
      if (window.failLan) throw new Error('El enlace ha caducado');
      return window.rustInvoke('import_mobile_songs',{filename:'wifi.cho',content:'{title: Descarga local de prueba}\n{key: F}\n[F]Letra recibida por red local'});
    }
    if (command === 'plugin:dialog|save') return window.cancelExport ? null : window.testSavePath();
    if (command === 'plugin:fs|write_text_file') {
      if (window.failWrite) { window.failWrite = false; throw new Error('Fallo de escritura de prueba'); }
      return window.testWriteFile(Array.from(args), options);
    }
    if (command === 'get_cloud_status' && window.failStatus) { window.failStatus=false; throw new Error('Estado no disponible'); }
    if (command === 'save_mobile_setlist' && window.failSetlistSave) { window.failSetlistSave=false; throw new Error('No se pudo guardar el repertorio (prueba)'); }
    if (command === 'save_mobile_song') {
      window.lastSongSave = args;
      if (window.failStatusAfterSave) { window.failStatusAfterSave = false; window.failStatus = true; }
    }
    const result = await window.rustInvoke(command,args);
    if (command === 'mobile_rehearsal_view' && window.delayNextReader) {
      window.delayNextReader = false;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    if (command === 'sync_cloud' && window.cloudDelay) await new Promise(resolve=>setTimeout(resolve,window.cloudDelay));
    if (command === 'mobile_rehearsal_view' && window.readerDelays?.[args.semitones]) {
      await new Promise(resolve=>setTimeout(resolve,window.readerDelays[args.semitones]));
    }
    return result;
  }}};});
  await page.goto(`http://127.0.0.1:${server.address().port}/`);

  for (const path of ['/../Cargo.toml', '/state.js?not-allowed', '/tokens.css/extra', '/src-tauri/src/lib.rs']) {
    const response = await page.request.get(`http://127.0.0.1:${server.address().port}${path}`);
    assert.equal(response.status(), 404);
  }
  await page.getByRole('button',{name:'Activar tema oscuro'}).click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.reload();
  await page.getByRole('button',{name:'Activar tema claro'}).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.getByRole('button',{name:'Activar tema claro'}).click();
  await page.setViewportSize({width:1200,height:917});
  assert.equal(await page.locator('nav[aria-label="Principal"]').evaluate(nav=>getComputedStyle(nav).flexDirection),'column');
  await page.getByRole('button',{name:'Repertorios',exact:true}).click();
  assert.equal(await page.locator('[aria-current="page"]').textContent(),'Repertorios');
  await page.getByRole('button',{name:'Canciones',exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.locator('nav[aria-label="Principal"]').evaluate(nav=>getComputedStyle(nav).flexDirection),'row');
  await page.getByRole('button',{name:'Probar con una canción de ejemplo'}).click();
  await page.getByRole('button',{name:/^Una luz en el camino/}).click();
  await page.locator('.transpose strong').waitFor();
  assert.equal(await page.locator('.transpose strong').textContent(),'C');
  await page.getByRole('button',{name:'Añadir a repertorio',exact:true}).click();
  await page.getByText('Aún no tienes repertorios.',{exact:false}).waitFor();
  await page.getByRole('button',{name:'Cancelar',exact:true}).click();
  assert.equal((await invoke('get_mobile_library')).setlists.length,0);

  await page.getByRole('button',{name:'Activar tema oscuro'}).click();
  await page.getByRole('button',{name:'Activar tema claro'}).waitFor();
  await page.locator('.transpose strong').waitFor();
  assert.equal(await page.locator('.transpose strong').textContent(), 'C');
  await page.getByRole('button',{name:'Activar tema claro'}).click();
  await page.getByRole('button',{name:'Volver',exact:true}).click();
  await page.getByRole('heading',{name:'Tus canciones',exact:true}).waitFor();
  await page.goForward();
  await page.locator('.transpose strong').waitFor();

  await page.getByRole('button',{name:'Subir un semitono'}).click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='C#');
  assert.equal((await invoke('get_mobile_library')).songs[0].key,'C');
  await page.getByRole('button',{name:'Volver',exact:true}).click();

  await page.evaluate(()=>{window.delayNextReader=true;});
  await page.getByRole('button',{name:/^Una luz en el camino/}).click();
  await page.getByRole('button',{name:'Conectar',exact:true}).click();
  await page.waitForTimeout(300); // Exceed the injected stale-response delay.
  assert.equal(await page.locator('.reader').count(),0);
  await page.getByRole('heading',{name:'Conecta tu cancionero',exact:true}).waitFor();
  await page.getByRole('button',{name:'Canciones',exact:true}).click();
  await page.getByRole('button',{name:'Nueva canción',exact:true}).click();
  await page.getByLabel('Título',{exact:true}).fill('Ánimo <img src=x onerror=alert(1)>');
  await page.getByLabel('Tono',{exact:true}).fill('D');
  await page.getByLabel('Letra con acordes',{exact:true}).fill('[D]Palabras [G]para ensayar');
  await page.locator('#song-form').evaluate(form => { form.requestSubmit(); form.requestSubmit(); });
  await page.getByRole('button',{name:/^Ánimo/}).waitFor();
  assert.equal(await page.evaluate(()=>window.commandCounts.save_mobile_song),1,'Duplicate submit wrote twice');
  await page.getByRole('button',{name:/^Ánimo/}).waitFor();
  assert.equal(await page.locator('.song-list img').count(),0);
  await page.getByRole('searchbox').fill('animo');
  assert.equal(await page.locator('.song-card').count(),1);
  await page.getByRole('searchbox').fill('');
  await page.getByRole('button',{name:'Repertorios',exact:true}).click();
  await page.getByRole('button',{name:'Crear repertorio',exact:true}).click();
  await page.getByLabel('Nombre',{exact:true}).fill('Viernes');
  const songs=(await invoke('get_mobile_library')).songs;
  await page.getByLabel('Añadir canción').selectOption(songs[0].id);
  await page.getByLabel('Añadir canción').selectOption(songs[1].id);
  await page.getByLabel('Añadir canción').selectOption(songs[0].id);
  assert.equal(await page.locator('.setlist-entry').count(),3);
  await page.getByRole('button',{name:'Guardar repertorio',exact:true}).click();
  await page.getByRole('button',{name:/Viernes/}).click();
  await page.locator('[data-read-entry]').first().click();
  await page.locator('.transpose strong').waitFor();
  await page.getByRole('button',{name:'Subir un semitono'}).click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='C#');
  await page.getByRole('button',{name:'Guardar tono en este repertorio'}).click();
  let stored=await invoke('get_mobile_library');
  assert.equal(stored.setlists[0].entries[0].semitones,1);
  assert.equal(stored.setlists[0].entries[2].semitones,0);
  assert.equal(stored.songs[0].key,'C');
  await page.getByRole('button',{name:'Siguiente ›'}).click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='D');
  await page.reload();
  await page.getByRole('button',{name:/^Una luz en el camino/}).waitFor();
  await page.getByRole('button',{name:/^Ánimo/}).click();
  await page.locator('.reader-title').waitFor();
  await page.getByRole('button',{name:'Editar canción'}).click();
  await page.getByLabel('Título',{exact:true}).fill('Ánimo editado');
  await page.getByRole('button',{name:'Guardar canción',exact:true}).click();
  await page.getByRole('heading',{name:'Ánimo editado',exact:true}).waitFor();
  await page.getByRole('button',{name:'Eliminar canción',exact:true}).click();
  await page.locator('#modal').getByRole('button',{name:'Eliminar',exact:true}).click();
  await page.getByRole('heading',{name:'Tus canciones',exact:true}).waitFor();
  stored=await invoke('get_mobile_library');
  assert.equal(stored.songs.length,1);
  assert.equal(stored.setlists[0].entries.length,2);
  await page.getByRole('button',{name:'Conectar',exact:true}).click();
  await page.getByRole('heading',{name:'Cancionero compartido · Turso'}).waitFor();
  assert.equal(await page.locator('#cloud-url').inputValue(),'libsql://proyecta-dev-naravena.aws-eu-west-1.turso.io');
  assert.equal(await page.locator('#cloud-token').getAttribute('type'),'password');
  await page.locator('#cloud-url').fill('https://example.com');
  await page.locator('#cloud-form').evaluate(form=>form.noValidate=true);
  await page.getByRole('button',{name:'Guardar conexión y descargar'}).click();
  await page.locator('#form-error').filter({hasText:'turso.io'}).waitFor();
  assert.equal((await invoke('get_mobile_library')).songs.length,1);
  assert.equal((await invoke('get_cloud_status')).configured,false);
  // Imported legacy charts use // chord rows, unlike the ChordPro demo.
  const legacy=await readFile(resolve(repo,'tests/fixtures/songbook-comments.json'),'utf8');
  await invoke('import_mobile_songs',{filename:'comentarios.json',content:legacy});
  await page.reload();
  await page.getByRole('button',{name:/^AL MIRARTE A TÍ/}).click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='B');
  const originalChart=await page.locator('.song-content .chart').textContent();
  assert(await page.locator('.plain-line').evaluateAll(lines=>lines.every(line=>getComputedStyle(line).whiteSpace==='pre' && getComputedStyle(line).fontFamily.includes('monospace'))),'Legacy chord rows must preserve spaces in monospace');
  await page.getByRole('button',{name:'Subir un semitono'}).click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='C');
  const raisedChart=await page.locator('.song-content .chart').textContent();
  assert.notEqual(raisedChart,originalChart);
  assert.match(raisedChart,/F\s+Am\s+G/);
  assert.match(raisedChart,/Quiero verte, conocer Tu voluntad/);
  await page.getByRole('button',{name:'Bajar un semitono'}).click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='B');
  assert.equal(await page.locator('.song-content .chart').textContent(),originalChart);
  await page.getByRole('button',{name:'Bajar un semitono'}).click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='A#');
  assert.match(await page.locator('.song-content .chart').textContent(),/D#\s+Gm\s+F/);
  assert.equal((await invoke('get_mobile_library')).songs.find(song=>song.title==='AL MIRARTE A TÍ').key,'B');
  await page.getByRole('button',{name:'Volver',exact:true}).click();
  for(const viewport of [{width:360,height:740},{width:800,height:1000}]){
    await page.setViewportSize(viewport);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'Unexpected horizontal overflow');
  }
  await page.setViewportSize({width:390,height:844});
  if(process.env.SCREENSHOT_PATH) await page.screenshot({path:process.env.SCREENSHOT_PATH,fullPage:true});

  // Shared chrome: both themes, tablet/phone, horizontal and large system text.
  for (const viewport of [{width:360,height:740},{width:740,height:360},{width:1200,height:917}]) {
    await page.setViewportSize(viewport);
    for (const dark of [false, true]) {
      if ((await page.locator('html').getAttribute('data-theme') === 'dark') !== dark) {
        await page.getByRole('button',{name:dark?'Activar tema oscuro':'Activar tema claro'}).click();
      }
      await page.evaluate(()=>document.documentElement.style.fontSize='200%');
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Shared layout overflow with large text');
      assert(await page.locator('nav[aria-label="Principal"] button').evaluateAll(buttons=>buttons.every(button=>{
        const box=button.getBoundingClientRect();return box.width>=48 && box.height>=48;
      })), 'Navigation touch targets smaller than 48px');
      await page.evaluate(()=>document.documentElement.style.fontSize='');
    }
  }
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Activar tema claro'}).click();
  if (process.env.REVIEW_SCREENSHOTS) await page.screenshot({path:resolve(process.env.REVIEW_SCREENSHOTS,'phone-light.png'),fullPage:true});
  await page.getByRole('button',{name:/^AL MIRARTE A TÍ/}).click();
  await page.locator('.transpose strong').waitFor();
  await page.setViewportSize({width:1200,height:917});
  await page.getByRole('button',{name:'Activar tema oscuro'}).click();
  await page.locator('.transpose strong').waitFor();
  if (process.env.REVIEW_SCREENSHOTS) await page.screenshot({path:resolve(process.env.REVIEW_SCREENSHOTS,'tablet-dark-reader.png'),fullPage:true});
  await page.getByRole('button',{name:'Editar canción'}).click();
  assert.equal(await page.locator('dialog').getAttribute('aria-labelledby'),'dialog-title');
  await page.setViewportSize({width:390,height:400}); // Reduced visual viewport, not a real Android keyboard.
  assert(await page.locator('dialog').evaluate(dialog=>{
    const box=dialog.getBoundingClientRect();return box.top>=0 && box.bottom<=innerHeight;
  }), 'Dialog does not fit reduced viewport');
  await page.getByLabel('Notas para ensayar').fill('Borrador no guardado');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('dialog[open]').count(),0);
  assert.notEqual((await invoke('get_mobile_library')).songs.find(song=>song.title==='AL MIRARTE A TÍ').notes,'Borrador no guardado');

  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Volver',exact:true}).click();
  const beforePhase2 = await invoke('get_mobile_library');
  await page.getByRole('button',{name:'En repertorios',exact:true}).click();
  assert.equal(await page.locator('.song-card').count(),1);
  await page.getByRole('button',{name:'Todas',exact:true}).click();
  for (const search of ['majo solis', 'quiero verte', 'AL MIRARTE A TI']) {
    await page.getByRole('searchbox').fill(search);
    assert.equal(await page.locator('.song-card').count(),1);
  }
  await page.getByRole('searchbox').fill('sin resultado improbable');
  await page.getByRole('heading',{name:'Sin coincidencias'}).waitFor();
  await page.getByRole('searchbox').fill('');

  await page.getByRole('button',{name:'Nueva canción',exact:true}).click();
  await page.getByRole('button',{name:'Guardar canción',exact:true}).click();
  assert.equal(await page.getByLabel('Título',{exact:true}).getAttribute('aria-invalid'),'true');
  await page.getByLabel('Título',{exact:true}).fill('Prueba fase dos');
  await page.getByLabel('Letra con acordes',{exact:true}).fill('{title: Sin letra}');
  await page.getByRole('button',{name:'Guardar canción',exact:true}).click();
  await page.locator('#song-form #form-error').filter({hasText:/letra|vacía|contenido/i}).waitFor();
  assert.equal(await page.getByLabel('Título',{exact:true}).inputValue(),'Prueba fase dos');
  assert.deepEqual(await invoke('get_mobile_library'),beforePhase2);
  await page.getByLabel('Artista',{exact:true}).fill('Artista ágil');
  await page.getByLabel('Autor',{exact:true}).fill('Autor propio');
  await page.getByLabel('Tono',{exact:true}).fill('F');
  await page.getByLabel('BPM',{exact:true}).fill('95');
  await page.getByLabel('Compás',{exact:true}).fill('6/8');
  await page.getByLabel('Letra con acordes',{exact:true}).fill('[F]Canción para probar');
  await page.getByLabel('Acordes generales (opcional)',{exact:true}).fill('F C Dm');
  await page.getByLabel('Notas para ensayar',{exact:true}).fill('Conservar estas notas');
  await page.evaluate(()=>{window.failStatusAfterSave=true;});
  await page.getByRole('button',{name:'Guardar canción',exact:true}).click();
  await page.locator('#toast').filter({hasText:/guardado local está confirmado/}).waitFor();
  const created = (await invoke('get_mobile_library')).songs.find(song=>song.title==='Prueba fase dos');
  assert.equal(created.artist,'Artista ágil'); assert.equal(created.author,'Autor propio');
  assert.equal(created.chords,'F C Dm'); assert.equal(created.bpm,95); assert.equal(created.timeSignature,'6/8');
  assert.deepEqual((await invoke('get_mobile_library')).setlists,beforePhase2.setlists);
  assert.deepEqual((await invoke('get_mobile_library')).songs.filter(song=>song.id!==created.id),beforePhase2.songs);
  await page.getByRole('button',{name:'Acciones de Prueba fase dos',exact:true}).click();
  await page.getByRole('button',{name:'Editar canción',exact:true}).click();
  await page.getByLabel('Notas para ensayar',{exact:true}).fill('Notas editadas');
  // Model a newer status arriving while the draft is open; submission must use its captured base.
  await page.evaluate(async()=>{ const {state}=await import('/state.js'); state.cloudStatus.versions[state.editingSongId]=99; });
  await page.getByRole('button',{name:'Guardar canción',exact:true}).click();
  await page.getByRole('button',{name:'Acciones de Prueba fase dos',exact:true}).waitFor();
  assert.equal((await invoke('get_mobile_library')).songs.find(song=>song.id===created.id).notes,'Notas editadas');
  assert.equal(await page.evaluate(()=>window.lastSongSave.draft.id),created.id);
  assert.equal(await page.evaluate(()=>window.lastSongSave.baseCloudVersion),0);

  // Native save dialog and write transport are simulated; exported data comes from Rust.
  const beforeExport = await invoke('get_mobile_library');
  await page.getByRole('button',{name:'Exportar canciones',exact:true}).click();
  await page.getByText('No incluye repertorios.',{exact:true}).waitFor();
  await page.evaluate(()=>{window.cancelExport=true;});
  await page.getByRole('button',{name:'Guardar JSON',exact:true}).click();
  await page.locator('#file-status').filter({hasText:'cancelada'}).waitFor();
  assert.equal(exportWrites,0);
  await page.evaluate(()=>{window.cancelExport=false;window.failWrite=true;});
  await page.getByRole('button',{name:'Guardar JSON',exact:true}).click();
  await page.locator('#modal #form-error').filter({hasText:'Fallo de escritura'}).waitFor();
  assert.equal(exportWrites,0);
  await page.getByRole('button',{name:'Guardar JSON',exact:true}).click();
  await page.locator('#file-status').filter({hasText:'exportadas'}).waitFor();
  const exported=JSON.parse(await readFile(exportPath,'utf8'));
  assert.deepEqual(exported.songs,beforeExport.songs); assert.equal(exported.setlists,undefined);
  assert.equal('token' in exported,false);
  assert.deepEqual(await invoke('get_mobile_library'),beforeExport);
  await page.getByRole('button',{name:'Cancelar',exact:true}).click();
  await page.getByRole('button',{name:'Acciones de Prueba fase dos',exact:true}).click();
  await page.getByRole('button',{name:'Exportar canción',exact:true}).click();
  await page.getByRole('button',{name:'Guardar JSON',exact:true}).click();
  await page.locator('#file-status').filter({hasText:'exportadas'}).waitFor();
  const individual=JSON.parse(await readFile(exportPath,'utf8'));
  assert.deepEqual(individual.songs,beforeExport.songs.filter(song=>song.id===created.id));
  await page.getByRole('button',{name:'Cancelar',exact:true}).click();

  const upload = async (name,content) => page.locator('#import-file').setInputFiles({name,mimeType:'application/json',buffer:Buffer.from(content)});
  await page.getByRole('button',{name:'Importar',exact:true}).click();
  await upload('duplicados.json',JSON.stringify(exported));
  await page.locator('#toast').filter({hasText:/0 canciones añadidas/}).waitFor();
  assert.deepEqual(await invoke('get_mobile_library'),beforeExport);
  await page.getByRole('button',{name:'Importar',exact:true}).click();
  await upload('roto.json','{ mal formado');
  await page.locator('#modal #form-error').filter({hasText:'JSON'}).waitFor();
  assert.deepEqual(await invoke('get_mobile_library'),beforeExport);
  const newSong={...created,id:'22222222-2222-4222-8222-222222222222',title:'Importada con metadatos',sourceId:'origen-prueba',sourceMetadata:{custom:'no perder'}};
  await upload('nueva.json',JSON.stringify({songs:[newSong]}));
  await page.locator('#toast').filter({hasText:/1 canciones añadidas/}).waitFor();
  assert.equal((await invoke('get_mobile_library')).songs.find(song=>song.id===newSong.id).sourceMetadata.custom,'no perder');
  await page.getByRole('button',{name:'Acciones de Importada con metadatos',exact:true}).click();
  await page.getByRole('button',{name:'Editar canción',exact:true}).click();
  await page.getByLabel('Notas para ensayar',{exact:true}).fill('Cambio limitado');
  await page.getByRole('button',{name:'Guardar canción',exact:true}).click();
  await page.getByRole('button',{name:'Acciones de Importada con metadatos',exact:true}).waitFor();
  const editedImport=(await invoke('get_mobile_library')).songs.find(song=>song.id===newSong.id);
  assert.equal(editedImport.sourceMetadata.custom,'no perder'); assert.equal(editedImport.sourceId,'origen-prueba');
  await page.getByRole('button',{name:'Acciones de Importada con metadatos',exact:true}).click();
  await page.getByRole('button',{name:'Eliminar canción',exact:true}).click();
  await page.getByRole('button',{name:'Cancelar',exact:true}).click();
  assert.equal((await invoke('get_mobile_library')).songs.length,beforeExport.songs.length+1);
  await page.getByRole('button',{name:'Acciones de Importada con metadatos',exact:true}).click();
  await page.getByRole('button',{name:'Eliminar canción',exact:true}).click();
  await page.locator('#modal').getByRole('button',{name:'Eliminar',exact:true}).click();
  await page.getByRole('button',{name:'Acciones de Prueba fase dos',exact:true}).waitFor();
  assert.deepEqual(await invoke('get_mobile_library'),beforeExport);

  await page.getByRole('button',{name:'Importar',exact:true}).click();
  await upload('nueva.cho','{title: ChordPro importada}\n{key: G}\n[G]Letra de prueba');
  await page.locator('#toast').filter({hasText:/1 canciones añadidas/}).waitFor();
  assert.equal((await invoke('get_mobile_library')).songs.find(song=>song.title==='ChordPro importada').key,'G');
  await page.getByRole('button',{name:'Acciones de ChordPro importada',exact:true}).click();
  await page.getByRole('button',{name:'Eliminar canción',exact:true}).click();
  await page.locator('#modal').getByRole('button',{name:'Eliminar',exact:true}).click();
  await page.getByRole('button',{name:'Acciones de Prueba fase dos',exact:true}).waitFor();
  assert.deepEqual(await invoke('get_mobile_library'),beforeExport);

  for (const viewport of [{width:390,height:844},{width:1200,height:917},{width:740,height:360}]) {
    await page.setViewportSize(viewport);
    for (const dark of [false,true]) {
      if ((await page.locator('html').getAttribute('data-theme')==='dark')!==dark) {
        await page.getByRole('button',{name:dark?'Activar tema oscuro':'Activar tema claro'}).click();
      }
      if (process.env.REVIEW_SCREENSHOTS && viewport.width!==740) {
        await page.screenshot({path:resolve(process.env.REVIEW_SCREENSHOTS,`catalog-${viewport.width}-${dark?'dark':'light'}.png`),fullPage:true});
      }
      await page.getByRole('button',{name:'Acciones de Prueba fase dos',exact:true}).click();
      if (process.env.REVIEW_SCREENSHOTS && viewport.width===390 && !dark) await page.screenshot({path:resolve(process.env.REVIEW_SCREENSHOTS,'song-actions.png')});
      await page.getByRole('button',{name:'Editar canción',exact:true}).click();
      await page.evaluate(()=>document.documentElement.style.fontSize='200%');
      assert(await page.locator('#song-form').evaluate(form=>form.scrollWidth<=form.clientWidth), JSON.stringify(await page.locator('#song-form').evaluate(form=>({width:form.clientWidth,scroll:form.scrollWidth,items:[...form.querySelectorAll('*')].filter(el=>el.getBoundingClientRect().right>form.getBoundingClientRect().right).map(el=>[el.tagName,el.className,el.getBoundingClientRect().width])}))));
      await page.getByRole('button',{name:'Guardar canción',exact:true}).scrollIntoViewIfNeeded();
      await page.getByLabel('Notas para ensayar',{exact:true}).fill('Cambio que no se guardará');
      await page.evaluate(()=>document.documentElement.style.fontSize='');
      await page.locator('#modal').evaluate(dialog=>dialog.scrollTop=0);
      if (process.env.REVIEW_SCREENSHOTS && viewport.width!==740) {
        await page.screenshot({path:resolve(process.env.REVIEW_SCREENSHOTS,`editor-${viewport.width}-${dark?'dark':'light'}.png`)});
      }
      await page.keyboard.press('Escape');
      assert.deepEqual(await invoke('get_mobile_library'),beforeExport);
    }
  }
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Activar tema claro'}).click();
  await page.getByRole('button',{name:'Importar',exact:true}).click();
  if (process.env.REVIEW_SCREENSHOTS) await page.screenshot({path:resolve(process.env.REVIEW_SCREENSHOTS,'import-panel.png')});
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Exportar canciones',exact:true}).click();
  if (process.env.REVIEW_SCREENSHOTS) await page.screenshot({path:resolve(process.env.REVIEW_SCREENSHOTS,'export-panel.png')});
  await page.keyboard.press('Escape');

  // Phase 3: real core transposition; only response timing is simulated.
  await page.getByRole('button',{name:/^Una luz en el camino/}).click();
  await page.locator('.transpose strong').waitFor();
  const beforeSize=await page.locator('.song-content .chart').first().evaluate(chart=>parseFloat(getComputedStyle(chart).fontSize));
  await page.getByRole('button',{name:'Ampliar letra'}).click();
  await page.waitForFunction(size=>parseFloat(getComputedStyle(document.querySelector('.song-content .chart')).fontSize)>size,beforeSize);
  await page.getByRole('button',{name:'Reducir letra'}).click();
  await page.waitForFunction(size=>parseFloat(getComputedStyle(document.querySelector('.song-content .chart')).fontSize)===size,beforeSize);
  const readerOriginal=await invoke('get_mobile_library');
  const originalLyrics=readerOriginal.songs.find(song=>song.title==='Una luz en el camino').slides.map(slide=>slide.body);
  await page.evaluate(()=>{window.readerDelays={1:300,2:20};});
  await page.getByRole('button',{name:'Subir un semitono'}).click();
  await page.getByRole('button',{name:'Subir un semitono'}).click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='D');
  await page.waitForTimeout(350);
  assert.equal(await page.locator('.transpose strong').textContent(),'D');
  assert.match(await page.locator('.reader-original').textContent(),/Original: C/);
  assert.equal(await page.locator('.transpose small').last().textContent(),'+2 st');
  await page.evaluate(()=>{window.readerDelays={};});
  await page.getByRole('button',{name:'Tono original',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='C');
  await page.getByRole('button',{name:'Bajar un semitono'}).click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='B');
  await page.getByRole('switch',{name:/Mostrar acordes/}).click();
  await page.waitForFunction(()=>document.querySelector('[role="switch"]').getAttribute('aria-checked')==='false');
  assert.equal(await page.locator('.song-content .chart').count(),0);
  assert.deepEqual(await page.locator('.song-content .lyrics').allTextContents(),originalLyrics);
  await page.getByRole('switch',{name:/Mostrar acordes/}).click();
  await page.waitForFunction(()=>document.querySelector('[role="switch"]').getAttribute('aria-checked')==='true');
  await page.getByRole('button',{name:'Editar canción',exact:true}).click();
  await page.getByLabel('Notas para ensayar',{exact:true}).fill('No guardar');
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='B');
  assert.deepEqual(await invoke('get_mobile_library'),readerOriginal);
  await page.getByRole('button',{name:'Editar canción',exact:true}).click();
  await page.getByLabel('Notas para ensayar',{exact:true}).fill('Nota de ensayo conservada');
  await page.getByRole('button',{name:'Guardar canción',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='B');
  await page.locator('.song-notes').filter({hasText:'Nota de ensayo conservada'}).waitFor();
  const afterNotes=await invoke('get_mobile_library');
  assert.equal(afterNotes.songs.find(song=>song.title==='Una luz en el camino').key,'C');
  assert.deepEqual(afterNotes.songs.find(song=>song.title==='Una luz en el camino').slides.map(slide=>slide.body),originalLyrics);

  // No key inference, plus extended/slash/solfege chords and untrusted text.
  await invoke('import_mobile_songs',{filename:'sin-tono.cho',content:'{title: Sin tonalidad de prueba}\n{comment: Estrofa}\n[Cmaj7]Una [D/F#]voz [Solm7/Si]para cantar\n<img src=x onerror=alert(1)>'});
  await page.reload();
  await page.getByRole('button',{name:/^Sin tonalidad de prueba/}).click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='Sin tonalidad');
  await page.getByRole('button',{name:'Subir un semitono'}).click();
  await page.waitForFunction(()=>document.querySelector('.transpose small:last-child')?.textContent==='+1 st');
  assert.equal(await page.locator('.transpose strong').textContent(),'Sin tonalidad');
  assert.match(await page.locator('.reader-original').textContent(),/No se deduce/);
  assert.equal(await page.locator('.song-content img').count(),0);
  const unknownOriginal=(await invoke('get_mobile_library')).songs.find(song=>song.title==='Sin tonalidad de prueba');
  const expectedUnknown=await invoke('mobile_rehearsal_view',{id:unknownOriginal.id,semitones:1});
  for (const chord of ['C#maj7','D#/G','Sol#m7/Do']) {
    assert(expectedUnknown.slides[0].chordsBody.includes(chord));
    assert((await page.locator('.song-content .chart').textContent()).includes(chord));
  }
  assert.equal((await invoke('get_mobile_library')).songs.find(song=>song.id===unknownOriginal.id).key,'');
  await page.getByRole('button',{name:'Volver',exact:true}).click();
  await page.getByRole('button',{name:'Repertorios',exact:true}).click();
  await page.getByRole('button',{name:/Viernes/}).click();
  await page.locator('[data-read-entry]').first().click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='C#');
  await page.setViewportSize({width:1200,height:917});
  await page.locator('.reader-setlist').waitFor({state:'visible'});
  assert.match(await page.locator('.reader-saved').textContent(),/\+1 st/);
  const setBefore=await invoke('get_mobile_library');
  await page.getByRole('button',{name:'Subir un semitono'}).click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='D');
  assert.match(await page.locator('.reader-saved').textContent(),/lectura actual no está guardada/);
  assert.deepEqual(await invoke('get_mobile_library'),setBefore);
  await page.locator('[data-reader-entry]').nth(1).click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='C');
  await page.locator('[data-reader-entry]').first().click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='C#');
  for (const viewport of [{width:360,height:740},{width:740,height:360},{width:1200,height:917}]) {
    await page.setViewportSize(viewport);
    for (const dark of [false,true]) {
      if ((await page.locator('html').getAttribute('data-theme')==='dark')!==dark) await page.getByRole('button',{name:dark?'Activar tema oscuro':'Activar tema claro'}).click();
      await page.locator('.transpose strong').waitFor();
      await page.evaluate(()=>document.documentElement.style.fontSize='200%');
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Reader page overflow');
      await page.getByRole('button',{name:'Tono original',exact:true}).scrollIntoViewIfNeeded();
      assert(await page.getByRole('button',{name:'Tono original',exact:true}).isVisible());
      await page.evaluate(()=>document.documentElement.style.fontSize='');
      if (process.env.REVIEW_SCREENSHOTS) await page.screenshot({path:resolve(process.env.REVIEW_SCREENSHOTS,`reader-${viewport.width}-${dark?'dark':'light'}.png`),fullPage:true});
    }
  }
  assert.deepEqual(await invoke('get_mobile_library'),setBefore);

  // Phase 4: a draft is isolated, every occurrence is addressed by UUID.
  const phase4Start=await invoke('get_mobile_library');
  const rehearsalSong=phase4Start.songs.find(song=>song.title==='Una luz en el camino');
  await page.getByRole('button',{name:'Repertorios',exact:true}).click();
  await page.getByRole('button',{name:'Nuevo repertorio',exact:true}).click();
  await page.getByLabel('Nombre',{exact:true}).fill('Borrador descartado');
  await page.getByLabel('Añadir canción',{exact:true}).selectOption(rehearsalSong.id);
  await page.getByRole('button',{name:'Cancelar',exact:true}).click();
  assert.deepEqual(await invoke('get_mobile_library'),phase4Start);
  await page.getByRole('button',{name:'Nuevo repertorio',exact:true}).click();
  await page.getByLabel('Nombre',{exact:true}).fill('Fase cuatro');
  await page.getByLabel('Fecha',{exact:true}).fill('2026-12-20');
  await page.getByLabel('Añadir canción',{exact:true}).selectOption(rehearsalSong.id);
  await page.getByLabel('Añadir canción',{exact:true}).selectOption(rehearsalSong.id);
  await page.getByRole('button',{name:'Guardar repertorio',exact:true}).click();
  await page.getByRole('button',{name:/^Fase cuatro/}).click();
  await page.locator('[data-read-entry]').first().click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='C');
  await page.getByRole('button',{name:'Subir un semitono'}).click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='C#');
  await page.getByRole('button',{name:'Guardar tono en este repertorio'}).click();
  await page.getByRole('button',{name:'Subir un semitono'}).click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='D');
  const beforeAdding=await invoke('get_mobile_library');
  let phaseSet=beforeAdding.setlists.find(item=>item.name==='Fase cuatro');
  assert.deepEqual(phaseSet.entries.map(item=>item.semitones),[1,0]);
  await page.getByRole('button',{name:'Añadir a repertorio',exact:true}).click();
  assert.equal(await page.getByLabel('Repertorio de destino',{exact:true}).inputValue(),phaseSet.id);
  await page.getByLabel(/Guardar el transporte actual/).uncheck();
  await page.locator('#add-to-setlist-form').evaluate(form=>{form.requestSubmit();form.requestSubmit();});
  await page.locator('#toast').filter({hasText:'Nueva aparición añadida'}).waitFor();
  phaseSet=(await invoke('get_mobile_library')).setlists.find(item=>item.id===phaseSet.id);
  assert.deepEqual(phaseSet.entries.map(item=>item.semitones),[1,0,0]);
  await page.getByRole('button',{name:'Añadir a repertorio',exact:true}).click();
  if (process.env.REVIEW_SCREENSHOTS) await page.screenshot({path:resolve(process.env.REVIEW_SCREENSHOTS,'add-to-setlist.png')});
  await page.evaluate(()=>{window.failSetlistSave=true;});
  await page.getByRole('button',{name:'Añadir canción al repertorio',exact:true}).click();
  await page.locator('#modal #form-error').filter({hasText:'No se pudo guardar'}).waitFor();
  assert.equal(await page.getByLabel('Repertorio de destino',{exact:true}).inputValue(),phaseSet.id);
  assert.equal((await invoke('get_mobile_library')).setlists.find(item=>item.id===phaseSet.id).entries.length,3);
  await page.getByRole('button',{name:'Añadir canción al repertorio',exact:true}).click();
  await page.locator('#toast').filter({hasText:'Nueva aparición añadida'}).waitFor();
  phaseSet=(await invoke('get_mobile_library')).setlists.find(item=>item.id===phaseSet.id);
  assert.deepEqual(phaseSet.entries.map(item=>item.semitones),[1,0,0,2]);
  assert.equal(new Set(phaseSet.entries.map(item=>item.id)).size,4);
  assert.deepEqual((await invoke('get_mobile_library')).songs,phase4Start.songs);
  await page.setViewportSize({width:1200,height:917});
  await page.locator(`[data-reader-entry="${phaseSet.entries[3].id}"]`).click();
  await page.waitForFunction(()=>document.querySelector('.set-navigation span')?.textContent==='4 / 4');
  assert(await page.getByRole('button',{name:'Siguiente ›',exact:true}).isDisabled());
  await page.locator(`[data-reader-entry="${phaseSet.entries[0].id}"]`).click();
  await page.waitForFunction(()=>document.querySelector('.set-navigation span')?.textContent==='1 / 4');
  assert(await page.getByRole('button',{name:'‹ Anterior',exact:true}).isDisabled());
  await page.getByRole('button',{name:'Siguiente ›',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.set-navigation span')?.textContent==='2 / 4');
  await page.getByRole('button',{name:'Repertorios',exact:true}).click();
  await page.getByRole('button',{name:/^Fase cuatro/}).click();
  const fourthId=phaseSet.entries[3].id, removedId=phaseSet.entries[1].id;
  await page.locator(`[data-move="${fourthId}"][data-delta="-1"]`).click();
  await page.locator(`[data-move="${fourthId}"][data-delta="-1"]`).click();
  await page.locator(`[data-remove="${removedId}"]`).click();
  assert.equal((await invoke('get_mobile_library')).setlists.find(item=>item.id===phaseSet.id).entries.length,4,'Draft changed storage before Save');
  await page.getByRole('button',{name:'Guardar repertorio',exact:true}).click();
  await page.getByRole('button',{name:/^Fase cuatro/}).waitFor();
  let afterOrdering=await invoke('get_mobile_library');
  let ordered=afterOrdering.setlists.find(item=>item.id===phaseSet.id);
  assert.deepEqual(ordered.entries,[phaseSet.entries[0],phaseSet.entries[3],phaseSet.entries[2]]);
  assert.deepEqual(afterOrdering.songs,phase4Start.songs);
  // A real process restart releases and reopens the same SQLite file.
  await page.goto('about:blank'); // Stop app timers/IPC before shutting down its Rust process.
  await invoke('get_mobile_library'); // Drain requests already delivered before navigation.
  assert.equal(pending.length,0);
  const closedForRestart=once(bridge,'close');bridge.stdin.end();await closedForRestart;
  bridge=startBridge();
  assert.deepEqual(await invoke('get_mobile_library'),afterOrdering);
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.getByRole('button',{name:'Repertorios',exact:true}).click();
  await page.getByRole('button',{name:/^Fase cuatro/}).click();
  assert.equal(await page.getByLabel('Fecha',{exact:true}).inputValue(),'2026-12-20');
  assert.deepEqual(await page.locator('[data-entry-id]').evaluateAll(rows=>rows.map(row=>row.dataset.entryId)),ordered.entries.map(entry=>entry.id));
  const retainedSong=afterOrdering.songs.find(song=>song.id!==rehearsalSong.id);
  await page.getByLabel('Añadir canción',{exact:true}).selectOption(retainedSong.id);
  await page.getByRole('button',{name:'Guardar repertorio',exact:true}).click();
  await page.getByRole('button',{name:/^Fase cuatro/}).waitFor();
  await page.getByRole('button',{name:'Canciones',exact:true}).click();
  const beforeCatalogAdd=await invoke('get_mobile_library');
  await page.getByRole('button',{name:`Acciones de ${retainedSong.title}`,exact:true}).click();
  await page.getByRole('button',{name:'Añadir a repertorio',exact:true}).click();
  await page.getByLabel('Repertorio de destino',{exact:true}).selectOption(phaseSet.id);
  await page.getByRole('button',{name:'Añadir canción al repertorio',exact:true}).click();
  await page.locator('#toast').filter({hasText:'Nueva aparición añadida'}).waitFor();
  const afterCatalogAdd=await invoke('get_mobile_library');
  assert.deepEqual(afterCatalogAdd.songs,beforeCatalogAdd.songs);
  assert.deepEqual(afterCatalogAdd.setlists.filter(item=>item.id!==phaseSet.id),beforeCatalogAdd.setlists.filter(item=>item.id!==phaseSet.id));
  assert.equal(afterCatalogAdd.setlists.find(item=>item.id===phaseSet.id).entries.at(-1).semitones,0);
  await page.getByRole('button',{name:'Repertorios',exact:true}).click();
  const beforeSongDeletion=await invoke('get_mobile_library');
  for (const viewport of [{width:360,height:740},{width:740,height:360},{width:1200,height:917}]) {
    await page.setViewportSize(viewport);
    for (const dark of [false,true]) {
      if ((await page.locator('html').getAttribute('data-theme')==='dark')!==dark) await page.getByRole('button',{name:dark?'Activar tema oscuro':'Activar tema claro'}).click();
      if (process.env.REVIEW_SCREENSHOTS) await page.screenshot({path:resolve(process.env.REVIEW_SCREENSHOTS,`setlists-${viewport.width}-${dark?'dark':'light'}.png`),fullPage:true});
      await page.getByRole('button',{name:/^Fase cuatro/}).click();
      await page.evaluate(()=>document.documentElement.style.fontSize='200%');
      assert(await page.locator('#setlist-form').evaluate(form=>form.scrollWidth<=form.clientWidth),'Setlist form overflow');
      await page.getByRole('button',{name:'Guardar repertorio',exact:true}).scrollIntoViewIfNeeded();
      await page.evaluate(()=>document.documentElement.style.fontSize='');
      await page.locator('#modal').evaluate(dialog=>dialog.scrollTop=0);
      if (process.env.REVIEW_SCREENSHOTS) await page.screenshot({path:resolve(process.env.REVIEW_SCREENSHOTS,`setlist-editor-${viewport.width}-${dark?'dark':'light'}.png`)});
      await page.keyboard.press('Escape');
      assert.deepEqual(await invoke('get_mobile_library'),beforeSongDeletion);
    }
  }
  await page.setViewportSize({width:390,height:844});

  await page.getByRole('button',{name:'Canciones',exact:true}).click();
  await page.getByRole('button',{name:'Acciones de Una luz en el camino',exact:true}).click();
  await page.getByRole('button',{name:'Eliminar canción',exact:true}).click();
  await page.locator('#modal').getByRole('button',{name:'Eliminar',exact:true}).click();
  await page.getByRole('button',{name:'Repertorios',exact:true}).click();
  const afterSongDeletion=await invoke('get_mobile_library');
  assert.deepEqual(afterSongDeletion.songs,beforeSongDeletion.songs.filter(song=>song.id!==rehearsalSong.id));
  assert.deepEqual(afterSongDeletion.setlists,beforeSongDeletion.setlists.map(setlist=>({...setlist,entries:setlist.entries.filter(entry=>entry.songId!==rehearsalSong.id)})));
  await page.getByRole('button',{name:/^Fase cuatro/}).click();
  await page.getByLabel('Nombre',{exact:true}).fill('Borrador antes de eliminar');
  await page.getByRole('button',{name:'Eliminar repertorio',exact:true}).click();
  await page.getByRole('button',{name:'Cancelar',exact:true}).click();
  assert.equal(await page.getByLabel('Nombre',{exact:true}).inputValue(),'Borrador antes de eliminar');
  assert.deepEqual(await invoke('get_mobile_library'),afterSongDeletion);
  await page.getByRole('button',{name:'Eliminar repertorio',exact:true}).click();
  await page.locator('#modal').getByRole('button',{name:'Eliminar',exact:true}).click();
  const afterSetlistDeletion=await invoke('get_mobile_library');
  assert.deepEqual(afterSetlistDeletion.songs,afterSongDeletion.songs);
  assert.deepEqual(afterSetlistDeletion.setlists,afterSongDeletion.setlists.filter(item=>item.id!==phaseSet.id));

  // Phase 5: real SQLite queue/conflicts; transport uses only local snapshots.
  const seeded=await invoke('test_seed_cloud_conflict',{});
  const conflictId=seeded.status.conflicts[0].id;
  const localConflict=seeded.library.songs.find(song=>song.id===conflictId);
  await page.reload();
  await page.getByRole('button',{name:'Conectar',exact:true}).click();
  await page.getByText('Configuración Turso guardada',{exact:true}).waitFor();
  assert.equal(await page.locator('#cloud-token').getAttribute('value'),null);
  assert.equal(await page.locator('#cloud-token').inputValue(),'');
  assert.match(await page.locator('#connection-state').textContent(),/no demuestra conectividad/);
  await page.getByRole('button',{name:'Revisar conflicto',exact:true}).click();
  if(process.env.REVIEW_SCREENSHOTS) await page.screenshot({path:resolve(process.env.REVIEW_SCREENSHOTS,'conflict.png')});
  await page.getByRole('button',{name:'Decidir después',exact:true}).click();
  assert.deepEqual(await invoke('get_mobile_library'),seeded.library);
  await page.getByRole('button',{name:'Revisar conflicto',exact:true}).click();
  await page.getByRole('button',{name:'Usar versión del grupo',exact:true}).click();
  await page.getByText(/Descartarás tus cambios locales/).waitFor();
  await page.getByRole('button',{name:'Cancelar',exact:true}).click();
  assert.equal((await invoke('get_cloud_status')).conflicts.length,1);
  await page.getByRole('button',{name:'Revisar conflicto',exact:true}).click();
  await page.getByRole('button',{name:'Conservar este dispositivo',exact:true}).click();
  await page.getByRole('button',{name:'Conservar mis cambios',exact:true}).click();
  await page.locator('#connection-state').filter({hasText:'0 conflictos'}).waitFor();
  assert.equal((await invoke('get_mobile_library')).songs.find(song=>song.id===conflictId).notes,localConflict.notes);
  assert.equal((await invoke('get_cloud_status')).pending,1);
  const beforeCloudError=await invoke('get_mobile_library');
  await page.evaluate(()=>{window.failCloud=true;});
  await page.getByRole('button',{name:'Sincronizar cambios',exact:true}).click();
  await page.locator('.connection-error').filter({hasText:'Revisa la red'}).waitFor();
  assert.deepEqual(await invoke('get_mobile_library'),beforeCloudError);
  assert.equal((await invoke('get_cloud_status')).pending,1);
  await page.evaluate(()=>{window.failCloud=false;window.cloudDelay=200;});
  const syncCount=await page.evaluate(()=>window.commandCounts.sync_cloud);
  await page.locator('[data-action="cloud-sync"]').evaluate(button=>{button.click();button.click();});
  await page.waitForFunction(()=>document.querySelector('[data-action="cloud-sync"]')?.disabled===false);
  assert.equal(await page.evaluate(()=>window.commandCounts.sync_cloud),syncCount+1);
  assert.equal((await invoke('get_cloud_status')).pending,0);
  await page.evaluate(()=>{window.cloudDelay=0;});
  await page.locator('[name="writeEnabled"]').uncheck();
  await page.getByRole('button',{name:'Guardar conexión y descargar',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#connection-state')?.textContent.includes('Solo consulta'));
  assert.equal((await invoke('get_cloud_status')).writeEnabled,false);
  await page.getByRole('button',{name:'Actualizar desde Turso',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.lastSyncPush),false);
  await page.getByRole('button',{name:'Desconectar',exact:true}).click();
  await page.getByText('Turso sin configurar',{exact:true}).waitFor();
  assert.deepEqual(await invoke('get_mobile_library'),beforeCloudError);
  assert.equal((await invoke('get_cloud_status')).configured,false);

  const deletionSeed=await invoke('test_seed_cloud_conflict',{remoteDeleted:true});
  const deletedConflict=deletionSeed.status.conflicts[0].id;
  await page.reload();
  await page.getByRole('button',{name:'Conectar',exact:true}).click();
  await page.getByRole('button',{name:'Revisar conflicto',exact:true}).click();
  await page.getByRole('button',{name:'Usar versión del grupo',exact:true}).click();
  await page.getByText(/se eliminará esta canción local y sus apariciones/).waitFor();
  await page.getByRole('button',{name:'Descartar y usar versión del grupo',exact:true}).click();
  await page.locator('#connection-state').filter({hasText:'0 conflictos'}).waitFor();
  assert.deepEqual((await invoke('get_mobile_library')).songs,deletionSeed.library.songs.filter(song=>song.id!==deletedConflict));
  assert.deepEqual((await invoke('get_mobile_library')).setlists,deletionSeed.library.setlists.map(setlist=>({...setlist,entries:setlist.entries.filter(entry=>entry.songId!==deletedConflict)})));

  await page.locator('[name="writeEnabled"]').uncheck();
  await page.getByRole('button',{name:'Guardar conexión y descargar',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#connection-state')?.textContent.includes('Solo consulta'));
  const beforeWifi=await invoke('get_mobile_library');
  const lanLink=await page.evaluate(()=>`http://192.168.1.3:8080/?role=stage&key=${crypto.randomUUID().replaceAll('-','')}`);
  await page.locator('#lan-url').fill(lanLink);
  await page.evaluate(()=>{window.failLan=true;});
  await page.getByRole('button',{name:'Descargar canciones',exact:true}).click();
  await page.locator('#lan-state').filter({hasText:'caducado'}).waitFor();
  assert.deepEqual(await invoke('get_mobile_library'),beforeWifi);
  await page.evaluate(()=>{window.failLan=false;});
  await page.getByRole('button',{name:'Descargar canciones',exact:true}).click();
  await page.locator('#lan-state').filter({hasText:'1 canción añadida'}).waitFor();
  const afterWifi=await invoke('get_mobile_library');
  assert.deepEqual(afterWifi.songs.filter(song=>song.title!=='Descarga local de prueba'),beforeWifi.songs);
  assert.deepEqual(afterWifi.setlists,beforeWifi.setlists);
  assert.equal(await page.locator('#lan-url').inputValue(),'');
  assert.equal((await page.content()).includes(lanLink),false);

  // A delayed pull report must not overwrite an edit saved after that report.
  await page.evaluate(async()=>{window.cloudDelay=1000; const {syncCloud}=await import('/connections.js'); void syncCloud(false,true,()=>{});});
  await page.getByRole('button',{name:'Canciones',exact:true}).click();
  await page.getByRole('button',{name:'Acciones de Descarga local de prueba',exact:true}).click();
  await page.getByRole('button',{name:'Editar canción',exact:true}).click();
  await page.getByLabel('Notas para ensayar',{exact:true}).fill('Edición posterior al pull');
  await page.getByRole('button',{name:'Guardar canción',exact:true}).click();
  await page.getByRole('button',{name:'Acciones de Descarga local de prueba',exact:true}).waitFor();
  await page.waitForTimeout(1100);
  assert.equal(await page.evaluate(async()=>{const {state}=await import('/state.js'); return state.library.songs.find(song=>song.title==='Descarga local de prueba').notes;}),'Edición posterior al pull');
  await page.getByRole('button',{name:/^Descarga local de prueba/}).click();
  await page.locator('.song-notes').filter({hasText:'Edición posterior al pull'}).waitFor();
  assert.equal((await invoke('get_mobile_library')).songs.find(song=>song.title==='Descarga local de prueba').notes,'Edición posterior al pull');
  await page.evaluate(()=>{window.cloudDelay=0;});
  await page.getByRole('button',{name:'Conectar',exact:true}).click();
  for (const viewport of [{width:360,height:740},{width:740,height:360},{width:1200,height:917}]) {
    await page.setViewportSize(viewport);
    for (const dark of [false,true]) {
      if ((await page.locator('html').getAttribute('data-theme')==='dark')!==dark) await page.getByRole('button',{name:dark?'Activar tema oscuro':'Activar tema claro'}).click();
      await page.evaluate(()=>document.documentElement.style.fontSize='200%');
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Connection layout overflow');
      await page.evaluate(()=>document.documentElement.style.fontSize='');
      if(process.env.REVIEW_SCREENSHOTS) await page.screenshot({path:resolve(process.env.REVIEW_SCREENSHOTS,`connect-${viewport.width}-${dark?'dark':'light'}.png`),fullPage:true});
    }
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: UI + real Rust/SQLite: CRUD, XSS, accent search, transpose, repeated songs, independent setlist keys, reload, delete cleanup, phone/tablet widths, module allowlist, navigation/forward, theme persistence, stale reader response, catalog actions, editor errors/metadata, JSON/ChordPro imports, JSON export/cancel/error, responsive forms, reader keys/unknown key, out-of-order transpose, reader edit return and tablet navigation, setlist UUID reorder/remove, add original/transported, real SQLite restart, deletion references, cloud queue/conflicts/read-only/retry, LAN snapshots, stale pull protection.');
} finally {
  await browser.close();
  const bridgeClosed = once(bridge, 'close');
  bridge.stdin.end();
  await bridgeClosed; // Release SQLite handles before unlinking on Windows.
  await new Promise(resolve => server.close(resolve));
  await rm(temporary,{recursive:true,force:true});
}
