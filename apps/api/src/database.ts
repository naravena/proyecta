import {createClient,type Client,type Transaction,type InValue,type Row} from '@libsql/client/web';
import {ApiError,ensure,now,bucket} from './security';

export interface Env {
  TURSO_DATABASE_URL:string;TURSO_AUTH_TOKEN:string;BOOTSTRAP_TOKEN:string;RATE_LIMIT_KEY:string;
  ALLOWED_ORIGIN:string;RP_ID:string;
  PLATFORM_ADMIN_TOKEN?:string;
}
export type DB=Pick<Client,'execute'>;
export const statement=(sql:string,...args:InValue[])=>({sql,args});
export async function row(db:DB,sql:string,...args:InValue[]):Promise<Row|undefined>{return (await db.execute(statement(sql,...args))).rows[0];}
export function connect(env:Env):Client {
  const url=new URL(env.TURSO_DATABASE_URL);
  ensure(['libsql:','https:'].includes(url.protocol) && url.hostname.endsWith('.turso.io') && !url.username && !url.password && !url.port && !url.search && !url.hash && ['','/'].includes(url.pathname),500,'INTERNAL');
  ensure(env.TURSO_AUTH_TOKEN && env.RATE_LIMIT_KEY?.length>=32 && env.BOOTSTRAP_TOKEN?.length>=43,500,'INTERNAL');
  const origin=new URL(env.ALLOWED_ORIGIN);
  ensure(origin.protocol==='https:' && origin.origin===env.ALLOWED_ORIGIN && (origin.hostname===env.RP_ID || origin.hostname.endsWith('.'+env.RP_ID)),500,'INTERNAL');
  return createClient({url:env.TURSO_DATABASE_URL,authToken:env.TURSO_AUTH_TOKEN,intMode:'number'});
}
export async function write<T>(db:Client,fn:(tx:Transaction)=>Promise<T>):Promise<T>{
  const tx=await db.transaction('write');
  try {
    // PRAGMA ON inside BEGIN would silently do nothing: verify on the actual stream.
    ensure(Number((await row(tx,'PRAGMA foreign_keys'))?.foreign_keys)===1,500,'INTERNAL');
    const result=await fn(tx);await tx.commit();return result;
  }catch(e){if(!tx.closed) await tx.rollback();throw e;}finally{tx.close();}
}
export async function rate(db:Client,env:Env,scope:string,subject:string,limit:number,windowMs:number){
  const time=now();
  const r=await row(db,`INSERT INTO auth_rate_limits(bucket_hash,window_start,attempts) VALUES (?,?,1)
    ON CONFLICT(bucket_hash) DO UPDATE SET
    attempts=CASE WHEN window_start<=? THEN 1 ELSE attempts+1 END,
    window_start=CASE WHEN window_start<=? THEN excluded.window_start ELSE window_start END RETURNING attempts`,bucket(env.RATE_LIMIT_KEY,scope+':'+subject),time,time-windowMs,time-windowMs);
  if(Number(r?.attempts)>limit) throw new ApiError(429,'RATE_LIMITED');
}
export interface Identity {user:string;workspace:string;device:string;hash:string;role:string;owner:boolean;reinforced:number}
export async function authenticate(db:DB,hash:string):Promise<Identity>{
  const s=await row(db,`SELECT s.*,m.role,o.user_id AS owner_id FROM sessions s
    JOIN devices d ON d.id=s.device_id AND d.user_id=s.user_id
    JOIN workspace_members m ON m.workspace_id=s.workspace_id AND m.user_id=s.user_id
    JOIN workspaces w ON w.id=m.workspace_id
    LEFT JOIN workspace_owners o ON o.workspace_id=s.workspace_id
    WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND d.revoked_at IS NULL AND m.deleted_at IS NULL AND w.deleted_at IS NULL`,hash,now());
  ensure(s,401,'UNAUTHENTICATED');
  return {user:String(s.user_id),workspace:String(s.workspace_id),device:String(s.device_id),hash,role:String(s.role),owner:s.owner_id===s.user_id,reinforced:Number(s.reinforced_until)};
}
export function admin(actor:Identity,reinforced=true){
  ensure(actor.role==='admin',403,'FORBIDDEN');
  if(reinforced) ensure(actor.reinforced>now(),403,'REAUTH_REQUIRED');
}
export function owner(actor:Identity){admin(actor);ensure(actor.owner,403,'FORBIDDEN');}
export async function bandMember(db:DB,a:Identity,band:string){
  const r=await row(db,`SELECT m.* FROM band_members m JOIN bands b ON b.workspace_id=m.workspace_id AND b.id=m.band_id
    WHERE m.workspace_id=? AND m.band_id=? AND m.user_id=? AND m.deleted_at IS NULL AND b.deleted_at IS NULL`,a.workspace,band,a.user);
  ensure(r,403,'FORBIDDEN');return r;
}
export async function audit(db:DB,a:Identity,action:string,subject:string){
  await db.execute(statement('INSERT INTO audit_events(workspace_id,actor_user_id,action,subject_id) VALUES (?,?,?,?)',a.workspace,a.user,action,subject));
}
export async function session(db:DB,workspace:string,user:string,device:string,hash:string){
  await db.execute(statement('INSERT INTO sessions(token_hash,workspace_id,user_id,device_id,expires_at) VALUES (?,?,?,?,?)',hash,workspace,user,device,now()+30*86400000));
}
export async function deactivateMembership(tx:Transaction,workspace:string,user:string){
  const ts=now(),deletedAt=new Date(ts).toISOString();
  await tx.execute(statement('UPDATE workspace_members SET deleted_at=?,version=version+1 WHERE workspace_id=? AND user_id=? AND deleted_at IS NULL',deletedAt,workspace,user));
  await tx.execute(statement('UPDATE catalog_projectors SET enabled=0,version=version+1 WHERE workspace_id=? AND user_id=? AND enabled=1',workspace,user));
  await tx.execute(statement('UPDATE band_members SET deleted_at=?,version=version+1 WHERE workspace_id=? AND user_id=? AND deleted_at IS NULL',deletedAt,workspace,user));
  await tx.execute(statement('UPDATE sessions SET revoked_at=?,reinforced_until=0 WHERE workspace_id=? AND user_id=? AND revoked_at IS NULL',ts,workspace,user));
}
