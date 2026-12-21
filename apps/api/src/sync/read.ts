import type {Client} from '@libsql/client/web';
import {authenticate,bandMember,row,statement,write,type DB,type Identity,type Env} from '../database';
import {ensure,bucket,equal,now,id} from '../security';
import {listArrangements,readSingerKey,saveSongStructure} from './catalog';
import {validateSong} from './operations';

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
  if(band){
    if(a.role==='admin')ensure(await row(db,'SELECT 1 FROM bands WHERE workspace_id=? AND id=? AND deleted_at IS NULL',a.workspace,band),403,'FORBIDDEN');
    else await bandMember(db,a,band);
  }
  const membership=await row(db,'SELECT role,version,deleted_at FROM workspace_members WHERE workspace_id=? AND user_id=?',a.workspace,a.user);
  const bands=(await db.execute(statement(`SELECT m.band_id,m.version,m.role,m.deleted_at,b.version AS band_version,b.deleted_at AS band_deleted
    FROM band_members m JOIN bands b ON b.workspace_id=m.workspace_id AND b.id=m.band_id
    WHERE m.workspace_id=? AND m.user_id=? ORDER BY m.band_id`,a.workspace,a.user))).rows;
  return bucket(a.workspace,JSON.stringify({membership,bands,...(band?{catalog:1}:{})}));
}
async function watermark(db:DB,workspace:string){return String((await row(db,'SELECT CAST(coalesce(max(sequence),0) AS TEXT) AS n FROM sync_changes WHERE workspace_id=?',workspace))!.n);}

// Snapshot reads are keyset-paged under one fixed feed watermark. A mutation
// between pages explicitly resets the snapshot instead of mixing revisions.
// This also includes legacy data that predates the incremental feed.
const churchTables=[
  {type:'song',sql:`SELECT s.id AS key,json_object('id',s.id,'version',s.version,'revision',s.current_revision,'deleted',json(CASE WHEN s.deleted_at IS NULL THEN 'false' ELSE 'true' END),'song',json(r.song_json)) AS document FROM songs s JOIN song_revisions r ON r.workspace_id=s.workspace_id AND r.song_id=s.id AND r.revision=s.current_revision WHERE s.workspace_id=? AND s.id>? ORDER BY s.id LIMIT ?`},
  {type:'proposal',sql:`SELECT id AS key,json_object('id',id,'songId',song_id,'baseRevision',base_revision,'authorUserId',author_user_id,'song',json(song_json)) AS document FROM song_proposals WHERE workspace_id=? AND id>? ORDER BY id LIMIT ?`},
  {type:'proposal_decision',sql:`SELECT proposal_id AS key,json_object('id',proposal_id,'decision',decision,'actorUserId',actor_user_id) AS document FROM proposal_decisions WHERE workspace_id=? AND proposal_id>? ORDER BY proposal_id LIMIT ?`},
];
const bandTables=[
  {type:'setlist',sql:`SELECT s.id AS key,json_patch(coalesce(d.document_json,'{}'),json_object('id',s.id,'name',s.name,'version',s.version,'date',s.scheduled_date,'eventId',s.event_id,'deleted',json(CASE WHEN s.deleted_at IS NULL THEN 'false' ELSE 'true' END))) AS document FROM setlists s LEFT JOIN setlist_drafts d ON d.workspace_id=s.workspace_id AND d.setlist_id=s.id JOIN band_setlists b ON b.workspace_id=s.workspace_id AND b.setlist_id=s.id WHERE s.workspace_id=? AND b.band_id=? AND s.id>? ORDER BY s.id LIMIT ?`},
  {type:'setlist_item',sql:`SELECT i.id AS key,json_object('id',i.id,'setlistId',i.setlist_id,'songId',i.song_id,'revision',i.pinned_revision,'position',i.position,'targetKey',i.target_key,'version',i.version,'deleted',json(CASE WHEN i.deleted_at IS NULL THEN 'false' ELSE 'true' END)) AS document FROM setlist_items i JOIN band_setlists b ON b.workspace_id=i.workspace_id AND b.setlist_id=i.setlist_id WHERE i.workspace_id=? AND b.band_id=? AND i.id>? ORDER BY i.id LIMIT ?`},
  {type:'setlist_publication',sql:`SELECT r.setlist_id||':'||r.revision AS key,json_object('id',r.setlist_id||':'||r.revision,'setlistId',r.setlist_id,'version',coalesce(m.source_version,0),'revision',r.revision,'name',r.name,'date',coalesce(m.scheduled_date,''),'eventId',m.event_id,'entries',json((SELECT coalesce(json_group_array(json_object('id',i.entry_id,'position',i.position,'songId',i.song_id,'revision',i.pinned_revision,'proposalId',null,'targetKey',i.target_key,'song',json(s.song_json))),'[]') FROM setlist_revision_items i JOIN song_revisions s ON s.workspace_id=i.workspace_id AND s.song_id=i.song_id AND s.revision=i.pinned_revision WHERE i.workspace_id=r.workspace_id AND i.setlist_id=r.setlist_id AND i.revision=r.revision))) AS document FROM setlist_revisions r LEFT JOIN setlist_revision_metadata m ON m.workspace_id=r.workspace_id AND m.setlist_id=r.setlist_id AND m.revision=r.revision JOIN setlist_publications p ON p.workspace_id=r.workspace_id AND p.setlist_id=r.setlist_id AND p.revision=r.revision JOIN band_setlists b ON b.workspace_id=r.workspace_id AND b.setlist_id=r.setlist_id WHERE r.workspace_id=? AND b.band_id=? AND r.setlist_id||':'||r.revision>? ORDER BY key LIMIT ?`},
  {type:'event',sql:`SELECT e.id AS key,json_object('id',e.id,'bandId',b.band_id,'name',e.name,'kind',coalesce(ed.extended_kind,e.kind),'startsAt',e.starts_at,'timezone',e.timezone,'setlistId',ed.setlist_id,'director',CASE WHEN ed.director_user_id IS NOT NULL THEN json_object('personId',coalesce((SELECT person_id FROM workspace_members wm WHERE wm.workspace_id=e.workspace_id AND wm.user_id=ed.director_user_id),ed.director_user_id),'displayName',coalesce(ed.director_display_name,'')) ELSE null END,'version',e.version,'deleted',json(CASE WHEN e.deleted_at IS NULL THEN 'false' ELSE 'true' END),'participants',json((SELECT coalesce(json_group_array(json_object('personId',p.id,'displayName',p.display_name,'part',x.part)),'[]') FROM event_assignments x JOIN people p ON p.workspace_id=x.workspace_id AND p.id=x.person_id WHERE x.workspace_id=e.workspace_id AND x.event_id=e.id AND x.deleted_at IS NULL))) AS document FROM events e LEFT JOIN event_details ed ON ed.workspace_id=e.workspace_id AND ed.event_id=e.id JOIN band_events b ON b.workspace_id=e.workspace_id AND b.event_id=e.id WHERE e.workspace_id=? AND b.band_id=? AND e.id>? ORDER BY e.id LIMIT ?`},
  {type:'performance',sql:`SELECT p.id AS key,json_object('id',p.id,'bandId',b.band_id,'eventId',p.event_id,'eventName',p.event_name_snapshot,'eventKind',coalesce(pd.extended_event_kind,p.event_kind),'timezone',p.event_timezone,'songId',p.song_id,'revision',p.song_revision,'songTitle',coalesce(pd.song_title_snapshot,json_extract(sr.song_json,'$.title'),p.song_id),'setlistId',pd.setlist_id,'setlistRevision',pd.setlist_revision,'setlistEntryId',pd.setlist_entry_id,'improvised',json(CASE WHEN coalesce(pd.improvised,1)=1 THEN 'true' ELSE 'false' END),'plannedKey',pd.planned_key,'performedKey',p.performed_key,'keyChanges',json(coalesce(pd.key_changes_json,'[]')),'performedAt',p.performed_at,'recordedBy',p.recorded_by,'director',CASE WHEN pd.director_user_id IS NOT NULL THEN json_object('personId',coalesce((SELECT person_id FROM workspace_members wm WHERE wm.workspace_id=p.workspace_id AND wm.user_id=pd.director_user_id),pd.director_user_id),'displayName',coalesce(pd.director_display_name,'')) ELSE null END,'supersedesPerformanceId',pd.supersedes_performance_id,'singers',json((SELECT coalesce(json_group_array(json_object('personId',x.person_id,'displayName',(SELECT min(pp.display_name_snapshot) FROM performance_participants pp WHERE pp.workspace_id=x.workspace_id AND pp.performance_id=x.performance_id AND pp.person_id=x.person_id))),'[]') FROM performance_singers x WHERE x.workspace_id=p.workspace_id AND x.performance_id=p.id)),'participants',json((SELECT coalesce(json_group_array(json_object('personId',x.person_id,'displayName',x.display_name_snapshot,'part',x.part)),'[]') FROM performance_participants x WHERE x.workspace_id=p.workspace_id AND x.performance_id=p.id))) AS document FROM performances p LEFT JOIN performance_details pd ON pd.workspace_id=p.workspace_id AND pd.performance_id=p.id LEFT JOIN song_revisions sr ON sr.workspace_id=p.workspace_id AND sr.song_id=p.song_id AND sr.revision=p.song_revision JOIN band_events b ON b.workspace_id=p.workspace_id AND b.event_id=p.event_id WHERE p.workspace_id=? AND b.band_id=? AND p.sealed_at IS NOT NULL AND p.id>? ORDER BY p.id LIMIT ?`},
  {type:'performance_void',sql:`SELECT v.performance_id AS key,json_object('id',v.performance_id,'eventId',p.event_id,'reason',v.reason,'voidedBy',v.voided_by,'voidedAt',v.created_at) AS document FROM performance_voids v JOIN performances p ON p.workspace_id=v.workspace_id AND p.id=v.performance_id JOIN band_events b ON b.workspace_id=p.workspace_id AND b.event_id=p.event_id WHERE v.workspace_id=? AND b.band_id=? AND v.performance_id>? ORDER BY v.performance_id LIMIT ?`},

];
async function visible(db:DB,a:Identity,band:string,type:string,entity:string){
  if(type==='song')return true;
  if(!band)return ['proposal','proposal_decision'].includes(type);
  if(type==='band')return entity===band;
  if(type==='setlist' || type==='setlist_publication')return Boolean(await row(db,'SELECT 1 FROM band_setlists WHERE workspace_id=? AND band_id=? AND setlist_id=?',a.workspace,band,entity));
  if(type==='setlist_item')return Boolean(await row(db,'SELECT 1 FROM setlist_items i JOIN band_setlists b ON b.workspace_id=i.workspace_id AND b.setlist_id=i.setlist_id WHERE i.workspace_id=? AND b.band_id=? AND i.id=?',a.workspace,band,entity));
  if(type==='event')return Boolean(await row(db,'SELECT 1 FROM band_events WHERE workspace_id=? AND band_id=? AND event_id=?',a.workspace,band,entity));
  if(type==='performance' || type==='performance_void')return Boolean(await row(db,'SELECT 1 FROM performances p JOIN band_events b ON b.workspace_id=p.workspace_id AND b.event_id=p.event_id WHERE p.workspace_id=? AND b.band_id=? AND p.id=?',a.workspace,band,entity));
  return false; // New entity types fail closed until an explicit scope rule exists.
}
export async function syncRead(req:Request,env:Env,db:Client,path:string,hash:string){
  const singerPath=path.match(/^\/sync\/catalog\/([^/]+)\/singers\/([^/]+)\/key$/);
  if(singerPath && req.method==='GET'){
    const songId=id(singerPath[1]),singer=id(singerPath[2]);
    ensure(!new URL(req.url).search);
    return write(db,async tx=>readSingerKey(tx,await authenticate(tx,hash),songId,singer));
  }
  const variantPath=path.match(/^\/sync\/catalog\/([^/]+)\/variants$/);
  if(variantPath && req.method==='GET'){
    const songId=id(variantPath[1]);
    const params=new URL(req.url).searchParams;
    ensure([...params.keys()].every(k=>k==='after') && params.getAll('after').length<=1);
    const after=params.has('after')?id(params.get('after')):'';
    const pageSize=20;
    return write(db,async tx=>{
      const a=await authenticate(tx,hash);
      const {variants,own,grants}=await listArrangements(tx,a,songId,after,pageSize+1);
      const next=variants.length>pageSize?variants[pageSize-1].authorUserId:null;
      return {variants:variants.slice(0,pageSize),next,own,grants};
    });
  }
  const catalog=path.match(/^\/sync\/catalog\/([^/]+)$/);
  if(catalog && req.method==='GET'){
    const songId=id(catalog[1]);
    ensure(!new URL(req.url).search);
    return write(db,async tx=>{
      const a=await authenticate(tx,hash);
      const song=await row(tx,`SELECT s.version,s.current_revision,r.song_json,c.user_id AS creator
        FROM songs s JOIN song_revisions r
          ON r.workspace_id=s.workspace_id AND r.song_id=s.id AND r.revision=s.current_revision
        LEFT JOIN catalog_song_creators c ON c.workspace_id=s.workspace_id AND c.song_id=s.id
        WHERE s.workspace_id=? AND s.id=? AND s.deleted_at IS NULL`,a.workspace,songId);
      ensure(song,404,'NOT_FOUND');
      const currentSong=JSON.parse(String(song.song_json));
      let structure=await row(tx,`SELECT revision,sections_json FROM song_structures
        WHERE workspace_id=? AND song_id=? ORDER BY revision DESC LIMIT 1`,a.workspace,songId);
      let compatible=true;
      if(!structure){
        try { validateSong(currentSong); } catch { compatible=false; }
      }
      if(!structure && compatible){
        // Allocate anchors once for the current legacy snapshot. This does not
        // modify the song, assign authorship, or create a catalog feed event.
        await saveSongStructure(tx,a,songId,currentSong,undefined);
        structure=await row(tx,`SELECT revision,sections_json FROM song_structures
          WHERE workspace_id=? AND song_id=? ORDER BY revision DESC LIMIT 1`,a.workspace,songId);
      }
      const music=await row(tx,`SELECT revision,structure_revision,music_json FROM song_original_music
        WHERE workspace_id=? AND song_id=? ORDER BY revision DESC LIMIT 1`,a.workspace,songId);
      return {
        id:songId,version:song.version,revision:song.current_revision,creatorUserId:song.creator,
        canEdit:a.role==='admin' || Boolean(await row(tx,'SELECT 1 FROM catalog_projectors WHERE workspace_id=? AND user_id=? AND enabled=1',a.workspace,a.user)),
        canAdopt:a.role==='admin',
        song:currentSong,
        structure:structure?{revision:structure.revision,sections:JSON.parse(String(structure.sections_json))}:null,
        originalMusic:music?{revision:music.revision,structureRevision:music.structure_revision,music:JSON.parse(String(music.music_json))}:null,
      };
    });
  }
  if(path==='/sync/history' && req.method==='GET'){
    const url=new URL(req.url),params=url.searchParams;
    const allowedParams=new Set(['scope','bandId','songId','singerPersonId','participantPersonId','instrument','eventId','eventKind','key','status','from','to','after','limit']);
    ensure([...params.keys()].every(k=>allowedParams.has(k)));
    const scope=params.get('scope')||'band';
    ensure(scope==='band' || scope==='church');
    const bandParam=params.get('bandId');
    const band=bandParam?id(bandParam):'';
    return write(db,async tx=>{
      const a=await authenticate(tx,hash);
      if(scope==='church')ensure(a.role==='admin',403,'FORBIDDEN');
      else ensure(Boolean(band),403,'FORBIDDEN');
      if(band){
        if(a.role==='admin')ensure(await row(tx,'SELECT 1 FROM bands WHERE workspace_id=? AND id=? AND deleted_at IS NULL',a.workspace,band),403,'FORBIDDEN');
        else await bandMember(tx,a,band);
      }
      const limit=Math.min(100,Math.max(1,Number(params.get('limit')||50)||50));
      const songId=params.get('songId')?id(params.get('songId')):null;
      const singerPersonId=params.get('singerPersonId')?id(params.get('singerPersonId')):null;
      const participantPersonId=params.get('participantPersonId')?id(params.get('participantPersonId')):null;
      const eventId=params.get('eventId')?id(params.get('eventId')):null;
      const eventKind=params.get('eventKind')||null;
      if(eventKind)ensure(['rehearsal','service','meeting','other'].includes(eventKind));
      const instrument=params.get('instrument')?.trim().toLowerCase()||null;
      const keyFilter=params.get('key')?.trim()||null;
      const status=params.get('status')||'all';
      ensure(['all','active','voided'].includes(status));
      const from=params.get('from')?.trim()||null;
      const to=params.get('to')?.trim()||null;
      const after=params.get('after')||null;
      let afterAt:string|null=null,afterId:string|null=null;
      if(after){
        const sep=after.lastIndexOf('|');ensure(sep>0);
        afterAt=after.slice(0,sep);afterId=id(after.slice(sep+1));
      }

      const conds=['p.workspace_id=?','p.sealed_at IS NOT NULL'];
      const args:(string|number|null)[]=[a.workspace];
      if(band){conds.push('b.band_id=?');args.push(band);}
      if(songId){conds.push('p.song_id=?');args.push(songId);}
      if(eventId){conds.push('p.event_id=?');args.push(eventId);}
      if(eventKind){conds.push('coalesce(pd.extended_event_kind,p.event_kind)=?');args.push(eventKind);}
      if(status==='active')conds.push('v.performance_id IS NULL');
      if(status==='voided')conds.push('v.performance_id IS NOT NULL');
      if(from){conds.push('p.performed_at>=?');args.push(from);}
      if(to){conds.push('p.performed_at<=?');args.push(to.length===10?to+'T23:59:59.999Z':to);}
      if(singerPersonId){conds.push('EXISTS(SELECT 1 FROM performance_singers ps WHERE ps.workspace_id=p.workspace_id AND ps.performance_id=p.id AND ps.person_id=?)');args.push(singerPersonId);}
      if(participantPersonId){conds.push('EXISTS(SELECT 1 FROM performance_participants pp WHERE pp.workspace_id=p.workspace_id AND pp.performance_id=p.id AND pp.person_id=?)');args.push(participantPersonId);}
      if(instrument){conds.push('EXISTS(SELECT 1 FROM performance_participants pp WHERE pp.workspace_id=p.workspace_id AND pp.performance_id=p.id AND lower(trim(pp.part))=?)');args.push(instrument);}
      if(keyFilter==='__unknown__')conds.push('p.performed_key IS NULL');
      else if(keyFilter){conds.push('(lower(trim(p.performed_key))=lower(trim(?)) OR EXISTS(SELECT 1 FROM json_each(coalesce(pd.key_changes_json,\'[]\')) kc WHERE lower(trim(kc.value))=lower(trim(?))))');args.push(keyFilter,keyFilter);}
      if(afterAt && afterId){conds.push('(p.performed_at<? OR (p.performed_at=? AND p.id<?))');args.push(afterAt,afterAt,afterId);}

      const sql=`SELECT p.id,b.band_id,p.performed_at,json_object('id',p.id,'bandId',b.band_id,'eventId',p.event_id,'eventName',p.event_name_snapshot,'eventKind',coalesce(pd.extended_event_kind,p.event_kind),'timezone',p.event_timezone,'songId',p.song_id,'revision',p.song_revision,'songTitle',coalesce(pd.song_title_snapshot,json_extract(sr.song_json,'$.title'),p.song_id),'setlistId',pd.setlist_id,'setlistRevision',pd.setlist_revision,'setlistEntryId',pd.setlist_entry_id,'improvised',json(CASE WHEN coalesce(pd.improvised,1)=1 THEN 'true' ELSE 'false' END),'plannedKey',pd.planned_key,'performedKey',p.performed_key,'keyChanges',json(coalesce(pd.key_changes_json,'[]')),'performedAt',p.performed_at,'recordedBy',p.recorded_by,'director',CASE WHEN pd.director_user_id IS NOT NULL THEN json_object('personId',coalesce((SELECT person_id FROM workspace_members wm WHERE wm.workspace_id=p.workspace_id AND wm.user_id=pd.director_user_id),pd.director_user_id),'displayName',coalesce(pd.director_display_name,'')) ELSE null END,'supersedesPerformanceId',pd.supersedes_performance_id,'voided',json(CASE WHEN v.performance_id IS NOT NULL THEN 'true' ELSE 'false' END),'voidReason',v.reason,'voidedBy',v.voided_by,'voidedAt',v.created_at,'singers',json((SELECT coalesce(json_group_array(json_object('personId',x.person_id,'displayName',(SELECT min(pp.display_name_snapshot) FROM performance_participants pp WHERE pp.workspace_id=x.workspace_id AND pp.performance_id=x.performance_id AND pp.person_id=x.person_id))),'[]') FROM performance_singers x WHERE x.workspace_id=p.workspace_id AND x.performance_id=p.id)),'participants',json((SELECT coalesce(json_group_array(json_object('personId',x.person_id,'displayName',x.display_name_snapshot,'part',x.part)),'[]') FROM performance_participants x WHERE x.workspace_id=p.workspace_id AND x.performance_id=p.id))) AS document FROM performances p JOIN band_events b ON b.workspace_id=p.workspace_id AND b.event_id=p.event_id LEFT JOIN performance_details pd ON pd.workspace_id=p.workspace_id AND pd.performance_id=p.id LEFT JOIN song_revisions sr ON sr.workspace_id=p.workspace_id AND sr.song_id=p.song_id AND sr.revision=p.song_revision LEFT JOIN performance_voids v ON v.workspace_id=p.workspace_id AND v.performance_id=p.id WHERE ${conds.join(' AND ')} ORDER BY p.performed_at DESC, p.id DESC LIMIT ?`;
      args.push(limit+1);
      const rows=(await tx.execute(statement(sql,...args))).rows;
      const hasMore=rows.length>limit;
      const pageRows=hasMore?rows.slice(0,limit):rows;
      const items=pageRows.map(r=>JSON.parse(String(r.document)));
      const last=pageRows[pageRows.length-1];
      const nextCursor=hasMore && last?`${String(last.performed_at)}|${String(last.id)}`:null;
      return {items,nextCursor,scope,workspaceId:a.workspace};
    });
  }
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
      ensure(c.mode==='snapshot' && c.watermark===end,409,'CURSOR_RESET');const tables=band?[...bandTables,churchTables[0]]:churchTables;
      const totalSongs=Number((await row(tx,'SELECT count(*) AS n FROM songs WHERE workspace_id=? AND deleted_at IS NULL',a.workspace))?.n ?? 0);
      while(c.table<tables.length && documents.length<PAGE){
        const table=tables[c.table];
        const args=band && table.type!=='song'?[a.workspace,band,c.after,PAGE-documents.length]:[a.workspace,c.after,PAGE-documents.length];
        const rows=(await tx.execute(statement(table.sql,...args))).rows;
        let stopped=false;
        for(const r of rows){const raw=String(r.document);ensure(raw.length<=MAX_BYTES,413,'DOCUMENT_TOO_LARGE');
          const size=new TextEncoder().encode(raw).length;ensure(size<=MAX_BYTES,413,'DOCUMENT_TOO_LARGE');
          if(bytes+size>MAX_BYTES){stopped=true;break;}bytes+=size;
          const document=JSON.parse(raw);
          if(table.type==='setlist_publication')document.entries.sort((left:{position:number},right:{position:number})=>left.position-right.position);
          documents.push({entityType:table.type,document});c.after=String(r.key);
        }
        if(stopped || documents.length===PAGE)break;
        c.table++;c.after='';
      }
      const complete=c.table===tables.length;
      if(complete){c.mode='changes';c.after=c.watermark;c.table=0;}
      return {documents,complete,cursor:encode(env,c),totalSongs};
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
