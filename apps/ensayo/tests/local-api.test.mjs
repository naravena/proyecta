import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,relative} from 'node:path';
import {randomBytes} from 'node:crypto';
import {chromium} from 'playwright';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {gateway} from '../../api/tests/hrana.mjs';
import {readMigrations,applyMigrations} from '../../../tools/turso/migrations.mjs';
import {startPwaServer} from './support/server.mjs';

const secret=()=>randomBytes(32).toString('hex');
test('PWA y API local: miembro edita offline y sincroniza una canción real aislada por iglesia',async()=>{
 const scratch=await mkdtemp(join(tmpdir(),'proyecta-pwa-api-'));
 let mf,g,server,browser;
 try {
  const build=await Bun.build({entrypoints:[resolve('apps/api/tests/entry.ts')],outdir:scratch,target:'node'});
  assert(build.success,JSON.stringify(build.logs));
  g=gateway('file::memory:');await g.db.execute('PRAGMA foreign_keys=ON');await applyMigrations(g.db,await readMigrations());
  const bootstrap=secret();
  mf=new Miniflare(convertV4MiniflareOptions({modules:true,routes:['api.synthetic.test/*'],script:await readFile(join(scratch,'entry.js'),'utf8'),compatibilityDate:'2026-12-09',compatibilityFlags:['nodejs_compat'],bindings:{TURSO_DATABASE_URL:'https://synthetic.turso.io',TURSO_AUTH_TOKEN:secret(),BOOTSTRAP_TOKEN:bootstrap,RATE_LIMIT_KEY:secret(),ALLOWED_ORIGIN:'https://proyecta.test',RP_ID:'proyecta.test'},outboundService:req=>g.fetch(req)}));
  const worker=await mf.getWorker();let nextIp=1;
  async function api(path,method='GET',token,body){
   const response=await worker.fetch('https://api.synthetic.test/v1'+path,{method,headers:{'CF-Connecting-IP':`192.0.2.${nextIp++}`,...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),...(path==='/members' && method==='POST'?{'Idempotency-Key':crypto.randomUUID()}:{})},body:body?JSON.stringify(body):undefined});
   return {status:response.status,body:await response.json()};
  }
  const password='contraseña sintética administrativa';
  const boot=await api('/bootstrap','POST',bootstrap,{displayName:'Administración sintética',workspaceName:'Iglesia sintética',password});assert.equal(boot.status,200);
  const owner=boot.body;assert.equal((await api('/admin/reinforce','POST',owner.session,{password})).status,200);
  const member=await api('/members','POST',owner.session,{displayName:'Miembro sintético'});assert.equal(member.status,200);
  const invitation=await api('/invitations','POST',owner.session,{});assert.equal(invitation.status,200);
  server=await startPwaServer(resolve('apps/ensayo/web'),()=>0);
  browser=await chromium.launch();const context=await browser.newContext({serviceWorkers:'block'});let offline=false;
  await context.route('https://api.synthetic.test/v1/**',async route=>{
   if(offline)return route.abort('internetdisconnected');
   const req=route.request(),headers=new Headers(req.headers());headers.delete('origin');headers.set('X-Proyecta-Test-Origin','https://proyecta.test');headers.set('CF-Connecting-IP',`198.51.100.${nextIp++}`);
   const response=await worker.fetch(req.url(),{method:req.method(),headers,body:req.postData() || undefined});
   const forwarded=new Headers(response.headers);forwarded.set('Access-Control-Allow-Origin',server.origin);forwarded.set('Access-Control-Allow-Headers','authorization,content-type,idempotency-key');forwarded.set('Access-Control-Allow-Methods','GET,POST,PUT,OPTIONS');
   await route.fulfill({status:response.status,headers:Object.fromEntries(forwarded),body:await response.text()});
  });
  const page=await context.newPage();await page.goto(server.baseUrl);
  const linkedId=await page.evaluate(async ({token,userId})=>{
   const {dispatch}=await import('/adapters/collaboration.js');
   await dispatch({action:'openLocal'});
   const available=await dispatch({action:'invitationProfiles',base:'https://api.synthetic.test/v1',token});
   if (!available.profiles.some(p=>p.userId===userId)) throw new Error('Perfil precreado no disponible');
   const linked=await dispatch({action:'link',base:'https://api.synthetic.test/v1',token,name:'Miembro sintético',label:'Navegador',profileId:userId});
   await dispatch({action:'activate',id:linked.profiles[0].id,band:null});await dispatch({action:'reconnect'});
   const wasm=await import('/wasm/proyecta_ensayo_web.js');await wasm.default();
   return linked.profiles[0].userId;
  },{token:invitation.body.token,userId:member.body.userId});
  assert.equal(linkedId,member.body.userId);
  offline=true;await context.setOffline(true);
  const local=await page.evaluate(async ()=>{
   const {dispatch}=await import('/adapters/collaboration.js');const {invoke}=await import('/adapters/web.js');
   await invoke('save_mobile_song',{draft:{id:null,title:'Canción local',artist:'',author:'Sintético',key:'C',bpm:null,timeSignature:'',chart:'[C]Letra inicial',chords:'',notes:''}});
   const song=(await invoke('get_mobile_library')).songs.find(s=>s.title==='Canción local');
   const result=await dispatch({action:'syncLocalSongbook'});return {id:song.id,result};
  });
  assert.equal(local.result.queued,1);
  const before=await api('/sync/snapshot','GET',owner.session);assert.equal(before.body.documents.some(d=>d.entityType==='song' && d.document.id===local.id),false);
  offline=false;await context.setOffline(false);
  await page.evaluate(async ()=>(await import('/adapters/collaboration.js')).dispatch({action:'reconnect'}));
  let snapshot=await api('/sync/snapshot','GET',owner.session);assert.equal(snapshot.status,200);
  let row=snapshot.body.documents.find(d=>d.entityType==='song' && d.document.id===local.id);assert(row);assert.equal(row.document.song.title,'Canción local');
  await page.evaluate(async id=>{
   const {invoke}=await import('/adapters/web.js');const {dispatch}=await import('/adapters/collaboration.js');
   const original=(await invoke('get_mobile_library')).songs.find(s=>s.id===id);
   await invoke('save_mobile_song',{original,draft:{id,title:'Canción editada',artist:'',author:'Sintético',key:'G',bpm:null,timeSignature:'',chart:'[G]Letra editada',chords:'',notes:''}});
   await dispatch({action:'syncLocalSongbook'});
  },local.id);
  snapshot=await api('/sync/snapshot','GET',owner.session);row=snapshot.body.documents.find(d=>d.entityType==='song' && d.document.id===local.id);assert(row);assert.equal(row.document.song.title,'Canción editada');assert.equal(row.document.revision,2);
  const second=await api('/workspaces','POST',bootstrap,{workspaceName:'Otra iglesia',displayName:'Otra administración',password});assert.equal(second.status,200);
  const foreign=await api('/sync/snapshot','GET',second.body.session);assert.equal(foreign.body.documents.some(d=>d.entityType==='song' && d.document.id===local.id),false);
  await context.close();
 } finally {
  if(browser)await browser.close();if(server)await server.close();if(mf)await mf.dispose();if(g)await g.close();
  const rel=relative(resolve(tmpdir()),resolve(scratch));if(!rel.startsWith('proyecta-pwa-api-') || rel.startsWith('..'))throw new Error('Ruta temporal no válida');
  await rm(scratch,{recursive:true,force:true,maxRetries:5,retryDelay:100});
 }
},120000);
