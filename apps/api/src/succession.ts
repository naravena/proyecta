import type {Client} from '@libsql/client/web';
import {type Identity,authenticate,audit,owner,row,statement,write} from './database';
import {body,credential,digest,ensure,hashPassword,id,now,password,token} from './security';

export async function offerSuccession(db:Client,workspace:string,user:string,issuer?:string){
  const secret=token(),expiresAt=now()+86400000;
  await write(db,async tx=>{
    const previous=await row(tx,`SELECT o.user_id FROM workspace_owners o JOIN workspaces w ON w.id=o.workspace_id
      WHERE w.id=? AND w.identity_model='single_admin' AND w.deleted_at IS NULL`,workspace);
    ensure(previous,404,'NOT_FOUND');
    let actor:Identity|undefined;
    if(issuer){
      actor=await authenticate(tx,issuer);
      owner(actor);
      ensure(actor.workspace===workspace && actor.user===previous.user_id,403,'FORBIDDEN');
    }
    ensure(user!==previous.user_id && await row(tx,`SELECT 1 FROM workspace_members
      WHERE workspace_id=? AND user_id=? AND deleted_at IS NULL AND role IN ('viewer','editor')`,workspace,user),403,'FORBIDDEN');
    await tx.execute(statement(`INSERT INTO administrator_transfers(workspace_id,previous_user_id,successor_user_id,token_hash,source_session_hash,expires_at)
      VALUES (?,?,?,?,?,?) ON CONFLICT(workspace_id) DO UPDATE SET previous_user_id=excluded.previous_user_id,
      successor_user_id=excluded.successor_user_id,token_hash=excluded.token_hash,source_session_hash=excluded.source_session_hash,
      expires_at=excluded.expires_at,consumed_at=NULL`,workspace,previous.user_id,user,digest(secret),issuer??null,expiresAt));
    if(actor) await audit(tx,actor,'administrator.transfer.offer',user);
    else await tx.execute(statement("INSERT INTO platform_audit(action,workspace_id,subject_id) VALUES ('administrator.transfer.offer',?,?)",workspace,user));
  });
  return {token:secret,expiresAt};
}

export async function succession(req:Request,db:Client,path:string,hash:string){
  if(req.method!=='POST')return undefined;
  if(path==='/admin/transfer'){
    const b=await body(req,['userId']);
    const actor=await authenticate(db,hash);
    owner(actor);
    return offerSuccession(db,actor.workspace,id(b.userId),hash);
  }
  if(path!=='/admin/transfer/accept')return undefined;
  const b=await body(req,['token','password']);
  const offered=digest(credential(b.token)),pw=password(b.password);
  const actor=await authenticate(db,hash);
  ensure(await row(db,`SELECT 1 FROM administrator_transfers WHERE workspace_id=? AND successor_user_id=? AND token_hash=?
    AND expires_at>? AND consumed_at IS NULL`,actor.workspace,actor.user,offered,now()),403,'FORBIDDEN');
  const encoded=await hashPassword(pw);
  return write(db,async tx=>{
    const a=await authenticate(tx,hash);
    const transfer=await row(tx,`SELECT t.* FROM administrator_transfers t
      JOIN workspace_owners o ON o.workspace_id=t.workspace_id AND o.user_id=t.previous_user_id
      WHERE t.workspace_id=? AND t.successor_user_id=? AND t.token_hash=? AND t.expires_at>? AND t.consumed_at IS NULL`,
      a.workspace,a.user,offered,now());
    ensure(transfer && a.role!=='admin',403,'FORBIDDEN');
    if(transfer.source_session_hash!==null){
      const source=await authenticate(tx,String(transfer.source_session_hash));
      ensure(source.owner && source.role==='admin' && source.workspace===a.workspace && source.user===transfer.previous_user_id,403,'FORBIDDEN');
    }
    await tx.execute(statement(`INSERT INTO admin_credentials(user_id,password_hash) VALUES (?,?)
      ON CONFLICT(user_id) DO UPDATE SET password_hash=excluded.password_hash,version=admin_credentials.version+1`,a.user,encoded));
    await tx.execute(statement('DELETE FROM temporary_credentials WHERE user_id=?',a.user));
    await tx.execute(statement('UPDATE workspace_owners SET user_id=? WHERE workspace_id=?',a.user,a.workspace));
    const time=now();
    await tx.execute(statement('UPDATE administrator_transfers SET consumed_at=? WHERE workspace_id=?',time,a.workspace));
    await tx.execute(statement('UPDATE sessions SET revoked_at=?,reinforced_until=0 WHERE workspace_id=? AND user_id=? AND revoked_at IS NULL',time,a.workspace,a.user));
    await tx.execute(statement('UPDATE sessions SET reinforced_until=0 WHERE workspace_id=? AND user_id=?',a.workspace,transfer.previous_user_id));
    await audit(tx,a,'administrator.transfer.accept',String(transfer.previous_user_id));
    return {ok:true};
  });
}
