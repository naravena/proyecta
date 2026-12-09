import type {Client} from '@libsql/client/web';
import {type Env,write,row,statement,authenticate,admin,audit,session,rate} from './database';
import {ensure,now,uuid,token,digest,equal,body,id,name,credential,password,hashPassword,verifyPassword} from './security';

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
      await tx.execute(statement('INSERT INTO users(id,display_name) VALUES (?,?)',user,display));
      await tx.execute(statement('INSERT INTO workspaces(id,name) VALUES (?,?)',workspace,workspaceName));
      await tx.execute(statement("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES (?,?,'admin')",workspace,user));
      await tx.execute(statement('INSERT INTO workspace_owners VALUES (?,?)',workspace,user));
      await tx.execute(statement('INSERT INTO admin_credentials(user_id,password_hash) VALUES (?,?)',user,encoded));
      await tx.execute(statement('INSERT INTO devices(id,user_id,label) VALUES (?,?,?)',device,user,'Bootstrap'));
      await session(tx,workspace,user,device,digest(secret));
      await audit(tx,{user,workspace,device,hash:digest(secret),role:'admin',owner:true,reinforced:0},'owner.bootstrap',user);
    });
    return {userId:user,workspaceId:workspace,deviceId:device,session:secret};
  }
  if(path==='/invitations/accept' && req.method==='POST'){
    const b=await body(req,['token','displayName','deviceLabel']);
    const invited=digest(credential(b.token)),display=name(b.displayName),label=name(b.deviceLabel);
    let user=uuid();const device=uuid(),secret=token();let workspace='';
    await write(db,async tx=>{
      const inv=await row(tx,`SELECT i.* FROM invitations i JOIN workspaces w ON w.id=i.workspace_id
        WHERE i.token_hash=? AND i.expires_at>? AND i.consumed_at IS NULL AND i.revoked_at IS NULL AND w.deleted_at IS NULL`,invited,now());
      ensure(inv,401,'UNAUTHENTICATED');workspace=String(inv.workspace_id);
      // The inviter's current authority is checked again, not a stale invitation role.
      const creator=await row(tx,'SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=? AND deleted_at IS NULL',workspace,inv.created_by);
      ensure(creator,401,'UNAUTHENTICATED');
      if(inv.target_user_id!==null){
        ensure(inv.target_user_id===inv.created_by && inv.band_id===null,401,'UNAUTHENTICATED');
        user=String(inv.target_user_id);
      }else if(inv.band_id!==null && creator.role!=='admin'){
        ensure(await row(tx,`SELECT 1 FROM bands b JOIN band_members m ON m.workspace_id=b.workspace_id AND m.band_id=b.id
          WHERE b.workspace_id=? AND b.id=? AND b.deleted_at IS NULL AND m.user_id=? AND m.deleted_at IS NULL`,workspace,inv.band_id,inv.created_by),401,'UNAUTHENTICATED');
      }else if(inv.band_id===null) ensure(creator.role==='admin',401,'UNAUTHENTICATED');
      if(inv.band_id!==null)ensure(await row(tx,'SELECT 1 FROM bands WHERE workspace_id=? AND id=? AND deleted_at IS NULL',workspace,inv.band_id),401,'UNAUTHENTICATED');
      await tx.execute(statement('UPDATE invitations SET consumed_at=? WHERE token_hash=?',now(),invited));
      if(inv.target_user_id===null){
        await tx.execute(statement('INSERT INTO users(id,display_name) VALUES (?,?)',user,display));
        await tx.execute(statement("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES (?,?,'viewer')",workspace,user));
      }
      if(inv.band_id!==null) await tx.execute(statement('INSERT INTO band_members(workspace_id,band_id,user_id) VALUES (?,?,?)',workspace,inv.band_id,user));
      await tx.execute(statement('INSERT INTO devices(id,user_id,label) VALUES (?,?,?)',device,user,label));
      await session(tx,workspace,user,device,digest(secret));
      await audit(tx,{user,workspace,device,hash:digest(secret),role:'viewer',owner:false,reinforced:0},'invitation.consume',user);
    });
    return {userId:user,workspaceId:workspace,deviceId:device,session:secret};
  }
  if(path==='/admin/login' && req.method==='POST'){
    const b=await body(req,['userId','workspaceId','password','deviceLabel']);
    const user=id(b.userId),workspace=id(b.workspaceId),label=name(b.deviceLabel),pw=password(b.password);
    await rate(db,env,'password',user,5,900000);
    const stored=await row(db,'SELECT * FROM admin_credentials WHERE user_id=?',user);
    // Same KDF for absent identities; never return existence or a stored hash.
    const encoded=stored?String(stored.password_hash):`scrypt$32768$8$3$${'0'.repeat(64)}$${'0'.repeat(64)}`;
    const valid=await verifyPassword(pw,encoded);ensure(valid && stored,401,'UNAUTHENTICATED');
    const device=uuid(),secret=token();
    await write(db,async tx=>{
      const current=await row(tx,'SELECT * FROM admin_credentials WHERE user_id=?',user);
      ensure(current?.password_hash===stored.password_hash && current?.version===stored.version,401,'UNAUTHENTICATED');
      ensure(await row(tx,`SELECT 1 FROM workspace_members m JOIN workspaces w ON w.id=m.workspace_id WHERE m.workspace_id=? AND m.user_id=? AND m.role='admin' AND m.deleted_at IS NULL AND w.deleted_at IS NULL`,workspace,user),401,'UNAUTHENTICATED');
      await tx.execute(statement('INSERT INTO devices(id,user_id,label) VALUES (?,?,?)',device,user,label));
      await session(tx,workspace,user,device,digest(secret));
      await audit(tx,{user,workspace,device,hash:digest(secret),role:'admin',owner:false,reinforced:0},'session.login',device);
    });
    return {session:secret,deviceId:device};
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
