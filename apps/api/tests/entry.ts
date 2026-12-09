import worker from '../src/index';
import {connect,authenticate,write} from '../src/database';
import {authorizeMusic,type MusicAction} from '../src/permissions';
import {digest} from '../src/security';
import {validateSong} from '../src/sync/operations';
// Only the test bundle has this internal policy probe, never the deployed entry.
export default {
  async fetch(req:Request,env:Parameters<typeof worker.fetch>[1]){
    if(new URL(req.url).pathname==='/__validate'){
      try{validateSong(await req.json());return Response.json({valid:true});}catch{return Response.json({valid:false});}
    }
    if(new URL(req.url).pathname==='/__policy'){
      const db=connect(env);
      try {
        const {session,action,band}=await req.json() as {session:string;action:MusicAction;band?:string};
        await write(db,async tx=>{const a=await authenticate(tx,digest(session));await authorizeMusic(tx,a,action,band);});
        return Response.json({ok:true});
      }catch{return Response.json({ok:false},{status:403});}finally{db.close();}
    }
    // Miniflare RPC protects its own Origin; set the actual test Origin here.
    if(req.headers.has('X-Proyecta-Test-Origin')){
      const headers=new Headers(req.headers);
      headers.set('Origin',headers.get('X-Proyecta-Test-Origin')!);
      headers.delete('X-Proyecta-Test-Origin');
      req=new Request(req,{headers});
    }
    return worker.fetch(req,env);
  },
};
