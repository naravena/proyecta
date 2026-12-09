import type {Client} from '@libsql/client/web';
import {authenticate,bandMember,row,statement,write,type DB,type Identity,type Env} from '../database';
import {ensure,bucket,equal,now,id} from '../security';

const PAGE=100, MAX_BYTES=256*1024;
type Cursor={v:1;workspace:string;user:string;band:string;access:string;mode:'snapshot'|'changes';watermark:string;table:number;after:string;expires:number};
// Metadata only, never secrets or musical documents. MAC binds every cursor to
// the current subject/scope/access set; a cursor is never an authorization grant.
function encode(env:Env,c:Cursor){const json=JSON.stringify(c);return btoa(json)+'.'+bucket(env.RATE_LIMIT_KEY,'sync-cursor:'+json);}
function decode(env:Env,value:string):Cursor{
  ensure(value.length<=4096,409,'CURSOR_RESET');
  try {const [payload,mac,...rest]=value.split('.');const json=atob(payload);ensure(rest.length===0 && typeof mac==='string' && equal(mac,bucket(env.RATE_LIMIT_KEY,'sync-cursor:'+json)),409,'CURSOR_RESET');
    const c=JSON.parse(json) as Cursor;ensure(c.v===1 && c.expires>now() && /^\d+$/.test(c.watermark) && Number.isSafeInteger(c.table) && c.table>=0 && typeof c.after==='string',409,'CURSOR_RESET');return c;
  }catch{ensure(false,409,'CURSOR_RESET');}
}
async function access(db:DB,a:Identity,band:string){
  if(band)await bandMember(db,a,band); // Admin sessions do not implicitly bypass scope membership.
  const membership=await row(db,'SELECT role,version,deleted_at FROM workspace_members WHERE workspace_id=? AND user_id=?',a.workspace,a.user);
  const bands=(await db.execute(statement(`SELECT m.band_id,m.version,m.role,m.deleted_at,b.version AS band_version,b.deleted_at AS band_deleted
    FROM band_members m JOIN bands b ON b.workspace_id=m.workspace_id AND b.id=m.band_id
    WHERE m.workspace_id=? AND m.user_id=? ORDER BY m.band_id`,a.workspace,a.user))).rows;
  return bucket(a.workspace,JSON.stringify({membership,bands}));
}
async function watermark(db:DB,workspace:string){return String((await row(db,'SELECT CAST(coalesce(max(sequence),0) AS TEXT) AS n FROM sync_changes WHERE workspace_id=?',workspace))!.n);}

// Snapshot reads are keyset-paged under one fixed feed watermark. A mutation
// between pages explicitly resets the snapshot instead of mixing revisions.
// This also includes legacy data that predates the incremental feed.
const churchTables=[
  {type:'song',sql:`SELECT s.id AS key,json_object('id',s.id,'version',s.version,'revision',s.current_revision,'deleted',s.deleted_at IS NOT NULL,'song',json(r.song_json)) AS document FROM songs s JOIN song_revisions r ON r.workspace_id=s.workspace_id AND r.song_id=s.id AND r.revision=s.current_revision WHERE s.workspace_id=? AND s.id>? ORDER BY s.id LIMIT ?`},
  {type:'proposal',sql:`SELECT id AS key,json_object('id',id,'songId',song_id,'baseRevision',base_revision,'authorUserId',author_user_id,'song',json(song_json)) AS document FROM song_proposals WHERE workspace_id=? AND id>? ORDER BY id LIMIT ?`},
  {type:'proposal_decision',sql:`SELECT proposal_id AS key,json_object('id',proposal_id,'decision',decision,'actorUserId',actor_user_id) AS document FROM proposal_decisions WHERE workspace_id=? AND proposal_id>? ORDER BY proposal_id LIMIT ?`},
];
const bandTables=[
  {type:'setlist',sql:`SELECT s.id AS key,json_object('id',s.id,'name',s.name,'version',s.version,'date',s.scheduled_date,'eventId',s.event_id,'deleted',s.deleted_at IS NOT NULL) AS document FROM setlists s JOIN band_setlists b ON b.workspace_id=s.workspace_id AND b.setlist_id=s.id WHERE s.workspace_id=? AND b.band_id=? AND s.id>? ORDER BY s.id LIMIT ?`},
  {type:'setlist_item',sql:`SELECT i.id AS key,json_object('id',i.id,'setlistId',i.setlist_id,'songId',i.song_id,'revision',i.pinned_revision,'position',i.position,'targetKey',i.target_key,'version',i.version,'deleted',i.deleted_at IS NOT NULL) AS document FROM setlist_items i JOIN band_setlists b ON b.workspace_id=i.workspace_id AND b.setlist_id=i.setlist_id WHERE i.workspace_id=? AND b.band_id=? AND i.id>? ORDER BY i.id LIMIT ?`},
];
async function visible(db:DB,a:Identity,band:string,type:string,entity:string){
  if(!band)return ['song','proposal','proposal_decision'].includes(type);
  if(type==='band')return entity===band;
  if(type==='setlist' || type==='setlist_publication')return Boolean(await row(db,'SELECT 1 FROM band_setlists WHERE workspace_id=? AND band_id=? AND setlist_id=?',a.workspace,band,entity));
  if(type==='setlist_item')return Boolean(await row(db,'SELECT 1 FROM setlist_items i JOIN band_setlists b ON b.workspace_id=i.workspace_id AND b.setlist_id=i.setlist_id WHERE i.workspace_id=? AND b.band_id=? AND i.id=?',a.workspace,band,entity));
  return false; // New entity types fail closed until an explicit scope rule exists.
}
export async function syncRead(req:Request,env:Env,db:Client,path:string,hash:string){
  if(!['/sync/snapshot','/sync/changes'].includes(path) || req.method!=='GET')return undefined;
  const url=new URL(req.url);ensure([...url.searchParams.keys()].every(k=>['bandId','cursor'].includes(k)));
  const band=url.searchParams.has('bandId')?id(url.searchParams.get('bandId')):'';
  const input=url.searchParams.get('cursor');
  return write(db,async tx=>{
    const a=await authenticate(tx,hash),fingerprint=await access(tx,a,band),end=await watermark(tx,a.workspace);
    let c:Cursor;
    if(input){c=decode(env,input);ensure(c.workspace===a.workspace && c.user===a.user && c.band===band && c.access===fingerprint,409,'CURSOR_RESET');}
    else {ensure(path==='/sync/snapshot',409,'CURSOR_RESET');c={v:1,workspace:a.workspace,user:a.user,band,access:fingerprint,mode:'snapshot',watermark:end,table:0,after:'',expires:now()+900000};}
    const documents:unknown[]=[];let bytes=0;
    if(path==='/sync/snapshot'){
      ensure(c.mode==='snapshot' && c.watermark===end,409,'CURSOR_RESET');const tables=band?bandTables:churchTables;
      while(c.table<tables.length && documents.length<PAGE){
        const table=tables[c.table];
        const args=band?[a.workspace,band,c.after,PAGE-documents.length]:[a.workspace,c.after,PAGE-documents.length];
        const rows=(await tx.execute(statement(table.sql,...args))).rows;
        let stopped=false;
        for(const r of rows){const raw=String(r.document);ensure(raw.length<=MAX_BYTES,413,'DOCUMENT_TOO_LARGE');
          const size=new TextEncoder().encode(raw).length;ensure(size<=MAX_BYTES,413,'DOCUMENT_TOO_LARGE');
          if(bytes+size>MAX_BYTES){stopped=true;break;}bytes+=size;
          documents.push({entityType:table.type,document:JSON.parse(raw)});c.after=String(r.key);
        }
        if(stopped || documents.length===PAGE)break;
        c.table++;c.after='';
      }
      const complete=c.table===tables.length;
      if(complete){c.mode='changes';c.after=c.watermark;c.table=0;}
      return {documents,complete,cursor:encode(env,c)};
    }
    ensure(c.mode==='changes' && /^\d+$/.test(c.after),409,'CURSOR_RESET');
    const changes=(await tx.execute(statement(`SELECT CAST(sequence AS TEXT) AS seq,entity_type,entity_id,entity_version,action,document_json FROM sync_changes WHERE workspace_id=? AND sequence>CAST(? AS INTEGER) ORDER BY sequence LIMIT ?`,a.workspace,c.after,PAGE))).rows;
    for(const change of changes){
      if(await visible(tx,a,band,String(change.entity_type),String(change.entity_id))){
        const raw=String(change.document_json),size=new TextEncoder().encode(raw).length;ensure(size<=MAX_BYTES,413,'DOCUMENT_TOO_LARGE');if(bytes+size>MAX_BYTES)break;
        bytes+=size;documents.push({sequence:String(change.seq),entityType:change.entity_type,entityId:change.entity_id,version:change.entity_version,action:change.action,document:JSON.parse(raw)});
      }
      c.after=String(change.seq);
    }
    c.expires=now()+900000;return {documents,complete:c.after===end,cursor:encode(env,c)};
  });
}
