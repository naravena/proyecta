import type {Client,Transaction} from '@libsql/client/web';
import {type Env,write,row,statement,authenticate,admin,audit,session,rate} from './database';
import {ensure,now,uuid,token,digest,equal,body,id,name,credential,password,hashPassword,verifyPassword} from './security';
import {SELECTABLE_PROFILE_FILTER,enrollmentProfile} from './permissions';

async function provisionWorkspace(tx:Transaction,workspace:string,workspaceName:string,user:string,device:string,secret:string,auditAction:string,newOwner:{display:string;encoded:string}){
  await tx.execute(statement('INSERT INTO users(id,display_name) VALUES (?,?)',user,newOwner.display));
  await tx.execute(statement('INSERT INTO admin_credentials(user_id,password_hash) VALUES (?,?)',user,newOwner.encoded));
  await tx.execute(statement("INSERT INTO workspaces(id,name,identity_model) VALUES (?,?,'single_admin')",workspace,workspaceName));
  await tx.execute(statement("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES (?,?,'admin')",workspace,user));
  await tx.execute(statement('INSERT INTO workspace_owners VALUES (?,?)',workspace,user));
  await tx.execute(statement('INSERT INTO devices(id,user_id,label) VALUES (?,?,?)',device,user,'Bootstrap'));
  await session(tx,workspace,user,device,digest(secret));
  await audit(tx,{user,workspace,device,hash:digest(secret),role:'admin',owner:true,reinforced:0},auditAction,workspace);
}

export async function accounts(req:Request,env:Env,db:Client,path:string,hash:string):Promise<unknown|undefined>{
  if(path==='/bootstrap' && req.method==='POST'){
    ensure(equal(req.headers.get('authorization')?.replace(/^Bearer /,'')||'',env.BOOTSTRAP_TOKEN),401,'UNAUTHENTICATED');
    ensure(!await row(db,'SELECT id FROM bootstrap_state'),409,'CONFLICT');
    const b=await body(req,['displayName','workspaceName','password']);
    const display=name(b.displayName),workspaceName=name(b.workspaceName),encoded=await hashPassword(password(b.password));
    const user=uuid(),workspace=uuid(),device=uuid(),secret=token();
    await write(db,async tx=>{
      // Do not attach a new owner to legacy tenants without a reviewed migration.
      ensure(!await row(tx,'SELECT id FROM workspaces LIMIT 1'),409,'CONFLICT');
      ensure(!await row(tx,'SELECT id FROM bootstrap_state'),409,'CONFLICT');
      await tx.execute(statement('INSERT INTO bootstrap_state VALUES (1,?)',now()));
      await provisionWorkspace(tx,workspace,workspaceName,user,device,secret,'owner.bootstrap',{display,encoded});
    });
    return {userId:user,workspaceId:workspace,workspaceName,deviceId:device,session:secret};
  }
  if(path==='/workspaces' && req.method==='POST'){
    ensure(equal(req.headers.get('authorization')?.replace(/^Bearer /,'')||'',env.BOOTSTRAP_TOKEN),401,'UNAUTHENTICATED');
    const b=await body(req,['workspaceName','displayName','password']);
    const workspaceName=name(b.workspaceName),workspace=uuid(),device=uuid(),secret=token();
    const user=uuid();
    const newOwner={display:name(b.displayName),encoded:await hashPassword(password(b.password))};
    await write(db,async tx=>{
      await provisionWorkspace(tx,workspace,workspaceName,user,device,secret,'workspace.create',newOwner);
    });
    return {userId:user,workspaceId:workspace,workspaceName,deviceId:device,session:secret};
  }
  if(path==='/invitations/profiles' && req.method==='POST'){
    const b=await body(req,['token'],['includeKind']);const invited=digest(credential(b.token));
    ensure(b.includeKind===undefined || typeof b.includeKind==='boolean');
    return write(db,async tx=>{
      const inv=await row(tx,`SELECT i.* FROM invitations i JOIN workspaces w ON w.id=i.workspace_id
        WHERE i.token_hash=? AND i.expires_at>? AND i.consumed_at IS NULL AND i.revoked_at IS NULL AND w.deleted_at IS NULL
          AND ((i.target_user_id IS NULL AND w.identity_model='legacy') OR (? AND (i.initial_enrollment=1 OR i.source_session_hash IS NOT NULL)))`,invited,now(),b.includeKind===true?1:0);
      ensure(inv,401,'UNAUTHENTICATED');
      const creator=await row(tx,'SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=? AND deleted_at IS NULL',inv.workspace_id,inv.created_by);ensure(creator,401,'UNAUTHENTICATED');
      if(inv.initial_enrollment===1){
        ensure(creator.role==='admin' && await enrollmentProfile(tx,String(inv.workspace_id),String(inv.target_user_id)),401,'UNAUTHENTICATED');
        return {kind:'individual',profiles:[]};
      }
      if(inv.source_session_hash!==null){
        const source=await authenticate(tx,String(inv.source_session_hash));
        ensure(source.workspace===inv.workspace_id && source.user===inv.target_user_id &&
          (source.role!=='admin' || source.reinforced>now()),401,'UNAUTHENTICATED');
        return {kind:'device',profiles:[]};
      }
      if(creator.role!=='admin')ensure(inv.band_id && await row(tx,'SELECT 1 FROM band_members WHERE workspace_id=? AND band_id=? AND user_id=? AND deleted_at IS NULL',inv.workspace_id,inv.band_id,inv.created_by),401,'UNAUTHENTICATED');
      if(inv.band_id!==null)ensure(await row(tx,'SELECT 1 FROM bands WHERE workspace_id=? AND id=? AND deleted_at IS NULL',inv.workspace_id,inv.band_id),401,'UNAUTHENTICATED');
      return {profiles:(await tx.execute(statement(`SELECT m.user_id AS userId,u.display_name AS displayName FROM workspace_members m JOIN users u ON u.id=m.user_id WHERE ${SELECTABLE_PROFILE_FILTER} ORDER BY u.display_name,m.user_id`,inv.workspace_id,inv.band_id,inv.band_id))).rows};
    });
  }
  if(path==='/invitations/accept' && req.method==='POST'){
    const b=await body(req,['token','deviceLabel'],['displayName','linkExisting','profileId']);
    const linkExisting=b.linkExisting===true;if(b.linkExisting!==undefined) ensure(typeof b.linkExisting==='boolean');
    const invited=digest(credential(b.token)),label=name(b.deviceLabel);
    const display=b.displayName===undefined?undefined:name(b.displayName);
    let user=uuid(),device=uuid();const secret=token();let workspace='',workspaceName='';
    const enrollmentName=await write(db,async tx=>{
      const inv=await row(tx,`SELECT i.*,w.name AS workspace_name FROM invitations i JOIN workspaces w ON w.id=i.workspace_id
        WHERE i.token_hash=? AND i.expires_at>? AND i.consumed_at IS NULL AND i.revoked_at IS NULL AND w.deleted_at IS NULL`,invited,now());
      ensure(inv,401,'UNAUTHENTICATED');workspace=String(inv.workspace_id);workspaceName=String(inv.workspace_name);
      // The inviter's current authority is checked again, not a stale invitation role.
      const creator=await row(tx,'SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=? AND deleted_at IS NULL',workspace,inv.created_by);
      ensure(creator,401,'UNAUTHENTICATED');
      if(inv.initial_enrollment===1){
        ensure(!linkExisting && b.profileId===undefined,403,'FORBIDDEN');
        user=String(inv.target_user_id);
        const target=creator.role==='admin' && await enrollmentProfile(tx,workspace,user);
        ensure(target,401,'UNAUTHENTICATED');
        await tx.execute(statement('UPDATE invitations SET consumed_at=? WHERE token_hash=?',now(),invited));
        await tx.execute(statement('INSERT INTO devices(id,user_id,label) VALUES (?,?,?)',device,user,label));
        const sessionHash=digest(secret);
        await session(tx,workspace,user,device,sessionHash);
        // Keep the existing restrictions on sessions obtained without independent account proof.
        await tx.execute(statement('INSERT INTO selected_profile_sessions(token_hash,individual) VALUES (?,1)',sessionHash));
        await audit(tx,{user,workspace,device,hash:sessionHash,role:'viewer',owner:false,reinforced:0},'invitation.consume',user);
        return String(target.display_name);
      }
      let linkedName:string|undefined;
      let sourceHash:string|undefined;
      if(inv.target_user_id===null) ensure(display!==undefined);
      if(linkExisting){
        ensure(inv.target_user_id===null && hash,401,'UNAUTHENTICATED');
        const actor=await authenticate(tx,hash);
        ensure(!await row(tx,`SELECT 1 FROM workspaces WHERE id IN (?,?) AND identity_model='single_admin'`,workspace,actor.workspace),403,'FORBIDDEN');
        user=actor.user;device=actor.device;
      }
      if(inv.target_user_id===null) ensure(await row(tx,"SELECT 1 FROM workspaces WHERE id=? AND identity_model='legacy'",workspace),401,'UNAUTHENTICATED');
      if(inv.target_user_id!==null){
        ensure(inv.target_user_id===inv.created_by && inv.band_id===null,401,'UNAUTHENTICATED');
        user=String(inv.target_user_id);
        if(inv.source_session_hash!==null){
          sourceHash=String(inv.source_session_hash);
          const source=await authenticate(tx,sourceHash);
          ensure(source.workspace===workspace && source.user===user &&
            (source.role!=='admin' || source.reinforced>now()),401,'UNAUTHENTICATED');
        }
        linkedName=String((await row(tx,'SELECT display_name FROM users WHERE id=?',user))?.display_name);
      }else if(inv.band_id!==null && creator.role!=='admin'){
        ensure(await row(tx,`SELECT 1 FROM bands b JOIN band_members m ON m.workspace_id=b.workspace_id AND m.band_id=b.id
          WHERE b.workspace_id=? AND b.id=? AND b.deleted_at IS NULL AND m.user_id=? AND m.deleted_at IS NULL`,workspace,inv.band_id,inv.created_by),401,'UNAUTHENTICATED');
      }else if(inv.band_id===null) ensure(creator.role==='admin',401,'UNAUTHENTICATED');
      if(inv.band_id!==null)ensure(await row(tx,'SELECT 1 FROM bands WHERE workspace_id=? AND id=? AND deleted_at IS NULL',workspace,inv.band_id),401,'UNAUTHENTICATED');
      if(b.profileId!==undefined){
        ensure(!linkExisting && inv.target_user_id===null,403,'FORBIDDEN');
        const selected=id(b.profileId);
        ensure(await row(tx,`SELECT 1 FROM workspace_members m WHERE m.user_id=? AND ${SELECTABLE_PROFILE_FILTER}`,selected,workspace,inv.band_id,inv.band_id),403,'FORBIDDEN');
        user=selected;
      }
      await tx.execute(statement('UPDATE invitations SET consumed_at=? WHERE token_hash=?',now(),invited));
      if(linkExisting){
        const existingMember=await row(tx,'SELECT deleted_at FROM workspace_members WHERE workspace_id=? AND user_id=?',workspace,user);
        ensure(!existingMember || existingMember.deleted_at!==null,409,'CONFLICT');
        if(existingMember) await tx.execute(statement("UPDATE workspace_members SET role='viewer',deleted_at=NULL,version=version+1 WHERE workspace_id=? AND user_id=?",workspace,user));
        else await tx.execute(statement("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES (?,?,'viewer')",workspace,user));
        if(inv.band_id!==null){
          const existingBand=await row(tx,'SELECT deleted_at FROM band_members WHERE workspace_id=? AND band_id=? AND user_id=?',workspace,inv.band_id,user);
          ensure(!existingBand || existingBand.deleted_at!==null,409,'CONFLICT');
          if(existingBand) await tx.execute(statement("UPDATE band_members SET role='member',protected=0,deleted_at=NULL,version=version+1 WHERE workspace_id=? AND band_id=? AND user_id=?",workspace,inv.band_id,user));
          else await tx.execute(statement('INSERT INTO band_members(workspace_id,band_id,user_id) VALUES (?,?,?)',workspace,inv.band_id,user));
        }
      }else {
        if(inv.target_user_id===null && b.profileId===undefined){
          ensure(display!==undefined);
          await tx.execute(statement('INSERT INTO users(id,display_name) VALUES (?,?)',user,display));
          await tx.execute(statement("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES (?,?,'viewer')",workspace,user));
        }
        if(inv.band_id!==null && b.profileId===undefined) await tx.execute(statement('INSERT INTO band_members(workspace_id,band_id,user_id) VALUES (?,?,?)',workspace,inv.band_id,user));
        await tx.execute(statement('INSERT INTO devices(id,user_id,label) VALUES (?,?,?)',device,user,label));
      }
      await session(tx,workspace,user,device,digest(secret));
      const restrictionSource=sourceHash || (linkExisting?hash:undefined);
      const restriction=restrictionSource && await row(tx,'SELECT individual FROM selected_profile_sessions WHERE token_hash=?',restrictionSource);
      if(b.profileId!==undefined || restriction) await tx.execute(statement('INSERT INTO selected_profile_sessions(token_hash,individual) VALUES (?,?)',digest(secret),restriction?restriction.individual:0));
      await audit(tx,{user,workspace,device,hash:digest(secret),role:'viewer',owner:false,reinforced:0},'invitation.consume',user);
      return linkedName;
    });
    return {userId:user,workspaceId:workspace,workspaceName,deviceId:device,session:secret,
      ...(enrollmentName===undefined?{}:{displayName:enrollmentName})};
  }
  if(path==='/admin/login' && req.method==='POST'){
    const b=await body(req,['password','deviceLabel'],['userId','workspaceId','workspaceName','displayName']);
    const label=name(b.deviceLabel),pw=password(b.password);
    const hasUuid=b.userId!==undefined || b.workspaceId!==undefined;
    if(hasUuid) ensure(b.userId!==undefined && b.workspaceId!==undefined && b.workspaceName===undefined && b.displayName===undefined);
    else ensure(b.workspaceName!==undefined);
    let candidates;
    if(hasUuid){
      const userFilter=id(b.userId),workspaceFilter=id(b.workspaceId);
      await rate(db,env,'password',userFilter,5,900000);
      candidates=(await db.execute(statement(`SELECT c.user_id,c.password_hash,c.version,w.id AS workspace_id,w.name AS workspace_name,u.display_name FROM admin_credentials c JOIN workspace_members m ON m.user_id=c.user_id JOIN workspaces w ON w.id=m.workspace_id JOIN users u ON u.id=c.user_id WHERE c.user_id=? AND m.workspace_id=? AND m.deleted_at IS NULL AND w.deleted_at IS NULL`,userFilter,workspaceFilter))).rows;
    }else{
      const workspaceLookup=name(b.workspaceName);
      const displayLookup=typeof b.displayName==='string' && b.displayName.trim()!==''?name(b.displayName):null;
      const rateKey=`login:${workspaceLookup.toLocaleLowerCase('es')}:${displayLookup?.toLocaleLowerCase('es') || ''}`;
      await rate(db,env,'password',rateKey,5,900000);
      const args=displayLookup!==null?[workspaceLookup,displayLookup]:[workspaceLookup];
      candidates=(await db.execute(statement(`SELECT c.user_id,c.password_hash,c.version,w.id AS workspace_id,w.name AS workspace_name,u.display_name FROM admin_credentials c JOIN workspace_members m ON m.user_id=c.user_id JOIN workspaces w ON w.id=m.workspace_id JOIN users u ON u.id=c.user_id WHERE LOWER(w.name)=LOWER(?) AND w.deleted_at IS NULL AND m.role='admin' AND m.deleted_at IS NULL${displayLookup!==null?' AND LOWER(u.display_name)=LOWER(?)':''}`,...args))).rows;
    }
    const stored=candidates.length===1?candidates[0]:undefined;
    // Same KDF for absent/ambiguous identities; never return existence or a stored hash.
    const encoded=stored?String(stored.password_hash):`scrypt$32768$8$3$${'0'.repeat(64)}$${'0'.repeat(64)}`;
    const valid=await verifyPassword(pw,encoded);ensure(valid && stored,401,'UNAUTHENTICATED');
    const user=String(stored.user_id),workspace=String(stored.workspace_id);
    ensure(!await row(db,'SELECT 1 FROM temporary_credentials WHERE user_id=?',user),401,'UNAUTHENTICATED');
    const workspaceName=String(stored.workspace_name),displayName=String(stored.display_name);
    const device=uuid(),secret=token();
    await write(db,async tx=>{
      const current=await row(tx,'SELECT * FROM admin_credentials WHERE user_id=?',user);
      ensure(current?.password_hash===stored.password_hash && current?.version===stored.version,401,'UNAUTHENTICATED');
      ensure(!await row(tx,'SELECT 1 FROM temporary_credentials WHERE user_id=?',user),401,'UNAUTHENTICATED');
      const membership=await row(tx,`SELECT m.role FROM workspace_members m JOIN workspaces w ON w.id=m.workspace_id
        WHERE m.workspace_id=? AND m.user_id=? AND m.deleted_at IS NULL AND w.deleted_at IS NULL`,workspace,user);
      ensure(membership && (hasUuid || membership.role==='admin'),401,'UNAUTHENTICATED');
      await tx.execute(statement('INSERT INTO devices(id,user_id,label) VALUES (?,?,?)',device,user,label));
      await session(tx,workspace,user,device,digest(secret));
      await audit(tx,{user,workspace,device,hash:digest(secret),role:String(membership.role),owner:false,reinforced:0},'session.login',device);
    });
    return {userId:user,workspaceId:workspace,workspaceName,displayName,session:secret,deviceId:device};
  }
  if(path==='/admin/reinforce' && req.method==='POST'){
    const a=await authenticate(db,hash);admin(a,false);
    const b=await body(req,['password']);await rate(db,env,'password',a.user,5,900000);
    const stored=await row(db,'SELECT * FROM admin_credentials WHERE user_id=?',a.user);
    ensure(stored,401,'UNAUTHENTICATED');
    ensure(await verifyPassword(password(b.password),String(stored.password_hash)),401,'UNAUTHENTICATED');
    const until=now()+300000;
    await write(db,async tx=>{
      const current=await authenticate(tx,hash);admin(current,false);
      const c=await row(tx,'SELECT * FROM admin_credentials WHERE user_id=?',a.user);
      ensure(c?.password_hash===stored.password_hash && c?.version===stored.version,401,'UNAUTHENTICATED');
      await tx.execute(statement('UPDATE sessions SET reinforced_until=? WHERE token_hash=?',until,hash));
      await audit(tx,current,'session.reinforce',current.device);
    });return {reinforcedUntil:until};
  }
  if(path==='/admin/password' && req.method==='PUT'){
    const a=await authenticate(db,hash);admin(a,false);
    const old=await row(db,'SELECT * FROM admin_credentials WHERE user_id=?',a.user);
    if(old) admin(a);
    const b=await body(req,['password']);const encoded=await hashPassword(password(b.password));
    await write(db,async tx=>{
      const current=await authenticate(tx,hash);admin(current,Boolean(old));
      const stored=await row(tx,'SELECT * FROM admin_credentials WHERE user_id=?',a.user);
      ensure(stored?.version===old?.version && stored?.password_hash===old?.password_hash,409,'CONFLICT');
      if(old) await tx.execute(statement('UPDATE admin_credentials SET password_hash=?,version=version+1 WHERE user_id=?',encoded,a.user));
      else await tx.execute(statement('INSERT INTO admin_credentials(user_id,password_hash) VALUES (?,?)',a.user,encoded));
      // No elevated session survives a password change, including the caller.
      await tx.execute(statement('UPDATE sessions SET revoked_at=?,reinforced_until=0 WHERE user_id=?',now(),a.user));
      await audit(tx,current,'password.change',a.user);
    });return {ok:true};
  }
  return undefined;
}
