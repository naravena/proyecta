import {createClient} from '@libsql/client';

// Test-only Hrana v2 gateway. Official web client still serializes/decodes HTTP;
// every SQL statement and transaction runs in libSQL on a synthetic file.
// Not a Turso server simulator: remote limits/latency remain deployment checks.
export function gateway(url){
  const db=createClient({url});
  const streams=new Map();let queue=Promise.resolve();let failAudit=false;
  async function lock(){let release;const previous=queue;queue=new Promise(r=>release=r);await previous;return release;}
  const fromValue=v=>v.type==='null'?null:v.type==='integer'?BigInt(v.value):v.type==='blob'?new Uint8Array(Buffer.from(v.base64,'base64')):v.value;
  const value=v=>v===null?{type:'null'}:typeof v==='string'?{type:'text',value:v}:typeof v==='bigint'?{type:'integer',value:String(v)}:typeof v==='number'?Number.isInteger(v)?{type:'integer',value:String(v)}:{type:'float',value:v}:{type:'blob',base64:Buffer.from(v).toString('base64')};
  const empty=()=>({cols:[],rows:[],affected_row_count:0});
  async function execute(s,stmt){
    const sql=stmt.sql??s.sql.get(stmt.sql_id);
    if(/^BEGIN/i.test(sql)){
      s.release=await lock();s.tx=await db.transaction('write');return empty();
    }
    if(/^COMMIT/i.test(sql)){await s.tx.commit();s.tx=undefined;s.release?.();s.release=undefined;return empty();}
    if(/^ROLLBACK/i.test(sql)){if(s.tx)await s.tx.rollback();s.tx=undefined;s.release?.();s.release=undefined;return empty();}
    if(failAudit && (sql.startsWith('INSERT INTO audit_events') || sql.startsWith('INSERT INTO platform_audit')))throw Object.assign(new Error('synthetic audit failure'),{code:'SQLITE_ERROR'});
    const release=s.tx?undefined:await lock();
    try{
      const target=s.tx??db;
      const result=await target.execute({sql,args:(stmt.args??[]).map(fromValue)});
      return {cols:result.columns.map(name=>({name})),rows:result.rows.map(row=>Array.from(row).map(value)),affected_row_count:result.rowsAffected,last_insert_rowid:result.lastInsertRowid?.toString()};
    }finally{release?.();}
  }
  async function close(s){if(s.tx)await s.tx.rollback();s.release?.();}
  return {
    db,
    failAudit(value){failAudit=value;},
    async fetch(req){
      const path=new URL(req.url).pathname;
      if(req.method!=='POST' || path!=='/v2/pipeline')return new Response('',{status:404});
      const input=await req.json();
      const baton=input.baton??crypto.randomUUID();
      const state=streams.get(baton)??{sql:new Map()};streams.set(baton,state);
      const results=[];let closed=false;
      for(const request of input.requests){
        try{
          let response={type:request.type};
          if(request.type==='execute')response.result=await execute(state,request.stmt);
          else if(request.type==='batch'){
            const step_results=[],step_errors=[];
            function condition(c){if(!c)return true;if(c.type==='ok')return step_results[c.step]!=null;if(c.type==='error')return step_errors[c.step]!=null;if(c.type==='not')return !condition(c.cond);if(c.type==='and')return c.conds.every(condition);if(c.type==='or')return c.conds.some(condition);throw new Error('Unsupported condition');}
            for(const step of request.batch.steps){
              if(!condition(step.condition)){step_results.push(null);step_errors.push(null);continue;}
              try{step_results.push(await execute(state,step.stmt));step_errors.push(null);}catch(e){step_results.push(null);step_errors.push({code:e.code??'SQLITE_ERROR',message:'Synthetic SQL failure'});}
            }
            response.result={step_results,step_errors};
          }else if(request.type==='store_sql')state.sql.set(request.sql_id,request.sql);
          else if(request.type==='close_sql')state.sql.delete(request.sql_id);
          else if(request.type==='close'){await close(state);streams.delete(baton);closed=true;}
          else throw new Error('Unsupported request');
          results.push({type:'ok',response});
        }catch(e){results.push({type:'error',error:{code:e.code??'SQLITE_ERROR',message:'Synthetic SQL failure'}});}
      }
      return Response.json({baton:closed?null:baton,base_url:null,results});
    },
    async close(){for(const s of streams.values())await close(s);db.close();},
  };
}
