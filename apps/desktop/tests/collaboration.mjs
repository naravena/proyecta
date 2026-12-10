import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const server=createServer(async(req,res)=>{
  if(req.url==='/'){res.setHeader('content-type','text/html');res.end('<html lang="es"><body><script type="module">import {openCollaboration} from "/collaboration.js"; window.openShared=()=>openCollaboration(window.native,()=>{});</script></body></html>');return;}
  if(req.url!=='/collaboration.js'){res.writeHead(404).end();return;}
  res.setHeader('content-type','text/javascript');res.end(await readFile(new URL('../web/collaboration.js',import.meta.url)));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({headless:true});
try{
  const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.addInitScript(()=>{
    const id='10000000-0000-4000-8000-000000000001';
    const state={unlocked:false,profiles:[],active:null};window.requests=[];
    window.native=async(_,args)=>{
      const r=args.request;window.requests.push(r);
      if(r.action==='unlock'){state.unlocked=true;state.profiles=[{id,displayName:'Synthetic',workspaceId:'Church A',bands:[]}];}
      if(r.action==='activate')state.active={id,scope:'church-a:user-a:',bandId:null,pending:[],connection:'Offline; borradores conservados'};
      if(r.action==='documents'||r.action==='drafts')return [];
      if(r.action==='prepareSong')return {id,title:r.title,key:r.key,slides:[]};
      if(r.action==='lock'){state.unlocked=false;state.active=null;}
      return structuredClone(state);
    };
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.waitForFunction(()=>window.openShared);await page.evaluate(()=>window.openShared());
  await page.getByLabel('Clave local',{exact:true}).fill('synthetic local phrase');await page.getByRole('button',{name:'Desbloquear / crear almacén'}).click();
  await page.getByRole('button',{name:'Abrir perfil y banda'}).click();await page.getByRole('button',{name:'Nueva propuesta',exact:true}).click();
  await page.getByLabel('Título',{exact:true}).fill('<img src=x onerror=alert(1)>');await page.getByLabel('Letra y acordes ChordPro').fill('[C]Texto');
  await page.getByRole('button',{name:'Guardar borrador sin enviar'}).click();await page.getByRole('button',{name:'Enviar propuesta',exact:true}).click();
  await page.waitForFunction(()=>window.requests.some(r=>r.action==='queue'));
  const queued=await page.evaluate(()=>window.requests.find(r=>r.action==='queue'));
  assert.equal(queued.scope,'church-a:user-a:');assert.equal(queued.operation.action,'song.propose');assert.equal(queued.operation.document.song.title,'<img src=x onerror=alert(1)>');
  assert.equal(await page.locator('img').count(),0);assert.equal(await page.evaluate(()=>localStorage.length),0);assert.deepEqual(errors,[]);
  console.log('Desktop collaboration UI: unlock, scoped draft/proposal, safe DOM and no localStorage PASS');
}finally{await browser.close();await new Promise(r=>server.close(r));}
