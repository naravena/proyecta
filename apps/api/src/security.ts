import {scryptAsync} from '@noble/hashes/scrypt.js';
import {sha256} from '@noble/hashes/sha2.js';
import {hmac} from '@noble/hashes/hmac.js';
import {bytesToHex,hexToBytes} from '@noble/hashes/utils.js';
import {timingSafeEqual} from 'node:crypto';

export class ApiError extends Error {
  constructor(public status:number,public code:string){super(code);}
}
export function ensure(condition:unknown,status=400,code='INVALID_REQUEST'):asserts condition {
  if(!condition) throw new ApiError(status,code);
}
export const now=()=>Date.now();
export const uuid=()=>crypto.randomUUID();
export const token=()=>bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
export const digest=(value:string)=>bytesToHex(sha256(new TextEncoder().encode(value)));
export const bucket=(key:string,value:string)=>bytesToHex(hmac(sha256,new TextEncoder().encode(key),new TextEncoder().encode(value)));
export function equal(a:string,b:string):boolean {
  // Fixed-size digests; native constant-time comparison on both runtimes.
  return equalBytes(sha256(new TextEncoder().encode(a)),sha256(new TextEncoder().encode(b)));
}
function equalBytes(a:Uint8Array,b:Uint8Array){return timingSafeEqual(a,b);}

const cost={N:2**15,r:8,p:3,dkLen:32,maxmem:40*1024*1024};
let kdfBusy=false;
async function derive(value:string,salt:Uint8Array){
  // An isolate's 128 MiB is shared by concurrent requests, not per request.
  ensure(!kdfBusy,429,'RATE_LIMITED');kdfBusy=true;
  try{return await scryptAsync(value,salt,cost);}finally{kdfBusy=false;}
}
export function password(value:unknown):string {
  ensure(typeof value==='string' && [...value].length>=15 && value.length<=256);
  return value;
}
export async function hashPassword(value:string):Promise<string>{
  const salt=token();
  const hash=await derive(value,hexToBytes(salt));
  return `scrypt$32768$8$3$${salt}$${bytesToHex(hash)}`;
}
export async function verifyPassword(value:string,encoded:string):Promise<boolean>{
  const [algorithm,N,r,p,salt,hash]=encoded.split('$');
  ensure(algorithm==='scrypt' && N==='32768' && r==='8' && p==='3' && /^[a-f0-9]{64}$/.test(salt||'') && /^[a-f0-9]{64}$/.test(hash||''),500,'INTERNAL');
  return equalBytes(await derive(value,hexToBytes(salt)),hexToBytes(hash));
}
export function id(value:unknown):string {
  ensure(typeof value==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value));return value;
}
export function name(value:unknown):string {
  ensure(typeof value==='string' && value.trim().length>0 && value.length<=100 && !/[\u0000-\u001f]/.test(value));return value.trim();
}
export function credential(value:unknown):string {
  ensure(typeof value==='string' && /^[a-f0-9]{64}$/.test(value));return value;
}
export async function body(req:Request,keys:string[],optional:string[]=[],limit=16*1024):Promise<Record<string,unknown>>{
  ensure(req.headers.get('content-type')?.split(';')[0]==='application/json');
  ensure(Number(req.headers.get('content-length')||0)<=limit);
  const reader=req.body?.getReader();ensure(reader);
  let bytes=0;const chunks:Uint8Array[]=[];
  while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>limit){await reader.cancel();throw new ApiError(400,'INVALID_REQUEST');}chunks.push(value);}
  let parsed:unknown;
  try {const all=new Uint8Array(bytes);let offset=0;for(const c of chunks){all.set(c,offset);offset+=c.length;}parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:false}).decode(all));}catch{throw new ApiError(400,'INVALID_REQUEST');}
  ensure(parsed && typeof parsed==='object' && !Array.isArray(parsed));
  const record=parsed as Record<string,unknown>;
  ensure(Object.keys(record).every(k=>keys.includes(k)||optional.includes(k)) && keys.every(k=>Object.hasOwn(record,k)));
  return record;
}
