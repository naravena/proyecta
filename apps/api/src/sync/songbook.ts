import type {Transaction} from '@libsql/client/web';
import {row,statement,audit,type Identity} from '../database';
import {ensure,now,id} from '../security';
import {object,validateSong,feed,type Operation} from './operations';

export async function songbook(tx:Transaction,a:Identity,op:Operation){
  if(op.action==='song.sync'){
    const d=object(op.document,['song','baseRevision']);
    const song=validateSong(d.song),songId=id(song.id);ensure(songId===op.entityId);
    ensure(!await row(tx,"SELECT 1 FROM sync_changes WHERE workspace_id=? AND entity_type='song' AND entity_id=? AND json_extract(document_json,'$.purged')=1 LIMIT 1",a.workspace,songId),409,'HISTORY_PROTECTED');
    const current=await row(tx,'SELECT * FROM songs WHERE workspace_id=? AND id=?',a.workspace,songId);
    ensure((current?Number(current.version):0)===op.baseVersion && (current?.current_revision??null)===d.baseRevision && (!current || current.deleted_at===null),409,'CONFLICT');
    const revision=Number(current?.current_revision??0)+1,version=Number(current?.version??0)+1;
    if(current)await tx.execute(statement("UPDATE songs SET current_revision=?,version=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE workspace_id=? AND id=?",revision,version,a.workspace,songId));
    else {
      await tx.execute(statement('INSERT INTO songs(workspace_id,id,current_revision,version) VALUES (?,?,?,?)',a.workspace,songId,revision,version));
      await tx.execute(statement('INSERT INTO catalog_song_creators(workspace_id,song_id,user_id) VALUES (?,?,?)',a.workspace,songId,a.user));
    }
    await tx.execute(statement('INSERT INTO song_revisions(workspace_id,song_id,revision,song_json,created_by) VALUES (?,?,?,?,?)',a.workspace,songId,revision,JSON.stringify(song),a.user));
    await feed(tx,a,op,'song',songId,version,{id:songId,version,revision,deleted:false,song});
    await audit(tx,a,'song.sync',songId);return {entityId:songId,version,revision};
  }
  if(op.action==='proposal.decide'){
    const d=object(op.document,['decision','autoApprove']);ensure(['approve','reject','return'].includes(String(d.decision)) && typeof d.autoApprove==='boolean');
    const proposal=await row(tx,'SELECT * FROM song_proposals WHERE workspace_id=? AND id=?',a.workspace,op.entityId);ensure(proposal,404,'NOT_FOUND');
    ensure(op.baseVersion===1 && !await row(tx,'SELECT 1 FROM proposal_decisions WHERE workspace_id=? AND proposal_id=?',a.workspace,op.entityId),409,'CONFLICT');
    const songId=String(proposal.song_id),current=await row(tx,'SELECT * FROM songs WHERE workspace_id=? AND id=?',a.workspace,songId);
    if(d.decision==='approve'){
      ensure(!await row(tx,"SELECT 1 FROM sync_changes WHERE workspace_id=? AND entity_type='song' AND entity_id=? AND json_extract(document_json,'$.purged')=1 LIMIT 1",a.workspace,songId),409,'HISTORY_PROTECTED');
      ensure(proposal.author_user_id!==a.user || d.autoApprove===true,403,'EXPLICIT_AUTOAPPROVAL_REQUIRED');
      ensure((current?.current_revision??null)===proposal.base_revision && (!current || current.deleted_at===null),409,'STALE_PROPOSAL');
      const song=validateSong(JSON.parse(String(proposal.song_json))),revision=Number(current?.current_revision??0)+1,version=Number(current?.version??0)+1;
      if(current)await tx.execute(statement("UPDATE songs SET current_revision=?,version=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE workspace_id=? AND id=?",revision,version,a.workspace,songId));
      else {
        await tx.execute(statement('INSERT INTO songs(workspace_id,id,current_revision,version) VALUES (?,?,?,?)',a.workspace,songId,revision,version));
        await tx.execute(statement('INSERT INTO catalog_song_creators(workspace_id,song_id,user_id) VALUES (?,?,?)',a.workspace,songId,String(proposal.author_user_id)));
      }
      await tx.execute(statement('INSERT INTO song_revisions(workspace_id,song_id,revision,song_json,created_by) VALUES (?,?,?,?,?)',a.workspace,songId,revision,JSON.stringify(song),a.user));
      await feed(tx,a,op,'song',songId,version,{id:songId,version,revision,deleted:false,song});
      await audit(tx,a,d.autoApprove?'proposal.autoapprove':'proposal.approve',op.entityId);
    }else {ensure(!d.autoApprove);await audit(tx,a,'proposal.'+String(d.decision),op.entityId);}
    await tx.execute(statement('INSERT INTO proposal_decisions(workspace_id,proposal_id,actor_user_id,decision) VALUES (?,?,?,?)',a.workspace,op.entityId,a.user,String(d.decision)));
    await feed(tx,a,op,'proposal_decision',op.entityId,1,{id:op.entityId,decision:d.decision,actorUserId:a.user});
    return {entityId:op.entityId,version:2,status:d.decision};
  }
  if(!['song.trash','song.restore','song.purge'].includes(op.action))return undefined;
  object(op.document,[]);
  const song=await row(tx,'SELECT * FROM songs WHERE workspace_id=? AND id=?',a.workspace,op.entityId);ensure(song,404,'NOT_FOUND');
  ensure(song.version===op.baseVersion,409,'CONFLICT');const version=Number(song.version)+1;
  if(op.action==='song.purge'){
    ensure(song.deleted_at!==null,409,'CONFLICT');
    // Query references explicitly for a stable error; FK checks still guard COMMIT.
    ensure(!await row(tx,"SELECT 1 FROM setlist_drafts d,json_each(d.document_json,'$.entries') e WHERE d.workspace_id=? AND json_extract(e.value,'$.songId')=? LIMIT 1",a.workspace,op.entityId),409,'HISTORY_PROTECTED');
    for(const table of ['setlist_items','setlist_revision_items','performances'])ensure(!await row(tx,`SELECT 1 FROM ${table} WHERE workspace_id=? AND song_id=? LIMIT 1`,a.workspace,op.entityId),409,'HISTORY_PROTECTED');
    ensure(!await row(tx,'SELECT 1 FROM song_proposals WHERE workspace_id=? AND song_id=? AND base_revision IS NOT NULL LIMIT 1',a.workspace,op.entityId),409,'HISTORY_PROTECTED');
    await tx.execute(statement('INSERT INTO song_purge_guard(workspace_id,song_id,operation_id) VALUES (?,?,?)',a.workspace,op.entityId,op.id));
    await tx.execute(statement('DELETE FROM song_revisions WHERE workspace_id=? AND song_id=?',a.workspace,op.entityId));
    await tx.execute(statement('DELETE FROM songs WHERE workspace_id=? AND id=?',a.workspace,op.entityId));
    await tx.execute(statement('DELETE FROM song_purge_guard WHERE workspace_id=? AND song_id=?',a.workspace,op.entityId));
    await feed(tx,a,op,'song',op.entityId,version,{id:op.entityId,version,deleted:true,purged:true},'delete');
  }else {
    const trash=op.action==='song.trash';ensure(trash?song.deleted_at===null:song.deleted_at!==null,409,'CONFLICT');
    await tx.execute(statement('UPDATE songs SET deleted_at=?,version=?,updated_at=? WHERE workspace_id=? AND id=?',trash?new Date(now()).toISOString():null,version,new Date(now()).toISOString(),a.workspace,op.entityId));
    const revision=await row(tx,'SELECT song_json FROM song_revisions WHERE workspace_id=? AND song_id=? AND revision=?',a.workspace,op.entityId,song.current_revision);
    await feed(tx,a,op,'song',op.entityId,version,{id:op.entityId,version,revision:song.current_revision,deleted:trash,song:JSON.parse(String(revision!.song_json))},trash?'delete':'upsert');
  }
  await audit(tx,a,op.action,op.entityId);return {entityId:op.entityId,version,status:op.action};
}
