import type {Client} from '@libsql/client/web';
import {write,row,statement,authenticate,admin,bandMember,audit} from './database';
import {ensure,now,uuid,token,digest,body,id,name} from './security';
import {INITIAL_ENROLLMENT_FILTER,enrollmentProfile} from './permissions';

export async function resources(req:Request,db:Client,path:string,hash:string):Promise<unknown|undefined>{
  const method=req.method;
  if(path==='/members' && method==='POST'){
    const b=await body(req,['displayName']);const displayName=name(b.displayName),user=uuid(),operation=id(req.headers.get('Idempotency-Key'));
    const requestHash=digest(JSON.stringify({action:'member.create',displayName}));
    return write(db,async tx=>{
      const a=await authenticate(tx,hash);admin(a,false);
      const previous=await row(tx,'SELECT * FROM sync_operations WHERE workspace_id=? AND id=?',a.workspace,operation);
      if(previous){ensure(previous.actor_user_id===a.user && previous.request_hash===requestHash,409,'CONFLICT');return JSON.parse(String(previous.result_json));}
      const result={userId:user,displayName};
      await tx.execute(statement('INSERT INTO sync_operations(workspace_id,id,actor_user_id,request_hash,result_json) VALUES (?,?,?,?,?)',a.workspace,operation,a.user,requestHash,JSON.stringify(result)));
      await tx.execute(statement('INSERT INTO users(id,display_name) VALUES (?,?)',user,displayName));
      await tx.execute(statement("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES (?,?,'viewer')",a.workspace,user));
      await audit(tx,a,'member.create',user);return result;
    });
  }
  if(path==='/bands' && method==='GET')return write(db,async tx=>{
    const a=await authenticate(tx,hash);
    return {bands:(await tx.execute(statement(`SELECT b.id,b.name,(SELECT coalesce(json_group_array(json_object('userId',m.user_id,'displayName',u.display_name)),'[]')
        FROM band_members m JOIN users u ON u.id=m.user_id JOIN workspace_members w ON w.workspace_id=m.workspace_id AND w.user_id=m.user_id
        WHERE m.workspace_id=b.workspace_id AND m.band_id=b.id AND m.deleted_at IS NULL AND w.deleted_at IS NULL) AS members
      FROM bands b
      WHERE b.workspace_id=? AND b.deleted_at IS NULL AND (?='admin' OR EXISTS
        (SELECT 1 FROM band_members m WHERE m.workspace_id=b.workspace_id AND m.band_id=b.id
          AND m.user_id=? AND m.deleted_at IS NULL)) ORDER BY b.name,b.id`,a.workspace,a.role,a.user))).rows.map(band=>({...band,members:JSON.parse(String(band.members))}))};
  });
  if(path==='/members' && method==='GET')return write(db,async tx=>{
    const a=await authenticate(tx,hash);
    const members=(await tx.execute(statement(`SELECT m.user_id AS userId,u.display_name AS displayName,m.role,m.version,
      CASE WHEN o.user_id IS NOT NULL THEN 1 ELSE 0 END AS isOwner,
      (?='admin' AND m.user_id IN (SELECT m.user_id FROM workspace_members m WHERE ${INITIAL_ENROLLMENT_FILTER})) AS canInvite
      FROM workspace_members m JOIN users u ON u.id=m.user_id
      LEFT JOIN workspace_owners o ON o.workspace_id=m.workspace_id AND o.user_id=m.user_id
      WHERE m.workspace_id=? AND m.deleted_at IS NULL ORDER BY u.display_name,m.user_id`,a.role,a.workspace,null,null,a.workspace))).rows
      .map(m=>({...m,isOwner:Boolean(m.isOwner),canInvite:Boolean(m.canInvite)}));
    const bandMembers=(await tx.execute(statement(`SELECT m.band_id AS bandId,m.user_id AS userId,u.display_name AS displayName,m.role,m.protected,m.version
      FROM band_members m JOIN bands b ON b.workspace_id=m.workspace_id AND b.id=m.band_id
      JOIN users u ON u.id=m.user_id JOIN workspace_members w ON w.workspace_id=m.workspace_id AND w.user_id=m.user_id
      WHERE m.workspace_id=? AND b.deleted_at IS NULL AND m.deleted_at IS NULL AND w.deleted_at IS NULL
      AND (?='admin' OR EXISTS (SELECT 1 FROM band_members s WHERE s.workspace_id=m.workspace_id AND s.band_id=m.band_id AND s.user_id=? AND s.deleted_at IS NULL))
      ORDER BY m.band_id,u.display_name,m.user_id`,a.workspace,a.role,a.user))).rows.map(m=>({...m,protected:Boolean(m.protected)}));
    return {members,bandMembers};
  });
  const simple=(path==='/profile' && ['GET','PATCH'].includes(method)) || (path==='/sessions' && method==='GET') || (path==='/audit' && method==='GET');
  if(simple){
    const b=method==='PATCH'?await body(req,['displayName']):undefined;
    return write(db,async tx=>{
      const a=await authenticate(tx,hash);
      if(path==='/profile'){
        if(b){await tx.execute(statement('UPDATE users SET display_name=? WHERE id=?',name(b.displayName),a.user));await audit(tx,a,'profile.update',a.user);}
        const profile=await row(tx,'SELECT u.display_name,w.name AS workspace_name FROM users u JOIN workspaces w ON w.id=? WHERE u.id=?',a.workspace,a.user);
        return {userId:a.user,workspaceId:a.workspace,workspaceName:profile?.workspace_name,displayName:profile?.display_name,role:a.role,owner:a.owner};
      }
      if(path==='/sessions'){
        const {rows}=await tx.execute(statement('SELECT id,label,revoked_at FROM devices WHERE user_id=? ORDER BY id',a.user));
        return {devices:rows.map(device=>({...device,current:device.id===a.device}))};
      }
      admin(a,false);return {events:(await tx.execute(statement('SELECT sequence,actor_user_id,action,subject_id,created_at FROM audit_events WHERE workspace_id=? ORDER BY sequence DESC LIMIT 200',a.workspace))).rows};
    });
  }
  if(path==='/invitations' && method==='POST'){
    const b=await body(req,[],['bandId','userId']);
    const band=b.bandId===undefined?undefined:id(b.bandId);
    const user=b.userId===undefined?undefined:id(b.userId);
    ensure(!user || !band);
    const secret=token(),expires=now()+86400000;
    await write(db,async tx=>{
      const a=await authenticate(tx,hash);
      if(user){
        admin(a,false);
        ensure(await enrollmentProfile(tx,a.workspace,user),403,'FORBIDDEN');
        await tx.execute(statement(`INSERT INTO invitations(token_hash,workspace_id,created_by,expires_at,target_user_id,initial_enrollment)
          VALUES (?,?,?,?,?,1)`,digest(secret),a.workspace,a.user,expires,user));
        await audit(tx,a,'invitation.create',user);
        return;
      }
      if(a.role==='admin')admin(a,false);else {ensure(band,403,'FORBIDDEN');await bandMember(tx,a,band);}
      if(band)ensure(await row(tx,'SELECT 1 FROM bands WHERE workspace_id=? AND id=? AND deleted_at IS NULL',a.workspace,band),403,'FORBIDDEN');
      await tx.execute(statement('INSERT INTO invitations(token_hash,workspace_id,band_id,created_by,expires_at) VALUES (?,?,?,?,?)',digest(secret),a.workspace,band??null,a.user,expires));
      // Do not put even invitation token hashes into audit records.
      await audit(tx,a,'invitation.create',band??a.workspace);
    });return {token:secret,expiresAt:expires,invitationId:digest(secret)};
  }
  if(path==='/devices/link' && method==='POST'){
    const secret=token(),expires=now()+300000;
    await write(db,async tx=>{
      const a=await authenticate(tx,hash);
      ensure(!await row(tx,'SELECT 1 FROM selected_profile_sessions WHERE token_hash=?',hash),403,'FORBIDDEN');
      // Administrative device linking grants administrative identity: require step-up.
      if(a.role==='admin')admin(a);
      await tx.execute(statement('INSERT INTO invitations(token_hash,workspace_id,created_by,expires_at,target_user_id) VALUES (?,?,?,?,?)',digest(secret),a.workspace,a.user,expires,a.user));
      await audit(tx,a,'device.link.create',a.user);
    });return {token:secret,expiresAt:expires,invitationId:digest(secret)};
  }
  const invitation=path.match(/^\/invitations\/([a-f0-9]{64})$/);
  if(invitation && method==='DELETE')return write(db,async tx=>{
    const a=await authenticate(tx,hash);
    const inv=await row(tx,'SELECT * FROM invitations WHERE workspace_id=? AND token_hash=?',a.workspace,invitation[1]);ensure(inv,404,'NOT_FOUND');
    if(a.role==='admin')admin(a,false);else if(inv.target_user_id!==a.user){ensure(inv.band_id && inv.created_by===a.user,403,'FORBIDDEN');await bandMember(tx,a,String(inv.band_id));}
    await tx.execute(statement('UPDATE invitations SET revoked_at=? WHERE workspace_id=? AND token_hash=?',now(),a.workspace,invitation[1]));
    await audit(tx,a,'invitation.revoke',a.workspace);return {ok:true};
  });
  const device=path.match(/^\/sessions\/([^/]+)$/);
  if(device && method==='DELETE')return write(db,async tx=>{
    const a=await authenticate(tx,hash);
    if(device[1]==='current')await tx.execute(statement('UPDATE sessions SET revoked_at=?,reinforced_until=0 WHERE token_hash=?',now(),hash));
    else {
      const deviceId=id(device[1]);
      ensure(await row(tx,'SELECT 1 FROM devices WHERE id=? AND user_id=?',deviceId,a.user),404,'NOT_FOUND');
      await tx.execute(statement('UPDATE devices SET revoked_at=? WHERE id=? AND user_id=?',now(),deviceId,a.user));
      await tx.execute(statement('UPDATE sessions SET revoked_at=?,reinforced_until=0 WHERE device_id=? AND user_id=?',now(),deviceId,a.user));
    }
    await audit(tx,a,'session.revoke',device[1]==='current'?a.device:device[1]);return {ok:true};
  });
  if(path==='/bands' && method==='POST'){
    const b=await body(req,['name']),band=uuid(),operation=id(req.headers.get('Idempotency-Key'));
    const bandName=name(b.name),requestHash=digest(JSON.stringify({action:'band.create',name:bandName}));
    return write(db,async tx=>{
      const a=await authenticate(tx,hash);admin(a,false);
      const previous=await row(tx,'SELECT * FROM sync_operations WHERE workspace_id=? AND id=?',a.workspace,operation);
      if(previous){ensure(previous.actor_user_id===a.user && previous.request_hash===requestHash,409,'CONFLICT');return JSON.parse(String(previous.result_json));}
      const result={bandId:band};
      await tx.execute(statement('INSERT INTO sync_operations(workspace_id,id,actor_user_id,request_hash,result_json) VALUES (?,?,?,?,?)',a.workspace,operation,a.user,requestHash,JSON.stringify(result)));
      await tx.execute(statement('INSERT INTO bands(workspace_id,id,name) VALUES (?,?,?)',a.workspace,band,bandName));
      await tx.execute(statement("INSERT INTO band_members(workspace_id,band_id,user_id,role,protected) VALUES (?,?,?,'director',1)",a.workspace,band,a.user));
      await audit(tx,a,'band.create',band);
      await tx.execute(statement("INSERT INTO sync_changes(workspace_id,operation_id,entity_type,entity_id,entity_version,action,document_json) VALUES (?,?,'band',?,1,'upsert',?)",a.workspace,operation,band,JSON.stringify({id:band,name:bandName,version:1})));
      return result;
    });
  }
  const members=path.match(/^\/bands\/([^/]+)\/members(?:\/([^/]+))?$/);
  if(members && ['POST','PATCH','DELETE'].includes(method)){
    const band=id(members[1]);
    ensure(method==='POST'?!members[2]:Boolean(members[2]));
    const b=method==='POST'?await body(req,['userId']):method==='PATCH'?await body(req,['role','expectedVersion']):undefined;
    const user=id(b?.userId??members[2]);
    return write(db,async tx=>{
      const a=await authenticate(tx,hash);
      if(a.role==='admin')admin(a,false);else await bandMember(tx,a,band);
      const target=await row(tx,'SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=? AND deleted_at IS NULL',a.workspace,user);ensure(target,404,'NOT_FOUND');
      const existing=await row(tx,'SELECT * FROM band_members WHERE workspace_id=? AND band_id=? AND user_id=?',a.workspace,band,user);
      if(method==='POST'){
        ensure(!existing || (existing.deleted_at!==null && existing.protected===0 && existing.role==='member'),409,'CONFLICT');
        ensure(await row(tx,'SELECT 1 FROM bands WHERE workspace_id=? AND id=? AND deleted_at IS NULL',a.workspace,band),404,'NOT_FOUND');
        if(existing)await tx.execute(statement('UPDATE band_members SET deleted_at=NULL,version=version+1 WHERE workspace_id=? AND band_id=? AND user_id=?',a.workspace,band,user));
        else await tx.execute(statement('INSERT INTO band_members(workspace_id,band_id,user_id) VALUES (?,?,?)',a.workspace,band,user));
      }else {
        ensure(existing && existing.deleted_at===null,404,'NOT_FOUND');
        if(method==='DELETE'){
          ensure(existing.protected===0 && existing.role==='member' && target.role!=='admin',403,'FORBIDDEN');
          await tx.execute(statement('UPDATE band_members SET deleted_at=?,version=version+1 WHERE workspace_id=? AND band_id=? AND user_id=?',new Date().toISOString(),a.workspace,band,user));
        }else {
          admin(a,false);ensure(b?.role==='member'||b?.role==='director');ensure(Number.isSafeInteger(b.expectedVersion) && b.expectedVersion===existing.version,409,'CONFLICT');
          // Protected responsibilities cannot be removed by this generic endpoint.
          ensure(existing.protected===0 || b.role==='director',403,'FORBIDDEN');
          await tx.execute(statement('UPDATE band_members SET role=?,protected=?,version=version+1 WHERE workspace_id=? AND band_id=? AND user_id=?',b.role,b.role==='director'?1:0,a.workspace,band,user));
          if(b.role==='director' && existing.role!=='director') await tx.execute(statement('UPDATE sessions SET revoked_at=?,reinforced_until=0 WHERE user_id=? AND workspace_id=? AND revoked_at IS NULL AND token_hash IN (SELECT token_hash FROM selected_profile_sessions)',now(),user,a.workspace));
        }
      }
      await audit(tx,a,'band.member.'+method.toLowerCase(),user);return {ok:true};
    });
  }
  const member=path.match(/^\/members\/([^/]+)$/);
  if(member && method==='PATCH'){
    const user=id(member[1]),b=await body(req,['expectedVersion'],['role','displayName']);
    ensure(b.role!==undefined || b.displayName!==undefined);
    const nextRole=b.role===undefined?undefined:b.role;
    if(nextRole!==undefined) ensure(typeof nextRole==='string' && ['admin','editor','viewer'].includes(nextRole));
    const nextName=b.displayName===undefined?undefined:name(b.displayName);
    return write(db,async tx=>{
      const a=await authenticate(tx,hash);admin(a,false);
      ensure(!await row(tx,'SELECT 1 FROM workspace_owners WHERE workspace_id=? AND user_id=?',a.workspace,user),403,'FORBIDDEN');
      const target=await row(tx,'SELECT * FROM workspace_members WHERE workspace_id=? AND user_id=? AND deleted_at IS NULL',a.workspace,user);ensure(target,404,'NOT_FOUND');
      ensure(Number.isSafeInteger(b.expectedVersion) && b.expectedVersion===target.version,409,'CONFLICT');
      const roleToSave=typeof nextRole==='string'?nextRole:String(target.role);
      if(typeof nextRole==='string' && target.role==='admin' && nextRole!=='admin') ensure(await row(tx,"SELECT 1 FROM workspace_members WHERE workspace_id=? AND user_id<>? AND role='admin' AND deleted_at IS NULL",a.workspace,user),409,'CONFLICT');
      await tx.execute(statement('UPDATE workspace_members SET role=?,version=version+1 WHERE workspace_id=? AND user_id=?',roleToSave,a.workspace,user));
      if(nextName!==undefined) await tx.execute(statement('UPDATE users SET display_name=? WHERE id=?',nextName,user));
      if(typeof nextRole==='string'){
        if(nextRole==='admin' && target.role!=='admin') await tx.execute(statement('UPDATE sessions SET revoked_at=?,reinforced_until=0 WHERE user_id=? AND workspace_id=? AND revoked_at IS NULL AND token_hash IN (SELECT token_hash FROM selected_profile_sessions)',now(),user,a.workspace));
        await tx.execute(statement('UPDATE sessions SET reinforced_until=0 WHERE user_id=?',user));
      }
      await audit(tx,a,nextName!==undefined && nextRole===undefined?'member.update':'member.role',user);return {ok:true};
    });
  }
  if(member && method==='DELETE'){
    const user=id(member[1]);
    return write(db,async tx=>{
      const a=await authenticate(tx,hash);admin(a,false);
      ensure(user!==a.user,403,'FORBIDDEN');
      ensure(!await row(tx,'SELECT 1 FROM workspace_owners WHERE workspace_id=? AND user_id=?',a.workspace,user),403,'FORBIDDEN');
      const target=await row(tx,'SELECT * FROM workspace_members WHERE workspace_id=? AND user_id=? AND deleted_at IS NULL',a.workspace,user);ensure(target,404,'NOT_FOUND');
      if(target.role==='admin') ensure(await row(tx,"SELECT 1 FROM workspace_members WHERE workspace_id=? AND user_id<>? AND role='admin' AND deleted_at IS NULL",a.workspace,user),409,'CONFLICT');
      const ts=now();
      const deletedAt=new Date(ts).toISOString();
      await tx.execute(statement('UPDATE workspace_members SET deleted_at=?,version=version+1 WHERE workspace_id=? AND user_id=? AND deleted_at IS NULL',deletedAt,a.workspace,user));
      await tx.execute(statement('UPDATE band_members SET deleted_at=?,version=version+1 WHERE workspace_id=? AND user_id=? AND deleted_at IS NULL',deletedAt,a.workspace,user));
      await tx.execute(statement('UPDATE sessions SET revoked_at=?,reinforced_until=0 WHERE workspace_id=? AND user_id=? AND revoked_at IS NULL',ts,a.workspace,user));
      await audit(tx,a,'member.delete',user);return {ok:true};
    });
  }
  return undefined;
}
