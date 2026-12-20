import {connect,rate,type Env} from './database';
import {ApiError,ensure,uuid,digest} from './security';
import {accounts} from './accounts';
import {resources} from './resources';
import {recovery} from './recovery';
import {syncRead} from './sync/read';
import {syncOperations} from './sync/operations';
import {platformAdmin} from './platform';
import {succession} from './succession';

export async function handle(req:Request,env:Env,rateSubject?:string):Promise<Response>{
    const requestId=uuid();let db;
    const headers=new Headers({'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'});
    try {
      const url=new URL(req.url);ensure(url.protocol==='https:',400,'INVALID_REQUEST');
      const origin=req.headers.get('origin');ensure(!origin || origin===env.ALLOWED_ORIGIN,403,'FORBIDDEN');
      if(origin)headers.set('Access-Control-Allow-Origin',origin);
      if(req.method==='OPTIONS'){
        ensure(origin===env.ALLOWED_ORIGIN,403,'FORBIDDEN');
        headers.set('Access-Control-Allow-Methods','GET,POST,PUT,PATCH,DELETE');
        headers.set('Access-Control-Allow-Headers','Authorization,Content-Type,Idempotency-Key');
        return new Response(null,{status:204,headers});
      }
      ensure(!req.headers.has('cookie'),400,'INVALID_REQUEST');
      ensure(url.pathname.startsWith('/v1/'),404,'NOT_FOUND');
      const path=url.pathname.slice(3);
      if(path==='/health' && req.method==='GET')return Response.json({ok:true,apiVersion:1},{headers});
      db=connect(env);
      // Other runtimes must supply a server-controlled subject, never a forwarded header.
      const ip=rateSubject ?? (req.headers.get('cf-connecting-ip') || 'unknown');
      await rate(db,env,'request',ip,120,60000);
      if(['/bootstrap','/workspaces','/admin/login','/admin/reinforce','/admin/password','/admin/transfer/accept','/recovery/code','/recovery/passkey','/invitations/accept','/invitations/profiles'].includes(path)) await rate(db,env,'credential',ip,20,900000);
      const bearer=req.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
      const publicPath=['/bootstrap','/workspaces','/admin/login','/invitations/accept','/invitations/profiles','/recovery/options','/recovery/code','/recovery/passkey','/recovery/temporary'].includes(path);
      ensure(publicPath || bearer,401,'UNAUTHENTICATED');
      const hash=bearer?digest(bearer):'';
      const result=await platformAdmin(req,env,db,path) ?? await succession(req,db,path,hash) ?? await syncOperations(req,db,path,hash) ?? await syncRead(req,env,db,path,hash) ?? await accounts(req,env,db,path,hash) ?? await recovery(req,env,db,path,hash) ?? await resources(req,db,path,hash);
      ensure(result!==undefined,404,'NOT_FOUND');
      return Response.json(result,{headers});
    }catch(error){
      const safe=error instanceof ApiError?error:new ApiError(500,'INTERNAL');
      if(safe.status===429)headers.set('Retry-After','900');
      // Do not log/serialize SDK, passwords, IP addresses, tokens or personal input.
      return Response.json({code:safe.code,requestId},{status:safe.status,headers});
    }finally{db?.close();}
}

export default {fetch:(req:Request,env:Env)=>handle(req,env)};
