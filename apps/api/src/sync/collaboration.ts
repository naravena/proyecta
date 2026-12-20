import type {Transaction} from '@libsql/client/web';
import {row,statement,audit,bandMember,type Identity} from '../database';
import {ensure,id,name,uuid,digest} from '../security';
import {authorizeMusic} from '../permissions';
import {object,version,canonical,feed,type Operation} from './operations';

function key(value:unknown){ensure(value===null || (typeof value==='string' && value.trim().length>0 && value.length<=24));return value as string|null;}
function date(value:unknown){ensure(typeof value==='string' && value.length<=40 && Number.isFinite(Date.parse(value)));return value;}
async function participants(tx:Transaction,a:Identity,band:string,input:unknown){
  ensure(Array.isArray(input) && input.length<=30);const result=[];const seen=new Set<string>();
  for(const item of input){const p=object(item,['userId','part']),user=id(p.userId),part=name(p.part);ensure(!seen.has(user+':'+part));seen.add(user+':'+part);
    await bandMember(tx,{...a,user},band);
    const member=await row(tx,'SELECT m.person_id,u.display_name FROM workspace_members m JOIN users u ON u.id=m.user_id WHERE m.workspace_id=? AND m.user_id=? AND m.deleted_at IS NULL',a.workspace,user);ensure(member,403,'FORBIDDEN');
    let person=member.person_id as string|null;
    if(!person){person=uuid();await tx.execute(statement('INSERT INTO people(workspace_id,id,display_name) VALUES (?,?,?)',a.workspace,person,String(member.display_name)));await tx.execute(statement('UPDATE workspace_members SET person_id=?,version=version+1 WHERE workspace_id=? AND user_id=?',person,a.workspace,user));}
    result.push({userId:user,personId:person,part,displayName:String(member.display_name)});
  }
  return result;
}
export async function collaboration(tx:Transaction,a:Identity,op:Operation){
  if(!['setlist.write','setlist.publish','setlist.singer-key','event.write','performance.confirm','performance.void'].includes(op.action))return undefined;
  const band=id(op.document.bandId);
  if(op.action.startsWith('setlist.')){
    const current=await row(tx,'SELECT s.* FROM setlists s JOIN band_setlists b ON b.workspace_id=s.workspace_id AND b.setlist_id=s.id WHERE s.workspace_id=? AND s.id=? AND b.band_id=?',a.workspace,op.entityId,band);
    ensure(!await row(tx,'SELECT 1 FROM setlists WHERE workspace_id=? AND id=? AND NOT EXISTS(SELECT 1 FROM band_setlists WHERE workspace_id=? AND setlist_id=? AND band_id=?)',a.workspace,op.entityId,a.workspace,op.entityId,band),403,'FORBIDDEN');
    ensure(Number(current?.version??0)===op.baseVersion,409,'CONFLICT');const next=op.baseVersion+1;
    if(op.action==='setlist.singer-key'){
      const d=object(op.document,['bandId','entryId','targetKey']),entryId=id(d.entryId),targetKey=key(d.targetKey);
      ensure(current && current.deleted_at===null,404,'NOT_FOUND');
      const persisted=await row(tx,'SELECT document_json FROM setlist_drafts WHERE workspace_id=? AND setlist_id=?',a.workspace,op.entityId);
      ensure(persisted,404,'NOT_FOUND');
      const draft=JSON.parse(String(persisted.document_json));
      const entry=draft.entries.find((item:Record<string,unknown>)=>item.id===entryId);
      ensure(entry && entry.singerId===a.user,403,'FORBIDDEN');
      entry.targetKey=targetKey;
      await tx.execute(statement('UPDATE setlists SET version=? WHERE workspace_id=? AND id=?',next,a.workspace,op.entityId));
      await tx.execute(statement('UPDATE setlist_drafts SET document_json=? WHERE workspace_id=? AND setlist_id=?',JSON.stringify(draft),a.workspace,op.entityId));
      await feed(tx,a,op,'setlist',op.entityId,next,{id:op.entityId,version:next,...draft});
      await audit(tx,a,op.action,entryId);return {entityId:op.entityId,version:next};
    }
    if(op.action==='setlist.write'){
      const d=object(op.document,['bandId','name','date','entries'],['eventId']);name(d.name);ensure(typeof d.date==='string' && d.date.length<=40);ensure(Array.isArray(d.entries) && d.entries.length<=50);
      const eventId=d.eventId??current?.event_id??null;
      if(eventId!==null){id(eventId);ensure(await row(tx,'SELECT 1 FROM band_events WHERE workspace_id=? AND event_id=? AND band_id=?',a.workspace,String(eventId),band),403,'FORBIDDEN');}
      d.eventId=eventId;
      const prior=await row(tx,'SELECT document_json FROM setlist_drafts WHERE workspace_id=? AND setlist_id=?',a.workspace,op.entityId);
      const priorEntries=prior?JSON.parse(String(prior.document_json)).entries:[];
      const seen=new Set<string>();
      for(const value of d.entries){const e=object(value,['id','songId','revision','proposalId','targetKey'],['singerId']);const entry=id(e.id);id(e.songId);ensure(!seen.has(entry));seen.add(entry);key(e.targetKey);
        if(e.proposalId!==null){id(e.proposalId);ensure(e.revision===null);ensure(await row(tx,'SELECT 1 FROM song_proposals WHERE workspace_id=? AND id=? AND song_id=?',a.workspace,String(e.proposalId),String(e.songId)),404,'NOT_FOUND');}
        else {ensure(version(e.revision)>0);ensure(await row(tx,'SELECT 1 FROM song_revisions WHERE workspace_id=? AND song_id=? AND revision=?',a.workspace,String(e.songId),Number(e.revision)),404,'NOT_FOUND');}
        const old=priorEntries.find((p:Record<string,unknown>)=>p.id===entry);
        if(e.singerId===undefined && old?.singerId)e.singerId=old.singerId;
        if((old?.singerId??null)!==(e.singerId??null)){
          await authorizeMusic(tx,a,'key.write',band);
          if(e.singerId!==null)await bandMember(tx,{...a,user:id(e.singerId)},band);
        }
        if(old?.singerId && (old.revision!==e.revision || old.songId!==e.songId))await authorizeMusic(tx,a,'key.write',band);
        if((old?.targetKey??null)!==e.targetKey)await authorizeMusic(tx,a,'key.write',band);
        if(old && e.targetKey===null && old.targetKey===null && (old.revision!==e.revision || old.songId!==e.songId)){
          const oldSong=await row(tx,'SELECT song_json FROM song_revisions WHERE workspace_id=? AND song_id=? AND revision=?',a.workspace,old.songId,old.revision);
          const newSong=await row(tx,'SELECT song_json FROM song_revisions WHERE workspace_id=? AND song_id=? AND revision=?',a.workspace,String(e.songId),e.revision as number|null);
          if((oldSong?JSON.parse(String(oldSong.song_json)).key:null)!==(newSong?JSON.parse(String(newSong.song_json)).key:null))await authorizeMusic(tx,a,'key.write',band);
        }
      }
      if(priorEntries.some((entry:Record<string,unknown>)=>entry.singerId && !seen.has(String(entry.id))))await authorizeMusic(tx,a,'key.write',band);
      if(current)await tx.execute(statement('UPDATE setlists SET name=?,scheduled_date=?,event_id=?,version=? WHERE workspace_id=? AND id=?',String(d.name),String(d.date),eventId as string|null,next,a.workspace,op.entityId));
      else {await tx.execute(statement('INSERT INTO setlists(workspace_id,id,name,scheduled_date,event_id) VALUES (?,?,?,?,?)',a.workspace,op.entityId,String(d.name),String(d.date),eventId as string|null));await tx.execute(statement('INSERT INTO band_setlists(workspace_id,setlist_id,band_id) VALUES (?,?,?)',a.workspace,op.entityId,band));}
      await tx.execute(statement('INSERT INTO setlist_drafts(workspace_id,setlist_id,document_json) VALUES (?,?,?) ON CONFLICT(workspace_id,setlist_id) DO UPDATE SET document_json=excluded.document_json',a.workspace,op.entityId,JSON.stringify(d)));
      await feed(tx,a,op,'setlist',op.entityId,next,{id:op.entityId,version:next,...d});
    }else {
      object(op.document,['bandId']);ensure(current && current.deleted_at===null,409,'CONFLICT');
      const draft=await row(tx,'SELECT document_json FROM setlist_drafts WHERE workspace_id=? AND setlist_id=?',a.workspace,op.entityId);ensure(draft,409,'CONFLICT');
      const d=JSON.parse(String(draft.document_json));ensure(d.entries.length>0,409,'CONFLICT');const entries=[];
      for(const [position,e] of d.entries.entries()){
        ensure(e.proposalId===null,409,'PENDING_PROPOSAL');
        const song=await row(tx,'SELECT r.song_json FROM songs s JOIN song_revisions r ON r.workspace_id=s.workspace_id AND r.song_id=s.id WHERE s.workspace_id=? AND s.id=? AND s.deleted_at IS NULL AND r.revision=?',a.workspace,e.songId,e.revision);ensure(song,409,'CONFLICT');
        const snapshot=JSON.parse(String(song.song_json));
        entries.push({id:e.id,songId:e.songId,revision:e.revision,proposalId:null,position,song:snapshot,targetKey:e.targetKey??(snapshot.key||null)});
      }
      const revision=Number((await row(tx,'SELECT coalesce(max(revision),0)+1 AS n FROM setlist_revisions WHERE workspace_id=? AND setlist_id=?',a.workspace,op.entityId))!.n);
      await tx.execute(statement('INSERT INTO setlist_revisions(workspace_id,setlist_id,revision,name,created_by) VALUES (?,?,?,?,?)',a.workspace,op.entityId,revision,String(current.name),a.user));
      await tx.execute(statement('INSERT INTO setlist_revision_metadata(workspace_id,setlist_id,revision,scheduled_date,event_id,source_version) VALUES (?,?,?,?,?,?)',a.workspace,op.entityId,revision,String(current.scheduled_date),current.event_id,next));
      for(const e of entries){
        const existing=await row(tx,'SELECT song_id FROM setlist_revision_items WHERE workspace_id=? AND entry_id=? LIMIT 1',a.workspace,e.id);ensure(!existing || existing.song_id===e.songId,409,'ENTRY_ID_REUSED');
        await tx.execute(statement('INSERT INTO setlist_revision_items(workspace_id,setlist_id,revision,entry_id,position,song_id,pinned_revision,target_key) VALUES (?,?,?,?,?,?,?,?)',a.workspace,op.entityId,revision,e.id,e.position,e.songId,e.revision,e.targetKey));
      }
      await tx.execute(statement('INSERT INTO setlist_publications(workspace_id,setlist_id,revision,published_by) VALUES (?,?,?,?)',a.workspace,op.entityId,revision,a.user));
      await tx.execute(statement('UPDATE setlists SET version=? WHERE workspace_id=? AND id=?',next,a.workspace,op.entityId));
      await feed(tx,a,op,'setlist_publication',op.entityId,revision,{id:op.entityId+':'+revision,setlistId:op.entityId,version:next,revision,name:current.name,date:current.scheduled_date,eventId:current.event_id,entries});
      await feed(tx,a,op,'setlist',op.entityId,next,{id:op.entityId,version:next,...d});
    }
    await audit(tx,a,op.action,op.entityId);return {entityId:op.entityId,version:next};
  }
  if(op.action==='event.write'){
    const d=object(op.document,['bandId','name','kind','startsAt','timezone','participants']);name(d.name);ensure(['rehearsal','service','other'].includes(String(d.kind)));date(d.startsAt);ensure(typeof d.timezone==='string');try{new Intl.DateTimeFormat('en',{timeZone:d.timezone}).format();}catch{ensure(false);}
    const current=await row(tx,'SELECT * FROM events WHERE workspace_id=? AND id=?',a.workspace,op.entityId);ensure((current?.version??0)===op.baseVersion,409,'CONFLICT');
    if(current)ensure(await row(tx,'SELECT 1 FROM band_events WHERE workspace_id=? AND event_id=? AND band_id=?',a.workspace,op.entityId,band),403,'FORBIDDEN');
    const people=await participants(tx,a,band,d.participants),next=op.baseVersion+1;
    if(current)await tx.execute(statement('UPDATE events SET name=?,kind=?,starts_at=?,timezone=?,version=? WHERE workspace_id=? AND id=?',String(d.name),String(d.kind),String(d.startsAt),String(d.timezone),next,a.workspace,op.entityId));
    else {await tx.execute(statement('INSERT INTO events(workspace_id,id,name,kind,starts_at,timezone) VALUES (?,?,?,?,?,?)',a.workspace,op.entityId,String(d.name),String(d.kind),String(d.startsAt),String(d.timezone)));await tx.execute(statement('INSERT INTO band_events(workspace_id,event_id,band_id) VALUES (?,?,?)',a.workspace,op.entityId,band));}
    await tx.execute(statement('UPDATE event_assignments SET deleted_at=?,version=version+1 WHERE workspace_id=? AND event_id=? AND deleted_at IS NULL',new Date().toISOString(),a.workspace,op.entityId));
    for(const p of people)await tx.execute(statement('INSERT INTO event_assignments(workspace_id,id,event_id,person_id,part) VALUES (?,?,?,?,?)',a.workspace,uuid(),op.entityId,p.personId,p.part));
    await feed(tx,a,op,'event',op.entityId,next,{id:op.entityId,version:next,...d,participants:people.map(({personId,part,displayName})=>({personId,part,displayName}))});await audit(tx,a,op.action,op.entityId);return {entityId:op.entityId,version:next};
  }
  const d=op.document,eventId=id(d.eventId);
  const event=await row(tx,'SELECT e.* FROM events e JOIN band_events b ON b.workspace_id=e.workspace_id AND b.event_id=e.id WHERE e.workspace_id=? AND e.id=? AND b.band_id=? AND e.deleted_at IS NULL',a.workspace,eventId,band);ensure(event,403,'FORBIDDEN');
  if(op.action==='performance.void'){
    object(d,['bandId','eventId','reason']);name(d.reason);ensure(op.baseVersion===1,409,'CONFLICT');
    const performance=await row(tx,'SELECT * FROM performances WHERE workspace_id=? AND id=? AND event_id=? AND sealed_at IS NOT NULL',a.workspace,op.entityId,eventId);ensure(performance,404,'NOT_FOUND');
    if(performance.recorded_by!==a.user)await authorizeMusic(tx,a,'key.write',band);
    ensure(!await row(tx,'SELECT 1 FROM performance_voids WHERE workspace_id=? AND performance_id=?',a.workspace,op.entityId),409,'CONFLICT');
    await tx.execute(statement('INSERT INTO performance_voids(workspace_id,performance_id,reason,voided_by) VALUES (?,?,?,?)',a.workspace,op.entityId,String(d.reason),a.user));
    await feed(tx,a,op,'performance_void',op.entityId,1,{id:op.entityId,eventId,reason:d.reason});await audit(tx,a,op.action,op.entityId);return {entityId:op.entityId,version:2};
  }
  object(d,['bandId','eventId','songId','revision','performedKey','performedAt','participants'],['singerIds']);id(d.songId);ensure(version(d.revision)>0 && op.baseVersion===0);key(d.performedKey);date(d.performedAt);
  const requestHash=digest(canonical(d)),prior=await row(tx,'SELECT request_hash FROM performance_confirmations WHERE workspace_id=? AND performance_id=?',a.workspace,op.entityId);
  if(prior){ensure(prior.request_hash===requestHash,409,'CONFLICT');return {entityId:op.entityId,version:1};}
  ensure(await row(tx,'SELECT 1 FROM song_revisions WHERE workspace_id=? AND song_id=? AND revision=?',a.workspace,String(d.songId),Number(d.revision)),404,'NOT_FOUND');
  const people=await participants(tx,a,band,d.participants);ensure(people.length>0);
  const singerIds=d.singerIds??[];
  ensure(Array.isArray(singerIds) && singerIds.length<=30);
  const singers=new Set(singerIds.map(id));
  ensure(singers.size===singerIds.length && [...singers].every(user=>people.some(p=>p.userId===user)));
  const confirmedSingers=[...singers].map(user=>people.find(p=>p.userId===user)!);
  await tx.execute(statement('INSERT INTO performances(workspace_id,id,event_id,event_kind,event_name_snapshot,event_timezone,song_id,song_revision,performed_key,performed_at,recorded_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)',a.workspace,op.entityId,eventId,String(event.kind),String(event.name),String(event.timezone),String(d.songId),Number(d.revision),d.performedKey as string|null,String(d.performedAt),a.user));
  for(const p of people)await tx.execute(statement('INSERT INTO performance_participants(workspace_id,performance_id,person_id,part,display_name_snapshot) VALUES (?,?,?,?,?)',a.workspace,op.entityId,p.personId,p.part,p.displayName));
  for(const p of confirmedSingers)await tx.execute(statement('INSERT INTO performance_singers VALUES (?,?,?)',a.workspace,op.entityId,p.personId));
  await tx.execute(statement('UPDATE performances SET sealed_at=? WHERE workspace_id=? AND id=?',new Date().toISOString(),a.workspace,op.entityId));
  await tx.execute(statement('INSERT INTO performance_confirmations(workspace_id,performance_id,request_hash) VALUES (?,?,?)',a.workspace,op.entityId,requestHash));
  const {singerIds:_singerIds,...document}=d;
  await feed(tx,a,op,'performance',op.entityId,1,{id:op.entityId,...document,participants:people.map(({personId,part,displayName})=>({personId,part,displayName})),singers:confirmedSingers.map(({personId,displayName})=>({personId,displayName})),eventName:String(event.name),eventKind:event.kind,timezone:event.timezone});await audit(tx,a,op.action,op.entityId);return {entityId:op.entityId,version:1};
}
