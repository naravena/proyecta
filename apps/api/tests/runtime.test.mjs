import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {gateway} from './hrana.mjs';
import {authenticator} from './authenticator.mjs';
import {readMigrations,applyMigrations} from '../../../tools/turso/migrations.mjs';
import {executeImport,readInitialSongs} from '../../../tools/turso/initial-import.mjs';

const sha=s=>createHash('sha256').update(s).digest('hex');
const secret=()=>randomBytes(32).toString('hex');
const password='synthetic admin password 2026';
let index=0;
async function setup({samePlatformToken=false}={}){
  const url=pathToFileURL(join(process.env.PROYECTA_TEST_TMP,`db-${index++}.sqlite`)).href;
  const g=gateway(url);await g.db.execute('PRAGMA foreign_keys=ON');await applyMigrations(g.db,await readMigrations());
  const bootstrap=secret(),platform=samePlatformToken?bootstrap:secret();
  const mf=new Miniflare(convertV4MiniflareOptions({modules:true,routes:['api.proyecta.test/*'],script:await readFile(join(process.env.PROYECTA_TEST_TMP,'entry.js'),'utf8'),compatibilityDate:'2026-12-09',compatibilityFlags:['nodejs_compat'],
    bindings:{TURSO_DATABASE_URL:'https://synthetic.turso.io',TURSO_AUTH_TOKEN:secret(),BOOTSTRAP_TOKEN:bootstrap,PLATFORM_ADMIN_TOKEN:platform,RATE_LIMIT_KEY:secret(),ALLOWED_ORIGIN:'https://proyecta.test',RP_ID:'proyecta.test'},
    outboundService:req=>g.fetch(req),
  }));
  let ip=1;
  async function request(path,method='GET',session,body,extra={}){
    const response=await (await mf.getWorker()).fetch('https://api.proyecta.test/v1'+path,{method,headers:{'CF-Connecting-IP':`192.0.2.${ip++}`,...(session?{Authorization:'Bearer '+session}:{}),...(body?{'Content-Type':'application/json'}:{}),...(['/bands','/platform/reset'].includes(path)?{'Idempotency-Key':crypto.randomUUID()}:{}),...extra},body:body?JSON.stringify(body):undefined});
    return {status:response.status,body:await response.json(),headers:response.headers};
  }
  async function owner(){
    const result=await request('/bootstrap','POST',bootstrap,{displayName:'Owner',workspaceName:'Synthetic',password});assert.equal(result.status,200,JSON.stringify(result.body));
    const a=result.body;
    const reinforce=await request('/admin/reinforce','POST',a.session,{password});assert.equal(reinforce.status,200,JSON.stringify(reinforce.body));
    return a;
  }
  return {mf,g,request,bootstrap,platform,owner,async close(){await mf.dispose();await g.close();}};
}

test('workerd catalog exposes compatibility revisions only to members of the song church',async()=>{
  const s=await setup();
  try{
    const owner=await s.owner(),song=proposal().document.song;
    assert.equal((await operations(s,owner,[action('song.sync',song.id,0,{song,baseRevision:null})])).status,200);
    const path='/sync/catalog/'+song.id;
    const catalog=await s.request(path,'GET',owner.session);
    assert.equal(catalog.status,200);
    const {structure,...document}=catalog.body;
    assert.deepEqual(document,{id:song.id,version:1,revision:1,creatorUserId:owner.userId,canEdit:true,canAdopt:true,song,originalMusic:null});
    assert.equal(structure.revision,1);
    assert.deepEqual(structure.sections.map(section=>section.lines.map(line=>line.text)),[['Text']]);
    assert.deepEqual((await s.request(path,'GET',owner.session)).body.structure,structure);
    const outsider=await s.request('/workspaces','POST',s.bootstrap,{workspaceName:'Other church',displayName:'Other admin',password});
    assert.equal(outsider.status,200);
    assert.equal((await s.request(path,'GET',outsider.body.session)).status,404);
    assert.equal((await s.request(path,'GET',secret())).status,401);
  }finally{await s.close();}
});

test('workerd private variants preserve authors, concurrent revisions, copy provenance and group scope',async()=>{
  const s=await setup();
  try{
    const owner=await s.owner(),group=await band(s,owner);
    const member=async inGroup=>{
      const userId=await createMember(s,owner);
      if(inGroup)assert.equal((await s.request('/bands/'+group+'/members','POST',owner.session,{userId})).status,200);
      const result=await accept(s,await inviteMember(s,owner,userId));assert.equal(result.status,200);
      return result.body;
    };
    const a=await member(true),b=await member(true),outsider=await member(false);
    const link=await s.request('/devices/link','POST',a.session);
    const second=await accept(s,link.body);assert.equal(second.status,200);
    const song=proposal().document.song,lineId=crypto.randomUUID();
    const sections=[{id:song.slides[0].id,label:'',lines:[{id:lineId,text:song.slides[0].body}]}];
    assert.equal((await operations(s,owner,[action('song.sync',song.id,0,{song,baseRevision:null,sections})])).status,200);
    const write=(base,key)=>action('catalog.variant.write',song.id,base,{structureRevision:1,music:{key,chords:[{lineId,placements:[{offset:0,symbol:'Cmaj9/E'}]}]}});
    const initial=write(0,'C'),saved=await operations(s,a,[initial]);assert.equal(saved.status,200);
    assert.deepEqual((await operations(s,second.body,[initial])).body,saved.body);
    assert.equal((await operations(s,b,[write(0,'D')])).status,200);
    const path='/sync/catalog/'+song.id+'/variants';
    const variants=async actor=>(await s.request(path,'GET',actor.session)).body.variants;
    assert.deepEqual((await variants(a)).map(v=>v.music.key).sort(),['C','D']);
    assert.deepEqual(await variants(outsider),[]);
    await s.g.db.execute({sql:'DELETE FROM band_members WHERE workspace_id=? AND band_id=? AND user_id=?',args:[owner.workspaceId,group,owner.userId]});
    assert.deepEqual(await variants(owner),[]);
    const grant=action('catalog.variant.grant',song.id,0,{adminUserId:owner.userId,granted:true});
    assert.equal((await operations(s,a,[grant])).status,200);
    assert.deepEqual((await variants(owner)).map(v=>v.authorUserId),[a.userId]);
    const race=await Promise.all([operations(s,a,[write(1,'E')]),operations(s,second.body,[write(1,'F')])]);
    assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
    const copy=action('catalog.variant.copy',song.id,1,{authorUserId:a.userId,revision:1,replace:true});
    assert.equal((await operations(s,b,[copy])).status,200);
    assert.equal((await operations(s,a,[write(2,'G')])).status,200);
    assert.deepEqual((await variants(b)).map(v=>v.music.key).sort(),['C','G']);
    assert.equal((await operations(s,outsider,[action('catalog.variant.copy',song.id,0,{authorUserId:a.userId,revision:1,replace:false})])).status,404);
    assert.equal((await s.request('/sync/snapshot','GET',a.session)).body.documents.some(d=>d.entityType.includes('variant')),false);
    assert.equal((await s.request('/sync/catalog/'+song.id,'GET',a.session)).body.song.slides[0].chordsBody,'');
    const setlist=crypto.randomUUID();
    const targetKeys=['C','Eb'];
    const entries=targetKeys.map((targetKey,index)=>({id:crypto.randomUUID(),songId:song.id,revision:1,proposalId:null,targetKey,singerId:index===0?a.userId:b.userId}));
    assert.equal((await operations(s,owner,[action('setlist.write',setlist,0,{bandId:group,name:'Lista fijada',date:'',entries})])).status,200);
    assert.equal((await operations(s,owner,[action('setlist.publish',setlist,1,{bandId:group})])).status,200);
    const occasion=action('setlist.singer-key',setlist,2,{bandId:group,entryId:entries[0].id,targetKey:'F'});
    assert.equal((await operations(s,b,[occasion])).status,403);
    assert.equal((await operations(s,a,[occasion])).status,200);
    const provenance=await s.g.db.execute({sql:'SELECT source_author_id,source_revision FROM song_arrangements WHERE author_user_id=? AND revision=2',args:[b.userId]});
    assert.deepEqual([provenance.rows[0].source_author_id,provenance.rows[0].source_revision],[a.userId,1]);
    const adopt=action('catalog.variant.adopt',song.id,1,{authorUserId:a.userId,revision:1,confirmed:true});
    assert.equal((await operations(s,b,[adopt])).status,403);
    assert.equal((await operations(s,owner,[adopt])).status,200);
    const adopted=(await s.request('/sync/catalog/'+song.id,'GET',a.session)).body;
    assert.equal(adopted.song.slides[0].body,'Text');
    assert.equal(adopted.song.slides[0].chordsBody,'[Cmaj9/E]Text');
    assert.equal(adopted.song.key,'C');
    assert.equal(adopted.originalMusic.structureRevision,1);
    assert.deepEqual((await variants(b)).map(v=>v.music.key).sort(),['C','G']);
    const snapshot=await s.request('/sync/snapshot?bandId='+group,'GET',a.session);
    const fixed=snapshot.body.documents.find(d=>d.entityType==='setlist_publication').document.entries;
    assert.deepEqual(fixed.map(e=>e.targetKey),targetKeys);
    assert.deepEqual(fixed.map(e=>e.song),[song,song]);
    const draft=snapshot.body.documents.find(d=>d.entityType==='setlist').document.entries;
    assert.deepEqual(draft.map(e=>e.targetKey),['F','Eb']);
    const revised={...adopted.song,slides:[{...adopted.song.slides[0],body:'Texto nuevo'}]};
    assert.equal((await operations(s,owner,[action('song.sync',song.id,2,{song:revised,baseRevision:2,lyricsOnly:true})])).status,200);
    assert.equal((await operations(s,a,[write(3,'C')])).status,409);
    const updated=(await s.request('/sync/catalog/'+song.id,'GET',a.session)).body;
    assert.equal(updated.structure.revision,2);
    assert.equal(updated.originalMusic.structureRevision,1);
    assert.equal(updated.song.slides[0].chordsBody,'');
    assert.equal((await variants(a)).find(v=>v.authorUserId===a.userId).structureRevision,1);
  }finally{await s.close();}
});

test('workerd singer preferences are independent, attributed and not performances',async()=>{
  const s=await setup();
  try{
    const owner=await s.owner(),group=await band(s,owner),song=proposal().document.song;
    const aId=await createMember(s,owner),bId=await createMember(s,owner);
    for(const userId of [aId,bId]){
      assert.equal((await s.request('/bands/'+group+'/members','POST',owner.session,{userId})).status,200);
    }
    const a=(await accept(s,await inviteMember(s,owner,aId))).body;
    const b=(await accept(s,await inviteMember(s,owner,bId))).body;
    assert.equal((await operations(s,owner,[action('song.sync',song.id,0,{song,baseRevision:null})])).status,200);
    const write=(singerId,baseVersion,targetKey)=>action('catalog.singer-key.write',song.id,baseVersion,{singerId,targetKey});
    const left=write(aId,0,'C');
    assert.equal((await operations(s,a,[left])).status,200);
    assert.equal((await operations(s,b,[write(bId,0,'D')])).status,200);
    assert.equal((await operations(s,a,[write(bId,1,'F')])).status,403);
    const delegated=write(bId,1,'F');
    const ack=await operations(s,owner,[delegated]);assert.equal(ack.status,200);
    assert.deepEqual((await operations(s,owner,[delegated])).body,ack.body);
    const path=id=>'/sync/catalog/'+song.id+'/singers/'+id+'/key';
    assert.equal((await s.request(path(aId),'GET',a.session)).body.targetKey,'C');
    assert.deepEqual((await s.request(path(bId),'GET',b.session)).body,{songId:song.id,singerId:bId,targetKey:'F',version:2,changedBy:owner.userId});
    assert.equal((await operations(s,b,[write(bId,1,'A')])).status,409);
    assert.equal((await s.g.db.execute('SELECT count(*) AS n FROM performances')).rows[0].n,0);
    const original=(await s.request('/sync/catalog/'+song.id,'GET',a.session)).body;
    assert.deepEqual(original.song,song);
    const event=crypto.randomUUID(),performance=crypto.randomUUID(),when='2026-12-20T08:30:00Z';
    const participants=[{userId:aId,part:'Voz'},{userId:bId,part:'Guitarra'}];
    assert.equal((await operations(s,owner,[action('event.write',event,0,{
      bandId:group,name:'Ensayo sintético',kind:'rehearsal',startsAt:when,timezone:'Europe/Madrid',participants,
    })])).status,200);
    assert.equal((await operations(s,a,[action('performance.confirm',performance,0,{
      bandId:group,eventId:event,songId:song.id,revision:1,performedKey:'Ab',performedAt:when,participants,singerIds:[aId],
    })])).status,200);
    assert.equal((await operations(s,a,[write(aId,1,'A')])).status,200);
    const history=await s.request('/sync/snapshot?bandId='+group,'GET',a.session);
    const recorded=history.body.documents.find(d=>d.entityType==='performance').document;
    assert.equal(recorded.performedKey,'Ab');
    assert.equal(recorded.singers.length,1);
    assert.equal(recorded.singers[0].personId,recorded.participants.find(p=>p.part==='Voz').personId);
    assert.equal((await s.request(path(aId),'GET',a.session)).body.targetKey,'A');
  }finally{await s.close();}
});

test('workerd: owner bootstraps before the initial songbook reaches the snapshot',async()=>{
  const s=await setup();
  try{
    const owner=await s.owner();
    const sql=await readFile(new URL('../../../database/imports/proyecta-inicial.sql',import.meta.url),'utf8');
    const songs=readInitialSongs(sql);
    assert.equal(songs.length,87);
    assert.equal(await executeImport(s.g.db,sql),87);
    assert.equal(await executeImport(s.g.db,sql),87);
    const seen=new Map();
    let path='/sync/snapshot';
    for(let page=0;page<10;page++){
      const {status,body}=await s.request(path,'GET',owner.session);
      assert.equal(status,200);
      assert.equal(body.totalSongs,87);
      for(const entry of body.documents){
        if(entry.entityType!=='song')continue;
        const {id,song}=entry.document;
        assert(!seen.has(id));
        seen.set(id,song);
      }
      if(body.complete){
        assert.deepEqual(seen,new Map(songs.map(song=>[song.id,song])));
        return;
      }
      path='/sync/snapshot?cursor='+encodeURIComponent(body.cursor);
    }
    assert.fail('Songbook snapshot did not complete');
  }finally{await s.close();}
});

test('workerd: one-time bootstrap, explicit step-up, profile, secret-free errors and session revocation',async()=>{
  const s=await setup();
  try{
    const start=performance.now(),a=await s.owner();
    console.log(`workerd bootstrap + password step-up wall ms: ${Math.round(performance.now()-start)}`);
    assert.equal((await s.request('/bootstrap','POST',s.bootstrap,{displayName:'Again',workspaceName:'Again',password})).status,409);
    assert.equal((await s.request('/profile','GET',a.session)).body.userId,a.userId);
    assert.equal((await s.request('/profile','PATCH',a.session,{displayName:'Updated',actor:a.userId})).status,400);
    assert.equal((await s.request('/profile','PATCH',a.session,{displayName:'Updated'})).status,200);
    const stored=(await s.g.db.execute('SELECT password_hash FROM admin_credentials')).rows[0].password_hash;
    assert(stored.startsWith('scrypt$32768$8$3$'));assert(!stored.includes(password));
    const denied=await s.request('/profile','GET',secret());assert.equal(denied.status,401);assert.deepEqual(Object.keys(denied.body).sort(),['code','requestId']);assert.equal(denied.headers.get('cache-control'),'no-store');
    assert.equal((await s.request('/profile','GET',a.session,undefined,{'X-Proyecta-Test-Origin':'https://evil.test'})).status,403);
    assert.equal((await s.request('/profile','GET',a.session,undefined,{Cookie:'session='+a.session})).status,400);
    assert.equal((await s.request('/sync/changes','GET',a.session)).status,409);
    assert.equal((await s.request('/sessions/current','DELETE',a.session)).status,200);
    assert.equal((await s.request('/profile','GET',a.session)).status,401);
    const login=await s.request('/admin/login','POST',undefined,{userId:a.userId,workspaceId:a.workspaceId,password,deviceLabel:'New device'});assert.equal(login.status,200,JSON.stringify(login.body));
    assert.equal((await s.request('/bands','POST',login.body.session,{name:'Allowed without stepup'})).status,200);
    assert.equal((await s.request('/devices/link','POST',login.body.session,{})).body.code,'REAUTH_REQUIRED');
  }finally{await s.close();}
});

async function invite(s,a,bandId){
  // Synthetic record representing a general invitation issued before the transition.
  await s.g.db.execute({sql:"UPDATE workspaces SET identity_model='legacy' WHERE id=?",args:[a.workspaceId]});
  const token=secret(),invitationId=sha(token),expiresAt=Date.now()+86400000;
  await s.g.db.execute({sql:'INSERT INTO invitations(token_hash,workspace_id,band_id,created_by,expires_at) VALUES (?,?,?,?,?)',
    args:[invitationId,a.workspaceId,bandId??null,a.userId,expiresAt]});
  return {token,invitationId,expiresAt};
}
test('workerd: administrator succession is atomic and leaves legacy owners untouched',async()=>{
  const s=await setup();
  try{
    const current=await s.owner(),group=await band(s,current);
    const userId=await createMember(s,current),otherId=await createMember(s,current);
    const successor=(await accept(s,await inviteMember(s,current,userId))).body;
    const other=(await accept(s,await inviteMember(s,current,otherId))).body;
    const password='synthetic successor password';
    const offer=await s.request('/admin/transfer','POST',current.session,{userId});
    assert.equal(offer.status,200);
    const confirm=(actor,code)=>s.request('/admin/transfer/accept','POST',actor.session,{token:code,password});
    assert.equal((await confirm(other,offer.body.token)).status,403);
    assert.equal((await s.request('/members/'+userId,'PATCH',current.session,{role:'admin',expectedVersion:1})).status,409);
    const roles=async()=>Object.fromEntries((await s.g.db.execute({sql:'SELECT user_id,role FROM workspace_members WHERE workspace_id=?',args:[current.workspaceId]})).rows.map(m=>[m.user_id,m.role]));
    assert.equal((await roles())[current.userId],'admin');
    s.g.failAudit(true);
    assert.equal((await confirm(successor,offer.body.token)).status,500);
    s.g.failAudit(false);
    assert.equal((await roles())[current.userId],'admin');
    const race=await Promise.all([confirm(successor,offer.body.token),confirm(successor,offer.body.token)]);
    assert.equal(race.filter(result=>result.status===200).length,1);
    assert.deepEqual(await roles(),{[current.userId]:'viewer',[userId]:'admin',[otherId]:'viewer'});
    assert.equal((await s.request('/profile','GET',current.session)).body.role,'viewer');
    assert.equal((await s.request('/profile','GET',successor.session)).status,401);
    assert.equal(await policy(s,current.session,'key.write',group),403);
    const successorLogin=await s.request('/admin/login','POST',undefined,{workspaceId:current.workspaceId,userId,password,deviceLabel:'Successor'});
    assert.equal(successorLogin.status,200);
    const fallback=await s.request('/platform/admin-transfer','POST',s.platform,{workspaceId:current.workspaceId,userId:otherId});
    assert.equal(fallback.status,200);
    assert.equal((await confirm(other,fallback.body.token)).status,200);
    assert.deepEqual(await roles(),{[current.userId]:'viewer',[userId]:'viewer',[otherId]:'admin'});
    const legacy=(await s.request('/workspaces','POST',s.bootstrap,{workspaceName:'Legacy fixture',displayName:'Old owner',password})).body;
    await invite(s,legacy);
    const legacyMember=await createMember(s,legacy);
    assert.equal((await s.request('/platform/admin-transfer','POST',s.platform,{workspaceId:legacy.workspaceId,userId:legacyMember})).status,404);
  }finally{await s.close();}
});

test('workerd: appointed directors gain and lose authority across linked devices',async()=>{
  const s=await setup();
  try{
    const owner=await s.owner(),group=await band(s,owner),userId=await createMember(s,owner);
    const first=(await accept(s,await inviteMember(s,owner,userId))).body;
    const code=await s.request('/devices/link','POST',first.session);
    const second=(await accept(s,code.body)).body;
    assert.equal((await s.request(`/bands/${group}/members`,'POST',owner.session,{userId})).status,200);
    const role=`/bands/${group}/members/${userId}`;
    assert.equal((await s.request(role,'PATCH',owner.session,{role:'director',expectedVersion:1})).status,200);
    for (const device of [first,second]) assert.equal(await policy(s,device.session,'key.write',group),200);
    assert.equal((await s.request(role,'PATCH',owner.session,{role:'member',expectedVersion:2})).status,200);
    for (const device of [first,second]) {
      assert.equal(await policy(s,device.session,'key.write',group),403);
      assert.equal((await s.request('/profile','GET',device.session)).status,200);
    }
  }finally{await s.close();}
});

test('workerd: platform member CRUD is scoped, versioned and audited',async()=>{
  const s=await setup();
  try{
    const owner=await s.owner(),collection=`/platform/workspaces/${owner.workspaceId}/members`;
    const key={'Idempotency-Key':crypto.randomUUID()};
    assert.equal((await s.request(collection,'POST',owner.session,{displayName:'Member'},key)).status,403);
    const created=await s.request(collection,'POST',s.platform,{displayName:'Member'},key);
    assert.equal(created.status,200);
    assert.deepEqual((await s.request(collection,'POST',s.platform,{displayName:'Member'},key)).body,created.body);
    const member=collection+'/'+created.body.userId;
    assert.equal((await s.request(member,'PATCH',s.platform,{displayName:'Renamed',expectedVersion:1})).status,200);
    assert.equal((await s.request(member,'PATCH',s.platform,{displayName:'Stale',expectedVersion:1})).status,409);
    const other=await s.request('/workspaces','POST',s.bootstrap,{workspaceName:'Other church',displayName:'Other admin',password});
    const foreign=`/platform/workspaces/${other.body.workspaceId}/members/${created.body.userId}`;
    assert.equal((await s.request(foreign,'DELETE',s.platform)).status,404);
    const linked=(await accept(s,await inviteMember(s,owner,created.body.userId))).body;
    assert.equal((await s.request(member,'DELETE',s.platform)).status,200);
    assert.equal((await s.request(member,'DELETE',s.platform)).status,200);
    assert.equal((await s.request('/profile','GET',linked.session)).status,401);
    assert.equal((await s.request(collection+'/'+owner.userId,'DELETE',s.platform)).status,409);
    const {rows}=await s.g.db.execute("SELECT action FROM platform_audit WHERE action LIKE 'member.%' ORDER BY sequence");
    assert.deepEqual(rows.map(row=>row.action),['member.create','member.update','member.delete']);
  }finally{await s.close();}
});
async function accept(s,inv){return s.request('/invitations/accept','POST',undefined,{token:inv.token,displayName:'Member',deviceLabel:'Synthetic tablet'});}
async function band(s,a){const b=await s.request('/bands','POST',a.session,{name:'Band'});assert.equal(b.status,200,JSON.stringify(b.body));return b.body.bandId;}
async function policy(s,session,action,band){const r=await(await s.mf.getWorker()).fetch('https://local.test/__policy',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({session,action,band})});return r.status;}

async function createMember(s,owner){
  const member=await s.request('/members','POST',owner.session,{displayName:'Synthetic member'},{'Idempotency-Key':crypto.randomUUID()});
  assert.equal(member.status,200);
  return member.body.userId;
}

async function inviteMember(s,owner,userId){
  const invitation=await s.request('/invitations','POST',owner.session,{userId});
  assert.equal(invitation.status,200,JSON.stringify(invitation.body));
  return invitation.body;
}

test('workerd: individual onboarding binds an existing profile without enumeration',async()=>{
  const s=await setup();
  try{
    const owner=await s.owner(),userId=await createMember(s,owner),otherId=await createMember(s,owner);
    const foreign=await s.request('/workspaces','POST',s.bootstrap,{workspaceName:'Other church',displayName:'Other admin',password});
    assert.equal(foreign.status,200);
    const foreignId=await createMember(s,foreign.body);
    assert.equal((await s.request('/invitations','POST',owner.session,{userId:foreignId})).status,403);
    assert.equal((await s.request('/invitations','POST',owner.session,{userId:owner.userId})).status,403);
    const roster=await s.request('/members','GET',owner.session);
    assert.equal(roster.body.members.find(member=>member.userId===userId).canInvite,true);
    assert.equal(roster.body.members.find(member=>member.userId===owner.userId).canInvite,false);
    const {token}=await inviteMember(s,owner,userId);
    const accept=fields=>s.request('/invitations/accept','POST',undefined,{token,deviceLabel:'Tablet',...fields});
    assert.equal((await s.request('/invitations/profiles','POST',undefined,{token})).status,401);
    const inspection=await s.request('/invitations/profiles','POST',undefined,{token,includeKind:true});
    assert.equal(inspection.status,200);
    assert.deepEqual(inspection.body,{kind:'individual',profiles:[]});
    assert.equal((await accept({profileId:otherId})).status,403);
    assert.equal((await accept({linkExisting:true})).status,403);
    const accepted=await accept({displayName:'Not a rename'});
    assert.equal(accepted.status,200);
    assert.equal(accepted.body.userId,userId);
    assert.equal(accepted.body.displayName,'Synthetic member');
    const profile=await s.request('/profile','GET',accepted.body.session);
    assert.equal(profile.body.displayName,'Synthetic member');
    assert.equal(profile.body.role,'viewer');
    const updatedRoster=await s.request('/members','GET',owner.session);
    assert.equal(updatedRoster.body.members.find(member=>member.userId===userId).canInvite,false);
    assert.equal((await s.request('/invitations','POST',owner.session,{})).status,400);
    assert.equal((await s.request('/invitations','POST',owner.session,{userId})).status,403);
  }finally{await s.close();}
});

test('workerd: individual onboarding rejects expired, revoked and concurrent reuse',async()=>{
  const s=await setup();
  try{
    const owner=await s.owner(),userId=await createMember(s,owner);
    const expired=await inviteMember(s,owner,userId),revoked=await inviteMember(s,owner,userId);
    const valid=await inviteMember(s,owner,userId),secondValid=await inviteMember(s,owner,userId);
    const accept=({token},deviceLabel='Tablet')=>s.request('/invitations/accept','POST',undefined,{token,deviceLabel});
    await s.g.db.execute({sql:'UPDATE invitations SET expires_at=0 WHERE token_hash=?',args:[expired.invitationId]});
    assert.equal((await s.request('/invitations/'+revoked.invitationId,'DELETE',owner.session)).status,200);
    assert.equal((await accept(expired)).status,401);
    assert.equal((await accept(revoked)).status,401);
    s.g.failAudit(true);
    assert.equal((await accept(valid)).status,500);
    s.g.failAudit(false);
    const results=await Promise.all([accept(valid),accept(valid,'Phone')]);
    assert.deepEqual(results.map(r=>r.status).sort(),[200,401]);
    assert.equal((await accept(valid,'Forwarded link')).status,401);
    assert.equal((await accept(secondValid)).status,401);
    for(const table of ['devices','sessions']){
      const {rows}=await s.g.db.execute({sql:`SELECT count(*) AS total FROM ${table} WHERE user_id=?`,args:[userId]});
      assert.equal(Number(rows[0].total),1);
    }
  }finally{await s.close();}
});

test('workerd: perfiles creados sin dispositivo se seleccionan por invitación de iglesia sin elevar privilegios',async()=>{
  const s=await setup();
  try{
    const owner=await s.owner(),group=await band(s,owner);
    const operation=crypto.randomUUID();
    const created=await s.request('/members','POST',owner.session,{displayName:'John Doe'},{'Idempotency-Key':operation});
    assert.equal(created.status,200);const user=created.body.userId;
    assert.equal((await s.request('/members','POST',owner.session,{displayName:'John Doe'},{'Idempotency-Key':operation})).body.userId,user);
    assert.equal((await s.request('/members','POST',undefined,{displayName:'Intruso'})).status,401);
    assert.equal((await s.request(`/bands/${group}/members`,'POST',owner.session,{userId:user})).status,200);
    const inv=await invite(s,owner,group);
    const list=await s.request('/invitations/profiles','POST',undefined,{token:inv.token});
    assert.equal(list.status,200);assert(list.body.profiles.some(p=>p.userId===user));
    assert(!list.body.profiles.some(p=>p.userId===owner.userId));
    const forbidden=await s.request('/invitations/accept','POST',undefined,{token:inv.token,displayName:'Owner',deviceLabel:'Tablet',profileId:owner.userId});
    assert.equal(forbidden.status,403);
    assert.equal((await s.request('/invitations/accept','POST',undefined,{token:inv.token,displayName:'Otro',deviceLabel:'Tablet',profileId:crypto.randomUUID()})).status,403);
    const other=await s.request('/workspaces','POST',s.bootstrap,{workspaceName:'Otra iglesia',displayName:'Otra dueña',password});assert.equal(other.status,200);
    assert.equal((await s.request('/admin/reinforce','POST',other.body.session,{password})).status,200);
    const foreign=await s.request('/members','POST',other.body.session,{displayName:'Perfil de otra iglesia'},{'Idempotency-Key':crypto.randomUUID()});assert.equal(foreign.status,200);
    assert.equal((await s.request('/invitations/accept','POST',undefined,{token:inv.token,displayName:'Otro',deviceLabel:'Tablet',profileId:foreign.body.userId})).status,403);
    const accepted=await s.request('/invitations/accept','POST',undefined,{token:inv.token,displayName:'John Doe',deviceLabel:'Tablet',profileId:user});
    assert.equal(accepted.status,200);assert.equal(accepted.body.userId,user);
    assert.equal((await s.request('/profile','GET',accepted.body.session)).body.userId,user);
    assert.equal((await s.request('/devices/link','POST',accepted.body.session,{})).status,200);
    assert.equal((await s.request(`/members/${user}`,'PATCH',owner.session,{role:'admin',expectedVersion:1})).status,200);
    assert.equal((await s.request('/profile','GET',accepted.body.session)).status,401);
    assert.equal((await s.request('/invitations/profiles','POST',undefined,{token:inv.token})).status,401);
    assert.equal((await s.g.db.execute({sql:'SELECT count(*) AS n FROM users WHERE id=?',args:[user]})).rows[0].n,1);
    const expired=await invite(s,owner,group);await s.g.db.execute({sql:'UPDATE invitations SET expires_at=1 WHERE token_hash=?',args:[sha(expired.token)]});
    assert.equal((await s.request('/invitations/profiles','POST',undefined,{token:expired.token})).status,401);
    const second=await s.request('/members','POST',owner.session,{displayName:'Miembro dos'},{'Idempotency-Key':crypto.randomUUID()});assert.equal(second.status,200);
    assert.equal((await s.request(`/bands/${group}/members`,'POST',owner.session,{userId:second.body.userId})).status,200);
    const secondInvite=await invite(s,owner,group);
    const secondSession=await s.request('/invitations/accept','POST',undefined,{token:secondInvite.token,displayName:'Miembro dos',deviceLabel:'Otro',profileId:second.body.userId});assert.equal(secondSession.status,200);
    assert.equal((await s.request(`/bands/${group}/members/${second.body.userId}`,'PATCH',owner.session,{role:'director',expectedVersion:1})).status,200);
    assert.equal((await s.request('/profile','GET',secondSession.body.session)).status,401);
  }finally{await s.close();}
});

test('workerd: invitation races, expiration, revocation and transactional rollback preserve recoverability',async()=>{
  const s=await setup();
  try{
    const a=await s.owner(),b=await band(s,a),inv=await invite(s,a,b);
    const race=await Promise.all([accept(s,inv),accept(s,inv)]);
    assert.deepEqual(race.map(r=>r.status).sort(),[200,401]);
    assert.equal((await s.g.db.execute('SELECT count(*) AS n FROM users')).rows[0].n,2);
    const expired=await invite(s,a,b);await s.g.db.execute({sql:'UPDATE invitations SET expires_at=1 WHERE token_hash=?',args:[sha(expired.token)]});assert.equal((await accept(s,expired)).status,401);
    const revoked=await invite(s,a,b);assert.equal((await s.request('/invitations/'+revoked.invitationId,'DELETE',a.session)).status,200);assert.equal((await accept(s,revoked)).status,401);
    const retry=await invite(s,a,b);
    s.g.failAudit(true);assert.equal((await accept(s,retry)).status,500);s.g.failAudit(false);
    assert.equal((await s.g.db.execute({sql:'SELECT consumed_at FROM invitations WHERE token_hash=?',args:[sha(retry.token)]})).rows[0].consumed_at,null);
    assert.equal((await s.g.db.execute('SELECT count(*) AS n FROM users')).rows[0].n,2);
    assert.equal((await accept(s,retry)).status,200);
    assert.deepEqual((await s.g.db.execute('PRAGMA foreign_key_check')).rows,[]);
  }finally{await s.close();}
});

test('workerd: band member collaboration does not grant director, global key, administration or foreign church access',async()=>{
  const s=await setup();
  try{
    const a=await s.owner(),b=await band(s,a),otherBand=await band(s,a);
    const member=(await accept(s,await invite(s,a,b))).body;
    const other=(await accept(s,await invite(s,a))).body;
    assert.deepEqual((await s.request('/bands','GET',member.session)).body.bands.map(band=>band.id),[b]);
    const roster=(await s.request('/bands','GET',member.session)).body.bands[0].members;
    assert.deepEqual(roster.map(person=>person.userId).sort(),[a.userId,member.userId].sort());
    for(const person of roster)assert.deepEqual(Object.keys(person).sort(),['displayName','userId']);
    assert.deepEqual((await s.request('/bands','GET',other.session)).body.bands,[]);
    assert.equal((await s.request('/bands','GET',a.session)).body.bands.length,2);
    assert.equal((await s.request('/bands','GET',secret())).status,401);
    const path='/bands/'+b+'/members';
    assert.equal((await s.request(path,'POST',member.session,{userId:other.userId})).status,200);
    assert.equal((await s.request(path+'/'+a.userId,'DELETE',member.session)).status,403);
    assert.equal((await s.request(path+'/'+other.userId,'PATCH',member.session,{role:'director',expectedVersion:1})).status,403);
    assert.equal((await s.request('/members/'+member.userId,'PATCH',member.session,{role:'admin',expectedVersion:1})).status,403);
    assert.equal((await s.request('/bands/'+otherBand+'/members','POST',member.session,{userId:other.userId})).status,403);
    for(const action of ['setlist.write','setlist.publish'])assert.equal(await policy(s,member.session,action,b),200);
    for(const action of ['key.write','approve','purge'])assert.equal(await policy(s,member.session,action,b),403);
    assert.equal(await policy(s,a.session,'approve'),200); // Self-approval is not excluded by policy.
    assert.equal((await s.request(path+'/'+other.userId,'PATCH',a.session,{role:'director',expectedVersion:1})).status,200);
    assert.equal(await policy(s,other.session,'key.write',b),200);
    assert.equal((await s.request(path+'/'+other.userId,'DELETE',member.session)).status,403);
    const stale=await invite(s,member,b);
    assert.equal((await s.request(path+'/'+member.userId,'DELETE',a.session)).status,200);
    assert.equal((await accept(s,stale)).status,401);
    assert.equal(await policy(s,member.session,'setlist.publish',b),403);
    const workspace=crypto.randomUUID(),user=crypto.randomUUID(),device=crypto.randomUUID(),foreign=secret();
    await s.g.db.batch([
      {sql:'INSERT INTO workspaces(id,name) VALUES (?,?)',args:[workspace,'Other church']},
      {sql:'INSERT INTO users(id,display_name) VALUES (?,?)',args:[user,'Foreign']},
      {sql:"INSERT INTO workspace_members(workspace_id,user_id,role) VALUES (?,?,'viewer')",args:[workspace,user]},
      {sql:'INSERT INTO devices(id,user_id,label) VALUES (?,?,?)',args:[device,user,'Foreign']},
      {sql:'INSERT INTO sessions(token_hash,workspace_id,user_id,device_id,expires_at) VALUES (?,?,?,?,?)',args:[sha(foreign),workspace,user,device,Date.now()+60000]},
    ],'write');
    assert.equal((await s.request(path,'POST',a.session,{userId:user})).status,404);
    assert.equal((await s.request(path,'POST',foreign,{userId:other.userId})).status,403);
    assert.equal((await s.request('/sessions/'+a.deviceId,'DELETE',foreign)).status,404);
    assert.equal(await policy(s,foreign,'setlist.publish',b),403);
    assert.equal((await s.request('/audit','GET',foreign)).status,403);
  }finally{await s.close();}
});

test('workerd: password abuse limits, expired step-up, credential enrollment/change and protected administrator',async()=>{
  const s=await setup();
  try{
    const a=await s.owner();
    await s.g.db.execute({sql:'UPDATE sessions SET reinforced_until=1 WHERE token_hash=?',args:[sha(a.session)]});
    assert.equal((await s.request('/recovery/codes','POST',a.session)).body.code,'REAUTH_REQUIRED');
    // Owner's previous successful step-up counts as an attempt in this window.
    for(let i=0;i<4;i++)assert.equal((await s.request('/admin/reinforce','POST',a.session,{password:'incorrect synthetic password'})).status,401);
    assert.equal((await s.request('/admin/reinforce','POST',a.session,{password})).status,429);
    await s.g.db.execute('UPDATE auth_rate_limits SET window_start=1');
    assert.equal((await s.request('/admin/reinforce','POST',a.session,{password})).status,200);
    assert.equal((await s.request('/members/'+a.userId,'PATCH',a.session,{role:'viewer',expectedVersion:1})).status,403);
    const member=(await accept(s,await invite(s,a))).body;
    assert.equal((await s.request('/members/'+member.userId,'PATCH',a.session,{role:'admin',expectedVersion:1})).status,200);
    assert.equal((await s.request('/admin/password','PUT',member.session,{password:'new synthetic password for admin'})).status,200);
    assert.equal((await s.request('/profile','GET',member.session)).status,401);
    const login=await s.request('/admin/login','POST',undefined,{userId:member.userId,workspaceId:member.workspaceId,password:'new synthetic password for admin',deviceLabel:'Admin'});assert.equal(login.status,200);
    assert.equal((await s.request('/admin/password','PUT',login.body.session,{password})).body.code,'REAUTH_REQUIRED');
    assert.equal((await s.request('/admin/reinforce','POST',login.body.session,{password:'new synthetic password for admin'})).status,200);
    assert.equal((await s.request('/admin/password','PUT',login.body.session,{password})).status,200);
    assert.equal((await s.request('/profile','GET',login.body.session)).status,401);
    const audit=JSON.stringify((await s.request('/audit','GET',a.session)).body);
    assert(!audit.includes(password));assert(!audit.includes(a.session));assert(!audit.includes(sha(a.session)));
    const newSession=(await s.request('/admin/login','POST',undefined,{userId:a.userId,workspaceId:a.workspaceId,password,deviceLabel:'Other'})).body.session;
    await s.g.db.execute({sql:'UPDATE devices SET revoked_at=1 WHERE id=?',args:[a.deviceId]});
    assert.equal((await s.request('/profile','GET',a.session)).status,401);
    await s.g.db.execute({sql:'UPDATE sessions SET expires_at=1 WHERE token_hash=?',args:[sha(newSession)]});
    assert.equal((await s.request('/profile','GET',newSession)).status,401);
  }finally{await s.close();}
});

test('workerd: owner recovery codes are single-use, atomic, revoke sessions and require step-up to rotate',async()=>{
  const s=await setup();
  try{
    const a=await s.owner();
    const codes=await s.request('/recovery/codes','POST',a.session);assert.equal(codes.status,200);assert.equal(codes.body.codes.length,10);
    const stored=JSON.stringify((await s.g.db.execute('SELECT * FROM recovery_codes')).rows);assert(!stored.includes(codes.body.codes[0]));
    const payload={userId:a.userId,code:codes.body.codes[0],password:'recovered synthetic password'};
    s.g.failAudit(true);assert.equal((await s.request('/recovery/code','POST',undefined,payload)).status,500);s.g.failAudit(false);
    assert.equal((await s.request('/profile','GET',a.session)).status,200);
    const race=await Promise.all([s.request('/recovery/code','POST',undefined,payload),s.request('/recovery/code','POST',undefined,payload)]);
    assert.equal(race.filter(r=>r.status===200).length,1);
    assert(race.every(r=>[200,401,429].includes(r.status)));
    assert.equal((await s.request('/profile','GET',a.session)).status,401);
    assert.equal((await s.request('/recovery/code','POST',undefined,payload)).status,401);
    const login=await s.request('/admin/login','POST',undefined,{userId:a.userId,workspaceId:a.workspaceId,password:payload.password,deviceLabel:'Recovered'});assert.equal(login.status,200);
    assert.equal((await s.request('/recovery/codes','POST',login.body.session)).body.code,'REAUTH_REQUIRED');
  }finally{await s.close();}
});

test('workerd: real passkey registration/recovery rejects wrong origin, RP, UV, replay, counter and revoked credential',async()=>{
  const s=await setup();
  try{
    const a=await s.owner(),auth=await authenticator(a.userId);
    const start=await s.request('/passkeys/options','POST',a.session);assert.equal(start.status,200,JSON.stringify(start.body));
    const registration={challengeId:start.body.challengeId,response:auth.register(start.body.options.challenge)};
    assert.equal((await s.request('/passkeys/verify','POST',a.session,{...registration,response:auth.register(start.body.options.challenge,{uv:false})})).status,401);
    assert.equal((await s.request('/passkeys/verify','POST',a.session,registration)).status,200);
    assert.equal((await s.request('/passkeys/verify','POST',a.session,registration)).status,401);
    const missing=await s.request('/recovery/options','POST',undefined,{userId:crypto.randomUUID()});
    const options=await s.request('/recovery/options','POST',undefined,{userId:a.userId});assert.equal(options.status,200);
    assert.deepEqual(Object.keys(missing.body).sort(),Object.keys(options.body).sort());
    assert.deepEqual(options.body.options.allowCredentials,[]);
    const payload={challengeId:options.body.challengeId,password:'passkey recovered synthetic password'};
    for(const attack of [{origin:'https://evil.test'},{rp:'evil.test'},{uv:false}]){
      assert.equal((await s.request('/recovery/passkey','POST',undefined,{...payload,response:auth.authenticate(options.body.options.challenge,attack)})).status,401);
    }
    const valid={...payload,response:auth.authenticate(options.body.options.challenge)};
    assert.equal((await s.request('/recovery/passkey','POST',undefined,valid)).status,200);
    assert.equal((await s.request('/profile','GET',a.session)).status,401);
    assert.equal((await s.request('/recovery/passkey','POST',undefined,valid)).status,401);
    const next=await s.request('/recovery/options','POST',undefined,{userId:a.userId});
    const replay={challengeId:next.body.challengeId,password,response:auth.authenticate(next.body.options.challenge,{counter:1})};
    assert.equal((await s.request('/recovery/passkey','POST',undefined,replay)).status,401);
    // Reset only the synthetic time window to exercise revoked-key validation independently.
    await s.g.db.execute('UPDATE auth_rate_limits SET window_start=1');
    await s.g.db.execute({sql:'UPDATE passkeys SET revoked_at=1 WHERE id=?',args:[auth.id]});
    assert.equal((await s.request('/recovery/passkey','POST',undefined,{...replay,response:auth.authenticate(next.body.options.challenge,{counter:2})})).status,401);
    const login=await s.request('/admin/login','POST',undefined,{userId:a.userId,workspaceId:a.workspaceId,password:payload.password,deviceLabel:'Recovered by passkey'});assert.equal(login.status,200);
  }finally{await s.close();}
});

test('workerd: members link devices without duplicate identities or PIN, revocation is immediate',async()=>{
  const s=await setup();
  try{
    const a=await s.owner(),member=(await accept(s,await invite(s,a))).body;
    assert.equal((await s.request('/profile','PATCH',member.session,{displayName:'x',pin:'123456'})).status,400);
    const link=await s.request('/devices/link','POST',member.session);assert.equal(link.status,200);
    const linked=await accept(s,link.body);assert.equal(linked.status,200);assert.equal(linked.body.userId,member.userId);
    assert.notEqual(linked.body.deviceId,member.deviceId);
    assert.notEqual(linked.body.session,member.session);
    for (const active of [member,linked.body]){
      const {status,body}=await s.request('/sessions','GET',active.session);
      assert.equal(status,200);
      assert.deepEqual(body.devices.filter(device=>device.current).map(device=>device.id),[active.deviceId]);
      assert.deepEqual(Object.keys(body.devices[0]).sort(),['current','id','label','revoked_at']);
    }
    assert.equal((await s.g.db.execute('SELECT count(*) AS n FROM users')).rows[0].n,2);
    assert.equal((await s.request('/sessions/'+linked.body.deviceId,'DELETE',member.session)).status,200);
    assert.equal((await s.request('/profile','GET',linked.body.session)).status,401);
    assert.equal((await s.request('/profile','GET',member.session)).status,200);
    assert.equal((await accept(s,link.body)).status,401);
    const roles=(await s.g.db.execute({sql:'SELECT role FROM workspace_members WHERE user_id=?',args:[member.userId]})).rows;
    assert.deepEqual(roles.map(r=>r.role),['viewer']);
  }finally{await s.close();}
});

test('workerd: individual profiles link successive devices without losing session restrictions',async()=>{
  const s=await setup();
  try{
    const owner=await s.owner(),userId=await createMember(s,owner);
    const first=(await accept(s,await inviteMember(s,owner,userId))).body;
    const issue=async source=>{
      const result=await s.request('/devices/link','POST',source.session);
      assert.equal(result.status,200);
      return result.body;
    };
    const secondCode=await issue(first);
    assert.deepEqual((await s.request('/invitations/profiles','POST',undefined,{token:secondCode.token,includeKind:true})).body,{kind:'device',profiles:[]});
    const second=(await accept(s,secondCode)).body;
    assert.equal((await accept(s,secondCode)).status,401);
    const third=(await accept(s,await issue(second))).body;
    const all=[first,second,third];
    assert.equal(new Set(all.map(device=>device.deviceId)).size,3);
    assert.equal(new Set(all.map(device=>device.session)).size,3);
    assert(all.every(device=>device.userId===userId));
    assert.equal((await s.g.db.execute('SELECT count(*) AS n FROM selected_profile_sessions')).rows[0].n,3);
    const unused=await issue(second);
    assert.equal((await s.request('/sessions/'+second.deviceId,'DELETE',first.session)).status,200);
    assert.equal((await accept(s,unused)).status,401);
    assert.equal((await s.request('/profile','GET',first.session)).status,200);
    assert.equal((await s.request('/profile','GET',third.session)).status,200);
    const path=`/platform/workspaces/${owner.workspaceId}/members/${userId}/devices`;
    assert.equal((await s.request(path,'GET',owner.session)).status,403);
    assert.equal((await s.request(path+'/'+third.deviceId,'DELETE',owner.session)).status,403);
    const listing=await s.request(path,'GET',s.platform);
    assert.equal(listing.status,200);
    assert.equal(listing.body.devices.length,3);
    assert.deepEqual(Object.keys(listing.body.devices[0]).sort(),['active','id','label']);
    assert.equal((await s.request(path+'/'+owner.deviceId,'DELETE',s.platform)).status,404);
    for(let attempt=0;attempt<2;attempt++) assert.equal((await s.request(path+'/'+third.deviceId,'DELETE',s.platform)).status,200);
    assert.equal((await s.request('/profile','GET',third.session)).status,401);
    assert.equal((await s.request('/profile','GET',first.session)).status,200);
    const audit=await s.g.db.execute("SELECT count(*) AS n FROM platform_audit WHERE action='device.sessions.revoke'");
    assert.equal(Number(audit.rows[0].n),1);
  }finally{await s.close();}
});

test('workerd: last legacy administrator, stale versions, membership revocation and strict bounded input',async()=>{
  const s=await setup();
  try{
    const workspace=crypto.randomUUID(),user=crypto.randomUUID(),device=crypto.randomUUID(),session=secret();
    await s.g.db.batch([
      {sql:'INSERT INTO workspaces(id,name) VALUES (?,?)',args:[workspace,'Legacy tenant without owner assignment']},
      {sql:'INSERT INTO users(id,display_name) VALUES (?,?)',args:[user,'Legacy admin']},
      {sql:"INSERT INTO workspace_members(workspace_id,user_id,role) VALUES (?,?,'admin')",args:[workspace,user]},
      {sql:'INSERT INTO devices(id,user_id,label) VALUES (?,?,?)',args:[device,user,'Legacy']},
      {sql:'INSERT INTO sessions(token_hash,workspace_id,user_id,device_id,expires_at,reinforced_until) VALUES (?,?,?,?,?,?)',args:[sha(session),workspace,user,device,Date.now()+60000,Date.now()+60000]},
    ],'write');
    assert.equal((await s.request('/members/'+user,'PATCH',session,{role:'viewer',expectedVersion:2})).status,409);
    assert.equal((await s.request('/members/'+user,'PATCH',session,{role:'viewer',expectedVersion:1})).status,409);
    assert.equal((await s.request('/profile','GET',session)).body.role,'admin');
    assert.equal((await s.request('/profile','PATCH',session,{displayName:'x'.repeat(17000)})).status,400);
    const raw=await(await s.mf.getWorker()).fetch('https://api.proyecta.test/v1/profile',{method:'PATCH',headers:{Authorization:'Bearer '+session,'Content-Type':'application/json'},body:'{bad json'});assert.equal(raw.status,400);await raw.text();
    const evilId=await s.request("/members/';DROP TABLE users;--",'PATCH',session,{role:'viewer',expectedVersion:1});assert.equal(evilId.status,400);
    assert.equal((await s.g.db.execute('SELECT count(*) AS n FROM users')).rows[0].n,1);
    // Closed bootstrap must not silently attach an owner to a legacy tenant.
    assert.equal((await s.request('/bootstrap','POST',s.bootstrap,{displayName:'x',workspaceName:'x',password})).status,409);
    const memberUser=crypto.randomUUID(),memberDevice=crypto.randomUUID(),memberSession=secret();
    await s.g.db.batch([
      {sql:'INSERT INTO users(id,display_name) VALUES (?,?)',args:[memberUser,'Revoked member']},
      {sql:"INSERT INTO workspace_members(workspace_id,user_id,role) VALUES (?,?,'viewer')",args:[workspace,memberUser]},
      {sql:'INSERT INTO devices(id,user_id,label) VALUES (?,?,?)',args:[memberDevice,memberUser,'Revoked']},
      {sql:'INSERT INTO sessions(token_hash,workspace_id,user_id,device_id,expires_at) VALUES (?,?,?,?,?)',args:[sha(memberSession),workspace,memberUser,memberDevice,Date.now()+60000]},
    ],'write');
    assert.equal((await s.request('/profile','GET',memberSession)).status,200);
    await s.g.db.execute({sql:"UPDATE workspace_members SET deleted_at='synthetic' WHERE workspace_id=? AND user_id=?",args:[workspace,memberUser]});
    assert.equal((await s.request('/profile','GET',memberSession)).status,401);
  }finally{await s.close();}
});

test('workerd: API writes reuse operation registry; lost-response retry binds actor/hash and commits feed atomically',async()=>{
  const s=await setup();
  try{
    const a=await s.owner(),operation=crypto.randomUUID(),headers={'Idempotency-Key':operation};
    s.g.failAudit(true);
    assert.equal((await s.request('/bands','POST',a.session,{name:'Idempotent'},headers)).status,500);
    s.g.failAudit(false);
    assert.equal((await s.g.db.execute({sql:'SELECT count(*) AS n FROM sync_operations WHERE id=?',args:[operation]})).rows[0].n,0);
    const first=await s.request('/bands','POST',a.session,{name:'Idempotent'},headers);assert.equal(first.status,200);
    const retry=await s.request('/bands','POST',a.session,{name:'Idempotent'},headers);assert.equal(retry.status,200);assert.deepEqual(retry.body,first.body);
    assert.equal((await s.g.db.execute('SELECT count(*) AS n FROM bands')).rows[0].n,1);
    assert.equal((await s.g.db.execute({sql:'SELECT count(*) AS n FROM sync_changes WHERE operation_id=?',args:[operation]})).rows[0].n,1);
    assert.equal((await s.request('/bands','POST',a.session,{name:'Different'},headers)).status,409);
    const other=(await accept(s,await invite(s,a))).body;
    // Independent authorized administrator fixture: same operation ID cannot change actor.
    await s.g.db.execute({sql:"UPDATE workspace_members SET role='admin' WHERE user_id=?",args:[other.userId]});
    await s.g.db.execute({sql:'UPDATE sessions SET reinforced_until=? WHERE token_hash=?',args:[Date.now()+60000,sha(other.session)]});
    assert.equal((await s.request('/bands','POST',other.session,{name:'Idempotent'},headers)).status,409);
    assert.equal((await s.request('/sessions/current','DELETE',a.session)).status,200);
    assert.equal((await s.request('/bands','POST',a.session,{name:'Idempotent'},headers)).status,401);
  }finally{await s.close();}
});

function proposal(songId=crypto.randomUUID()){
  return {id:crypto.randomUUID(),action:'song.propose',entityId:crypto.randomUUID(),baseVersion:0,document:{baseRevision:null,song:{id:songId,title:'Synthetic',author:'Test',slides:[{id:crypto.randomUUID(),body:'Text',imagePath:null,label:'',chordsBody:''}],chords:''}}};
}
async function operations(s,a,ops){return s.request('/sync/operations','POST',a.session,{operations:ops});}
function officialOperation(song=proposal().document.song,baseVersion=0,baseRevision=null){
  return action('song.sync',song.id,baseVersion,{song,baseRevision});
}
async function seedProposal(s,actor,op=proposal()){
  await s.g.db.execute({sql:'INSERT INTO song_proposals(workspace_id,id,song_id,base_revision,author_user_id,song_json) VALUES (?,?,?,?,?,?)',
    args:[actor.workspaceId,op.entityId,op.document.song.id,op.document.baseRevision,actor.userId,JSON.stringify(op.document.song)]});
  return op;
}

test('workerd sync: transactional batches, concurrent replay, lost responses and authorization before replay',async()=>{
  const s=await setup();try{
    const a=await s.owner(),op=officialOperation();
    const results=await Promise.all([operations(s,a,[op]),operations(s,a,[op])]);
    assert(results.every(r=>r.status===200),JSON.stringify(results));assert.deepEqual(results[0].body,results[1].body);
    assert.equal((await s.g.db.execute('SELECT count(*) AS n FROM songs')).rows[0].n,1);
    assert.equal((await s.g.db.execute('SELECT count(*) AS n FROM sync_changes')).rows[0].n,1);
    assert.equal((await operations(s,a,[{...op,document:{...op.document,song:{...op.document.song,title:'Different'}}}])).status,409);
    const one=officialOperation(),invalid={...officialOperation(),action:'song.upsert'};
    assert.equal((await operations(s,a,[one,invalid])).status,400);
    assert.equal((await s.g.db.execute('SELECT count(*) AS n FROM songs')).rows[0].n,1);
    s.g.failAudit(true);assert.equal((await operations(s,a,[one])).status,500);s.g.failAudit(false);
    assert.equal((await operations(s,a,[one])).status,200);
    const member=(await accept(s,await invite(s,a))).body,own=officialOperation();
    assert.equal((await operations(s,a,[action('catalog.projector',member.userId,0,{enabled:true})])).status,200);
    assert.equal((await operations(s,member,[own])).status,200);
    await s.g.db.execute({sql:'UPDATE workspace_members SET deleted_at=?,version=version+1 WHERE workspace_id=? AND user_id=?',args:[new Date().toISOString(),a.workspaceId,member.userId]});
    assert.equal((await operations(s,member,[own])).status,401);
  }finally{await s.close();}
});

test('workerd sync: consistent snapshot, cursor scope isolation, tampering and newly granted visibility',async()=>{
  const s=await setup();try{
    const a=await s.owner(),b=await band(s,a),member=(await accept(s,await invite(s,a))).body;
    const initial=await s.request('/sync/snapshot','GET',a.session);assert.equal(initial.status,200);assert(initial.body.complete);
    const op=officialOperation();assert.equal((await operations(s,a,[op])).status,200);
    const delta=await s.request('/sync/changes?cursor='+encodeURIComponent(initial.body.cursor),'GET',a.session);assert.equal(delta.status,200);assert.equal(delta.body.documents.length,1);
    assert.equal(delta.body.documents[0].entityType,'song');
    assert.equal((await s.request('/sync/changes?cursor='+encodeURIComponent(delta.body.cursor)+'x','GET',a.session)).status,409);
    assert.equal((await s.request('/sync/changes?cursor='+encodeURIComponent(delta.body.cursor),'GET',member.session)).status,409);
    assert.equal((await s.request('/sync/snapshot?bandId='+b,'GET',member.session)).status,403);
    const old=(await s.request('/sync/snapshot','GET',member.session)).body.cursor;
    assert.equal((await s.request(`/bands/${b}/members`,'POST',a.session,{userId:member.userId})).status,200);
    assert.equal((await s.request('/sync/changes?cursor='+encodeURIComponent(old),'GET',member.session)).body.code,'CURSOR_RESET');
    assert.equal((await s.request('/sync/snapshot?bandId='+b,'GET',member.session)).status,200);
    const second=await setup();try{const other=await second.owner();assert.equal((await second.request('/sync/changes?cursor='+encodeURIComponent(delta.body.cursor),'GET',other.session)).status,409);}finally{await second.close();}
  }finally{await s.close();}
});

test('workerd: shared Rust/TS song boundary fixtures',async()=>{
 const s=await setup();try{
  const fixtures=JSON.parse(await readFile(new URL('../../../contracts/fixtures/songs.json',import.meta.url),'utf8'));
  for(const f of fixtures){const r=await(await s.mf.getWorker()).fetch('https://local.test/__validate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(f.song)});assert.equal((await r.json()).valid,f.valid,f.name);}
 }finally{await s.close();}
});

test('workerd sync: page watermark rejects mixed snapshots, no proposal data crosses bands',async()=>{
 const s=await setup();try{
  const a=await s.owner();
  for(let n=0;n<6;n++){const batch=Array.from({length:20},()=>officialOperation());assert.equal((await operations(s,a,batch)).status,200);}
  const first=await s.request('/sync/snapshot','GET',a.session);assert.equal(first.body.complete,false);assert.equal(first.body.documents.length,100);
  assert.equal((await operations(s,a,[officialOperation()])).status,200);
  assert.equal((await s.request('/sync/snapshot?cursor='+encodeURIComponent(first.body.cursor),'GET',a.session)).body.code,'CURSOR_RESET');
  const restart=await s.request('/sync/snapshot','GET',a.session);
  const last=await s.request('/sync/snapshot?cursor='+encodeURIComponent(restart.body.cursor),'GET',a.session);assert.equal(last.status,200);assert.equal(last.body.complete,true);assert.equal(last.body.documents.length,21);
 }finally{await s.close();}
});
function action(action,entityId,baseVersion,document={}){return {id:crypto.randomUUID(),action,entityId,baseVersion,document};}
test('workerd: church administrator directs groups without a band membership',async()=>{
  const s=await setup();
  try{
    const owner=await s.owner(),assignedBand=await band(s,owner),unassignedBand=crypto.randomUUID();
    await s.g.db.execute({sql:'INSERT INTO bands(workspace_id,id,name) VALUES (?,?,?)',
      args:[owner.workspaceId,unassignedBand,'Grupo sin asignación explícita']});
    const director=(await accept(s,await invite(s,owner,assignedBand))).body;
    const role=await s.request(`/bands/${assignedBand}/members/${director.userId}`,'PATCH',owner.session,{role:'director',expectedVersion:1});
    assert.equal(role.status,200);
    const foreign=await s.request('/workspaces','POST',s.bootstrap,{workspaceName:'Foreign',displayName:'Foreign owner',password});
    assert.equal(foreign.status,200);
    const songId=await official(s,owner);
    const operation=action('setlist.write',crypto.randomUUID(),0,{
      bandId:unassignedBand,name:'Repertorio de prueba',date:'',
      entries:[{id:crypto.randomUUID(),songId,revision:1,proposalId:null,targetKey:'G'}],
    });
    for (const actor of [director,foreign.body]){
      assert.equal((await s.request('/sync/snapshot?bandId='+unassignedBand,'GET',actor.session)).status,403);
      assert.equal((await operations(s,actor,[operation])).status,403);
    }
    assert.equal((await s.request('/sync/snapshot?bandId='+unassignedBand,'GET',owner.session)).status,200);
    assert.equal((await operations(s,owner,[operation])).status,200);
    assert.equal(await policy(s,director.session,'key.write',assignedBand),200);
  }finally{await s.close();}
});
async function official(s,a){const op=officialOperation();assert.equal((await operations(s,a,[op])).status,200);return op.entityId;}

test('workerd songbook: legacy proposals are read-only with explicit reuse and protected trash and purge',async()=>{
 const s=await setup();try{
  const a=await s.owner(),op=await seedProposal(s,a);
  assert.equal((await operations(s,a,[proposal()])).body.code,'HISTORICAL_READ_ONLY');
  assert.equal((await operations(s,a,[action('proposal.decide',op.entityId,1,{decision:'approve',autoApprove:true})])).body.code,'HISTORICAL_READ_ONLY');
  const historical=await s.request('/sync/snapshot','GET',a.session);
  assert.deepEqual(historical.body.documents.find(d=>d.entityType==='proposal').document.song,op.document.song);
  assert.equal((await operations(s,a,[officialOperation(op.document.song)])).status,200);
  assert.equal((await s.g.db.execute("SELECT count(*) AS n FROM audit_events WHERE action='song.sync'")).rows[0].n,1);
  const songId=op.document.song.id;
  const edits=Array.from({length:2},()=>({...proposal(songId),baseVersion:1,document:{baseRevision:1,song:{...op.document.song,title:crypto.randomUUID()}}}));
  for(const edit of edits)await seedProposal(s,a,edit);
  const race=await Promise.all(edits.map(e=>operations(s,a,[officialOperation(e.document.song,1,1)])));assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
  assert.equal((await s.g.db.execute('SELECT count(*) AS n FROM song_revisions')).rows[0].n,2);
  assert.equal((await s.g.db.execute('SELECT count(*) AS n FROM proposal_decisions')).rows[0].n,0);
  const member=(await accept(s,await invite(s,a))).body;
  assert.equal((await operations(s,member,[action('song.trash',songId,2)])).status,403);
  assert.equal((await operations(s,a,[action('song.trash',songId,2)])).status,200);
  assert.equal((await operations(s,a,[action('song.restore',songId,3)])).status,200);
  assert.equal((await operations(s,a,[action('song.trash',songId,4)])).status,200);
  assert.equal((await operations(s,a,[action('song.purge',songId,5)])).body.code,'HISTORY_PROTECTED');
  const unreferenced=await official(s,a);
  assert.equal((await s.request('/sync/catalog/'+unreferenced,'GET',a.session)).status,200);
  assert.equal((await operations(s,a,[action('song.trash',unreferenced,1)])).status,200);
  const purge=action('song.purge',unreferenced,2);
  s.g.failAudit(true);assert.equal((await operations(s,a,[purge])).status,500);s.g.failAudit(false);
  assert.equal((await operations(s,a,[purge])).status,200);
  assert.equal((await operations(s,a,[purge])).status,200);
  assert.equal((await s.g.db.execute({sql:'SELECT count(*) AS n FROM songs WHERE id=?',args:[unreferenced]})).rows[0].n,0);
  assert.equal((await operations(s,a,[officialOperation(proposal(unreferenced).document.song)])).body.code,'HISTORY_PROTECTED');
  assert.equal((await s.g.db.execute('SELECT count(*) AS n FROM song_purge_guard')).rows[0].n,0);
 }finally{await s.close();}
});

test('workerd collaboration: member versioned publishing fixes order/repetitions/revisions; pending proposals and key escalation denied',async()=>{
 const s=await setup();try{
  const a=await s.owner(),b=await band(s,a),songId=await official(s,a),member=(await accept(s,await invite(s,a,b))).body;
  const setlist=crypto.randomUUID(),entries=Array.from({length:2},()=>({id:crypto.randomUUID(),songId,revision:1,proposalId:null,targetKey:null}));
  const write=action('setlist.write',setlist,0,{bandId:b,name:'Set',date:'2026-12-10',entries});
  assert.equal((await operations(s,member,[write])).status,200);
  assert.equal((await operations(s,member,[action('setlist.write',setlist,1,{...write.document,entries:[{...entries[0],targetKey:'D'}]})])).status,403);
  const publish=()=>operations(s,member,[action('setlist.publish',setlist,1,{bandId:b})]);
  assert.deepEqual((await Promise.all([publish(),publish()])).map(r=>r.status).sort(),[200,409]);
  const fixed=(await s.g.db.execute('SELECT * FROM setlist_revision_items ORDER BY position')).rows;
  assert.equal(fixed.length,2);assert.equal(fixed[0].song_id,fixed[1].song_id);assert.notEqual(fixed[0].entry_id,fixed[1].entry_id);
  const original=JSON.parse(String((await s.g.db.execute({sql:'SELECT song_json FROM song_revisions WHERE song_id=? AND revision=1',args:[songId]})).rows[0].song_json));
  const edit=officialOperation({...original,title:'Later official version'},1,1);
  assert.equal((await operations(s,member,[edit])).status,403);assert.equal((await operations(s,a,[edit])).status,200);
  const draftProposal=await seedProposal(s,member);
  const pending=action('setlist.write',setlist,2,{...write.document,entries:[{...entries[0],id:crypto.randomUUID(),songId:draftProposal.document.song.id,revision:null,proposalId:draftProposal.entityId}]});
  assert.equal((await operations(s,member,[pending])).status,200);
  assert.equal((await operations(s,member,[action('setlist.publish',setlist,3,{bandId:b})])).body.code,'PENDING_PROPOSAL');
  const snapshot=await s.request('/sync/snapshot?bandId='+b,'GET',member.session);assert.equal(snapshot.status,200,JSON.stringify(snapshot.body));
  const currentSong=snapshot.body.documents.find(d=>d.entityType==='song' && d.document.id===songId).document;
  assert.equal(currentSong.song.title,'Later official version');
  assert.equal(snapshot.body.documents.some(d=>d.entityType==='proposal'),false);
  assert.equal((await operations(s,a,[action('song.trash',songId,currentSong.version)])).status,200);
  const changes=await s.request('/sync/changes?bandId='+b+'&cursor='+encodeURIComponent(snapshot.body.cursor),'GET',member.session);
  assert.equal(changes.status,200);
  assert.equal(changes.body.documents.find(d=>d.entityType==='song' && d.entityId===songId).document.deleted,true);
  const publication=snapshot.body.documents.find(d=>d.entityType==='setlist_publication').document;
  assert.equal(publication.entries.length,2);assert.deepEqual(publication.entries.map(e=>e.id),entries.map(e=>e.id));assert.equal(publication.entries[0].song.id,songId);assert.equal(publication.entries[0].song.title,original.title);assert.equal(publication.revision,1);
  assert.equal((await s.g.db.execute('SELECT count(*) AS n FROM setlist_publications')).rows[0].n,1);
  await assert.rejects(s.g.db.execute("UPDATE setlist_revision_items SET target_key='E'"));
  const outsider=(await accept(s,await invite(s,a))).body;
  assert.equal((await s.request('/sync/snapshot?bandId='+b,'GET',outsider.session)).status,403);
 }finally{await s.close();}
});

test('workerd history: event participants, interpretation UUID idempotency, legitimate repetitions, immutable sealing and corrections',async()=>{
 const s=await setup();try{
  const a=await s.owner(),b=await band(s,a),songId=await official(s,a),member=(await accept(s,await invite(s,a,b))).body,eventId=crypto.randomUUID();
  const people=[{userId:member.userId,part:'voice'}];
  assert.equal((await operations(s,member,[action('event.write',eventId,0,{bandId:b,name:'Service',kind:'service',startsAt:'2026-12-10T10:00:00Z',timezone:'Europe/Madrid',participants:people})])).status,200);
  assert.equal((await operations(s,member,[action('setlist.write',crypto.randomUUID(),0,{bandId:b,name:'Event repertoire',date:'2026-12-10',eventId,entries:[{id:crypto.randomUUID(),songId,revision:1,proposalId:null,targetKey:null}]})])).status,200);
  const confirm=action('performance.confirm',crypto.randomUUID(),0,{bandId:b,eventId,songId,revision:1,performedKey:'C',performedAt:'2026-12-10T10:30:00Z',participants:people});
  s.g.failAudit(true);assert.equal((await operations(s,member,[confirm])).status,500);s.g.failAudit(false);
  const race=await Promise.all([operations(s,member,[confirm]),operations(s,a,[{...confirm,id:crypto.randomUUID()}])]);assert(race.every(r=>r.status===200),JSON.stringify(race));
  assert.equal((await s.g.db.execute('SELECT count(*) AS n FROM performances')).rows[0].n,1);
  // Either actor can win the race. Void the repetition, whose recorder is the member.
  const repeated={...confirm,id:crypto.randomUUID(),entityId:crypto.randomUUID()};
  assert.equal((await operations(s,member,[repeated])).status,200);
  assert.equal((await s.g.db.execute('SELECT count(*) AS n FROM performances')).rows[0].n,2);
  assert.equal((await operations(s,member,[action('event.write',eventId,1,{bandId:b,name:'Later event name',kind:'service',startsAt:'2026-12-10T10:00:00Z',timezone:'Europe/Madrid',participants:people})])).status,200);
  await assert.rejects(s.g.db.execute("UPDATE performances SET performed_key='D'"));
  await assert.rejects(s.g.db.execute("DELETE FROM performance_participants"));
  assert.equal((await operations(s,member,[action('performance.void',repeated.entityId,1,{bandId:b,eventId,reason:'Correction'})])).status,200);
  const snapshot=await s.request('/sync/snapshot?bandId='+b,'GET',member.session);assert.equal(snapshot.status,200,JSON.stringify(snapshot.body));
  assert.equal(snapshot.body.documents.filter(d=>d.entityType==='performance').length,2);
  assert.equal(snapshot.body.documents.filter(d=>d.entityType==='performance_void').length,1);
  assert.equal(snapshot.body.documents.find(d=>d.entityType==='performance').document.participants[0].displayName,'Member');
  assert.equal(snapshot.body.documents.find(d=>d.entityType==='performance').document.eventName,'Service');
  const outsider=(await accept(s,await invite(s,a))).body;
  assert.equal((await operations(s,outsider,[{...confirm,id:crypto.randomUUID(),entityId:crypto.randomUUID()}])).status,403);
 }finally{await s.close();}
});

test('workerd multi-tenant: authorized additional churches, multi-church user with independent roles, and strict cross-tenant isolation',async()=>{
  const s=await setup();
  try{
    const church1=await s.owner();
    assert.equal(church1.workspaceName,'Synthetic');
    assert.equal((await s.request('/profile','GET',church1.session)).body.workspaceName,'Synthetic');
    // Unauthenticated or tenant sessions cannot create additional churches.
    assert.equal((await s.request('/workspaces','POST',undefined,{displayName:'Bad',workspaceName:'Nope',password})).status,401);
    assert.equal((await s.request('/workspaces','POST',church1.session,{displayName:'Bad',workspaceName:'Nope',password})).status,401);
    const created2=await s.request('/workspaces','POST',s.bootstrap,{displayName:'Owner Two',workspaceName:'Church Two',password});
    assert.equal(created2.status,200,JSON.stringify(created2.body));
    const church2=created2.body;
    assert.equal(church2.workspaceName,'Church Two');
    assert.notEqual(church1.workspaceId,church2.workspaceId);
    assert.equal((await s.request('/admin/reinforce','POST',church2.session,{password})).status,200);

    // Two bands in church 1, one band in church 2.
    const bandA1=await band(s,church1);
    const bandA2=(await s.request('/bands','POST',church1.session,{name:'Band A2'})).body.bandId;
    const bandB1=(await s.request('/bands','POST',church2.session,{name:'Band B1'})).body.bandId;

    // Exclusive users in each church and one shared user across both churches.
    const exclusive1=(await accept(s,await invite(s,church1,bandA2))).body;
    const exclusive2=(await accept(s,await invite(s,church2,bandB1))).body;
    const inv1=await invite(s,church1,bandA1);
    const shared1=(await s.request('/invitations/accept','POST',undefined,{token:inv1.token,displayName:'Shared User',deviceLabel:'Phone'})).body;
    assert.equal(shared1.workspaceName,'Synthetic');
    const inv2=await invite(s,church2,bandB1);
    const shared2=(await s.request('/invitations/accept','POST',shared1.session,{token:inv2.token,displayName:'Shared User',deviceLabel:'Phone',linkExisting:true})).body;
    assert.equal(shared2.userId,shared1.userId);
    assert.equal(shared2.workspaceId,church2.workspaceId);
    assert.equal(shared2.workspaceName,'Church Two');

    // Independent roles: director in church 1 band A1, ordinary member in church 2 band B1.
    const members1=await s.request('/members','GET',church1.session);
    assert.equal(members1.status,200);
    const sharedMember1=members1.body.members.find(m=>m.userId===shared1.userId);
    assert.equal(sharedMember1.role,'viewer');
    assert.equal((await s.request('/members/'+shared1.userId,'PATCH',church1.session,{role:'editor',expectedVersion:sharedMember1.version})).status,200);
    const bands1=(await s.request('/bands','GET',church1.session)).body.bands;
    assert.equal(bands1.length,2);
    const sharedBandEntry=members1.body.bandMembers.find(m=>m.bandId===bandA1 && m.userId===shared1.userId);
    assert.equal((await s.request(`/bands/${bandA1}/members/${shared1.userId}`,'PATCH',church1.session,{role:'director',expectedVersion:sharedBandEntry.version})).status,200);
    assert.equal((await s.request('/members','GET',church2.session)).body.members.find(m=>m.userId===shared1.userId).role,'viewer');

    // Independent official songs and setlists per church.
    const song1=await official(s,church1);
    const song2=await official(s,church2);
    const snapshot2=()=>s.request('/sync/snapshot?bandId='+bandB1,'GET',shared2.session);
    const beforeForeignWrite=await snapshot2();
    assert.equal(beforeForeignWrite.status,200);
    const set1=crypto.randomUUID(),set2=crypto.randomUUID();
    const entry1={id:crypto.randomUUID(),songId:song1,revision:1,proposalId:null,targetKey:'E'};
    const entry2={id:crypto.randomUUID(),songId:song2,revision:1,proposalId:null,targetKey:null};
    assert.equal((await operations(s,shared1,[action('setlist.write',set1,0,{bandId:bandA1,name:'Set A1',date:'2026-12-12',entries:[entry1]})])).status,200);
    assert.equal((await operations(s,shared1,[action('setlist.publish',set1,1,{bandId:bandA1})])).status,200);
    const afterForeignWrite=await snapshot2();
    assert.equal(afterForeignWrite.status,200);
    // Compare content, not opaque cursor metadata that may advance independently.
    assert.deepEqual(afterForeignWrite.body.documents,beforeForeignWrite.body.documents);
    // Ordinary member in church 2 can publish a setlist, but cannot set global targetKey.
    assert.equal((await operations(s,shared2,[action('setlist.write',set2,0,{bandId:bandB1,name:'Set B1',date:'2026-12-12',entries:[{...entry2,targetKey:'F#'}]})])).status,403);
    assert.equal((await operations(s,shared2,[action('setlist.write',set2,0,{bandId:bandB1,name:'Set B1',date:'2026-12-12',entries:[entry2]})])).status,200);
    assert.equal((await operations(s,shared2,[action('setlist.publish',set2,1,{bandId:bandB1})])).status,200);

    // Cross-tenant isolation: manipulated UUIDs and snapshots never leak across churches or bands.
    assert.equal((await s.request('/sync/snapshot?bandId='+bandB1,'GET',shared1.session)).status,403);
    assert.equal((await s.request('/sync/snapshot?bandId='+bandA1,'GET',shared2.session)).status,403);
    assert.equal((await s.request('/sync/snapshot?bandId='+bandA1,'GET',exclusive2.session)).status,403);
    assert.equal((await operations(s,shared1,[action('setlist.write',crypto.randomUUID(),0,{bandId:bandA1,name:'Cross song',date:'2026-12-12',entries:[{id:crypto.randomUUID(),songId:song2,revision:1,proposalId:null,targetKey:null}]})])).status,404);
    assert.equal((await operations(s,exclusive1,[action('setlist.write',set1,1,{bandId:bandA1,name:'Other band',date:'2026-12-12',entries:[entry1]})])).status,403);

    const snap1=await s.request('/sync/snapshot?bandId='+bandA1,'GET',shared1.session);
    const snap2=await s.request('/sync/snapshot?bandId='+bandB1,'GET',shared2.session);
    assert(snap1.body.documents.some(d=>d.entityType==='song' && d.document.id===song1));
    assert(!snap1.body.documents.some(d=>d.entityType==='song' && d.document.id===song2));
    assert(snap2.body.documents.some(d=>d.entityType==='song' && d.document.id===song2));
    assert(!snap2.body.documents.some(d=>d.entityType==='song' && d.document.id===song1));
  }finally{await s.close();}
});

test('workerd: name-based admin login avoids manual UUIDs and enforces disambiguation',async()=>{
  const s=await setup();
  try{
    const a=await s.owner();
    // Single admin in workspace can sign in using workspaceName + password (no UUIDs).
    const ok=await s.request('/admin/login','POST',undefined,{workspaceName:'synthetic',password,deviceLabel:'Desktop Propietario'});
    assert.equal(ok.status,200);
    assert.equal(ok.body.userId,a.userId);
    assert.equal(ok.body.workspaceId,a.workspaceId);
    assert.equal(ok.body.workspaceName,'Synthetic');
    assert.equal((await s.request('/profile','GET',ok.body.session)).body.role,'admin');
    // Case-insensitive match and reject unknown church.
    assert.equal((await s.request('/admin/login','POST',undefined,{workspaceName:'No Existe',password,deviceLabel:'Desktop'})).status,401);
    const second=await s.request('/admin/login','POST',undefined,{workspaceName:'SYNTHETIC',password,deviceLabel:'Laptop'});
    assert.equal(second.status,200);
    // Add a second admin with credentials: ambiguous login without displayName must fail, displayName succeeds.
    const admin2=(await accept(s,await invite(s,a))).body;
    await s.g.db.execute({sql:"UPDATE workspace_members SET role='admin' WHERE user_id=?",args:[admin2.userId]});
    assert.equal((await s.request('/admin/password','PUT',admin2.session,{password:'second admin synthetic password'})).status,200);
    assert.equal((await s.request('/admin/login','POST',undefined,{workspaceName:'Synthetic',password,deviceLabel:'Ambiguous'})).status,401);
    const byName=await s.request('/admin/login','POST',undefined,{workspaceName:'Synthetic',displayName:'Owner',password,deviceLabel:'WithName'});
    assert.equal(byName.status,200);
    assert.equal(byName.body.userId,a.userId);
  }finally{await s.close();}
});

test('workerd songbook: only authorized editors can publish and projector music changes are denied',async()=>{
 const s=await setup();try{
  const a=await s.owner(),member=(await accept(s,await invite(s,a))).body;
  const newSong=proposal().document.song;
  const create=action('song.sync',newSong.id,0,{song:newSong,baseRevision:null});
  assert.equal((await operations(s,member,[create])).status,403);
  assert.equal((await operations(s,a,[action('catalog.projector',member.userId,0,{enabled:true})])).status,200);
  const first=await operations(s,member,[create]);assert.equal(first.status,200,JSON.stringify(first.body));
  const retry=await operations(s,member,[create]);assert.deepEqual(retry.body,first.body);
  const edited={...newSong,title:'Edited synthetic song',slides:[{...newSong.slides[0],body:'New words',chordsBody:'[C]New words'}]};
  const update=action('song.sync',newSong.id,1,{song:edited,baseRevision:1});
  assert.equal((await operations(s,member,[update])).status,403);
  assert.equal((await operations(s,a,[update])).status,200);
  assert.equal((await operations(s,member,[action('song.sync',newSong.id,1,{song:edited,baseRevision:1})])).status,409);
  const snapshot=await s.request('/sync/snapshot','GET',a.session);
  const song=snapshot.body.documents.find(d=>d.entityType==='song' && d.document.id===newSong.id);
  assert(song);assert.equal(song.document.song.slides[0].body,'New words');
  assert.equal((await s.g.db.execute({sql:'SELECT count(*) AS n FROM song_revisions WHERE workspace_id=? AND song_id=?',args:[a.workspaceId,newSong.id]})).rows[0].n,2);
  const foreign=proposal().document.song;
  assert.equal((await operations(s,a,[action('song.sync',foreign.id,0,{song:foreign,baseRevision:null})])).status,200);
  assert.equal((await operations(s,member,[action('song.trash',foreign.id,1,{confirmed:true})])).status,403);
  assert.equal((await operations(s,member,[action('song.trash',newSong.id,2,{confirmed:false})])).status,403);
  assert.equal((await operations(s,member,[action('song.trash',newSong.id,2,{confirmed:true})])).status,200);
 }finally{await s.close();}
});

test('workerd: membership updates and revocation apply to both device sessions before sync replay',async()=>{
  const s=await setup();
  try{
    const owner=await s.owner(),group=await band(s,owner);
    const userId=await createMember(s,owner);
    assert.equal((await s.request(`/bands/${group}/members`,'POST',owner.session,{userId})).status,200);
    const first=(await accept(s,await inviteMember(s,owner,userId))).body;
    const link=await s.request('/devices/link','POST',first.session);
    assert.equal(link.status,200);
    const second=await accept(s,link.body);
    assert.equal(second.status,200);
    const devices=[first,second.body];
    for (const device of devices){
      assert.equal((await s.request('/profile','GET',device.session)).body.role,'viewer');
      assert((await s.request('/bands','GET',device.session)).body.bands.some(b=>b.id===group));
    }

    const memberPath='/members/'+first.userId;
    assert.equal((await s.request(memberPath,'PATCH',owner.session,{role:'editor',expectedVersion:1})).status,200);
    assert.equal((await s.request(`/bands/${group}/members/${first.userId}`,'DELETE',owner.session)).status,200);
    for (const device of devices){
      assert.equal((await s.request('/profile','GET',device.session)).body.role,'editor');
      assert.deepEqual((await s.request('/bands','GET',device.session)).body.bands,[]);
      assert.equal((await s.request('/members','POST',device.session,{displayName:'Synthetic'},{'Idempotency-Key':crypto.randomUUID()})).status,403);
    }

    const song=proposal().document.song,op=action('song.sync',song.id,0,{song,baseRevision:null});
    assert.equal((await operations(s,owner,[action('catalog.projector',first.userId,0,{enabled:true})])).status,200);
    assert.equal((await operations(s,first,[op])).status,200);
    assert.equal((await operations(s,second.body,[op])).status,200);
    const edits=devices.map((_,index)=>action('song.sync',song.id,1,{
      song:{...song,title:`Synthetic edit ${index+1}`},baseRevision:1,
    }));
    const concurrent=await Promise.all(devices.map((device,index)=>operations(s,device,[edits[index]])));
    assert.deepEqual(concurrent.map(result=>result.status).sort(),[200,409]);
    const winner=edits[concurrent.findIndex(result=>result.status===200)];
    for (const device of devices){
      const {status,body}=await s.request('/sync/snapshot','GET',device.session);
      assert.equal(status,200);
      const saved=body.documents.find(doc=>doc.entityType==='song' && doc.document.id===song.id);
      assert.equal(saved.document.revision,2);
      assert.equal(saved.document.song.title,winner.document.song.title);
    }

    assert.equal((await s.request(memberPath,'DELETE',owner.session)).status,200);
    const pendingSong=proposal().document.song;
    const pending=action('song.sync',pendingSong.id,0,{song:pendingSong,baseRevision:null});
    for (const device of devices){
      assert.equal((await s.request('/sync/snapshot','GET',device.session)).status,401);
      assert.equal((await operations(s,device,[op])).status,401);
      assert.equal((await operations(s,device,[pending])).status,401);
    }
    const {rows}=await s.g.db.execute({sql:'SELECT count(*) AS total FROM song_revisions WHERE workspace_id=? AND song_id IN (?,?)',args:[owner.workspaceId,song.id,pendingSong.id]});
    assert.equal(Number(rows[0].total),2);
  }finally{await s.close();}
});

test('workerd song sync: isolates churches, rejects revoked membership and rolls back audit failure',async()=>{
 const s=await setup();try{
  const a=await s.owner(),member=(await accept(s,await invite(s,a))).body;
  const other=await s.request('/workspaces','POST',s.bootstrap,{workspaceName:'Other church',displayName:'Other owner',password});
  assert.equal(other.status,200);
  const song=proposal().document.song,op=action('song.sync',song.id,0,{song,baseRevision:null});
  assert.equal((await operations(s,a,[action('catalog.projector',member.userId,0,{enabled:true})])).status,200);
  s.g.failAudit(true);assert.equal((await operations(s,member,[op])).status,500);s.g.failAudit(false);
  assert.equal((await s.g.db.execute({sql:'SELECT count(*) AS n FROM songs WHERE workspace_id=? AND id=?',args:[a.workspaceId,song.id]})).rows[0].n,0);
  assert.equal((await operations(s,member,[op])).status,200);
  const foreign=await s.request('/sync/snapshot','GET',other.body.session);
  assert.equal(foreign.body.documents.some(d=>d.entityType==='song' && d.document.id===song.id),false);
  await s.g.db.execute({sql:'UPDATE workspace_members SET deleted_at=? WHERE workspace_id=? AND user_id=?',args:['revoked',a.workspaceId,member.userId]});
  assert.equal((await operations(s,member,[op])).status,401);
 }finally{await s.close();}
});

test('workerd backoffice: only the configured platform administrator lists churches and resets a church administrator',async()=>{
 const s=await setup();try{
  const a=await s.owner(),member=(await accept(s,await invite(s,a))).body;
  assert.equal((await s.request('/platform/workspaces','GET',a.session)).status,403);
  assert.equal((await s.request('/platform/workspaces','GET',member.session)).status,403);
  const list=await s.request('/platform/workspaces','GET',s.platform);
  assert.equal(list.status,200);assert.equal(list.body.total,1);
  assert(list.body.workspaces[0].members.some(m=>m.userId===a.userId && m.role==='admin'));
  assert.equal((await s.request('/platform/reset','POST',a.session,{workspaceId:a.workspaceId,userId:a.userId})).status,403);
  const prior=(await s.g.db.execute({sql:'SELECT version FROM admin_credentials WHERE user_id=?',args:[a.userId]})).rows[0].version;
  const reset=await s.request('/platform/reset','POST',s.platform,{workspaceId:a.workspaceId,userId:a.userId});
  assert.equal(reset.status,200,JSON.stringify(reset.body));assert.match(reset.body.temporaryPassword,/^\d{15}$/);
  const cred=(await s.g.db.execute({sql:'SELECT password_hash,version FROM admin_credentials WHERE user_id=?',args:[a.userId]})).rows[0];
  assert(cred.password_hash.startsWith('scrypt$'));assert(!cred.password_hash.includes(reset.body.temporaryPassword));assert.equal(cred.version,prior+1);
  assert.equal((await s.request('/profile','GET',a.session)).status,401);
  assert.equal((await s.request('/admin/login','POST',undefined,{userId:a.userId,workspaceId:a.workspaceId,password:reset.body.temporaryPassword,deviceLabel:'Synthetic'})).status,401);
  const changed=await s.request('/recovery/temporary','POST',undefined,{userId:a.userId,workspaceId:a.workspaceId,temporaryPassword:reset.body.temporaryPassword,password:'synthetic replacement password'});
  assert.equal(changed.status,200,JSON.stringify(changed.body));
  assert.equal((await s.request('/recovery/temporary','POST',undefined,{userId:a.userId,workspaceId:a.workspaceId,temporaryPassword:reset.body.temporaryPassword,password:'synthetic replacement password'})).status,401);
  assert.equal((await s.request('/admin/login','POST',undefined,{userId:a.userId,workspaceId:a.workspaceId,password:'synthetic replacement password',deviceLabel:'Synthetic'})).status,200);
 }finally{await s.close();}
});

test('workerd backoffice: temporary credentials expire, limit attempts and reset is transactional',async()=>{
 const s=await setup();try{
  const a=await s.owner();
  s.g.failAudit(true);
  assert.equal((await s.request('/platform/reset','POST',s.platform,{workspaceId:a.workspaceId,userId:a.userId})).status,500);
  s.g.failAudit(false);assert.equal((await s.request('/profile','GET',a.session)).status,200);
  const reset=await s.request('/platform/reset','POST',s.platform,{workspaceId:a.workspaceId,userId:a.userId});assert.equal(reset.status,200);
  const request={userId:a.userId,workspaceId:a.workspaceId,temporaryPassword:reset.body.temporaryPassword,password:'another synthetic password'};
  await s.g.db.execute({sql:'UPDATE temporary_credentials SET expires_at=1 WHERE user_id=?',args:[a.userId]});
  assert.equal((await s.request('/recovery/temporary','POST',undefined,request)).status,401);
  await s.g.db.execute({sql:'UPDATE temporary_credentials SET expires_at=? WHERE user_id=?',args:[Date.now()+60000,a.userId]});
  assert.equal((await s.request('/recovery/temporary','POST',undefined,{...request,password:request.temporaryPassword})).status,400);
  for(let n=0;n<4;n++)assert.equal((await s.request('/recovery/temporary','POST',undefined,{...request,temporaryPassword:'999999999999999'})).status,401);
  assert.equal((await s.request('/recovery/temporary','POST',undefined,request)).status,429);
  assert.equal((await s.g.db.execute("SELECT count(*) AS n FROM platform_audit WHERE action='password.reset'")).rows[0].n,1);
 }finally{await s.close();}
});

test('workerd: platform resets an existing password without restoring administrative authority',async()=>{
  const s=await setup();
  try{
    const former=await s.owner(),userId=await createMember(s,former);
    const member=(await accept(s,await inviteMember(s,former,userId))).body;
    const offer=await s.request('/admin/transfer','POST',former.session,{userId});
    assert.equal((await s.request('/admin/transfer/accept','POST',member.session,{token:offer.body.token,password:'synthetic successor password'})).status,200);
    const noPassword=await createMember(s,(await s.request('/admin/login','POST',undefined,{
      userId,workspaceId:former.workspaceId,password:'synthetic successor password',deviceLabel:'Admin',
    })).body);
    assert.equal((await s.request('/platform/reset','POST',s.platform,{workspaceId:former.workspaceId,userId:noPassword})).status,404);
    const reset=await s.request('/platform/reset','POST',s.platform,{workspaceId:former.workspaceId,userId:former.userId});
    assert.equal(reset.status,200);
    assert.equal((await s.request('/profile','GET',former.session)).status,401);
    const account={workspaceId:former.workspaceId,userId:former.userId};
    assert.equal((await s.request('/admin/login','POST',undefined,{...account,password:reset.body.temporaryPassword,deviceLabel:'Former'})).status,401);
    const nextPassword='synthetic ordinary account password';
    assert.equal((await s.request('/recovery/temporary','POST',undefined,{...account,temporaryPassword:reset.body.temporaryPassword,password:nextPassword})).status,200);
    const login=await s.request('/admin/login','POST',undefined,{...account,password:nextPassword,deviceLabel:'Former'});
    assert.equal(login.status,200);
    assert.equal((await s.request('/profile','GET',login.body.session)).body.role,'viewer');
    assert.equal((await s.request('/admin/reinforce','POST',login.body.session,{password:nextPassword})).status,403);
  }finally{await s.close();}
});

test('workerd backoffice: reset retry never silently rotates an issued temporary credential',async()=>{
 const s=await setup();try{
  const a=await s.owner(),operation=crypto.randomUUID(),headers={'Idempotency-Key':operation},body={workspaceId:a.workspaceId,userId:a.userId};
  const first=await s.request('/platform/reset','POST',s.platform,body,headers);assert.equal(first.status,200);
  const before=(await s.g.db.execute({sql:'SELECT password_hash,version FROM admin_credentials WHERE user_id=?',args:[a.userId]})).rows[0];
  const replay=await s.request('/platform/reset','POST',s.platform,body,headers);assert.equal(replay.status,409);
  const after=(await s.g.db.execute({sql:'SELECT password_hash,version FROM admin_credentials WHERE user_id=?',args:[a.userId]})).rows[0];assert.deepEqual(after,before);
  assert.equal((await s.g.db.execute("SELECT count(*) AS n FROM platform_audit WHERE action='password.reset'")).rows[0].n,1);
 }finally{await s.close();}
});

test('workerd backoffice: bootstrap credential cannot be reused as platform administrator',async()=>{
 const s=await setup({samePlatformToken:true});try{
  await s.owner();
  assert.equal((await s.request('/platform/workspaces','GET',s.bootstrap)).status,403);
 }finally{await s.close();}
});

test('workerd: admin creates members without repeated step-up while non-admins, foreign churches and revoked sessions are rejected',async()=>{
 const s=await setup();try{
  const a=await s.owner();
  const login=await s.request('/admin/login','POST',undefined,{workspaceName:'Synthetic',password,deviceLabel:'Desktop Admin'});
  assert.equal(login.status,200,JSON.stringify(login.body));
  const m1=await s.request('/members','POST',login.body.session,{displayName:'Integrante Uno'},{'Idempotency-Key':crypto.randomUUID()});
  assert.equal(m1.status,200);
  const m2=await s.request('/members','POST',login.body.session,{displayName:'Integrante Dos'},{'Idempotency-Key':crypto.randomUUID()});
  assert.equal(m2.status,200);
  const g=await s.request('/bands','POST',login.body.session,{name:'Alabanza'});assert.equal(g.status,200);
  assert.equal((await s.request(`/bands/${g.body.bandId}/members`,'POST',login.body.session,{userId:m1.body.userId})).status,200);
  const inv=await inviteMember(s,login.body,m2.body.userId);
  const member=(await accept(s,inv)).body;
  assert.equal((await s.request('/members','POST',member.session,{displayName:'No autorizado'},{'Idempotency-Key':crypto.randomUUID()})).status,403);
  const other=await s.request('/workspaces','POST',s.bootstrap,{workspaceName:'Segunda Iglesia',displayName:'Admin Dos',password});assert.equal(other.status,200);
  const otherLogin=await s.request('/admin/login','POST',undefined,{workspaceName:'Segunda Iglesia',password,deviceLabel:'Desktop Dos'});assert.equal(otherLogin.status,200);
  const foreignMember=await s.request('/members','POST',otherLogin.body.session,{displayName:'Solo Segunda'},{'Idempotency-Key':crypto.randomUUID()});assert.equal(foreignMember.status,200);
  const otherList=await s.request('/members','GET',otherLogin.body.session);
  assert(!otherList.body.members.some(m=>m.userId===m1.body.userId));
  assert.equal((await s.request(`/members/${m1.body.userId}`,'PATCH',otherLogin.body.session,{role:'editor',expectedVersion:1})).status,404);
  assert.equal((await s.request(`/bands/${g.body.bandId}/members`,'POST',otherLogin.body.session,{userId:foreignMember.body.userId})).status,404);
  assert.equal((await s.request('/sessions/current','DELETE',login.body.session)).status,200);
  assert.equal((await s.request('/members','POST',login.body.session,{displayName:'Tras revocar'},{'Idempotency-Key':crypto.randomUUID()})).status,401);
 }finally{await s.close();}
});

test('workerd: church admin adds, renames, updates roles and deletes members while protecting owner and other churches',async()=>{
 const s=await setup();try{
  const a=await s.owner(),g=await band(s,a);
  const created=await s.request('/members','POST',a.session,{displayName:'Elias'},{'Idempotency-Key':crypto.randomUUID()});assert.equal(created.status,200);
  const dup=await s.request('/members','POST',a.session,{displayName:'Elias'},{'Idempotency-Key':crypto.randomUUID()});assert.equal(dup.status,200);
  assert.equal((await s.request(`/bands/${g}/members`,'POST',a.session,{userId:created.body.userId})).status,200);
  const inv=await invite(s,a,g);
  const linked=(await s.request('/invitations/accept','POST',undefined,{token:inv.token,displayName:'Elias',deviceLabel:'Pixel',profileId:created.body.userId})).body;
  assert.equal((await s.request(`/members/${created.body.userId}`,'PATCH',linked.session,{displayName:'Hack',expectedVersion:1})).status,403);
  assert.equal((await s.request(`/members/${created.body.userId}`,'DELETE',linked.session)).status,403);
  assert.equal((await s.request(`/members/${created.body.userId}`,'PATCH',a.session,{displayName:'Elías Principal',role:'editor',expectedVersion:1})).status,200);
  assert.equal((await s.request(`/members/${created.body.userId}`,'PATCH',a.session,{displayName:'Stale',expectedVersion:1})).status,409);
  assert.equal((await s.request(`/members/${a.userId}`,'PATCH',a.session,{displayName:'Otro dueño',expectedVersion:1})).status,403);
  assert.equal((await s.request(`/members/${a.userId}`,'DELETE',a.session)).status,403);
  const listed=(await s.request('/members','GET',a.session)).body.members;
  const updated=listed.find(m=>m.userId===created.body.userId);
  assert.equal(updated.displayName,'Elías Principal');assert.equal(updated.role,'editor');assert.equal(updated.version,2);
  const inv2=await invite(s,a);
  const profiles2=(await s.request('/invitations/profiles','POST',undefined,{token:inv2.token})).body.profiles;
  assert(profiles2.some(p=>p.userId===created.body.userId && p.displayName==='Elías Principal'));
  assert(!profiles2.some(p=>p.userId===a.userId));
  assert.equal((await s.request(`/members/${dup.body.userId}`,'DELETE',a.session)).status,200);
  assert.equal((await s.request(`/members/${created.body.userId}`,'DELETE',a.session)).status,200);
  assert.equal((await s.request(`/members/${created.body.userId}`,'DELETE',a.session)).status,404);
  assert.equal((await s.request('/profile','GET',linked.session)).status,401);
  const afterMembers=(await s.request('/members','GET',a.session)).body.members;
  assert(!afterMembers.some(m=>m.userId===created.body.userId || m.userId===dup.body.userId));
  const afterBands=(await s.request('/bands','GET',a.session)).body.bands[0].members;
  assert(!afterBands.some(m=>m.userId===created.body.userId));
  const other=await s.request('/workspaces','POST',s.bootstrap,{workspaceName:'Iglesia Ajena',displayName:'Admin Ajeno',password});assert.equal(other.status,200);
  const foreign=await s.request('/members','POST',other.body.session,{displayName:'Integrante Ajeno'},{'Idempotency-Key':crypto.randomUUID()});assert.equal(foreign.status,200);
  assert.equal((await s.request(`/members/${foreign.body.userId}`,'PATCH',a.session,{displayName:'Cruzado',expectedVersion:1})).status,404);
  assert.equal((await s.request(`/members/${foreign.body.userId}`,'DELETE',a.session)).status,404);
 }finally{await s.close();}
});

test('workerd: legacy vs single_admin churches enforce identity isolation and prevent legacy cross-tenant escalation',async()=>{
  const s=await setup();
  try{
    const newChurch=await s.owner();
    const newBand=await band(s,newChurch);
    // Seed an existing legacy church directly with two admins and a general legacy invitation.
    const legWs=crypto.randomUUID(),legAdmin1=crypto.randomUUID(),legAdmin2=crypto.randomUUID(),legDev=crypto.randomUUID();
    const legToken=secret(),legSess=secret();
    const exp=Date.now()+86_400_000;
    await s.g.db.batch([
      {sql:"INSERT INTO workspaces(id,name,identity_model) VALUES (?,?,'legacy')",args:[legWs,'Iglesia Legada']},
      {sql:'INSERT INTO users(id,display_name) VALUES (?,?),(?,?)',args:[legAdmin1,'Legado Uno',legAdmin2,'Legado Dos']},
      {sql:"INSERT INTO workspace_members(workspace_id,user_id,role) VALUES (?,?,'admin'),(?,?,'admin')",args:[legWs,legAdmin1,legWs,legAdmin2]},
      {sql:'INSERT INTO workspace_owners VALUES (?,?)',args:[legWs,legAdmin1]},
      {sql:'INSERT INTO devices(id,user_id,label) VALUES (?,?,?)',args:[legDev,legAdmin1,'PC Legado']},
      {sql:'INSERT INTO sessions(token_hash,workspace_id,user_id,device_id,expires_at,reinforced_until) VALUES (?,?,?,?,?,?)',args:[sha(legSess),legWs,legAdmin1,legDev,exp,exp]},
      {sql:'INSERT INTO invitations(token_hash,workspace_id,created_by,expires_at) VALUES (?,?,?,?)',args:[sha(legToken),legWs,legAdmin1,exp]},
    ],'write');

    // Legacy church retains legacy model and both admins without auto-reassignment.
    const legMembers=(await s.request('/members','GET',legSess)).body;
    assert.equal(legMembers.singleAdmin,false);
    assert.equal(legMembers.members.filter(m=>m.role==='admin').length,2);

    // New church enforces single_admin and never offers general non-userId invitations as active onboarding.
    const newMembers=(await s.request('/members','GET',newChurch.session)).body;
    assert.equal(newMembers.singleAdmin,true);
    const foreignMember=await createMember(s,newChurch);
    assert.equal((await s.request(`/members/${foreignMember}`,'PATCH',newChurch.session,{role:'admin',expectedVersion:1})).status,409);

    // Legacy session cannot read new church bands/snapshot, accept a single_admin invitation, or link into/out of a single_admin church.
    assert.equal((await s.request('/sync/snapshot?bandId='+newBand,'GET',legSess)).status,403);
    assert.equal((await s.request(`/members/${foreignMember}`,'PATCH',legSess,{displayName:'Intruso',expectedVersion:1})).status,404);
    const newInv=await inviteMember(s,newChurch,foreignMember);
    assert.equal((await s.request('/invitations/accept','POST',legSess,{token:newInv.token,displayName:'Intruso',deviceLabel:'Web',linkExisting:true})).status,403);
    assert.equal((await s.request('/invitations/accept','POST',newChurch.session,{token:legToken,displayName:'Cruzado',deviceLabel:'Web',linkExisting:true})).status,403);
  }finally{await s.close();}
});

test('workerd history S7.6: confirmation independence, improvised vs setlist entries, modulations, unknown key, retries and snapshot immutability',async()=>{
  const s=await setup();
  try{
    const owner=await s.owner(),bandId=await band(s,owner),songId=await official(s,owner);
    const originalTitle=JSON.parse(String((await s.g.db.execute({sql:'SELECT song_json FROM song_revisions WHERE song_id=? AND revision=1',args:[songId]})).rows[0].song_json)).title;
    const uA=await createMember(s,owner),uB=await createMember(s,owner),uDir=await createMember(s,owner);
    for(const u of [uA,uB,uDir])assert.equal((await s.request('/bands/'+bandId+'/members','POST',owner.session,{userId:u})).status,200);
    const a=(await accept(s,await inviteMember(s,owner,uA))).body;
    const b=(await accept(s,await inviteMember(s,owner,uB))).body;
    const dir=(await accept(s,await inviteMember(s,owner,uDir))).body;
    assert.equal((await s.request('/members/'+uA,'PATCH',owner.session,{displayName:'Cantante Uno',expectedVersion:1})).status,200);
    assert.equal((await s.request('/members/'+uB,'PATCH',owner.session,{displayName:'Baterista Uno',expectedVersion:1})).status,200);
    assert.equal((await s.request('/members/'+uDir,'PATCH',owner.session,{displayName:'Director Reunión',expectedVersion:1})).status,200);
    assert.equal((await s.request(`/bands/${bandId}/members/${uDir}`,'PATCH',owner.session,{role:'director',expectedVersion:1})).status,200);

    const setlistId=crypto.randomUUID(),entryId=crypto.randomUUID();
    assert.equal((await operations(s,dir,[action('setlist.write',setlistId,0,{
      bandId,name:'Repertorio Reunión',date:'2026-12-21',entries:[{id:entryId,songId,revision:1,proposalId:null,targetKey:'G'}],
    })])).status,200);
    assert.equal((await operations(s,a,[action('setlist.publish',setlistId,1,{bandId})])).status,200);
    assert.equal((await s.g.db.execute('SELECT count(*) AS n FROM performances')).rows[0].n,0);

    const eventId=crypto.randomUUID();
    const participants=[{userId:uA,part:'Voz'},{userId:uB,part:'Batería'},{userId:uDir,part:'Teclado'}];
    assert.equal((await operations(s,dir,[action('event.write',eventId,0,{
      bandId,name:'Reunión de oración',kind:'meeting',startsAt:'2026-12-21T18:00:00Z',timezone:'America/Santiago',participants,directorUserId:uDir,setlistId,
    })])).status,200);

    // 1) Improvised unprojected confirmation with unknown key + modulations + 2 singers.
    const impId=crypto.randomUUID();
    const impOp=action('performance.confirm',impId,0,{
      bandId,eventId,songId,revision:1,performedKey:null,keyChanges:['D','Eb'],performedAt:'2026-12-21T18:15:00Z',
      participants,singerIds:[uA,uB],directorUserId:uDir,improvised:true,
    });
    assert.equal((await operations(s,a,[impOp])).status,200);
    // Lost-response retry with identical UUID and hash is idempotent; conflicting payload fails with 409.
    assert.equal((await operations(s,a,[impOp])).status,200);
    assert.equal((await operations(s,a,[{...impOp,document:{...impOp.document,performedKey:'C'}}])).status,409);

    // 2) Planned entry confirmation and legitimate repetition of same song in same event.
    const plan1=crypto.randomUUID(),plan2=crypto.randomUUID();
    assert.equal((await operations(s,a,[action('performance.confirm',plan1,0,{
      bandId,eventId,songId,revision:1,setlistId,setlistRevision:1,setlistEntryId:entryId,improvised:false,
      plannedKey:'G',performedKey:'F',performedAt:'2026-12-21T18:30:00Z',participants,singerIds:[uA],directorUserId:uDir,
    })])).status,200);
    assert.equal((await operations(s,b,[action('performance.confirm',plan2,0,{
      bandId,eventId,songId,revision:1,setlistId,setlistRevision:1,setlistEntryId:entryId,improvised:false,
      plannedKey:'G',performedKey:'G',performedAt:'2026-12-21T18:50:00Z',participants,singerIds:[uA],directorUserId:uDir,
    })])).status,200);

    // Mutate catalog title, trash song, rename member, soft-delete participant, update event name/participants.
    const rev1=JSON.parse(String((await s.g.db.execute({sql:'SELECT song_json FROM song_revisions WHERE song_id=? AND revision=1',args:[songId]})).rows[0].song_json));
    assert.equal((await operations(s,owner,[officialOperation({...rev1,title:'Título editado posteriormente'},1,1)])).status,200);
    assert.equal((await operations(s,owner,[action('song.trash',songId,2)])).status,200);
    assert.equal((await s.request('/members/'+uA,'PATCH',owner.session,{displayName:'Nombre Actualizado',expectedVersion:3})).status,200);
    assert.equal((await s.request('/members/'+uB,'DELETE',owner.session)).status,200);
    assert.equal((await operations(s,dir,[action('event.write',eventId,1,{
      bandId,name:'Reunión renombrada después',kind:'service',startsAt:'2026-12-21T18:00:00Z',timezone:'Europe/Madrid',participants:[{userId:uA,part:'Guitarra'}],
    })])).status,200);

    const hist=await s.request('/sync/history?bandId='+bandId,'GET',dir.session);
    assert.equal(hist.status,200,JSON.stringify(hist.body));
    assert.equal(hist.body.items.length,3);
    const imp=hist.body.items.find(i=>i.id===impId);
    assert.equal(imp.eventKind,'meeting');
    assert.equal(imp.eventName,'Reunión de oración');
    assert.equal(imp.timezone,'America/Santiago');
    assert.equal(imp.songTitle,originalTitle);
    assert.equal(imp.performedKey,null);
    assert.deepEqual(imp.keyChanges,['D','Eb']);
    assert.equal(imp.improvised,true);
    assert.equal(imp.director.displayName,'Director Reunión');
    assert.deepEqual(imp.singers.map(x=>x.displayName).sort(),['Baterista Uno','Cantante Uno']);
    assert.equal(imp.participants.find(p=>p.part==='Batería').displayName,'Baterista Uno');

    const plannedRow=hist.body.items.find(i=>i.id===plan1);
    assert.equal(plannedRow.setlistId,setlistId);
    assert.equal(plannedRow.setlistRevision,1);
    assert.equal(plannedRow.setlistEntryId,entryId);
    assert.equal(plannedRow.plannedKey,'G');
    assert.equal(plannedRow.performedKey,'F');
    assert.equal(plannedRow.improvised,false);
  }finally{await s.close();}
});

test('workerd history S7.6: void authorization matrix, immutable void preservation and linked corrections',async()=>{
  const s=await setup();
  try{
    const owner=await s.owner(),bandId=await band(s,owner),songId=await official(s,owner);
    const uA=await createMember(s,owner),uB=await createMember(s,owner),uDir=await createMember(s,owner),uRev=await createMember(s,owner);
    for(const u of [uA,uB,uDir,uRev])assert.equal((await s.request('/bands/'+bandId+'/members','POST',owner.session,{userId:u})).status,200);
    const a=(await accept(s,await inviteMember(s,owner,uA))).body;
    const b=(await accept(s,await inviteMember(s,owner,uB))).body;
    const dir=(await accept(s,await inviteMember(s,owner,uDir))).body;
    const rev=(await accept(s,await inviteMember(s,owner,uRev))).body;
    assert.equal((await s.request(`/bands/${bandId}/members/${uDir}`,'PATCH',owner.session,{role:'director',expectedVersion:1})).status,200);

    const eventId=crypto.randomUUID();
    const participants=[{userId:uA,part:'Voz'},{userId:uB,part:'Guitarra'}];
    assert.equal((await operations(s,owner,[action('event.write',eventId,0,{
      bandId,name:'Culto dominical',kind:'service',startsAt:'2026-12-20T10:00:00Z',timezone:'Europe/Madrid',participants,
    })])).status,200);

    const p1=crypto.randomUUID(),p2=crypto.randomUUID(),p3=crypto.randomUUID();
    for(const id of [p1,p2,p3]){
      assert.equal((await operations(s,a,[action('performance.confirm',id,0,{
        bandId,eventId,songId,revision:1,performedKey:'C',performedAt:'2026-12-20T10:15:00Z',participants,singerIds:[uA],
      })])).status,200);
    }

    // Non-author ordinary member cannot void; author, appointed director and church admin can.
    assert.equal((await operations(s,b,[action('performance.void',p1,1,{bandId,eventId,reason:'Intento no autorizado'})])).status,403);
    assert.equal((await operations(s,a,[action('performance.void',p1,1,{bandId,eventId,reason:'Anulada por autor'})])).status,200);
    assert.equal((await operations(s,dir,[action('performance.void',p2,1,{bandId,eventId,reason:'Anulada por director'})])).status,200);

    // Linked correction requires prior or atomic void in same batch.
    const badCorr=crypto.randomUUID();
    assert.equal((await operations(s,dir,[action('performance.confirm',badCorr,0,{
      bandId,eventId,songId,revision:1,performedKey:'D',performedAt:'2026-12-20T10:20:00Z',participants,singerIds:[uA],supersedesPerformanceId:p3,
    })])).status,409);

    // Atomic 2-op [performance.void, performance.confirm(supersedesPerformanceId)] by church admin.
    const goodCorr=crypto.randomUUID();
    assert.equal((await operations(s,owner,[
      action('performance.void',p3,1,{bandId,eventId,reason:'Tono erróneo en acta'}),
      action('performance.confirm',goodCorr,0,{
        bandId,eventId,songId,revision:1,performedKey:'D',performedAt:'2026-12-20T10:20:00Z',participants,singerIds:[uA],supersedesPerformanceId:p3,
      }),
    ])).status,200);

    // Revoked user and foreign church/band cannot void or confirm.
    assert.equal((await s.request('/members/'+uRev,'DELETE',owner.session)).status,200);
    assert.equal((await operations(s,rev,[action('performance.void',goodCorr,1,{bandId,eventId,reason:'Revocado'})])).status,401);
    const otherChurch=await s.request('/workspaces','POST',s.bootstrap,{workspaceName:'Ajena',displayName:'Admin Ajena',password});
    assert.equal(otherChurch.status,200);
    assert.equal((await operations(s,otherChurch.body,[action('performance.void',goodCorr,1,{bandId,eventId,reason:'Externa'})])).status,403);

    const hist=await s.request('/sync/history?bandId='+bandId,'GET',dir.session);
    assert.equal(hist.status,200);
    assert.equal(hist.body.items.length,4);
    assert.equal(hist.body.items.filter(i=>i.voided).length,3);
    assert.equal(hist.body.items.find(i=>i.id===goodCorr).supersedesPerformanceId,p3);
    assert.equal(hist.body.items.find(i=>i.id===p3).voidReason,'Tono erróneo en acta');
    assert.equal(hist.body.items.find(i=>i.id===p3).voidedBy,owner.userId);
  }finally{await s.close();}
});

test('workerd history S7.6: paginated /sync/history filters, key matching, church-wide admin scope and multi-tenant isolation',async()=>{
  const s=await setup();
  try{
    const owner=await s.owner(),bandA=await band(s,owner),bandB=await band(s,owner);
    const song1=await official(s,owner),song2=await official(s,owner);
    const uA=await createMember(s,owner),uB=await createMember(s,owner);
    assert.equal((await s.request('/bands/'+bandA+'/members','POST',owner.session,{userId:uA})).status,200);
    assert.equal((await s.request('/bands/'+bandB+'/members','POST',owner.session,{userId:uB})).status,200);
    const a=(await accept(s,await inviteMember(s,owner,uA))).body;
    const b=(await accept(s,await inviteMember(s,owner,uB))).body;

    const evA=crypto.randomUUID(),evB=crypto.randomUUID();
    assert.equal((await operations(s,owner,[
      action('event.write',evA,0,{bandId:bandA,name:'Ensayo A',kind:'meeting',startsAt:'2026-06-10T19:00:00Z',timezone:'Europe/Madrid',participants:[{userId:uA,part:'Voz'},{userId:owner.userId,part:'Teclado'}]}),
      action('event.write',evB,0,{bandId:bandB,name:'Culto B',kind:'service',startsAt:'2026-07-15T10:00:00Z',timezone:'America/New_York',participants:[{userId:uB,part:'Bajo'}]}),
    ])).status,200);

    const pA1=crypto.randomUUID(),pA2=crypto.randomUUID(),pA3=crypto.randomUUID(),pB1=crypto.randomUUID();
    for(const [eid,bandX,sid,keyX,kch,at,parts,sing] of [
      [pA1,bandA,song1,'C',['Eb'],'2026-06-10T19:10:00Z',[{userId:uA,part:'Voz'},{userId:owner.userId,part:'Teclado'}],[uA]],
      [pA2,bandA,song2,null,[],'2026-06-10T19:20:00Z',[{userId:uA,part:'Voz'}],[uA]],
      [pA3,bandA,song1,'G',[],'2026-06-10T19:30:00Z',[{userId:owner.userId,part:'Guitarra'}],[]],
      [pB1,bandB,song1,'D',[],'2026-07-15T10:15:00Z',[{userId:uB,part:'Bajo'}],[uB]],
    ]){
      assert.equal((await operations(s,owner,[action('performance.confirm',eid,0,{
        bandId:bandX,eventId:bandX===bandA?evA:evB,songId:sid,revision:1,performedKey:keyX,keyChanges:kch,performedAt:at,participants:parts,singerIds:sing,
      })])).status,200);
    }
    assert.equal((await operations(s,owner,[action('performance.void',pA3,1,{bandId:bandA,eventId:evA,reason:'Descartada'})])).status,200);

    // Dual song + singer personId + key modulation lookup + unknown key + status + instrument.
    const bandAll=(await s.request('/sync/history?bandId='+bandA,'GET',a.session)).body;
    const singerPersonA=bandAll.items.find(i=>i.id===pA1).singers[0].personId;
    const dual=await s.request(`/sync/history?bandId=${bandA}&songId=${song1}&singerPersonId=${singerPersonA}`,'GET',a.session);
    assert.deepEqual(dual.body.items.map(i=>i.id),[pA1]);
    assert.deepEqual((await s.request(`/sync/history?bandId=${bandA}&key=eb`,'GET',a.session)).body.items.map(i=>i.id),[pA1]);
    assert.deepEqual((await s.request(`/sync/history?bandId=${bandA}&key=__unknown__`,'GET',a.session)).body.items.map(i=>i.id),[pA2]);
    assert.deepEqual((await s.request(`/sync/history?bandId=${bandA}&instrument=teclado`,'GET',a.session)).body.items.map(i=>i.id),[pA1]);
    assert.deepEqual((await s.request(`/sync/history?bandId=${bandA}&eventKind=meeting&status=voided`,'GET',a.session)).body.items.map(i=>i.id),[pA3]);

    // Cursor pagination (limit=2) returns all 3 distinct bandA records without overlap.
    const page1=(await s.request(`/sync/history?bandId=${bandA}&limit=2`,'GET',a.session)).body;
    assert.equal(page1.items.length,2);assert(page1.nextCursor);
    const page2=(await s.request(`/sync/history?bandId=${bandA}&limit=2&after=${encodeURIComponent(page1.nextCursor)}`,'GET',a.session)).body;
    assert.deepEqual([...page1.items,...page2.items].map(i=>i.id),[pA3,pA2,pA1]);
    assert.equal(page2.nextCursor,null);

    // Church-wide scope strictly limited to admin; cross-band & cross-church denied.
    assert.equal((await s.request('/sync/history?scope=church','GET',a.session)).status,403);
    assert.equal((await s.request('/sync/history?bandId='+bandB,'GET',a.session)).status,403);
    const churchAll=(await s.request('/sync/history?scope=church','GET',owner.session)).body;
    assert.deepEqual(churchAll.items.map(i=>i.id),[pB1,pA3,pA2,pA1]);

    const foreign=await s.request('/workspaces','POST',s.bootstrap,{workspaceName:'Otra Iglesia',displayName:'Admin Otro',password});
    assert.equal((await s.request('/sync/history?bandId='+bandA,'GET',foreign.body.session)).status,403);
    assert.deepEqual((await s.request('/sync/history?scope=church','GET',foreign.body.session)).body.items,[]);
  }finally{await s.close();}
});

test('workerd history S7.6: multi-device same-user confirmations and multi-page query scale',async()=>{
  const s=await setup();
  try{
    const owner=await s.owner(),bandId=await band(s,owner),songId=await official(s,owner);
    const uA=await createMember(s,owner);
    assert.equal((await s.request('/bands/'+bandId+'/members','POST',owner.session,{userId:uA})).status,200);
    const dev1=(await accept(s,await inviteMember(s,owner,uA))).body;
    const link=await s.request('/devices/link','POST',dev1.session);assert.equal(link.status,200);
    const dev2=(await accept(s,link.body)).body;

    const eventId=crypto.randomUUID();
    const participants=[{userId:uA,part:'Voz'}];
    assert.equal((await operations(s,dev1,[action('event.write',eventId,0,{
      bandId,name:'Campaña multi-dispositivo',kind:'service',startsAt:'2026-08-01T10:00:00Z',timezone:'Europe/Madrid',participants,
    })])).status,200);

    // Concurrent confirmations from two devices + lost-ACK replay across devices.
    const opA=action('performance.confirm',crypto.randomUUID(),0,{
      bandId,eventId,songId,revision:1,performedKey:'C',performedAt:'2026-08-01T10:05:00Z',participants,singerIds:[uA],
    });
    const opB=action('performance.confirm',crypto.randomUUID(),0,{
      bandId,eventId,songId,revision:1,performedKey:'D',performedAt:'2026-08-01T10:15:00Z',participants,singerIds:[uA],
    });
    const [r1,r2]=await Promise.all([operations(s,dev1,[opA]),operations(s,dev2,[opB])]);
    assert.equal(r1.status,200);assert.equal(r2.status,200);
    assert.equal((await operations(s,dev2,[opA])).status,200);

    // Add 60 synthetic performances across batches of 1 (server batch rule for confirm) or batch 20 events -> measure /sync/history pagination.
    for(let i=0;i<60;i++){
      const sec=String(i).padStart(2,'0');
      const res=await operations(s,owner,[action('performance.confirm',crypto.randomUUID(),0,{
        bandId,eventId,songId,revision:1,performedKey:i%2===0?'E':null,performedAt:`2026-08-02T10:00:${sec}Z`,participants,singerIds:[uA],
      })]);
      assert.equal(res.status,200);
    }
    const collected=[];let after=null;const tStart=performance.now();
    for(let pages=0;pages<10;pages++){
      const res=await s.request(`/sync/history?bandId=${bandId}&limit=25${after?'&after='+encodeURIComponent(after):''}`,'GET',dev2.session);
      assert.equal(res.status,200);
      collected.push(...res.body.items);
      after=res.body.nextCursor;
      if(!after)break;
    }
    const queryMs=Math.round(performance.now()-tStart);
    console.log(`workerd /sync/history 62-row 3-page read ms: ${queryMs}`);
    assert.equal(collected.length,62);
    assert.equal(new Set(collected.map(i=>i.id)).size,62);
  }finally{await s.close();}
});
