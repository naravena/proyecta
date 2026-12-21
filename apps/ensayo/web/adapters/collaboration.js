import {read, update, migrateProfiles} from './storage.js';
import {invitationQr,music,historyQueryWasm,historyStatsWasm,historyNormalizePartWasm} from './music.js';
let key, profiles = [], active, running, generation = 0, retryAt = 0, attempt = 0;
let vaultRevision = 0;
let localOpen = false;
const encoder = new TextEncoder();
const fresh = () => ({pending:[],drafts:{},documents:{},staging:{},cursor:null,snapshot:true});
const songContent = song => ({id:song.id,title:song.title,author:song.author,slides:(song.slides || []).map(s=>({id:s.id,body:s.body,imagePath:s.imagePath ?? null,label:s.label ?? '',chordsBody:s.chordsBody ?? ''})),chords:song.chords,artist:song.artist ?? '',key:song.key ?? '',bpm:song.bpm ?? null,timeSignature:song.timeSignature ?? '',notes:song.notes ?? '',sourceId:song.sourceId ?? null,sourceFormat:song.sourceFormat ?? null,sourceMetadata:song.sourceMetadata ?? null});
const sameSong = (a,b) => Boolean(a && b) && JSON.stringify(songContent(a))===JSON.stringify(songContent(b));
const scopeOf = (p, band) => `${p.id}:${p.workspaceId}:${p.userId}:${band || ''}`;
const profileInfo = id => { const p = profiles.find(p=>p.id === id); if ((!key && !localOpen) || !p) throw new Error('Abre un perfil local'); return p; };
const profile = id => { const p=profileInfo(id);if(!p.session) throw new Error('Vuelve a iniciar sesión o vincular el dispositivo');return p; };
const requireScope = scope => { if (!active || active.scope !== scope) throw new Error('El perfil o banda cambió; no se guardó en otro ámbito'); return active; };
const revocationKey = p => `revocation:${p.base}:${p.workspaceId}:${p.userId}`;
async function cacheHidden(p, data) {
  const marker = p && await read(revocationKey(p));
  return Boolean(marker && (data.revocation !== marker || data.snapshot));
}
async function requireWritable(a) {
  if (a.needsAuthentication && await cacheHidden(profileInfo(a.id), await read(a.scope) || fresh())) {
    throw new Error('Sin acceso compartido: el borrador se conserva en solo lectura');
  }
}
async function vaultSave() {
  if (localOpen) {
    const saved=await update('local-profiles',current=>{
      if ((current?.revision || 0)!==vaultRevision) throw new Error('Los perfiles cambiaron en otra pestaña. Reabre el almacén antes de guardar.');
      return {
        revision:vaultRevision+1,
        profiles:profiles.map(({session,...p})=>p),
        lastActive:active ? {id:active.id,bandId:active.bandId} : (current?.lastActive || null),
        locked: active ? false : Boolean(current?.locked),
      };
    });
    vaultRevision=saved.revision;return;
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({name:'AES-GCM',iv},key,encoder.encode(JSON.stringify(profiles)));
  const saved = await update('vault', current => {
    if (!current || (current.revision || 0) !== vaultRevision) throw new Error('Los perfiles cambiaron en otra pestaña. Reabre el almacén antes de guardar.');
    return {salt:current.salt,iv,ciphertext,revision:vaultRevision+1};
  });
  vaultRevision = saved.revision;
}
async function unlock(phrase) {
  if (typeof phrase !== 'string' || phrase.length < 12) throw new Error('La clave local necesita 12 caracteres');
  const vault = await update('vault', current => current || {salt:crypto.getRandomValues(new Uint8Array(16))});
  const material = await crypto.subtle.importKey('raw',encoder.encode(phrase),'PBKDF2',false,['deriveKey']);
  const candidate = await crypto.subtle.deriveKey({name:'PBKDF2',salt:vault.salt,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  let decoded = [];
  if (vault.ciphertext) {
    try { decoded = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:vault.iv},candidate,vault.ciphertext))); }
    catch { throw new Error('Clave incorrecta o almacén dañado; no se han borrado datos'); }
  }
  generation++; active = null; profiles = decoded; key = candidate; localOpen=false; vaultRevision = vault.revision || 0;
  await vaultSave();
}
async function request(p,path,body,method,operation) {
  const base = new URL(p.base);
  if (base.protocol !== 'https:' || !['/v1','/functions/v1/proyecta/v1'].includes(base.pathname) || base.search || base.hash || base.username || base.password) throw new Error('Usa una URL HTTPS válida de la API v1');
  const response = await fetch(p.base + path,{method:method || (body ? 'POST':'GET'),headers:{'Content-Type':'application/json',...(operation ? {'Idempotency-Key':operation} : {}),...(p.session ? {Authorization:`Bearer ${p.session}`} : {})},body:body ? JSON.stringify(body):undefined,credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30000)});
  if (!response.ok) {
    const error = new Error(
      response.status === 401
        ? 'Sesión caducada o revocada; vuelve a vincular el perfil. Se conservan borradores.'
        : response.status === 403
          ? 'Requiere permiso suficiente o reforzar sesión administrativa (5 min).'
          : response.status === 409
            ? 'Conflicto pendiente; revisa conexión y borradores.'
            : 'Sincronización pendiente; revisa conexión y permisos'
    );
    error.status = response.status;
    throw error;
  }
  const raw = await response.text();
  if (raw.length > 4*1024*1024) throw new Error('Respuesta excede límites');
  return JSON.parse(raw);
}
async function status() {
  const data = active ? await read(active.scope) || fresh() : null;
  const activeProfile = active ? profiles.find(item => item.id === active.id) : null;
  const availableSongs = data && !await cacheHidden(activeProfile,data)
    ? Object.values(data.documents || {}).filter(row => row.entityType === 'song' && row.document?.deleted !== true && row.document?.song).length
    : 0;
  const revoked = Boolean(active && (!activeProfile?.session || active.needsAuthentication));
  const phase = !active ? null : revoked ? 'reauthorize' : active.phase || (data?.snapshot ? 'download' : 'complete');
  return {
    unlocked: Boolean(key || localOpen),
    profiles: profiles.map(({session, ...p}) => ({...p, needsAuthentication: !session})),
    active: active ? {
      ...active,
      pending: data.pending,
      availableSongs,
      phase,
      needsAuthentication: revoked,
      lastSyncMs: active.lastSyncMs ?? null,
      connection: revoked
        ? 'Sesión caducada o revocada; vuelve a iniciar sesión'
        : active.connection || 'Esperando sincronización',
    } : null,
  };
}
export async function officialSongs() {
  if (!active) return [];
  const a=active,data = await read(a.scope) || fresh();
  if (await cacheHidden(profileInfo(a.id),data) || active?.scope!==a.scope) return [];
  return Object.values(data.documents || {})
    .filter(row => row.entityType === 'song' && row.document?.deleted !== true && row.document?.song)
    .map(row => row.document.song);
}
export async function sharedSongState() {
  if (!active) return {scope:null,rows:[],edits:{}};
  const scope=active.scope,data=await read(scope) || fresh();
  if (active?.scope!==scope) throw new Error('El perfil cambió; vuelve a abrir la canción.');
  const hidden=await cacheHidden(profileInfo(active.id),data);
  return {scope,rows:hidden?[]:Object.values(data.documents || {}).filter(row=>row.entityType==='song' && !row.document?.deleted && row.document?.song),edits:data.songEdits || {}};
}
export async function saveSharedSong(scope,song,base,original) {
  await requireWritable(requireScope(scope));
  await update(scope,data=>{
    requireScope(scope);data ||= fresh();data.songEdits ||= {};
    const previous=data.songEdits[song.id];
    const current=data.documents?.[`song:${song.id}`]?.document;
    if(original && !sameSong(original,previous?.song || current?.song)) throw new Error('La canción compartida cambió mientras la editabas; conserva el texto y revisa la versión actual.');
    data.songEdits[song.id]={song,baseVersion:previous?.baseVersion ?? base.version,baseRevision:previous?.baseRevision ?? base.revision};
    return data;
  });
}
async function cycle() {
  if (!active || document.hidden || Date.now() < retryAt) return;
  const current = {...active}, p = profile(current.id), epoch = generation;
  const still = () => {if (generation !== epoch || active?.scope !== current.scope) throw new Error('El perfil cambió');};
  active.phase = 'download';
  try {
    const actor = await request(p,'/profile'); still();
    if (actor.userId !== p.userId || actor.workspaceId !== p.workspaceId) throw new Error('La sesión no corresponde a esta cola local');
    const marker=await read(revocationKey(p));
    let data = await read(current.scope) || fresh();
    if(marker && data.revocation!==marker){
      data=await update(current.scope,value=>{
        still();value ||= fresh();
        return {...value,revocation:marker,quarantined:value.pending.map(op=>op.id),cursor:null,snapshot:true,staging:{},privateCatalog:{}};
      });
    }
    const operations = data.pending.filter(op=>!data.quarantined?.includes(op.id)).slice(0,1);
    let rejected = null;
    if (operations.length) {
      try {
        const ack = await request(p,'/sync/operations',{operations}); still();
        if (ack.results?.length !== operations.length || ack.results.some((r,i)=>r.entityId !== operations[i].entityId || !Number.isSafeInteger(r.version) || (operations[i].action==='song.sync' && !Number.isSafeInteger(r.revision)))) throw new Error('Confirmación incompleta; se conserva cola');
        await update(current.scope, value => {
          for(let i=0;i<operations.length;i++){
            const op=operations[i],edit=value.songEdits?.[op.entityId];
            if(op.action==='song.sync' && edit){
              value.songLinks ||= {};
              if(value.localOperations?.[op.id]) value.songLinks[op.entityId]={version:ack.results[i].version,revision:ack.results[i].revision,song:op.document.song};
              else if(value.songLinks[op.entityId]) {value.songLinks[op.entityId].version=ack.results[i].version;value.songLinks[op.entityId].revision=ack.results[i].revision;}
              if(value.localOperations) delete value.localOperations[op.id];
              if(sameSong(edit.song,op.document.song)) delete value.songEdits[op.entityId];
              else {edit.baseVersion=ack.results[i].version;edit.baseRevision=ack.results[i].revision;}
            }
          }
          value.pending=value.pending.filter(op=>!operations.some(sent=>sent.id === op.id));return value;
        });
      } catch (error) {
        const catalogWrite=operations[0].action.startsWith('catalog.') || ['song.sync','setlist.singer-key','performance.confirm','performance.void'].includes(operations[0].action);
        if(catalogWrite && [403,409].includes(error.status)) await update(current.scope,value=>{
          still();
          return {...value,quarantined:[...new Set([...(value.quarantined||[]),operations[0].id])]};
        });
        if (error.status === 409) {await update(current.scope,value=>({...value,conflict:true}));rejected=error;}
        else if ([400, 403, 404, 413].includes(error.status)) rejected = error;
        else throw error;
      }
    }
    for (let pageIndex=0;pageIndex<2;pageIndex++) {
      const position = await read(current.scope) || fresh();
      const query = new URLSearchParams();
      if (current.bandId) query.set('bandId',current.bandId);
      if (position.cursor) query.set('cursor',position.cursor);
      let page;
      try {page = await request(p,`/sync/${position.snapshot?'snapshot':'changes'}?${query}`);}
      catch(error) {
        if (error.status === 409) await update(current.scope,value=>({...value,cursor:null,snapshot:true,staging:{}}));
        throw error;
      }
      still();
      if (!Array.isArray(page.documents) || page.documents.length>100 || typeof page.cursor !== 'string' || page.cursor.length>4096 || typeof page.complete !== 'boolean') throw new Error('Página no válida');
      for (const row of page.documents) if (typeof row.entityType !== 'string' || typeof row.document?.id !== 'string') throw new Error('Documento no válido');
      await update(current.scope,value=>{
        value ||= fresh();
        if (value.cursor !== position.cursor || value.snapshot !== position.snapshot) throw new Error('Otra pestaña avanzó la sincronización; se reintentará sin descartar datos');
        const target = position.snapshot ? value.staging : value.documents;
        for (const row of page.documents) target[`${row.entityType}:${row.document.id}`] = row;
        if (position.snapshot && page.complete) {value.documents=value.staging;value.staging={};}
        value.cursor=page.cursor;value.snapshot=position.snapshot && !page.complete;
        return value;
      });
      if (page.complete) break;
    }
    if (rejected) throw rejected;
    const position = await read(current.scope);
    still();
    active.connection=position?.snapshot?'Descargando cancionero':'Sincronizado';
    active.phase=position?.snapshot?'download':'complete';
    active.needsAuthentication=false;
    active.lastSyncMs=Date.now();
    attempt=0;retryAt=0;
  } catch(error) {
    if (generation === epoch && active?.scope === current.scope) {
      active.connection=error.message;
      active.stopped=error.status===401;
      active.needsAuthentication=error.status===401;
      active.phase=error.status===401?'reauthorize':'error';
      if (error.status===401) {
        await update(revocationKey(p),()=>crypto.randomUUID());
        p.session='';
        try { await vaultSave(); } catch {}
      }
      retryAt=Date.now()+Math.min(300000,1000*2**Math.min(attempt++,8))*(0.75+Math.random()/2);
    }
  }
}
export function sync() {
  if (active?.stopped) return Promise.resolve();
  if (running) return running;
  running=cycle().finally(()=>{running=null;}); return running;
}
function enqueue(data, operation, draft) {
  if (!operation || typeof operation.id !== 'string' || typeof operation.action !== 'string' || !Number.isSafeInteger(operation.baseVersion)) throw new Error('Operación no válida');
  if(encoder.encode(JSON.stringify({operations:[operation]})).length>64*1024)throw new Error('Operación demasiado grande');
  if (/^(setlist|event|performance)\./.test(operation.action) && (!active.bandId || operation.document.bandId !== active.bandId)) throw new Error('Selecciona la banda de esta operación');
  if (data.pending.some(op=>op.id === operation.id)) throw new Error('Operación ya pendiente');
  data.pending.push(operation);data.drafts[operation.id]=draft;return data;
}
function saveAuthProfile(base, displayName, result, fallbackWorkspaceName = '') {
  if (!/^[a-f0-9]{64}$/.test(result.session) || !result.userId || !result.workspaceId) throw new Error('Sesión no válida');
  const previous = profiles.find(p => p.base === base && p.userId === result.userId && p.workspaceId === result.workspaceId);
  const p = {
    id: previous?.id || crypto.randomUUID(),
    base,
    userId: result.userId,
    workspaceId: result.workspaceId,
    workspaceName: result.workspaceName || fallbackWorkspaceName || previous?.workspaceName || '',
    displayName: result.displayName || displayName,
    session: result.session,
    bands: previous?.bands || [],
  };
  profiles = profiles.filter(old => old.id !== p.id);
  profiles.push(p);
  return vaultSave().then(async () => {
    if(active?.id===p.id){active.stopped=false;active.needsAuthentication=false;retryAt=0;void sync();}
    const report = await status();
    return { ...report, linkedProfileId: p.id };
  });
}
export async function dispatch(r) {
  switch(r.action) {
    case 'catalog': {
      const current=requireScope(r.scope),p=profileInfo(current.id),epoch=generation,session=p.session;
      const uuid=value=>{
        if(typeof value!=='string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) throw new Error('Identificador no válido');
        return value;
      };
      const song=uuid(r.song),base='/sync/catalog/'+song,q=r.query;
      let path,key;
      if(q.kind==='song'){path=base;key='song:'+song;}
      else if(q.kind==='variants'){
        path=base+'/variants'+(q.after?'?after='+uuid(q.after):'');
        if(!q.after)key='variants:'+song;
      }else if(q.kind==='singerKey'){
        path=base+'/singers/'+uuid(q.singer)+'/key';
        if(q.singer===p.userId)key='key:'+song+':'+q.singer;
      }else throw new Error('Consulta de cancionero no válida');
      const still=()=>{
        if(generation!==epoch || active?.scope!==r.scope || profileInfo(current.id).session!==session)throw new Error('El perfil cambió');
      };
      const cached=async()=>{
        const data=await read(r.scope) || fresh();
        const hidden=await cacheHidden(p,data);still();
        const local=key && !hidden && data.privateCatalog?.[key];
        if(!local)throw new Error('Sin conexión y sin copia disponible del cancionero');
        return {...local,offline:true};
      };
      if(!session)return cached();
      try{
        const result=await request(p,path);still();
        if(key)await update(r.scope,value=>{
          still();value ||= fresh();
          const local=q.kind==='variants'?{variants:[],own:result.own,next:null}:result;
          return {...value,privateCatalog:{...value.privateCatalog,[key]:local}};
        });
        still();return {...result,offline:false};
      }catch(error){
        still();
        if(error.status===401){
          await update(revocationKey(p),()=>crypto.randomUUID());still();
          p.session='';active.needsAuthentication=true;active.stopped=true;active.phase='reauthorize';
          await vaultSave().catch(()=>{});
          throw error;
        }
        if(error.status && error.status<500)throw error;
        return cached();
      }
    }
    case 'qr': return {svg:await invitationQr(r.text)};
    case 'openLocal': {
      if (key || localOpen) return status();
      const saved=await read('local-profiles');
      if (!saved && (await read('vault'))?.ciphertext) throw new Error('Hay perfiles cifrados anteriores: desbloquéalos para migrarlos sin perder datos.');
      generation++;active=null;profiles=(saved?.profiles || []).map(p=>({...p,session:''}));vaultRevision=saved?.revision || 0;localOpen=true;
      const last = !saved?.locked ? saved?.lastActive : null;
      const target = last && profiles.find(p => p.id === last.id);
      if (target) {
        const band = last.bandId && target.bands.some(b => b.id === last.bandId) ? last.bandId : null;
        active={id:target.id,bandId:band,scope:scopeOf(target,band),stopped:true,connection:'Copia local disponible; vuelve a iniciar sesión para sincronizar'};
        await update(active.scope,value=>value || fresh());
      }
      return status();
    }
    case 'migrateLocal': {
      if (!key || localOpen) throw new Error('Desbloquea primero los perfiles anteriores');
      const saved=await migrateProfiles(vaultRevision,profiles.map(({session,...p})=>p));
      localOpen=true;key=null;vaultRevision=saved.revision;return status();
    }
    case 'unlock': await unlock(r.phrase);return status();
    case 'lock': {
      const wasLocal = localOpen;
      generation++;key=null;localOpen=false;profiles=[];active=null;
      if (wasLocal) {
        const saved = await update('local-profiles', current => {
          if (!current) return current;
          return { ...current, revision: (current.revision || 0) + 1, locked: true };
        });
        vaultRevision = saved?.revision || vaultRevision;
      }
      return status();
    }
    case 'localOnly':
      generation++;active=null;return status();
    case 'status':
    case 'syncStatus':return status();
    case 'invitationProfiles': return request({base:r.base},'/invitations/profiles',{token:r.token,includeKind:true});
    case 'link': {
      if (!key && !localOpen) throw new Error('Abre perfiles');
      const epoch=generation;
      const existing = r.existingProfileId ? profile(r.existingProfileId) : null;
      const result=await request({base:r.base,session:existing?.session},'/invitations/accept',{token:r.token,...(r.name?{displayName:r.name}:{}),deviceLabel:r.label,...(existing?{linkExisting:true}:{}),...(r.profileId?{profileId:r.profileId}:{})});
      if (generation!==epoch) throw new Error('El perfil cambió');
      return saveAuthProfile(r.base, r.name, result);
    }
    case 'createWorkspace': {
      if (!key && !localOpen) throw new Error('Abre perfiles');
      const epoch=generation;
      const result=await request({base:r.base,session:r.token},'/workspaces',{workspaceName:r.workspaceName,displayName:r.name,password:r.password});
      if (generation!==epoch) throw new Error('El perfil cambió');
      return saveAuthProfile(r.base, r.name, result, r.workspaceName);
    }
    case 'adminLogin': {
      if (!key && !localOpen) throw new Error('Abre perfiles');
      const epoch=generation;
      const displayName = r.displayName?.trim();
      const result=await request({base:r.base},'/admin/login',{workspaceName:r.workspaceName,...(displayName?{displayName}:{}),password:r.password,deviceLabel:r.label});
      if (generation!==epoch) throw new Error('El perfil cambió');
      return saveAuthProfile(r.base, displayName || r.workspaceName, result, r.workspaceName);
    }
    case 'accountLogin': {
      const p=profileInfo(r.id), epoch=generation;
      const result=await request({base:p.base},'/admin/login',{
        workspaceId:p.workspaceId,userId:p.userId,password:r.password,deviceLabel:r.label,
      });
      if (generation!==epoch) throw new Error('El perfil cambió');
      return saveAuthProfile(p.base,p.displayName,result,p.workspaceName);
    }
    case 'recoverAdminCode':return request({base:r.base},'/recovery/code',{userId:r.userId,code:r.code,password:r.password});
    case 'recoverTemporary':return request({base:r.base},'/recovery/temporary',{userId:r.userId,workspaceId:r.workspaceId,temporaryPassword:r.temporaryPassword,password:r.password});
    case 'bands': {
      const p=profile(r.id),epoch=generation;
      const result=await request(p,'/bands');
      if(epoch!==generation) throw new Error('El perfil cambió');
      if(!Array.isArray(result.bands)) throw new Error('Bandas no válidas');
      p.bands=result.bands;
      if (!p.workspaceName) {
        try { const info = await request(p,'/profile'); if (info.workspaceName) p.workspaceName = info.workspaceName; } catch {}
      }
      await vaultSave();return status();
    }
    case 'activate': {
      const p=profileInfo(r.id);
      if(r.band && !p.bands.some(b=>b.id===r.band)) throw new Error('Banda no disponible');
      generation++;active={id:p.id,bandId:r.band || null,scope:scopeOf(p,r.band),stopped:!p.session,needsAuthentication:!p.session,phase:p.session?'download':'reauthorize',lastSyncMs:null,...(!p.session?{connection:'Copia local disponible; vuelve a iniciar sesión para sincronizar'}:{})};retryAt=0;
      await update(active.scope,value=>value || fresh());if(localOpen) await vaultSave();if(p.session) void sync();return status();
    }
    case 'foreground': if(r.active) void sync();return null;
    case 'reconnect': if (active) {profile(active.id);active.stopped = false; retryAt = 0; } await sync();return status();
    case 'syncLocalSongbook': {
      const a=requireScope(r.scope ?? active?.scope),authenticated=Boolean(profileInfo(a.id).session);
      await requireWritable(a);
      const local=(await read('library'))?.library?.songs || [];
      let queued=0;
      await update(a.scope,data=>{
        requireScope(a.scope);data ||= fresh();
        if(data.snapshot) throw new Error('Primero descarga el cancionero de esta iglesia.');
        data.songEdits ||= {};data.songLinks ||= {};
        for(const song of local){
          if(data.songEdits[song.id]) continue;
          if(data.suppressedSongs?.[song.id]) {
            if(sameSong(data.suppressedSongs[song.id],song)) continue;
            delete data.suppressedSongs[song.id];
          }
          const link=data.songLinks[song.id],remote=data.documents?.[`song:${song.id}`];
          if(!link && remote) {
            if(!remote.document.deleted && sameSong(song,remote.document.song) && Number.isSafeInteger(remote.document.version) && Number.isSafeInteger(remote.document.revision)){
              data.songLinks[song.id]={version:remote.document.version,revision:remote.document.revision,song};continue;
            }
            throw new Error('Una canción local coincide con una canción de la iglesia sin revisión de origen; revisa el conflicto antes de enviar.');
          }
          if(link && sameSong(link.song,song)) continue;
          data.songEdits[song.id]={song,baseVersion:link?.version || 0,baseRevision:link?.revision || null,localOnly:true};
        }
        for(const [songId,edit] of Object.entries(data.songEdits || {})){
          if(data.pending.some(op=>op.action==='song.sync' && op.entityId===songId)) continue;
          const operation={id:crypto.randomUUID(),action:'song.sync',entityId:songId,baseVersion:edit.baseVersion,document:{baseRevision:edit.baseRevision,song:edit.song}};
          if(edit.localOnly){data.localOperations ||= {};data.localOperations[operation.id]=true;}
          enqueue(data,operation,edit);queued++;
        }
        return data;
      });
      if(!authenticated)return {queued,needsAuthentication:true};
      retryAt=0;
      let previous=Infinity,unchanged=0;
      for(let n=0;n<queued+2;n++){
        await sync();
        const remaining=(await read(a.scope))?.pending.filter(op=>op.action==='song.sync').length || 0;
        if(!remaining) break;
        unchanged=remaining>=previous?unchanged+1:0;previous=remaining;
        if(unchanged>=1) break;
      }
      return {queued};
    }
    case 'documents': {
      const a=requireScope(active?.scope),data=await read(a.scope) || fresh();
      if (await cacheHidden(profileInfo(a.id),data)) return [];
      return Object.values(data.documents).filter(row=>row.entityType===r.kind && row.document.id>r.after).sort((a,b)=>a.document.id.localeCompare(b.document.id)).slice(0,100);
    }
    case 'drafts': {const a=requireScope(active?.scope),data=await read(a.scope) || fresh();return Object.entries(data.drafts).filter(([id])=>id>r.after).sort(([a],[b])=>a.localeCompare(b)).slice(0,100).map(([id,draft])=>({id,draft}));}
    case 'saveDraft': {const a=requireScope(r.scope);await requireWritable(a);await update(a.scope,data=>{data ||= fresh();data.drafts[r.id]=r.draft;return data;});return null;}
    case 'queue': {const a=requireScope(r.scope);await requireWritable(a);await update(a.scope,data=>{requireScope(r.scope);return enqueue(data || fresh(),r.operation,r.draft);});retryAt=0;void sync();return null;}
    case 'resolve': {
      const a=requireScope(r.scope);await requireWritable(a);await update(a.scope,data=>{
        requireScope(r.scope);const original=data.pending.find(op=>op.id===r.id);if(!original) throw new Error('Pendiente no encontrado');
        if(!r.replacement && original.action==='song.sync'){
          const edit=data.songEdits?.[original.entityId];
          if(edit && sameSong(edit.song,original.document.song)) delete data.songEdits[original.entityId];
        }
        if(data.localOperations?.[r.id]){
          if(!r.replacement){data.suppressedSongs ||= {};data.suppressedSongs[original.entityId]=original.document.song;}
          delete data.localOperations[r.id];
          if(r.replacement) data.localOperations[r.replacement.id]=true;
        }
        data.pending=data.pending.filter(op=>op.id!==r.id);
        if(data.quarantined)data.quarantined=data.quarantined.filter(id=>id!==r.id);
        if(r.replacement) {if(r.replacement.id===r.id) throw new Error('La resolución necesita otro UUID');enqueue(data,r.replacement,r.draft);}
        return data;
      });retryAt=0;void sync();return null;
    }
    case 'account': {
      const p=profile(r.id), op=r.operation;
      if(op.kind==='profile') return request(p,'/profile');
      if(op.kind==='changePassword') return request(p,'/admin/password',{password:op.password},'PUT');
      if(op.kind==='recoveryCodes') return request(p,'/recovery/codes',{});
      if(op.kind==='sessions') return request(p,'/sessions');
      if(op.kind==='reinforce') return request(p,'/admin/reinforce',{password:op.password});
      if(op.kind==='offerSuccession') return request(p,'/admin/transfer',{userId:op.user});
      if(op.kind==='acceptSuccession') {
        const result=await request(p,'/admin/transfer/accept',{token:op.token,password:op.password});
        await update(revocationKey(p),()=>crypto.randomUUID());
        p.session='';
        if (active?.id===p.id) {active.stopped=true;active.needsAuthentication=true;}
        if (profiles.includes(p) && (key || localOpen)) await vaultSave();
        return result;
      }
      if(op.kind==='inviteMember') return request(p,'/invitations',{userId:op.user});
      if(op.kind==='revokeInvitation'){
        if (!/^[a-f0-9]{64}$/.test(op.invitation)) throw new Error('Invitación no válida');
        return request(p,'/invitations/'+op.invitation,undefined,'DELETE');
      }
      if(op.kind==='createBand') return request(p,'/bands',{name:op.name},'POST',op.operation);
      if(op.kind==='members') return request(p,'/members');
      if(op.kind==='createMember') return request(p,'/members',{displayName:op.name},undefined,op.operation);
      if(op.kind==='addBandMember') return request(p,`/bands/${op.band}/members`,{userId:op.user});
      if(op.kind==='setBandMemberRole') return request(p,`/bands/${op.band}/members/${op.user}`,{role:op.role,expectedVersion:op.expectedVersion},'PATCH');
      if(op.kind==='setMemberRole') return request(p,`/members/${op.user}`,{role:op.role,expectedVersion:op.expectedVersion},'PATCH');
      if(op.kind==='updateMember') return request(p,`/members/${op.user}`,{...(op.displayName!==undefined?{displayName:op.displayName}:{}),...(op.role!==undefined?{role:op.role}:{}),expectedVersion:op.expectedVersion},'PATCH');
      if(op.kind==='deleteMember') return request(p,`/members/${op.user}`,null,'DELETE');
      if(op.kind==='removeBandMember') return request(p,`/bands/${op.band}/members/${op.user}`,null,'DELETE');
      if(op.kind==='deviceLink') return request(p,'/devices/link',{});
      if(op.kind==='revoke') return request(p,`/sessions/${op.device || 'current'}`,null,'DELETE');
      throw new Error('Operación de cuenta no disponible');
    }
    case 'personalView':return (await music('personal_view',{songs:[],setlists:[]},r)).result;
    case 'variantView':return (await music('variant_view',{songs:[],setlists:[]},r)).result;
    case 'prepareSong':return (await music('prepare_song',{songs:[],setlists:[]},r)).result;
    case 'historyRemote': {
      const a = active;
      if (!a) throw new Error('Desbloquea un perfil local');
      const p = profile(a.id);
      const q = new URLSearchParams();
      for (const [k, v] of Object.entries(r.query || {})) {
        if (v !== undefined && v !== null && String(v).trim() !== '') q.set(k, String(v));
      }
      const qs = q.toString();
      return request(p, '/sync/history' + (qs ? '?' + qs : ''));
    }
    case 'historyQuery':
      return historyQueryWasm(r.records || [], r.filter || {});
    case 'historyStats':
      return historyStatsWasm(r.records || [], r.catalog || [], r.planned || [], r.filter || {}, r.referenceLocalDate || null);
    case 'historyNormalizePart':
      return historyNormalizePartWasm(r.raw || '');
    default:throw new Error('Operación no disponible');
  }
}
setInterval(()=>{if(!document.hidden) void sync();},30000);
