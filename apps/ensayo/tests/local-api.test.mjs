import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,relative} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {chromium} from 'playwright';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {gateway} from '../../api/tests/hrana.mjs';
import {readMigrations,applyMigrations} from '../../../tools/turso/migrations.mjs';
import {startPwaServer} from './support/server.mjs';

const secret=()=>randomBytes(32).toString('hex');

async function withPwaApiHarness(prefix, run) {
  const scratch=await mkdtemp(join(tmpdir(),prefix));
  let mf,g,server,browser;
  try {
    const build=await Bun.build({entrypoints:[resolve('apps/api/tests/entry.ts')],outdir:scratch,target:'node'});
    assert(build.success,JSON.stringify(build.logs));
    g=gateway('file::memory:');await g.db.execute('PRAGMA foreign_keys=ON');await applyMigrations(g.db,await readMigrations());
    const bootstrap=secret();
    mf=new Miniflare(convertV4MiniflareOptions({modules:true,routes:['api.synthetic.test/*'],script:await readFile(join(scratch,'entry.js'),'utf8'),compatibilityDate:'2026-12-09',compatibilityFlags:['nodejs_compat'],bindings:{TURSO_DATABASE_URL:'https://synthetic.turso.io',TURSO_AUTH_TOKEN:secret(),BOOTSTRAP_TOKEN:bootstrap,RATE_LIMIT_KEY:secret(),ALLOWED_ORIGIN:'https://proyecta.test',RP_ID:'proyecta.test'},outboundService:req=>g.fetch(req)}));
    const worker=await mf.getWorker();let nextIp=1;
    async function api(path,method='GET',token,body){
      const response=await worker.fetch('https://api.synthetic.test/v1'+path,{method,headers:{'CF-Connecting-IP':`192.0.2.${nextIp++}`,...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),...((path==='/members'||path==='/bands') && method==='POST'?{'Idempotency-Key':crypto.randomUUID()}:{})},body:body?JSON.stringify(body):undefined});
      return {status:response.status,body:await response.json()};
    }
    server=await startPwaServer(resolve('apps/ensayo/web'),()=>0);
    async function legacyInvite(owner,bandId=null){
      const token=secret();
      await g.db.execute({sql:"UPDATE workspaces SET identity_model='legacy' WHERE id=?",args:[owner.workspaceId]});
      await g.db.execute({sql:'INSERT INTO invitations(token_hash,workspace_id,band_id,created_by,expires_at) VALUES (?,?,?,?,?)',
        args:[createHash('sha256').update(token).digest('hex'),owner.workspaceId,bandId,owner.userId,Date.now()+86400000]});
      return {token};
    }
    browser=await chromium.launch();
    let offline=false;
    let dropCommittedWrite=false;
    const operationAttempts=[];
    const createContext = async (contextOptions = {}) => {
      const context=await browser.newContext({serviceWorkers:'block',...contextOptions});
      await context.route('https://api.synthetic.test/v1/**',async route=>{
        if(offline)return route.abort('internetdisconnected');
        const req=route.request(),headers=new Headers(req.headers());headers.delete('origin');headers.set('X-Proyecta-Test-Origin','https://proyecta.test');headers.set('CF-Connecting-IP',`198.51.100.${nextIp++}`);
        const response=await worker.fetch(req.url(),{method:req.method(),headers,body:req.postData() || undefined});
        if (req.method()==='POST' && new URL(req.url()).pathname==='/v1/sync/operations') {
          operationAttempts.push(...JSON.parse(req.postData()).operations.map(op=>op.id));
          if (dropCommittedWrite && response.ok) {
            dropCommittedWrite=false;
            await response.text();
            return route.abort('failed');
          }
        }
        const forwarded=new Headers(response.headers);
        forwarded.set('Access-Control-Allow-Origin',server.origin);
        forwarded.set('Access-Control-Allow-Headers','authorization,content-type,idempotency-key');
        forwarded.set('Access-Control-Allow-Methods','GET,POST,PATCH,PUT,DELETE,OPTIONS');
        await route.fulfill({status:response.status,headers:Object.fromEntries(forwarded),body:await response.text()});
      });
      return context;
    };
    const createAdapterPage=async context=>{
      const page=await context.newPage();
      const url=new URL('/local-adapter-fixture',server.baseUrl).href;
      await page.route(url,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Adapter fixture</title>'}));
      await page.goto(url);
      return page;
    };
    await run({
      api,
      bootstrap,
      server,
      createContext,
      createAdapterPage,
      legacyInvite,
      setOffline: value => { offline = Boolean(value); },
      dropNextWriteAck: () => { dropCommittedWrite=true; },
      operationAttempts,
    });
  } finally {
    if(browser)await browser.close();if(server)await server.close();if(mf)await mf.dispose();if(g)await g.close();
    const rel=relative(resolve(tmpdir()),resolve(scratch));if(!rel.startsWith(prefix) || rel.startsWith('..'))throw new Error('Ruta temporal no válida');
    await rm(scratch,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
}

test('PWA y API local: miembro edita offline y sincroniza una canción real aislada por iglesia',async()=>{
 await withPwaApiHarness('proyecta-pwa-api-', async ({ api, bootstrap, createContext, createAdapterPage, setOffline, legacyInvite, dropNextWriteAck, operationAttempts }) => {
  const password='contraseña sintética administrativa';
  const boot=await api('/bootstrap','POST',bootstrap,{displayName:'Administración sintética',workspaceName:'Iglesia sintética',password});assert.equal(boot.status,200);
  const owner=boot.body;assert.equal((await api('/admin/reinforce','POST',owner.session,{password})).status,200);
  const member=await api('/members','POST',owner.session,{displayName:'Miembro sintético'});assert.equal(member.status,200);
  const projector=await api('/sync/operations','POST',owner.session,{operations:[{id:crypto.randomUUID(),action:'catalog.projector',entityId:member.body.userId,baseVersion:0,document:{enabled:true}}]});
  assert.equal(projector.status,200);
  const invitation=await legacyInvite(owner);
  const context=await createContext();
  const page=await createAdapterPage(context);
  const linkedId=await page.evaluate(async ({token,userId})=>{
   const {dispatch}=await import('/adapters/collaboration.js');
   await dispatch({action:'openLocal'});
   const available=await dispatch({action:'invitationProfiles',base:'https://api.synthetic.test/v1',token});
   if (!available.profiles.some(p=>p.userId===userId)) throw new Error('Perfil precreado no disponible');
   const linked=await dispatch({action:'link',base:'https://api.synthetic.test/v1',token,name:'Miembro sintético',label:'Navegador',profileId:userId});
   await dispatch({action:'activate',id:linked.profiles[0].id,band:null});await dispatch({action:'reconnect'});
   await import('/adapters/web.js');
   const wasm=await import('/wasm/proyecta_ensayo_web.js');await wasm.default();
   return linked.profiles[0].userId;
  },{token:invitation.token,userId:member.body.userId});
  assert.equal(linkedId,member.body.userId);
  setOffline(true);await context.setOffline(true);
  const local=await page.evaluate(async ()=>{
   const {dispatch}=await import('/adapters/collaboration.js');const {invoke}=await import('/adapters/web.js');
   await invoke('save_mobile_song',{draft:{id:null,title:'Canción local',artist:'',author:'Sintético',key:'',bpm:null,timeSignature:'',chart:'Letra inicial',chords:'',notes:''}});
   const song=(await invoke('get_mobile_library')).songs.find(s=>s.title==='Canción local');
   const result=await dispatch({action:'syncLocalSongbook'});return {id:song.id,result};
  });
  assert.equal(local.result.queued,1);
  const before=await api('/sync/snapshot','GET',owner.session);assert.equal(before.body.documents.some(d=>d.entityType==='song' && d.document.id===local.id),false);
  dropNextWriteAck();
  setOffline(false);await context.setOffline(false);
  const reconnect=target=>target.evaluate(async ()=>(await import('/adapters/collaboration.js')).dispatch({action:'reconnect'}));
  const interrupted=await reconnect(page);
  const queuedId=interrupted.active.pending.find(op=>op.entityId===local.id)?.id;
  assert(queuedId);
  assert.deepEqual(operationAttempts,[queuedId]);
  const committed=await api('/sync/snapshot','GET',owner.session);
  assert.equal(committed.body.documents.find(d=>d.entityType==='song' && d.document.id===local.id)?.document.revision,1);
  const retried=await reconnect(page);
  assert(!retried.active.pending.some(op=>op.id===queuedId));
  assert.deepEqual(operationAttempts,[queuedId,queuedId]);
  let snapshot=await api('/sync/snapshot','GET',owner.session);assert.equal(snapshot.status,200);
  let row=snapshot.body.documents.find(d=>d.entityType==='song' && d.document.id===local.id);assert(row);assert.equal(row.document.song.title,'Canción local');
  await page.evaluate(async id=>{
   const {invoke}=await import('/adapters/web.js');const {dispatch}=await import('/adapters/collaboration.js');
   const original=(await invoke('get_mobile_library')).songs.find(s=>s.id===id);
   await invoke('save_mobile_song',{original,draft:{id,title:'Canción editada',artist:'',author:'Sintético',key:'',bpm:null,timeSignature:'',chart:'Letra editada',chords:'',notes:''}});
   await dispatch({action:'syncLocalSongbook'});
  },local.id);
  snapshot=await api('/sync/snapshot','GET',owner.session);row=snapshot.body.documents.find(d=>d.entityType==='song' && d.document.id===local.id);assert(row);assert.equal(row.document.song.title,'Canción editada');assert.equal(row.document.revision,2);
  const line=crypto.randomUUID(),song=row.document.song;
  const sections=[{id:song.slides[0].id,label:song.slides[0].label??'',lines:[{id:line,text:song.slides[0].body}]}];
  assert.equal((await api('/sync/operations','POST',owner.session,{operations:[{id:crypto.randomUUID(),action:'song.sync',entityId:local.id,baseVersion:2,document:{song,sections,baseRevision:2}}]})).status,200);
  await page.evaluate(async song=>{
    const {dispatch}=await import('/adapters/collaboration.js');
    const scope=(await dispatch({action:'status'})).active.scope;
    for (const kind of ['song','variants']) await dispatch({action:'catalog',scope,song,query:{kind}});
  },local.id);
  setOffline(true);await context.setOffline(true);
  await page.evaluate(async ({song,line})=>{
    const {dispatch}=await import('/adapters/collaboration.js');
    const scope=(await dispatch({action:'status'})).active.scope;
    const cached=await dispatch({action:'catalog',scope,song,query:{kind:'song'}});
    if(!cached.offline || cached.structure.sections[0].lines[0].id!==line)throw new Error('No se conservó la estructura offline');
    const document={structureRevision:cached.structure.revision,music:{key:'D',chords:[{lineId:line,placements:[{offset:0,symbol:'D7/F#'}]}]}};
    await dispatch({action:'queue',scope,operation:{id:crypto.randomUUID(),action:'catalog.variant.write',entityId:song,baseVersion:0,document},draft:document});
    if(!(await dispatch({action:'status'})).active.pending.some(op=>op.action==='catalog.variant.write'))throw new Error('Falta el borrador durable');
  },{song:local.id,line});
  setOffline(false);await context.setOffline(false);
  const own=await page.evaluate(async song=>{
    const {dispatch}=await import('/adapters/collaboration.js');
    const scope=(await dispatch({action:'reconnect'})).active.scope;
    return (await dispatch({action:'catalog',scope,song,query:{kind:'variants'}})).own;
  },local.id);
  assert.equal(own.music.chords[0].placements[0].symbol,'D7/F#');
  const secondCode=await page.evaluate(async ()=>{
    const {dispatch}=await import('/adapters/collaboration.js');
    const id=(await dispatch({action:'status'})).active.id;
    return (await dispatch({action:'account',id,operation:{kind:'deviceLink'}})).token;
  });
  const secondDevice=await api('/invitations/accept','POST',undefined,{token:secondCode,displayName:'Miembro sintético',deviceLabel:'Segundo navegador'});
  assert.equal(secondDevice.status,200);
  setOffline(true);await context.setOffline(true);
  const localDraft=await page.evaluate(async song=>{
    const {dispatch}=await import('/adapters/collaboration.js');
    const scope=(await dispatch({action:'status'})).active.scope;
    const {own,offline}=await dispatch({action:'catalog',scope,song,query:{kind:'variants'}});
    if(!offline || own.music.key!=='D')throw new Error('No se conservó mi variante offline');
    const document={structureRevision:own.structureRevision,music:{...own.music,key:'E'}};
    const operation={id:crypto.randomUUID(),action:'catalog.variant.write',entityId:song,baseVersion:own.revision,document};
    await dispatch({action:'queue',scope,operation,draft:document});
    return operation;
  },local.id);
  const competing={...localDraft,id:crypto.randomUUID(),document:{...localDraft.document,music:{...localDraft.document.music,key:'F'}}};
  assert.equal((await api('/sync/operations','POST',secondDevice.body.session,{operations:[competing]})).status,200);
  setOffline(false);await context.setOffline(false);
  const conflict=await page.evaluate(async song=>{
    const {dispatch}=await import('/adapters/collaboration.js');
    const state=await dispatch({action:'reconnect'});
    const remote=await dispatch({action:'catalog',scope:state.active.scope,song,query:{kind:'variants'}});
    return {pending:state.active.pending,remote:remote.own};
  },local.id);
  assert.equal(conflict.remote.music.key,'F');
  assert.equal(conflict.pending.find(op=>op.id===localDraft.id).document.music.key,'E');
  await page.evaluate(async ({localDraft,remote})=>{
    const {dispatch}=await import('/adapters/collaboration.js');
    const scope=(await dispatch({action:'status'})).active.scope;
    const replacement={...localDraft,id:crypto.randomUUID(),baseVersion:remote.revision};
    await dispatch({action:'resolve',scope,id:localDraft.id,replacement,draft:localDraft.document});
    await dispatch({action:'reconnect'});
  },{localDraft,remote:conflict.remote});
  await page.evaluate(async ()=>{
    const [{openCollaboration},{invoke}]=await Promise.all([import('/collaboration.js'),import('/adapters/web.js')]);
    await openCollaboration(invoke,null,null,{webLocal:true});
  });
  const modal=page.getByRole('dialog');
  await modal.getByRole('button',{name:'Variantes y tono por cantante',exact:true}).click();
  await modal.getByText('Mi variante · E',{exact:true}).click();
  await modal.getByText('Letra editada: D7/F# (posición 0)',{exact:true}).waitFor();
  await modal.getByRole('button',{name:'Leer variante',exact:true}).click();
  await modal.getByText(/\[D7\/F#\]Letra editada/).waitFor();
  await modal.getByLabel('Mi tono preferido para esta canción').fill('F#');
  await modal.getByRole('button',{name:'Guardar mi tono preferido',exact:true}).click();
  await page.evaluate(async ()=>(await import('/adapters/collaboration.js')).dispatch({action:'reconnect'}));
  const preference=await page.evaluate(async ({song,singer})=>{
    const {dispatch}=await import('/adapters/collaboration.js');
    const scope=(await dispatch({action:'status'})).active.scope;
    return dispatch({action:'catalog',scope,song,query:{kind:'singerKey',singer}});
  },{song:local.id,singer:member.body.userId});
  assert.equal(preference.targetKey,'F#');
  const secondTab=await createAdapterPage(context);
  setOffline(true);
  const reopened=await secondTab.evaluate(async song=>{
    const {dispatch}=await import('/adapters/collaboration.js');
    const state=await dispatch({action:'openLocal'});
    const own=await dispatch({action:'catalog',song,scope:state.active.scope,query:{kind:'variants'}});
    return {offline:own.offline,key:own.own.music.key};
  },local.id);
  assert.deepEqual(reopened,{offline:true,key:'E'});
  await secondTab.close();
  setOffline(false);
  const second=await api('/workspaces','POST',bootstrap,{workspaceName:'Otra iglesia',displayName:'Otra administración',password});assert.equal(second.status,200);
  const foreign=await api('/sync/snapshot','GET',second.body.session);assert.equal(foreign.body.documents.some(d=>d.entityType==='song' && d.document.id===local.id),false);
  assert.equal((await api('/members/'+member.body.userId,'DELETE',owner.session)).status,200);
  const revoked=await page.evaluate(async song=>{
    const [{dispatch},{invoke}]=await Promise.all([import('/adapters/collaboration.js'),import('/adapters/web.js')]);
    const scope=(await dispatch({action:'status'})).active.scope;
    let hidden=false;
    try { await dispatch({action:'catalog',scope,song,query:{kind:'variants'}}); } catch { hidden=true; }
    return {
      hidden,reauthorize:(await dispatch({action:'status'})).active.needsAuthentication,
      local:(await invoke('get_mobile_library')).songs.some(item=>item.id===song),
      draft:(await dispatch({action:'drafts',after:''})).some(record=>record.draft.music?.key==='E'),
    };
  },local.id);
  assert.deepEqual(revoked,{hidden:true,reauthorize:true,local:true,draft:true});
  await context.close();
 });
},120000);

test('PWA y API local: vínculo secundario por QR conserva identidad y nombre',async()=>{
  await withPwaApiHarness('proyecta-device-qr-',async ({api,bootstrap,createContext,createAdapterPage})=>{
    const owner=await api('/bootstrap','POST',bootstrap,{displayName:'Admin',workspaceName:'Iglesia QR',password:'contraseña administrativa sintética'});
    assert.equal(owner.status,200);
    const member=await api('/members','POST',owner.body.session,{displayName:'Perfil QR'});
    assert.equal(member.status,200);
    const invitation=await api('/invitations','POST',owner.body.session,{userId:member.body.userId});
    assert.equal(invitation.status,200);
    const [first,second]=await Promise.all([createContext(),createContext()].map(async context=>createAdapterPage(await context)));
    const issued=await first.evaluate(async token=>{
      const {dispatch}=await import('/adapters/collaboration.js');
      const base='https://api.synthetic.test/v1';
      await dispatch({action:'openLocal'});
      const linked=await dispatch({action:'link',base,token,name:'',label:'Primer navegador'});
      const code=await dispatch({action:'account',id:linked.linkedProfileId,operation:{kind:'deviceLink'}});
      const qr=await dispatch({action:'qr',text:`${base}#${code.token}`});
      return {code:code.token,svg:qr.svg,profile:linked.profiles[0]};
    },invitation.body.token);
    assert.match(issued.svg,/<svg\b/);
    const linked=await second.evaluate(async token=>{
      const {dispatch}=await import('/adapters/collaboration.js');
      const base='https://api.synthetic.test/v1';
      await dispatch({action:'openLocal'});
      const info=await dispatch({action:'invitationProfiles',base,token});
      const result=await dispatch({action:'link',base,token,name:'',label:'Segundo navegador'});
      return {info,profile:result.profiles[0]};
    },issued.code);
    assert.deepEqual(linked.info,{kind:'device',profiles:[]});
    assert.equal(issued.profile.userId,member.body.userId);
    assert.equal(linked.profile.userId,member.body.userId);
    assert.equal(linked.profile.displayName,'Perfil QR');
    assert.equal((await api('/admin/reinforce','POST',owner.body.session,{password:'contraseña administrativa sintética'})).status,200);
    const succession=await api('/admin/transfer','POST',owner.body.session,{userId:member.body.userId});
    assert.equal(succession.status,200);
    const newRole=await second.evaluate(async ({id,token})=>{
      const {dispatch}=await import('/adapters/collaboration.js');
      const password='contraseña sintética del sucesor';
      await dispatch({action:'account',id,operation:{kind:'acceptSuccession',token,password}});
      const login=await dispatch({action:'accountLogin',id,password,label:'Navegador sucesor'});
      return (await dispatch({action:'account',id:login.linkedProfileId,operation:{kind:'profile'}})).role;
    },{id:linked.profile.id,token:succession.body.token});
    assert.equal(newRole,'admin');
  });
},120000);

test('PWA y API local: revocar conserva borradores y bloquea el reenvío tras iniciar sesión',async()=>{
  await withPwaApiHarness('proyecta-revoked-queue-',async ({api,bootstrap,createContext,createAdapterPage,setOffline})=>{
    const workspaceName='Iglesia cuarentena',password='contraseña administrativa sintética';
    const boot=await api('/bootstrap','POST',bootstrap,{displayName:'Admin',workspaceName,password});
    assert.equal(boot.status,200);
    const page=await createAdapterPage(await createContext());
    const login=async()=>page.evaluate(async ({workspaceName,password})=>{
      const {dispatch}=await import('/adapters/collaboration.js');
      await dispatch({action:'openLocal'});
      const linked=await dispatch({action:'adminLogin',base:'https://api.synthetic.test/v1',workspaceName,password,label:'Navegador cuarentena'});
      await dispatch({action:'activate',id:linked.linkedProfileId});
      return dispatch({action:'reconnect'});
    },{workspaceName,password});
    const state=await login();
    const scope=state.active.scope,draftId=crypto.randomUUID(),songId=crypto.randomUUID();
    setOffline(true);
    await page.evaluate(async ({scope,draftId,songId})=>{
      const {dispatch}=await import('/adapters/collaboration.js');
      await dispatch({action:'queue',scope,operation:{id:draftId,action:'song.sync',entityId:songId,baseVersion:0,
        document:{baseRevision:null,song:{id:songId,title:'En cuarentena',author:'Sintético',slides:[{id:crypto.randomUUID(),body:'Verso'}],chords:'',notes:''}}},
        draft:{title:'En cuarentena'}});
    },{scope,draftId,songId});
    const devices=await api('/sessions','GET',boot.body.session);
    const browserDevice=devices.body.devices.find(device=>device.label==='Navegador cuarentena');
    assert.equal((await api('/sessions/'+browserDevice.id,'DELETE',boot.body.session)).status,200);
    setOffline(false);
    const restricted=await page.evaluate(async ({scope,draftId})=>{
      const {dispatch}=await import('/adapters/collaboration.js');
      const status=await dispatch({action:'reconnect'});
      const drafts=await dispatch({action:'drafts',after:''});
      let writable=true;
      try { await dispatch({action:'saveDraft',scope,id:draftId,draft:{title:'No debe guardar'}}); }
      catch { writable=false; }
      return {revoked:status.active.needsAuthentication,drafts,writable};
    },{scope,draftId});
    assert.equal(restricted.revoked,true);
    assert.equal(restricted.writable,false);
    assert.equal(restricted.drafts[0].draft.title,'En cuarentena');
    const resumed=await login();
    assert.equal(resumed.active.pending[0].id,draftId);
    assert.equal(resumed.active.needsAuthentication,false);
    const serverState=await api('/sync/snapshot','GET',boot.body.session);
    assert.equal(serverState.body.documents.some(item=>item.document.id===songId),false);
  });
},120000);

test('Móvil y API local: alta de dos usuarios, carga y cambio de perfil en móvil y eliminación',async()=>{
 await withPwaApiHarness('proyecta-mobile-profiles-', async ({ api, bootstrap, server, createContext, legacyInvite }) => {
  const password='contraseña sintética administrativa';
  const boot=await api('/bootstrap','POST',bootstrap,{displayName:'Admin Iglesia',workspaceName:'Iglesia Móvil',password});
  assert.equal(boot.status,200);
  const owner=boot.body;
  assert.equal((await api('/admin/reinforce','POST',owner.session,{password})).status,200);

  // Crear dos usuarios con nombres distintos y una canción oficial en el servidor
  const userOne=await api('/members','POST',owner.session,{displayName:'Elias'});assert.equal(userOne.status,200);
  const userTwo=await api('/members','POST',owner.session,{displayName:'Lucas'});assert.equal(userTwo.status,200);
  const songId=crypto.randomUUID();
  const seeded=await api('/sync/operations','POST',owner.session,{operations:[{id:crypto.randomUUID(),action:'song.sync',entityId:songId,baseVersion:0,document:{baseRevision:null,song:{id:songId,title:'Canto Compartido',author:'Iglesia',slides:[{id:crypto.randomUUID(),body:'Verso único'}],chords:'[C]Verso único',key:'C',notes:''}}}]});
  assert.equal(seeded.status,200);
  const inv1=await api('/invitations','POST',owner.session,{userId:userOne.body.userId});assert.equal(inv1.status,200);
  const inv2=await legacyInvite(owner);

  // Abrir Proyecta Ensayo emulando dispositivo móvil (360x740 táctil)
  const context=await createContext({viewport:{width:360,height:740},hasTouch:true});
  const page=await context.newPage();
  await page.goto(server.baseUrl);
  await page.getByRole('heading',{name:'Tus canciones',exact:true}).waitFor();

  // Cambio 1: vincular y cargar el primer perfil ("Elias") desde Conectar
  await page.getByRole('button',{name:'Conectar'}).click();
  await page.getByRole('button',{name:'Añadir perfil de mi iglesia'}).click();
  await page.getByLabel('Código de invitación o dispositivo').fill(`https://api.synthetic.test/v1#invite=${inv1.body.token}`);
  await page.getByRole('button',{name:'Comprobar invitación'}).click();
  await page.getByText('Invitación individual válida.',{exact:false}).waitFor();
  await page.getByLabel('Perfil existente').waitFor({state:'hidden'});
  await page.getByLabel('Nombre visible',{exact:true}).waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Vincular',exact:true}).click();
  const modal=page.locator('dialog.shared-dialog');
  await modal.getByRole('status').filter({hasText:'1 canciones disponibles'}).waitFor();
  await modal.getByRole('button',{name:'Cerrar',exact:true}).click();

  const card=page.locator('#shared-cloud-state');
  await card.getByText('Elias · Iglesia Móvil').waitFor();
  const changeOneSummary=await card.innerText();
  console.info('[Cambio 1 - Perfil inicial en móvil]\n' + changeOneSummary);
  await page.getByRole('button',{name:'Canciones',exact:true}).click();
  await page.getByText('Canto Compartido').first().waitFor();

  // Cambio 2: añadir el segundo usuario ("Lucas") y cambiar al otro perfil en el móvil
  await page.getByRole('button',{name:'Conectar',exact:true}).click();
  await page.getByRole('button',{name:'Añadir perfil de mi iglesia'}).click();
  await page.getByLabel('Código de invitación o dispositivo').fill(`https://api.synthetic.test/v1#invite=${inv2.token}`);
  await page.getByRole('button',{name:'Comprobar invitación'}).click();
  await page.getByLabel('Perfil existente').selectOption(userTwo.body.userId);
  assert.equal(await page.getByLabel('Nombre visible',{exact:true}).inputValue(),'Lucas');
  await page.getByRole('button',{name:'Vincular',exact:true}).click();
  await modal.getByRole('status').filter({hasText:'1 canciones disponibles'}).waitFor();
  await modal.getByRole('button',{name:'Cerrar',exact:true}).click();

  await card.getByText('Lucas · Iglesia Móvil').waitFor();
  const changeTwoSummary=await card.innerText();
  console.info('[Cambio 2 - Cambio al segundo perfil en móvil]\n' + changeTwoSummary);

  // Verificación de eliminación de perfil desde administración del servidor y revocación inmediata en móvil
  const deleted=await api(`/members/${userOne.body.userId}`,'DELETE',owner.session);
  assert.equal(deleted.status,200);
  const roster=await api('/members','GET',owner.session);
  assert.equal(roster.body.members.some(m=>m.userId===userOne.body.userId),false);
  assert.equal(roster.body.members.some(m=>m.userId===userTwo.body.userId),true);

  // Al intentar reactivar el usuario eliminado en el móvil, se detecta la revocación (401)
  await page.getByRole('button',{name:'Abrir perfiles y colaboración'}).click();
  const profilePicker=modal.getByLabel('Perfil',{exact:true});
  const eliasOptionValue=await profilePicker.locator('option',{hasText:'Elias'}).getAttribute('value');
  assert(eliasOptionValue);
  await profilePicker.selectOption(eliasOptionValue);
  await modal.getByRole('button',{name:'Abrir perfil y banda'}).click();
  await modal.getByText('vuelve a iniciar sesión').first().waitFor();

  // Volver a seleccionar a Lucas confirma que su perfil sigue activo y operativo
  const lucasOptionValue=await profilePicker.locator('option',{hasText:'Lucas'}).getAttribute('value');
  assert(lucasOptionValue);
  await profilePicker.selectOption(lucasOptionValue);
  await modal.getByRole('button',{name:'Abrir perfil y banda'}).click();
  await modal.getByRole('status').filter({hasText:'1 canciones disponibles'}).waitFor();
  await modal.getByRole('button',{name:'Cerrar',exact:true}).click();
  await card.getByText('Lucas · Iglesia Móvil').waitFor();
  await context.close();
 });
},120000);

test('PWA y API local S7.6: confirmar offline sin proyectar, reconectar, filtrar dual y consultar /sync/history',async()=>{
  await withPwaApiHarness('proyecta-hist-pwa-',async ({api,bootstrap,createContext,createAdapterPage,setOffline,legacyInvite})=>{
    const password='contraseña administrativa sintética';
    const boot=await api('/bootstrap','POST',bootstrap,{displayName:'Admin Hist',workspaceName:'Iglesia Hist',password});
    assert.equal(boot.status,200);
    const owner=boot.body;
    const bandRes=await api('/bands','POST',owner.session,{name:'Coro S76'});
    assert.equal(bandRes.status,200);
    const bandId=bandRes.body.bandId;
    const songId=crypto.randomUUID(),eventId=crypto.randomUUID();
    assert.equal((await api('/sync/operations','POST',owner.session,{operations:[{
      id:crypto.randomUUID(),action:'song.sync',entityId:songId,baseVersion:0,
      document:{baseRevision:null,song:{id:songId,title:'Alabanza Viva',author:'Autor',key:'G',slides:[{id:crypto.randomUUID(),body:'Verso'}],chords:''}},
    },{
      id:crypto.randomUUID(),action:'event.write',entityId:eventId,baseVersion:0,
      document:{bandId,name:'Reunión Viernes',kind:'meeting',startsAt:'2026-09-18T19:00:00Z',timezone:'Europe/Madrid',participants:[{userId:owner.userId,part:'Voz'}]},
    }]})).status,200);

    const inv=await legacyInvite(owner,bandId);
    const page=await createAdapterPage(await createContext());
    const init=await page.evaluate(async ({token,bandId})=>{
      const {dispatch}=await import('/adapters/collaboration.js');
      await dispatch({action:'openLocal'});
      const linked=await dispatch({action:'link',base:'https://api.synthetic.test/v1',token,name:'Cantante PWA',label:'PWA Hist'});
      await dispatch({action:'bands',id:linked.linkedProfileId});
      await dispatch({action:'activate',id:linked.linkedProfileId,band:bandId});
      return dispatch({action:'reconnect'});
    },{token:inv.token,bandId});
    const scope=init.active.scope;
    const singerUserId=init.profiles[0].userId;

    // Go offline, confirm performance without prior projection, check WASM stats marks it pending.
    setOffline(true);
    const perfId=crypto.randomUUID(),opId=crypto.randomUUID();
    const offlineState=await page.evaluate(async ({scope,opId,perfId,bandId,eventId,songId,singerUserId})=>{
      const {dispatch}=await import('/adapters/collaboration.js');
      const operation = {
        id:opId,action:'performance.confirm',entityId:perfId,baseVersion:0,
        document:{bandId,eventId,songId,revision:1,performedKey:null,keyChanges:['A'],performedAt:'2026-09-18T19:30:00Z',participants:[{userId:singerUserId,part:'Voz'}],singerIds:[singerUserId],improvised:true},
      };
      await dispatch({
        action:'queue',
        scope,
        operation,
        draft:{name:'Alabanza Viva',queuedOperation:operation},
      });
      const stats=await dispatch({
        action:'historyStats',
        records:[{id:perfId,eventId,eventName:'Reunión Viernes',eventKind:'meeting',timezone:'Europe/Madrid',songId,revision:1,songTitle:'Alabanza Viva',improvised:true,performedKey:null,keyChanges:['A'],performedAt:'2026-09-18T19:30:00Z',participants:[],singers:[],voided:false,pending:true}],
        catalog:[{id:songId,title:'Alabanza Viva',deleted:false}],
        planned:[],
        filter:{},
      });
      return {status:await dispatch({action:'status'}),stats};
    },{scope,opId,perfId,bandId,eventId,songId,singerUserId});
    assert.equal(offlineState.status.active.pending.length,1);
    assert.equal(offlineState.stats.totalPending,1);
    assert.equal(offlineState.stats.totalConfirmed,0);

    // Reconnect and verify sealed confirmation via /sync/history + WASM stats.
    setOffline(false);
    const onlineResult=await page.evaluate(async ({bandId,songId})=>{
      const {dispatch}=await import('/adapters/collaboration.js');
      const status=await dispatch({action:'reconnect'});
      const remote=await dispatch({action:'historyRemote',query:{bandId,songId,eventKind:'meeting',key:'A'}});
      const stats=await dispatch({
        action:'historyStats',
        records:remote.items.map(i=>({...i,pending:false,voided:Boolean(i.voided)})),
        catalog:[{id:songId,title:'Alabanza Viva',deleted:false}],
        planned:[],
        filter:{},
      });
      return {pending:status.active.pending.length,remote,stats};
    },{bandId,songId});
    assert.equal(onlineResult.pending,0);
    assert.equal(onlineResult.remote.items.length,1);
    assert.equal(onlineResult.remote.items[0].id,perfId);
    assert.equal(onlineResult.remote.items[0].performedKey,null);
    assert.deepEqual(onlineResult.remote.items[0].keyChanges,['A']);
    assert.equal(onlineResult.stats.totalConfirmed,1);

    setOffline(true);
    await page.evaluate(async ({ bandId, eventId, songId, sealed }) => {
      const { openCollaboration } = await import('/collaboration.js');
      const { dispatch } = await import('/adapters/collaboration.js');
      const cached = Array.from({ length: 100 }, (_, index) => {
        const id = String(index).padStart(3, '0');
        return { document: { id, bandId, eventId, songId, songTitle: `Registro ${id}`, performedAt: '2025-01-01T10:00:00Z' } };
      });
      cached.push({ document: sealed });
      cached.sort((a, b) => a.document.id.localeCompare(b.document.id));
      await openCollaboration((_command, { request }) =>
        request.action === 'documents' && request.kind === 'performance'
          ? Promise.resolve(cached.filter(({ document }) => document.id > request.after).slice(0, 100))
          : dispatch(request), null, null, { webLocal: true });
    }, { bandId, eventId, songId, sealed: onlineResult.remote.items[0] });
    await page.getByText('Registros 1–100 de 101').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Página anterior' }).isDisabled(), true);
    await page.getByRole('button', { name: 'Página siguiente' }).click();
    await page.getByText('Registros 101–101 de 101').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Página siguiente' }).isDisabled(), true);
    assert.match(await page.getByText('Registro 000', { exact: false }).innerText(), /Registro 000/);
    await page.getByRole('button', { name: 'Página anterior' }).click();
    await page.getByText('Registros 1–100 de 101').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Página anterior' }).isDisabled(), true);
    await page.getByRole('button', { name: 'Página siguiente' }).click();
    await page.getByLabel('Estado', { exact: true }).selectOption('voided-only');
    await page.getByText('Sin interpretaciones confirmadas para estos filtros.').waitFor();
    await page.getByLabel('Estado', { exact: true }).selectOption('all');
    await page.getByText('Registros 1–100 de 101').waitFor();
  });
},120000);
