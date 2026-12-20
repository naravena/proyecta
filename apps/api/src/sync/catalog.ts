import type {Transaction} from '@libsql/client/web';
import {audit,row,statement,type Identity} from '../database';
import {ensure,id} from '../security';
import {canonical,feed,object,version,type Operation} from './operations';

type Line={id:string;text:string};
type Section={id:string;label:string;lines:Line[]};
type Chord={offset:number;symbol:string};
type Music={key:string;chords:{lineId:string;placements:Chord[]}[]};

async function singerWithAccess(tx:Transaction,a:Identity,singer:string,write:boolean){
  return row(tx,`SELECT singer.person_id,u.display_name FROM workspace_members singer JOIN users u ON u.id=singer.user_id
    WHERE singer.workspace_id=? AND singer.user_id=? AND singer.deleted_at IS NULL
      AND (?='admin' OR singer.user_id=? OR EXISTS (
        SELECT 1 FROM band_members writer JOIN band_members vocalist
          ON vocalist.workspace_id=writer.workspace_id AND vocalist.band_id=writer.band_id
        JOIN bands b ON b.workspace_id=writer.workspace_id AND b.id=writer.band_id
        WHERE writer.workspace_id=singer.workspace_id AND writer.user_id=? AND vocalist.user_id=singer.user_id
          AND (?=0 OR writer.role='director') AND writer.deleted_at IS NULL
          AND vocalist.deleted_at IS NULL AND b.deleted_at IS NULL
      ))`,a.workspace,singer,a.role,a.user,a.user,Number(write));
}

export async function authorizeSingerKey(tx:Transaction,a:Identity,op:Operation){
  await accessibleSong(tx,a,op.entityId);
  ensure(await singerWithAccess(tx,a,id(op.document.singerId),true),403,'FORBIDDEN');
}

export async function readSingerKey(tx:Transaction,a:Identity,songId:string,singer:string){
  await accessibleSong(tx,a,songId);
  const member=await singerWithAccess(tx,a,singer,false);
  ensure(member,403,'FORBIDDEN');
  const saved=await row(tx,`SELECT target_key,version,changed_by FROM song_singer_keys
    WHERE workspace_id=? AND song_id=? AND singer_id=?`,a.workspace,songId,member.person_id);
  return {songId,singerId:singer,targetKey:saved?.target_key??null,version:saved?.version??0,changedBy:saved?.changed_by??null};
}

export async function applySingerKey(tx:Transaction,a:Identity,op:Operation){
  const d=object(op.document,['singerId','targetKey']),singer=id(d.singerId);
  ensure(typeof d.targetKey==='string' && d.targetKey.trim().length>0 && d.targetKey.length<=24);
  const member=await singerWithAccess(tx,a,singer,true);
  ensure(member,403,'FORBIDDEN');
  let person=member.person_id;
  if(person===null){
    person=crypto.randomUUID();
    await tx.execute(statement('INSERT INTO people(workspace_id,id,display_name) VALUES (?,?,?)',a.workspace,person,String(member.display_name)));
    await tx.execute(statement('UPDATE workspace_members SET person_id=?,version=version+1 WHERE workspace_id=? AND user_id=?',person,a.workspace,singer));
  }
  const previous=await row(tx,'SELECT version FROM song_singer_keys WHERE workspace_id=? AND song_id=? AND singer_id=?',a.workspace,op.entityId,person);
  ensure(Number(previous?.version??0)===op.baseVersion,409,'CONFLICT');
  const next=op.baseVersion+1;
  await tx.execute(statement(`INSERT INTO song_singer_keys VALUES (?,?,?,?,?,?)
    ON CONFLICT(workspace_id,song_id,singer_id) DO UPDATE SET target_key=excluded.target_key,version=excluded.version,changed_by=excluded.changed_by`,
    a.workspace,op.entityId,person,d.targetKey,next,a.user));
  await audit(tx,a,op.action,singer);
  return {entityId:op.entityId,version:next};
}

async function structure(tx:Transaction,a:Identity,songId:string){
  return row(tx,`SELECT revision,sections_json FROM song_structures
    WHERE workspace_id=? AND song_id=? ORDER BY revision DESC LIMIT 1`,a.workspace,songId);
}

export async function saveSongStructure(tx:Transaction,a:Identity,songId:string,song:Record<string,unknown>,input:unknown){
  const prior=await structure(tx,a,songId);
  const previous:Section[]=prior?JSON.parse(String(prior.sections_json)):[];
  const slides=song.slides as Record<string,unknown>[];
  ensure(input===undefined || (Array.isArray(input) && input.length===slides.length));
  const previousById=new Map(previous.map(s=>[s.id,s]));
  const lineIds=new Set<string>();
  const sections=slides.map((slide,index):Section=>{
    const sectionId=id(slide.id),label=String(slide.label??''),text=String(slide.body);
    if(input===undefined){
      const old=previousById.get(sectionId);
      const unchanged=old?.lines.map(line=>line.text).join('\n')===text;
      return {id:sectionId,label,lines:unchanged && old?old.lines:text.split('\n').map(text=>({id:crypto.randomUUID(),text}))};
    }
    const section=object((input as unknown[])[index],['id','label','lines']);
    ensure(section.id===sectionId && section.label===label && Array.isArray(section.lines));
    const lines=section.lines.map(value=>{
      const line=object(value,['id','text']),lineId=id(line.id);
      ensure(typeof line.text==='string' && !line.text.includes('\n') && !lineIds.has(lineId));
      lineIds.add(lineId);return {id:lineId,text:line.text};
    });
    ensure(lines.length>0 && lines.map(line=>line.text).join('\n')===text);
    return {id:sectionId,label,lines};
  });
  const json=JSON.stringify(sections);
  if(prior?.sections_json===json)return Number(prior.revision);
  const revision=Number(prior?.revision??0)+1;
  await tx.execute(statement('INSERT INTO song_structures VALUES (?,?,?,?)',a.workspace,songId,revision,json));
  return revision;
}

export async function saveOriginalChart(tx:Transaction,a:Identity,songId:string,structureRevision:number,song:Record<string,unknown>,prior:Record<string,unknown>|undefined){
  const chart=(value:Record<string,unknown>)=>({
    key:value.key??'',chords:value.chords??'',bpm:value.bpm??null,timeSignature:value.timeSignature??'',
    sections:(value.slides as Record<string,unknown>[])
      .filter(slide=>slide.chordsBody).map(slide=>({id:slide.id,chart:slide.chordsBody})),
  });
  const latest=await row(tx,'SELECT max(revision) AS revision FROM song_original_music WHERE workspace_id=? AND song_id=?',a.workspace,songId);
  const content=chart(song);
  if(latest?.revision && (a.role!=='admin' || (prior && canonical(content)===canonical(chart(prior)))))return;
  // Empty songs have no private composition to preserve and do not gain
  // historical references merely because their lyrics were given stable IDs.
  if(!latest?.revision && !content.key && !content.chords && !content.bpm && !content.timeSignature && !content.sections.length)return;
  await tx.execute(statement('INSERT INTO song_original_music VALUES (?,?,?,?,?,NULL,NULL)',
    a.workspace,songId,Number(latest?.revision??0)+1,structureRevision,JSON.stringify(content)));
}

async function accessibleSong(tx:Transaction,a:Identity,songId:string){
  ensure(await row(tx,'SELECT 1 FROM songs WHERE workspace_id=? AND id=? AND deleted_at IS NULL',a.workspace,songId),404,'NOT_FOUND');
}

async function latestArrangement(tx:Transaction,a:Identity,songId:string,author:string){
  return row(tx,`SELECT * FROM song_arrangements WHERE workspace_id=? AND song_id=? AND author_user_id=?
    ORDER BY revision DESC LIMIT 1`,a.workspace,songId,author);
}

function visibleAuthor(a:Identity,songId:string){
  return {clause:`(m.user_id=? OR EXISTS (
    SELECT 1 FROM band_members viewer JOIN band_members author
      ON author.workspace_id=viewer.workspace_id AND author.band_id=viewer.band_id
    JOIN bands b ON b.workspace_id=viewer.workspace_id AND b.id=viewer.band_id
    WHERE viewer.workspace_id=m.workspace_id AND viewer.user_id=? AND author.user_id=m.user_id
      AND viewer.deleted_at IS NULL AND author.deleted_at IS NULL AND b.deleted_at IS NULL
  ) OR (?='admin' AND EXISTS (
    SELECT 1 FROM song_arrangement_admin_grants g WHERE g.workspace_id=m.workspace_id AND g.song_id=?
      AND g.author_user_id=m.user_id AND g.admin_user_id=? AND g.granted=1
  )))`,args:[a.user,a.user,a.role,songId,a.user]};
}

export async function listArrangements(tx:Transaction,a:Identity,songId:string,after:string,limit:number){
  await accessibleSong(tx,a,songId);
  const scope=visibleAuthor(a,songId);
  const active=await structure(tx,a,songId);
  const result=await tx.execute(statement(`SELECT r.author_user_id,r.revision,r.structure_revision,r.music_json,u.display_name,s.sections_json
    FROM song_arrangements r JOIN workspace_members m ON m.workspace_id=r.workspace_id AND m.user_id=r.author_user_id
    JOIN song_structures s ON s.workspace_id=r.workspace_id AND s.song_id=r.song_id AND s.revision=r.structure_revision
    JOIN users u ON u.id=m.user_id
    WHERE r.workspace_id=? AND r.song_id=? AND r.author_user_id>? AND m.deleted_at IS NULL AND ${scope.clause}
    AND r.revision=(SELECT max(x.revision) FROM song_arrangements x
      WHERE x.workspace_id=r.workspace_id AND x.song_id=r.song_id AND x.author_user_id=r.author_user_id)
    ORDER BY r.author_user_id LIMIT ?`,a.workspace,songId,after,...scope.args,limit));
  const document=(r:typeof result.rows[number])=>({authorUserId:r.author_user_id,authorName:r.display_name,revision:r.revision,
    structureRevision:r.structure_revision,music:JSON.parse(String(r.music_json)),
    baseSections:r.structure_revision!==active?.revision?JSON.parse(String(r.sections_json)):null});
  const own=after?undefined:await latestArrangement(tx,a,songId,a.user);
  const user=own?await row(tx,'SELECT display_name FROM users WHERE id=?',a.user):undefined;
  const base=own && own.structure_revision!==active?.revision?await row(tx,
    'SELECT sections_json FROM song_structures WHERE workspace_id=? AND song_id=? AND revision=?',a.workspace,songId,Number(own.structure_revision)):undefined;
  const grants=after?[]:(await tx.execute(statement(`SELECT admin_user_id AS adminUserId,version,granted
    FROM song_arrangement_admin_grants WHERE workspace_id=? AND song_id=? AND author_user_id=?`,a.workspace,songId,a.user))).rows
    .map(g=>({...g,granted:g.granted===1}));
  return {variants:result.rows.map(document),own:own?document({...own,display_name:user?.display_name??'',sections_json:base?.sections_json??null}):null,grants};
}

export async function applyArrangement(tx:Transaction,a:Identity,op:Operation){
  if(op.action==='catalog.variant.adopt'){
    const d=object(op.document,['authorUserId','revision','confirmed']);
    const author=id(d.authorUserId),sourceRevision=version(d.revision);
    ensure(d.confirmed===true && author!==a.user);
    await accessibleSong(tx,a,op.entityId);
    const current=await row(tx,`SELECT s.version,s.current_revision,r.song_json FROM songs s JOIN song_revisions r
      ON r.workspace_id=s.workspace_id AND r.song_id=s.id AND r.revision=s.current_revision
      WHERE s.workspace_id=? AND s.id=?`,a.workspace,op.entityId);
    ensure(current && current.version===op.baseVersion,409,'CONFLICT');
    const active=await structure(tx,a,op.entityId);
    const scope=visibleAuthor(a,op.entityId);
    const source=await row(tx,`SELECT r.* FROM song_arrangements r JOIN workspace_members m
      ON m.workspace_id=r.workspace_id AND m.user_id=r.author_user_id
      WHERE r.workspace_id=? AND r.song_id=? AND r.author_user_id=? AND r.revision=?
      AND m.deleted_at IS NULL AND ${scope.clause}`,a.workspace,op.entityId,author,sourceRevision,...scope.args);
    ensure(source,404,'NOT_FOUND');
    ensure(active && source.structure_revision===active.revision,409,'CONFLICT');
    const sections:Section[]=JSON.parse(String(active.sections_json));
    const song=JSON.parse(String(current.song_json));
    const music:Music=JSON.parse(String(source.music_json));
    const chords=new Map(music.chords.map(row=>[row.lineId,row.placements]));
    const charts=new Map(sections.map(section=>[section.id,section.lines.map(line=>{
      const placements=chords.get(line.id);
      if(!placements?.length)return line.text;
      const text=Array.from(line.text);
      let chart='',last=0;
      for(const {offset,symbol} of placements){
        chart+=text.slice(last,offset).join('')+'['+symbol+']';
        last=offset;
      }
      return chart+text.slice(last).join('');
    }).join('\n')]));
    song.key=music.key;
    song.chords='';
    for(const slide of song.slides){
      const chart=charts.get(slide.id);
      ensure(chart!==undefined,409,'CONFLICT');
      slide.chordsBody=chart===slide.body?'':chart;
    }
    const revision=Number(current.current_revision)+1,next=op.baseVersion+1;
    await tx.execute(statement('UPDATE songs SET current_revision=?,version=? WHERE workspace_id=? AND id=?',revision,next,a.workspace,op.entityId));
    await tx.execute(statement('INSERT INTO song_revisions(workspace_id,song_id,revision,song_json,created_by) VALUES (?,?,?,?,?)',a.workspace,op.entityId,revision,JSON.stringify(song),a.user));
    const original=await row(tx,'SELECT max(revision) AS revision FROM song_original_music WHERE workspace_id=? AND song_id=?',a.workspace,op.entityId);
    await tx.execute(statement('INSERT INTO song_original_music VALUES (?,?,?,?,?,?,?)',a.workspace,op.entityId,Number(original?.revision??0)+1,Number(active.revision),String(source.music_json),author,sourceRevision));
    await feed(tx,a,op,'song',op.entityId,next,{id:op.entityId,version:next,revision,deleted:false,song});
    await audit(tx,a,op.action,op.entityId);return {entityId:op.entityId,version:next,revision};
  }
  if(op.action==='catalog.variant.grant'){
    const d=object(op.document,['adminUserId','granted']),adminId=id(d.adminUserId);
    ensure(typeof d.granted==='boolean' && adminId!==a.user);
    await accessibleSong(tx,a,op.entityId);
    ensure(await row(tx,"SELECT 1 FROM workspace_members WHERE workspace_id=? AND user_id=? AND role='admin' AND deleted_at IS NULL",a.workspace,adminId),404,'NOT_FOUND');
    const existing=await row(tx,`SELECT version FROM song_arrangement_admin_grants
      WHERE workspace_id=? AND song_id=? AND author_user_id=? AND admin_user_id=?`,a.workspace,op.entityId,a.user,adminId);
    ensure(Number(existing?.version??0)===op.baseVersion,409,'CONFLICT');
    const next=op.baseVersion+1;
    await tx.execute(statement(`INSERT INTO song_arrangement_admin_grants VALUES (?,?,?,?,?,?)
      ON CONFLICT(workspace_id,song_id,author_user_id,admin_user_id) DO UPDATE SET granted=excluded.granted,version=excluded.version`,
      a.workspace,op.entityId,a.user,adminId,Number(d.granted),next));
    await audit(tx,a,op.action,op.entityId);return {entityId:op.entityId,version:next};
  }
  if(!['catalog.variant.write','catalog.variant.copy'].includes(op.action))return undefined;
  await accessibleSong(tx,a,op.entityId);
  const current=await latestArrangement(tx,a,op.entityId,a.user);
  ensure(Number(current?.revision??0)===op.baseVersion,409,'CONFLICT');
  const active=await structure(tx,a,op.entityId);
  ensure(active,409,'CONFLICT');
  let music:string,structureRevision:number,sourceAuthor:string|null=null,sourceRevision:number|null=null;
  if(op.action==='catalog.variant.copy'){
    const d=object(op.document,['authorUserId','revision','replace']);
    sourceAuthor=id(d.authorUserId);sourceRevision=version(d.revision);
    ensure(sourceAuthor!==a.user && (d.replace===true || (!current && d.replace===false)));
    const scope=visibleAuthor(a,op.entityId);
    const source=await row(tx,`SELECT r.* FROM song_arrangements r JOIN workspace_members m
      ON m.workspace_id=r.workspace_id AND m.user_id=r.author_user_id
      WHERE r.workspace_id=? AND r.song_id=? AND r.author_user_id=? AND r.revision=?
      AND m.deleted_at IS NULL AND ${scope.clause}`,a.workspace,op.entityId,sourceAuthor,sourceRevision,...scope.args);
    ensure(source,404,'NOT_FOUND');
    music=String(source.music_json);structureRevision=Number(source.structure_revision);
  }else{
    const d=object(op.document,['structureRevision','music']);
    structureRevision=version(d.structureRevision);
    ensure(structureRevision===Number(active.revision),409,'CONFLICT');
    const value=object(d.music,['key','chords']);
    ensure(typeof value.key==='string' && value.key.length<=24 && Array.isArray(value.chords));
    const sections:Section[]=JSON.parse(String(active.sections_json));
    const lines=new Map(sections.flatMap(section=>section.lines.map(line=>[line.id,line.text] as const)));
    for(const entry of value.chords){
      const chord=object(entry,['lineId','placements']),lineId=id(chord.lineId);
      const text=lines.get(lineId);
      ensure(text!==undefined && Array.isArray(chord.placements) && chord.placements.length<=200);
      lines.delete(lineId);
      let previous=0;
      const length=Array.from(text).length;
      for(const item of chord.placements){
        const placement=object(item,['offset','symbol']),offset=version(placement.offset);
        ensure(offset>=previous && offset<=length && typeof placement.symbol==='string'
          && placement.symbol.trim().length>0 && placement.symbol.length<=64 && !/[\[\]\r\n]/.test(placement.symbol));
        previous=offset;
      }
    }
    music=JSON.stringify(value);
  }
  const revision=op.baseVersion+1;
  await tx.execute(statement('INSERT INTO song_arrangements VALUES (?,?,?,?,?,?,?,?)',
    a.workspace,op.entityId,a.user,revision,structureRevision,music,sourceAuthor,sourceRevision));
  await audit(tx,a,op.action,op.entityId);return {entityId:op.entityId,version:revision,revision};
}
