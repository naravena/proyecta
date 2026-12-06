import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
const temporary=await mkdtemp(resolve(tmpdir(),'proyecta-smoke-'));
const bridge=spawn(resolve(repo,'target/debug/examples/browser_bridge'),[resolve(temporary,'library.sqlite3')],{stdio:['pipe','pipe','inherit']});
const pending=[];
createInterface({input:bridge.stdout}).on('line',line=>{
  const request=pending.shift();const result=JSON.parse(line);
  if(result.error) console.error(`Rust command ${request.command}: ${result.error}`);
  if(result.error) request.reject(result.error); else request.resolve(result.result);
});
bridge.on('exit',code=>{for(const request of pending.splice(0))request.reject(`Rust bridge exited: ${code}`);});
function invoke(command,args={}) {return new Promise((resolve,reject)=>{pending.push({resolve,reject,command});bridge.stdin.write(JSON.stringify({command,args})+'\n');});}
const server=createServer(async(request,response)=>{
  const name=request.url==='/'?'index.html':request.url.slice(1);
  if(!['index.html','app.js','styles.css'].includes(name)){response.writeHead(404).end();return;}
  response.setHeader('content-type',name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html');
  response.end(await readFile(resolve(repo,'apps/mobile/web',name)));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']});
try {
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1});
  const errors=[];page.on('pageerror',error=>errors.push(String(error)));
  await page.exposeFunction('rustInvoke',invoke);
  await page.addInitScript(()=>{window.__TAURI__={core:{invoke:(command,args)=>window.rustInvoke(command,args)}};});
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.getByRole('button',{name:'Probar con una canción de ejemplo'}).click();
  await page.getByRole('button',{name:/Una luz en el camino/}).click();
  await page.locator('.transpose strong').waitFor();
  assert.equal(await page.locator('.transpose strong').textContent(),'C');
  await page.getByRole('button',{name:'Subir un semitono'}).click();
  await page.waitForFunction(()=>document.querySelector('.transpose strong')?.textContent==='C#');
  assert.equal((await invoke('get_mobile_library')).songs[0].key,'C');
  await page.getByRole('button',{name:'Volver',exact:true}).click();
  await page.getByRole('button',{name:'Nueva canción',exact:true}).click();
  await page.getByLabel('Título',{exact:true}).fill('Ánimo <img src=x onerror=alert(1)>');
  await page.getByLabel('Tono',{exact:true}).fill('D');
  await page.getByLabel('Letra con acordes',{exact:true}).fill('[D]Palabras [G]para ensayar');
  await page.getByRole('button',{name:'Guardar canción',exact:true}).click();
  await page.getByRole('button',{name:/Ánimo/}).waitFor();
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
  await page.getByRole('button',{name:/Una luz en el camino/}).waitFor();
  await page.getByRole('button',{name:/Ánimo/}).click();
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
  for(const viewport of [{width:360,height:740},{width:800,height:1000}]){
    await page.setViewportSize(viewport);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'Unexpected horizontal overflow');
  }
  await page.setViewportSize({width:390,height:844});
  if(process.env.SCREENSHOT_PATH) await page.screenshot({path:process.env.SCREENSHOT_PATH,fullPage:true});
  assert.deepEqual(errors,[]);
  console.log('PASS: UI + real Rust/SQLite: CRUD, XSS, accent search, transpose, repeated songs, independent setlist keys, reload, delete cleanup, phone/tablet widths.');
} finally {
  await browser.close();bridge.stdin.end();server.close();await rm(temporary,{recursive:true,force:true});
}
