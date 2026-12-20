import type {Client} from '@libsql/client/web';
import {type Env,write,row,statement,rate} from './database';
import {ensure,now,id,body,equal,hashPassword,password,verifyPassword} from './security';

function temporaryPassword(){
  let value='';
  while(value.length<15){for(const b of crypto.getRandomValues(new Uint8Array(24)))if(b<250 && value.length<15)value+=String(b%10);}
  return value;
}
function platform(req:Request,env:Env){
  const bearer=req.headers.get('authorization')?.replace(/^Bearer /,'')||'';
  ensure(typeof env.PLATFORM_ADMIN_TOKEN==='string' && /^[a-f0-9]{64}$/.test(env.PLATFORM_ADMIN_TOKEN) && !equal(env.PLATFORM_ADMIN_TOKEN,env.BOOTSTRAP_TOKEN) && equal(bearer,env.PLATFORM_ADMIN_TOKEN),403,'FORBIDDEN');
}
export async function platformAdmin(req:Request,env:Env,db:Client,path:string){
  const devices=path.match(/^\/platform\/workspaces\/([^/]+)\/members\/([^/]+)\/devices(?:\/([^/]+))?$/);
  if(devices && ((req.method==='GET' && !devices[3]) || (req.method==='DELETE' && devices[3]))){
    platform(req,env);
    const workspace=id(devices[1]),user=id(devices[2]);
    return write(db,async tx=>{
      ensure(await row(tx,`SELECT 1 FROM workspace_members m JOIN workspaces w ON w.id=m.workspace_id
        WHERE m.workspace_id=? AND m.user_id=? AND m.deleted_at IS NULL AND w.deleted_at IS NULL`,workspace,user),404,'NOT_FOUND');
      if(req.method==='GET'){
        const {rows}=await tx.execute(statement(`SELECT d.id,d.label,
          max(CASE WHEN s.revoked_at IS NULL AND s.expires_at>? AND d.revoked_at IS NULL THEN 1 ELSE 0 END) AS active
          FROM sessions s JOIN devices d ON d.id=s.device_id AND d.user_id=s.user_id
          WHERE s.workspace_id=? AND s.user_id=? GROUP BY d.id,d.label ORDER BY d.label,d.id`,now(),workspace,user));
        await tx.execute(statement("INSERT INTO platform_audit(action,workspace_id,subject_id) VALUES ('device.list',?,?)",workspace,user));
        return {devices:rows.map(device=>({...device,active:Boolean(device.active)}))};
      }
      const device=id(devices[3]);
      ensure(await row(tx,'SELECT 1 FROM sessions WHERE workspace_id=? AND user_id=? AND device_id=?',workspace,user,device),404,'NOT_FOUND');
      const changed=await tx.execute(statement(`UPDATE sessions SET revoked_at=?,reinforced_until=0
        WHERE workspace_id=? AND user_id=? AND device_id=? AND revoked_at IS NULL`,now(),workspace,user,device));
      if(changed.rowsAffected) await tx.execute(statement("INSERT INTO platform_audit(action,workspace_id,subject_id) VALUES ('device.sessions.revoke',?,?)",workspace,device));
      return {ok:true};
    });
  }
  if(path==='/platform/workspaces' && req.method==='GET'){
    platform(req,env);
    return write(db,async tx=>{
      const workspaces=(await tx.execute('SELECT id,name,deleted_at FROM workspaces ORDER BY name,id')).rows;
      const members=(await tx.execute('SELECT m.workspace_id,m.user_id,u.display_name,m.role,m.deleted_at FROM workspace_members m JOIN users u ON u.id=m.user_id ORDER BY u.display_name,u.id')).rows;
      await tx.execute(statement("INSERT INTO platform_audit(action) VALUES ('workspace.list')"));
      return {total:workspaces.length,workspaces:workspaces.map(w=>({id:w.id,name:w.name,status:w.deleted_at?'inactive':'active',members:members.filter(m=>m.workspace_id===w.id).map(m=>({userId:m.user_id,name:m.display_name,role:m.role,status:m.deleted_at?'inactive':'active'}))}))};
    });
  }
  if(path==='/platform/reset' && req.method==='POST'){
    platform(req,env);const operation=id(req.headers.get('Idempotency-Key'));const b=await body(req,['workspaceId','userId']);const workspace=id(b.workspaceId),user=id(b.userId);
    const temporary=temporaryPassword(),encoded=await hashPassword(temporary);
    await write(db,async tx=>{
      ensure(!await row(tx,'SELECT 1 FROM platform_reset_operations WHERE id=?',operation),409,'ALREADY_ISSUED');
      ensure(await row(tx,"SELECT 1 FROM workspace_members m JOIN workspaces w ON w.id=m.workspace_id JOIN admin_credentials c ON c.user_id=m.user_id WHERE m.workspace_id=? AND m.user_id=? AND m.role='admin' AND m.deleted_at IS NULL AND w.deleted_at IS NULL",workspace,user),404,'NOT_FOUND');
      await tx.execute(statement('INSERT INTO platform_reset_operations(id,workspace_id,user_id) VALUES (?,?,?)',operation,workspace,user));
      await tx.execute(statement('UPDATE admin_credentials SET password_hash=?,version=version+1 WHERE user_id=?',encoded,user));
      const current=await row(tx,'SELECT version FROM admin_credentials WHERE user_id=?',user);
      await tx.execute(statement('INSERT INTO temporary_credentials(user_id,workspace_id,expires_at,credential_version) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET workspace_id=excluded.workspace_id,expires_at=excluded.expires_at,credential_version=excluded.credential_version',user,workspace,now()+900000,Number(current!.version)));
      await tx.execute(statement('UPDATE sessions SET revoked_at=?,reinforced_until=0 WHERE user_id=?',now(),user));
      await tx.execute(statement("INSERT INTO platform_audit(action,workspace_id,subject_id) VALUES ('password.reset',?,?)",workspace,user));
    });return {temporaryPassword:temporary};
  }
  if(path==='/recovery/temporary' && req.method==='POST'){
    const b=await body(req,['workspaceId','userId','temporaryPassword','password']);const workspace=id(b.workspaceId),user=id(b.userId);
    ensure(typeof b.temporaryPassword==='string' && /^\d{15}$/.test(b.temporaryPassword),401,'UNAUTHENTICATED');
    const pw=password(b.password);ensure(pw!==b.temporaryPassword);await rate(db,env,'temporary',user,5,900000);
    const stored=await row(db,'SELECT c.password_hash,c.version,t.expires_at FROM admin_credentials c JOIN temporary_credentials t ON t.user_id=c.user_id AND t.credential_version=c.version JOIN workspace_members m ON m.workspace_id=t.workspace_id AND m.user_id=c.user_id JOIN workspaces w ON w.id=m.workspace_id WHERE c.user_id=? AND t.workspace_id=? AND m.role=\'admin\' AND m.deleted_at IS NULL AND w.deleted_at IS NULL',user,workspace);
    ensure(stored && Number(stored.expires_at)>now() && await verifyPassword(b.temporaryPassword,String(stored.password_hash)),401,'UNAUTHENTICATED');
    const encoded=await hashPassword(pw);
    await write(db,async tx=>{
      const temp=await row(tx,"SELECT 1 FROM temporary_credentials t JOIN workspace_members m ON m.workspace_id=t.workspace_id AND m.user_id=t.user_id JOIN workspaces w ON w.id=m.workspace_id WHERE t.user_id=? AND t.workspace_id=? AND t.credential_version=? AND t.expires_at>? AND m.role='admin' AND m.deleted_at IS NULL AND w.deleted_at IS NULL",user,workspace,Number(stored.version),now());ensure(temp,401,'UNAUTHENTICATED');
      const changed=await tx.execute(statement('UPDATE admin_credentials SET password_hash=?,version=version+1 WHERE user_id=? AND version=? AND password_hash=?',encoded,user,Number(stored.version),String(stored.password_hash)));ensure(changed.rowsAffected===1,401,'UNAUTHENTICATED');
      await tx.execute(statement('DELETE FROM temporary_credentials WHERE user_id=?',user));
      await tx.execute(statement("INSERT INTO platform_audit(action,workspace_id,subject_id) VALUES ('password.temporary.change',?,?)",workspace,user));
    });return {ok:true};
  }
  return undefined;
}
