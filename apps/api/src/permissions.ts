import type {Identity,DB} from './database';
import {admin,owner,bandMember,row} from './database';
import {ensure} from './security';

export const SELECTABLE_PROFILE_FILTER = `m.workspace_id=? AND m.deleted_at IS NULL AND m.role IN ('viewer','editor')
  AND NOT EXISTS (SELECT 1 FROM workspace_owners o WHERE o.workspace_id=m.workspace_id AND o.user_id=m.user_id)
  AND NOT EXISTS (SELECT 1 FROM workspace_members p WHERE p.user_id=m.user_id AND p.role='admin' AND p.deleted_at IS NULL)
  AND NOT EXISTS (SELECT 1 FROM band_members d WHERE d.user_id=m.user_id AND d.role='director' AND d.deleted_at IS NULL)
  AND (? IS NULL OR EXISTS (SELECT 1 FROM band_members b WHERE b.workspace_id=m.workspace_id AND b.user_id=m.user_id AND b.band_id=? AND b.deleted_at IS NULL))`;

export const INITIAL_ENROLLMENT_FILTER = `${SELECTABLE_PROFILE_FILTER}
  AND NOT EXISTS (SELECT 1 FROM devices d WHERE d.user_id=m.user_id)`;

export async function enrollmentProfile(db:DB,workspace:string,user:string){
  return row(db,`SELECT u.display_name FROM workspace_members m JOIN users u ON u.id=m.user_id
    WHERE m.user_id=? AND ${INITIAL_ENROLLMENT_FILTER}`,user,workspace,null,null);
}

// Reusable policy boundary, not a collaborative sync or publishing implementation.
export type MusicAction='propose'|'approve'|'setlist.write'|'setlist.publish'|'key.write'|'purge';
export async function authorizeMusic(db:DB,a:Identity,action:MusicAction,band?:string){
  if(action==='purge'){owner(a);return;}
  if(action==='approve'){admin(a,false);return;} // Explicit audited action may approve own proposal.
  if(action==='propose')return;
  ensure(band,403,'FORBIDDEN');
  if(a.role==='admin'){
    ensure(await row(db,'SELECT 1 FROM bands WHERE workspace_id=? AND id=? AND deleted_at IS NULL',a.workspace,band),403,'FORBIDDEN');
    return;
  }
  const member=await bandMember(db,a,band);
  if(action==='key.write') ensure(member.role==='director',403,'FORBIDDEN');
}
