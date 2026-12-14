import {read, update} from './storage.js';
import {music} from './music.js';
let key, profiles = [], active, running, generation = 0, retryAt = 0, attempt = 0;
let vaultRevision = 0;
const encoder = new TextEncoder();
const fresh = () => ({pending:[],drafts:{},documents:{},staging:{},cursor:null,snapshot:true});
const scopeOf = (p, band) => `${p.id}:${p.workspaceId}:${p.userId}:${band || ''}`;
const profile = id => { const p = profiles.find(p=>p.id === id); if (!key || !p) throw new Error('Desbloquea un perfil local'); return p; };
const requireScope = scope => { if (!active || active.scope !== scope) throw new Error('El perfil o banda cambió; no se guardó en otro ámbito'); return active; };
async function vaultSave() {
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
  generation++; active = null; profiles = decoded; key = candidate; vaultRevision = vault.revision || 0;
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
  return {unlocked:Boolean(key),profiles:profiles.map(({session,...p})=>p),active:active ? {...active,pending:data.pending,connection:active.connection || 'Esperando sincronización'}:null};
}
export async function officialSongs() {
  if (!active) return [];
  const data = await read(active.scope) || fresh();
  return Object.values(data.documents || {})
    .filter(row => row.entityType === 'song' && row.document?.deleted !== true && row.document?.song)
    .map(row => row.document.song);
}
async function cycle() {
  if (!active || document.hidden || Date.now() < retryAt) return;
  const current = {...active}, p = profile(current.id), epoch = generation;
  const still = () => {if (generation !== epoch || active?.scope !== current.scope) throw new Error('El perfil cambió');};
  try {
    const actor = await request(p,'/profile'); still();
    if (actor.userId !== p.userId || actor.workspaceId !== p.workspaceId) throw new Error('La sesión no corresponde a esta cola local');
    const data = await read(current.scope) || fresh();
    const operations = data.pending.slice(0,1);
    let rejected = null;
    if (operations.length) {
      try {
        const ack = await request(p,'/sync/operations',{operations}); still();
        if (ack.results?.length !== operations.length || ack.results.some((r,i)=>r.entityId !== operations[i].entityId || !Number.isSafeInteger(r.version))) throw new Error('Confirmación incompleta; se conserva cola');
        await update(current.scope, value => ({...value,pending:value.pending.filter(op=>!operations.some(sent=>sent.id === op.id))}));
      } catch (error) {
        if (error.status === 409) await update(current.scope,value=>({...value,conflict:true}));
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
    still();active.connection=position?.snapshot?'Descargando cancionero':'Sincronizado'; attempt=0;retryAt=0;
  } catch(error) {
    if (generation === epoch && active?.scope === current.scope) {
      active.connection=error.message;
      active.stopped=error.status===401;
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
  if (/^(setlist|event|performance)\./.test(operation.action) && (!active.bandId || operation.document.bandId !== active.bandId)) throw new Error('Selecciona la banda de esta operación');
  if (data.pending.some(op=>op.id === operation.id)) throw new Error('Operación ya pendiente');
  data.pending.push(operation);data.drafts[operation.entityId]=draft;return data;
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
  return vaultSave().then(() => status());
}
export async function dispatch(r) {
  switch(r.action) {
    case 'unlock': await unlock(r.phrase);return status();
    case 'lock': generation++;key=null;profiles=[];active=null;return status();
    case 'status':
    case 'syncStatus':return status();
    case 'link': {
      if (!key) throw new Error('Desbloquea perfiles');
      const epoch=generation;
      const existing = r.existingProfileId ? profile(r.existingProfileId) : null;
      const result=await request({base:r.base,session:existing?.session},'/invitations/accept',{token:r.token,displayName:r.name,deviceLabel:r.label,...(existing?{linkExisting:true}:{})});
      if (generation!==epoch) throw new Error('El perfil cambió');
      return saveAuthProfile(r.base, r.name, result);
    }
    case 'createWorkspace': {
      if (!key) throw new Error('Desbloquea perfiles');
      const epoch=generation;
      const result=await request({base:r.base,session:r.token},'/workspaces',{workspaceName:r.workspaceName,displayName:r.name,password:r.password});
      if (generation!==epoch) throw new Error('El perfil cambió');
      return saveAuthProfile(r.base, r.name, result, r.workspaceName);
    }
    case 'adminLogin': {
      if (!key) throw new Error('Desbloquea perfiles');
      const epoch=generation;
      const displayName = r.displayName?.trim();
      const result=await request({base:r.base},'/admin/login',{workspaceName:r.workspaceName,...(displayName?{displayName}:{}),password:r.password,deviceLabel:r.label});
      if (generation!==epoch) throw new Error('El perfil cambió');
      return saveAuthProfile(r.base, displayName || r.workspaceName, result, r.workspaceName);
    }
    case 'recoverAdminCode':return request({base:r.base},'/recovery/code',{userId:r.userId,code:r.code,password:r.password});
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
      const p=profile(r.id);
      if(r.band && !p.bands.some(b=>b.id===r.band)) throw new Error('Banda no disponible');
      generation++;active={id:p.id,bandId:r.band || null,scope:scopeOf(p,r.band)};retryAt=0;
      await update(active.scope,value=>value || fresh());void sync();return status();
    }
    case 'foreground': if(r.active) void sync();return null;
    case 'reconnect': if (active) { active.stopped = false; retryAt = 0; } await sync();return status();
    case 'documents': {
      const a=requireScope(active?.scope),data=await read(a.scope) || fresh();
      return Object.values(data.documents).filter(row=>row.entityType===r.kind && row.document.id>r.after).sort((a,b)=>a.document.id.localeCompare(b.document.id)).slice(0,100);
    }
    case 'drafts': {const a=requireScope(active?.scope),data=await read(a.scope) || fresh();return Object.entries(data.drafts).filter(([id])=>id>r.after).sort(([a],[b])=>a.localeCompare(b)).slice(0,100).map(([id,draft])=>({id,draft}));}
    case 'saveDraft': {const a=requireScope(r.scope);await update(a.scope,data=>{data ||= fresh();data.drafts[r.id]=r.draft;return data;});return null;}
    case 'queue': {const a=requireScope(r.scope);await update(a.scope,data=>{requireScope(r.scope);return enqueue(data || fresh(),r.operation,r.draft);});retryAt=0;void sync();return null;}
    case 'resolve': {
      const a=requireScope(r.scope);await update(a.scope,data=>{requireScope(r.scope);if(!data.pending.some(op=>op.id===r.id)) throw new Error('Pendiente no encontrado');data.pending=data.pending.filter(op=>op.id!==r.id);if(r.replacement) {if(r.replacement.id===r.id) throw new Error('La resolución necesita otro UUID');enqueue(data,r.replacement,r.draft);}return data;});retryAt=0;void sync();return null;
    }
    case 'account': {
      const p=profile(r.id), op=r.operation;
      if(op.kind==='profile') return request(p,'/profile');
      if(op.kind==='changePassword') return request(p,'/admin/password',{password:op.password},'PUT');
      if(op.kind==='recoveryCodes') return request(p,'/recovery/codes',{});
      if(op.kind==='sessions') return request(p,'/sessions');
      if(op.kind==='reinforce') return request(p,'/admin/reinforce',{password:op.password});
      if(op.kind==='invitation') return request(p,'/invitations',op.band?{bandId:op.band}:{});
      if(op.kind==='createBand') return request(p,'/bands',{name:op.name},'POST',op.operation);
      if(op.kind==='members') return request(p,'/members');
      if(op.kind==='addBandMember') return request(p,`/bands/${op.band}/members`,{userId:op.user});
      if(op.kind==='setBandMemberRole') return request(p,`/bands/${op.band}/members/${op.user}`,{role:op.role,expectedVersion:op.expectedVersion},'PATCH');
      if(op.kind==='setMemberRole') return request(p,`/members/${op.user}`,{role:op.role,expectedVersion:op.expectedVersion},'PATCH');
      if(op.kind==='removeBandMember') return request(p,`/bands/${op.band}/members/${op.user}`,null,'DELETE');
      if(op.kind==='deviceLink') return request(p,'/devices/link',{});
      if(op.kind==='revoke') return request(p,`/sessions/${op.device || 'current'}`,null,'DELETE');
      throw new Error('Operación de cuenta no disponible');
    }
    case 'personalView':return (await music('personal_view',{songs:[],setlists:[]},r)).result;
    case 'prepareSong':return (await music('prepare_song',{songs:[],setlists:[]},r)).result;
    default:throw new Error('Operación no disponible');
  }
}
setInterval(()=>{if(!document.hidden) void sync();},30000);
