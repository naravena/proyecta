import type {Client} from '@libsql/client/web';
import type {Transaction} from '@libsql/client/web';
import {admin,authenticate,audit,row,statement,write,type Identity} from '../database';
import {authorizeMusic} from '../permissions';
import {body,ensure,id,digest} from '../security';
import {authorizeCatalogEditor,songbook} from './songbook';
import {collaboration} from './collaboration';
import {applyArrangement,applySingerKey,authorizeSingerKey} from './catalog';

export type Operation={id:string;action:string;entityId:string;baseVersion:number;document:Record<string,unknown>};
export function object(value:unknown,keys:string[],optional:string[]=[]):Record<string,unknown>{
  ensure(value && typeof value==='object' && !Array.isArray(value));const b=value as Record<string,unknown>;
  ensure(keys.every(k=>Object.hasOwn(b,k)) && Object.keys(b).every(k=>keys.includes(k)||optional.includes(k)));return b;
}
export function version(value:unknown){ensure(Number.isSafeInteger(value) && Number(value)>=0);return Number(value);}
export function canonical(value:unknown):string{
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value && typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical((value as Record<string,unknown>)[k])).join(',')+'}';
  return JSON.stringify(value);
}
export function validateSong(value:unknown):Record<string,unknown>{
  const s=object(value,['id','title','author','slides','chords'],['artist','key','bpm','timeSignature','notes','sourceId','sourceFormat','sourceMetadata']);id(s.id);
  ensure(typeof s.title==='string' && s.title.trim().length>0 && s.title.length<=1000);
  for(const key of ['author','chords','artist','key','timeSignature','notes'])ensure(s[key]===undefined || typeof s[key]==='string');
  ensure(s.bpm===undefined || s.bpm===null || (typeof s.bpm==='number' && Number.isFinite(s.bpm) && s.bpm>0));
  ensure(Array.isArray(s.slides) && s.slides.length>0 && s.slides.length<=200);
  const ids=new Set<string>();let hasText=false;
  for(const value of s.slides){const slide=object(value,['id','body'],['label','imagePath','chordsBody']);const key=id(slide.id);ensure(!ids.has(key));ids.add(key);
    ensure(typeof slide.body==='string');hasText ||= slide.body.trim().length>0;
    for(const field of ['label','chordsBody'])ensure(slide[field]===undefined || typeof slide[field]==='string');
    ensure(slide.imagePath===undefined || slide.imagePath===null || typeof slide.imagePath==='string');
  }
  for(const key of ['sourceId','sourceFormat'])ensure(s[key]===undefined || s[key]===null || typeof s[key]==='string');
  ensure(hasText);return s;
}
export async function feed(tx:Transaction,a:Identity,op:Operation,type:string,entity:string,revision:number,document:unknown,action='upsert'){
  await tx.execute(statement('INSERT INTO sync_changes(workspace_id,operation_id,entity_type,entity_id,entity_version,action,document_json) VALUES (?,?,?,?,?,?,?)',a.workspace,op.id,type,entity,revision,action,JSON.stringify(document)));
}
// Entity handlers are explicit. No arbitrary table, generic official upsert or client actor.
export async function authorizeOperation(tx:Transaction,a:Identity,op:Operation){
  if(op.action==='song.propose'){await authorizeMusic(tx,a,'propose');return;}
  if(op.action==='catalog.singer-key.write'){await authorizeSingerKey(tx,a,op);return;}
  if(['catalog.variant.write','catalog.variant.copy','catalog.variant.grant'].includes(op.action))return;
  if(op.action==='catalog.projector'){admin(a);return;}
  if(op.action==='catalog.variant.adopt'){admin(a,false);return;}
  if(op.action==='song.sync' || op.action==='song.trash'){await authorizeCatalogEditor(tx,a);return;}
  if(['proposal.decide','song.restore'].includes(op.action)){await authorizeMusic(tx,a,'approve');return;}
  if(op.action==='song.purge'){await authorizeMusic(tx,a,'purge');return;}
  if(['setlist.write','setlist.publish','event.write','performance.confirm','performance.void'].includes(op.action)){
    const band=id(op.document.bandId);await authorizeMusic(tx,a,op.action==='setlist.publish'?'setlist.publish':'setlist.write',band);return;
  }
  ensure(false);
}
export async function applyOperation(tx:Transaction,a:Identity,op:Operation):Promise<unknown>{
  if(op.action==='catalog.singer-key.write')return applySingerKey(tx,a,op);
  const handled=await songbook(tx,a,op) ?? await applyArrangement(tx,a,op) ?? await collaboration(tx,a,op);if(handled!==undefined)return handled;
  const d=object(op.document,['song','baseRevision']);const song=validateSong(d.song),songId=id(song.id);
  ensure(!await row(tx,"SELECT 1 FROM sync_changes WHERE workspace_id=? AND entity_type='song' AND entity_id=? AND json_extract(document_json,'$.purged')=1 LIMIT 1",a.workspace,songId),409,'HISTORY_PROTECTED');
  const current=await row(tx,'SELECT * FROM songs WHERE workspace_id=? AND id=?',a.workspace,songId);
  ensure((current?Number(current.version):0)===op.baseVersion,409,'CONFLICT');
  ensure(!current || current.deleted_at===null,409,'CONFLICT');
  ensure(d.baseRevision===(current?Number(current.current_revision):null),409,'CONFLICT');
  ensure(!await row(tx,'SELECT 1 FROM song_proposals WHERE workspace_id=? AND id=?',a.workspace,op.entityId),409,'CONFLICT');
  await tx.execute(statement('INSERT INTO song_proposals(workspace_id,id,song_id,base_revision,author_user_id,song_json) VALUES (?,?,?,?,?,?)',a.workspace,op.entityId,songId,d.baseRevision as number|null,a.user,JSON.stringify(song)));
  const result={entityId:op.entityId,version:1,status:'pending'};
  await feed(tx,a,op,'proposal',op.entityId,1,{id:op.entityId,songId,baseRevision:d.baseRevision,authorUserId:a.user,song});
  await audit(tx,a,'song.propose',op.entityId);return result;
}
export async function syncOperations(req:Request,db:Client,path:string,hash:string){
  if(path!=='/sync/operations' || req.method!=='POST')return undefined;
  const b=await body(req,['operations']);ensure(Array.isArray(b.operations) && b.operations.length>0 && b.operations.length<=20);
  const operations=b.operations.map(value=>{const op=object(value,['id','action','entityId','baseVersion','document']);id(op.id);id(op.entityId);version(op.baseVersion);ensure(typeof op.action==='string');ensure(op.document && typeof op.document==='object' && !Array.isArray(op.document));return op as Operation;});
  ensure(new Set(operations.map(o=>o.id)).size===operations.length);
  ensure(operations.reduce((n,o)=>n+(Array.isArray(o.document.entries)?o.document.entries.length:0)+(Array.isArray(o.document.participants)?o.document.participants.length:0),0)<=100);
  if(operations.some(o=>['setlist.publish','performance.confirm'].includes(o.action)))ensure(operations.length===1);
  return write(db,async tx=>{
    const a=await authenticate(tx,hash),results=[];
    for(const op of operations){
      await authorizeOperation(tx,a,op);
      const requestHash=digest(canonical(op));const prior=await row(tx,'SELECT * FROM sync_operations WHERE workspace_id=? AND id=?',a.workspace,op.id);
      if(prior){ensure(prior.actor_user_id===a.user && prior.request_hash===requestHash,409,'CONFLICT');results.push(JSON.parse(String(prior.result_json)));continue;}
      // Deferred FK permits domain/feed first; the operation/result is inserted
      // before COMMIT. Failure in any action/audit rolls back the entire batch.
      await tx.execute('PRAGMA defer_foreign_keys=ON');
      const result=await applyOperation(tx,a,op);
      await tx.execute(statement('INSERT INTO sync_operations(workspace_id,id,actor_user_id,request_hash,result_json) VALUES (?,?,?,?,?)',a.workspace,op.id,a.user,requestHash,JSON.stringify(result)));results.push(result);
    }
    return {results};
  });
}
