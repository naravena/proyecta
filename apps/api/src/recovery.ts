import type {Client} from '@libsql/client/web';
import {generateRegistrationOptions,verifyRegistrationResponse,generateAuthenticationOptions,verifyAuthenticationResponse,
  type RegistrationResponseJSON,type AuthenticationResponseJSON} from '@simplewebauthn/server';
import {type Env,type DB,type Identity,write,row,statement,authenticate,owner,audit,rate} from './database';
import {ApiError,ensure,now,uuid,token,digest,body,id,credential,password,hashPassword} from './security';

async function ownerIdentity(db:DB,user:string):Promise<Identity|undefined>{
  const o=await row(db,`SELECT o.workspace_id FROM workspace_owners o
    JOIN workspace_members m ON m.workspace_id=o.workspace_id AND m.user_id=o.user_id
    JOIN workspaces w ON w.id=o.workspace_id
    WHERE o.user_id=? AND m.role='admin' AND m.deleted_at IS NULL AND w.deleted_at IS NULL LIMIT 1`,user);
  return o?{user,workspace:String(o.workspace_id),device:'',hash:'',role:'admin',owner:true,reinforced:0}:undefined;
}
async function reset(db:DB,a:Identity,encoded:string){
  const updated=await db.execute(statement('UPDATE admin_credentials SET password_hash=?,version=version+1 WHERE user_id=?',encoded,a.user));
  ensure(updated.rowsAffected===1,500,'INTERNAL');
  await db.execute(statement('DELETE FROM temporary_credentials WHERE user_id=?',a.user));
  await db.execute(statement('UPDATE sessions SET revoked_at=?,reinforced_until=0 WHERE user_id=?',now(),a.user));
  await db.execute(statement('UPDATE recovery_codes SET consumed_at=? WHERE user_id=? AND consumed_at IS NULL',now(),a.user));
  await db.execute(statement('UPDATE auth_challenges SET consumed_at=? WHERE user_id=? AND consumed_at IS NULL',now(),a.user));
  await audit(db,a,'owner.recover',a.user);
}
export async function recovery(req:Request,env:Env,db:Client,path:string,hash:string):Promise<unknown|undefined>{
  if(req.method!=='POST')return undefined;
  if(path==='/recovery/codes'){
    const codes=Array.from({length:10},()=>token());
    await write(db,async tx=>{
      const a=await authenticate(tx,hash);owner(a);
      await tx.execute(statement('UPDATE recovery_codes SET consumed_at=? WHERE user_id=? AND consumed_at IS NULL',now(),a.user));
      for(const code of codes)await tx.execute(statement('INSERT INTO recovery_codes(user_id,code_hash) VALUES (?,?)',a.user,digest(code)));
      await audit(tx,a,'recovery.rotate',a.user);
    });return {codes};
  }
  if(path==='/passkeys/options'){
    const a=await authenticate(db,hash);owner(a);
    const keys=(await db.execute(statement('SELECT id FROM passkeys WHERE user_id=? AND revoked_at IS NULL',a.user))).rows;
    ensure(keys.length<10,409,'CONFLICT');
    const options=await generateRegistrationOptions({rpName:'Proyecta',rpID:env.RP_ID,userName:a.user,userID:new TextEncoder().encode(a.user),
      attestationType:'none',supportedAlgorithmIDs:[-7,-257],authenticatorSelection:{residentKey:'required',userVerification:'required'},excludeCredentials:keys.map(k=>({id:String(k.id)}))});
    const challengeId=uuid();
    await write(db,async tx=>{
      const current=await authenticate(tx,hash);owner(current);
      await tx.execute(statement("INSERT INTO auth_challenges(id,user_id,session_hash,purpose,challenge,expires_at) VALUES (?,?,?,'register',?,?)",challengeId,a.user,hash,options.challenge,now()+300000));
    });return {challengeId,options};
  }
  if(path==='/passkeys/verify'){
    const a=await authenticate(db,hash);owner(a);
    const b=await body(req,['challengeId','response']);const challengeId=id(b.challengeId);
    const challenge=await row(db,"SELECT * FROM auth_challenges WHERE id=? AND user_id=? AND session_hash=? AND purpose='register' AND consumed_at IS NULL AND expires_at>?",challengeId,a.user,hash,now());ensure(challenge,401,'UNAUTHENTICATED');
    let verified;
    try {verified=await verifyRegistrationResponse({response:b.response as RegistrationResponseJSON,expectedChallenge:String(challenge.challenge),expectedOrigin:env.ALLOWED_ORIGIN,expectedRPID:env.RP_ID,requireUserVerification:true,supportedAlgorithmIDs:[-7,-257]});}catch{throw new ApiError(401,'UNAUTHENTICATED');}
    ensure(verified.verified,401,'UNAUTHENTICATED');
    const info=verified.registrationInfo;
    await write(db,async tx=>{
      const current=await authenticate(tx,hash);owner(current);
      ensure(await row(tx,"SELECT 1 FROM auth_challenges WHERE id=? AND user_id=? AND session_hash=? AND purpose='register' AND consumed_at IS NULL AND expires_at>?",challengeId,a.user,hash,now()),401,'UNAUTHENTICATED');
      ensure(Number((await row(tx,'SELECT count(*) AS n FROM passkeys WHERE user_id=? AND revoked_at IS NULL',a.user))?.n)<10,409,'CONFLICT');
      await tx.execute(statement('UPDATE auth_challenges SET consumed_at=? WHERE id=?',now(),challengeId));
      await tx.execute(statement('INSERT INTO passkeys(id,user_id,public_key,counter,transports_json,device_type,backed_up) VALUES (?,?,?,?,?,?,?)',info.credential.id,a.user,info.credential.publicKey,info.credential.counter,JSON.stringify(info.credential.transports??[]),info.credentialDeviceType,info.credentialBackedUp?1:0));
      await audit(tx,current,'passkey.register',a.user);
    });return {ok:true};
  }
  if(path==='/recovery/options'){
    const b=await body(req,['userId']);const user=id(b.userId);await rate(db,env,'recovery',user,5,900000);
    // Discoverable credentials: identical response structure for unknown identities.
    const options=await generateAuthenticationOptions({rpID:env.RP_ID,userVerification:'required',allowCredentials:[]});
    const challengeId=uuid();
    await write(db,async tx=>{
      if(await ownerIdentity(tx,user))await tx.execute(statement("INSERT INTO auth_challenges(id,user_id,purpose,challenge,expires_at) VALUES (?,?,'recover',?,?)",challengeId,user,options.challenge,now()+300000));
    });return {challengeId,options};
  }
  if(path==='/recovery/code'){
    const b=await body(req,['userId','code','password']);const user=id(b.userId),code=digest(credential(b.code)),pw=password(b.password);
    await rate(db,env,'recovery',user,5,900000);
    ensure(await row(db,'SELECT 1 FROM recovery_codes WHERE user_id=? AND code_hash=? AND consumed_at IS NULL',user,code),401,'UNAUTHENTICATED');
    const encoded=await hashPassword(pw);
    await write(db,async tx=>{
      const a=await ownerIdentity(tx,user);ensure(a,401,'UNAUTHENTICATED');
      const changed=await tx.execute(statement('UPDATE recovery_codes SET consumed_at=? WHERE user_id=? AND code_hash=? AND consumed_at IS NULL',now(),user,code));ensure(changed.rowsAffected===1,401,'UNAUTHENTICATED');
      await reset(tx,a,encoded);
    });return {ok:true};
  }
  if(path==='/recovery/passkey'){
    const b=await body(req,['challengeId','response','password']);const challengeId=id(b.challengeId),pw=password(b.password);
    const challenge=await row(db,"SELECT * FROM auth_challenges WHERE id=? AND purpose='recover' AND consumed_at IS NULL AND expires_at>?",challengeId,now());ensure(challenge,401,'UNAUTHENTICATED');
    const user=String(challenge.user_id);await rate(db,env,'recovery.verify',user,5,900000);
    const response=b.response as AuthenticationResponseJSON;
    ensure(response && typeof response.id==='string',401,'UNAUTHENTICATED');
    const key=await row(db,'SELECT * FROM passkeys WHERE id=? AND user_id=? AND revoked_at IS NULL',response.id,user);ensure(key,401,'UNAUTHENTICATED');
    let verification;
    try{verification=await verifyAuthenticationResponse({response,expectedChallenge:String(challenge.challenge),expectedOrigin:env.ALLOWED_ORIGIN,expectedRPID:env.RP_ID,requireUserVerification:true,
      credential:{id:String(key.id),publicKey:new Uint8Array(key.public_key as ArrayBuffer),counter:Number(key.counter)}});}catch{throw new ApiError(401,'UNAUTHENTICATED');}
    ensure(verification.verified,401,'UNAUTHENTICATED');const encoded=await hashPassword(pw);
    await write(db,async tx=>{
      const a=await ownerIdentity(tx,user);ensure(a,401,'UNAUTHENTICATED');
      const c=await row(tx,"SELECT 1 FROM auth_challenges WHERE id=? AND user_id=? AND purpose='recover' AND consumed_at IS NULL AND expires_at>?",challengeId,user,now());ensure(c,401,'UNAUTHENTICATED');
      const current=await row(tx,'SELECT * FROM passkeys WHERE id=? AND user_id=? AND revoked_at IS NULL',key.id,user);
      ensure(current?.counter===key.counter,401,'UNAUTHENTICATED');
      await tx.execute(statement('UPDATE passkeys SET counter=?,backed_up=? WHERE id=?',verification.authenticationInfo.newCounter,verification.authenticationInfo.credentialBackedUp?1:0,key.id));
      await reset(tx,a,encoded);
    });return {ok:true};
  }
  return undefined;
}
