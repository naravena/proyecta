import type {Identity,DB} from './database';
import {admin,owner,bandMember} from './database';
import {ensure} from './security';

// Reusable policy boundary, not a collaborative sync or publishing implementation.
export type MusicAction='propose'|'approve'|'setlist.write'|'setlist.publish'|'key.write'|'purge';
export async function authorizeMusic(db:DB,a:Identity,action:MusicAction,band?:string){
  if(action==='purge'){owner(a);return;}
  if(action==='approve'){admin(a,false);return;} // Explicit audited action may approve own proposal.
  if(action==='propose')return;
  ensure(band,403,'FORBIDDEN');
  if(a.role==='admin'){admin(a,false);return;}
  const member=await bandMember(db,a,band);
  if(action==='key.write') ensure(member.role==='director',403,'FORBIDDEN');
}
