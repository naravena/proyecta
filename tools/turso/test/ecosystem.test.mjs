import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createClient} from '@libsql/client';
import {applyMigrations,readMigrations} from '../migrations.mjs';

const migrations=await readMigrations();
async function database(t,previous=false) {
  const dir=await mkdtemp(join(process.env.PROYECTA_TEST_TMP || tmpdir(),'proyecta-f2-'));
  const db=createClient({url:pathToFileURL(join(dir,'test.db')).href});
  t.after(async()=>{db.close();if(!process.env.PROYECTA_TEST_TMP) await rm(dir,{recursive:true,force:true});});
  await db.execute('PRAGMA foreign_keys=ON');
  await applyMigrations(db,previous?migrations.slice(0,1):migrations);
  return db;
}
async function seed(db){
  await db.batch([
    "INSERT INTO workspaces(id,name) VALUES ('w','Iglesia'),('other','Otra')",
    "INSERT INTO users(id,display_name) VALUES ('owner','Propietario'),('member','Miembro')",
    "INSERT INTO workspace_members(workspace_id,user_id,role) VALUES ('w','owner','admin'),('w','member','viewer')",
    "INSERT INTO songs(workspace_id,id,current_revision) VALUES ('w','song',1)",
    `INSERT INTO song_revisions(workspace_id,song_id,revision,song_json) VALUES ('w','song',1,'{"id":"song","title":"Original","slides":[]}')`,
    "INSERT INTO sync_operations(workspace_id,id,actor_user_id,request_hash,result_json) VALUES ('w','op','owner',printf('%064d',0),'{}')",
    "INSERT INTO sync_changes(sequence,workspace_id,operation_id,entity_type,entity_id,entity_version,action,document_json) VALUES (41,'w','op','song','song',1,'delete','{}')",
  ],'write');
}

test('upgrade preserves previous identities, revisions, roles, feed and idempotent retry',async t=>{
  const db=await database(t,true);await seed(db);
  const before={};
  for(const table of ['songs','song_revisions','users','workspace_members','sync_operations','sync_changes']) before[table]=(await db.execute(`SELECT * FROM ${table}`)).rows;
  assert.deepEqual(await applyMigrations(db,migrations),migrations.slice(1).map(m=>m.name));
  for(const [table,rows] of Object.entries(before)) assert.deepEqual((await db.execute(`SELECT * FROM ${table}`)).rows,rows);
  assert.deepEqual(await applyMigrations(db,migrations),[]);
  await db.execute("INSERT INTO sync_changes(workspace_id,operation_id,entity_type,entity_id,entity_version,action,document_json) VALUES ('w','op','band','b',1,'upsert','{}')");
  assert.equal((await db.execute('SELECT max(sequence) AS n FROM sync_changes')).rows[0].n,42);
  await assert.rejects(db.execute('DELETE FROM sync_changes'));
  assert.deepEqual((await db.execute('PRAGMA foreign_key_check')).rows,[]);
});

test('collaborative songbook upgrade preserves legacy revisions and isolates immutable arrangements',async t=>{
  const db=await database(t,true);
  await seed(db);
  const migration='0013_collaborative_songbook.sql';
  const previous=migrations.filter(entry=>entry.name<migration);
  await applyMigrations(db,previous);
  const before=await db.execute('SELECT * FROM song_revisions');
  const next=migrations.find(entry=>entry.name===migration);
  assert.ok(next,'collaborative songbook migration is registered');
  await assert.rejects(applyMigrations(db,[...previous,{...next,statements:[...next.statements,'INSERT INTO absent VALUES (1)']}]));
  assert.equal((await db.execute("SELECT count(*) AS n FROM sqlite_master WHERE name='song_structures'")).rows[0].n,0);
  assert.deepEqual(await applyMigrations(db,migrations),migrations.slice(previous.length).map(entry=>entry.name));
  assert.deepEqual((await db.execute('SELECT * FROM song_revisions')).rows,before.rows);
  assert.equal((await db.execute('SELECT count(*) AS n FROM catalog_song_creators')).rows[0].n,0);
  await db.execute("INSERT INTO song_structures VALUES ('w','song',1,'[]')");
  await db.execute("INSERT INTO song_arrangements VALUES ('w','song','member',1,1,'{}',NULL,NULL)");
  await assert.rejects(db.execute("INSERT INTO song_arrangements VALUES ('other','song','member',1,1,'{}',NULL,NULL)"));
  await assert.rejects(db.execute("INSERT INTO song_arrangements VALUES ('w','song','owner',1,2,'{}',NULL,NULL)"));
  await assert.rejects(db.execute("UPDATE song_arrangements SET music_json='{\"key\":\"D\"}'"));
  await assert.rejects(db.execute("DELETE FROM song_structures"));
  assert.deepEqual((await db.execute('PRAGMA foreign_key_check')).rows,[]);
  assert.deepEqual(await applyMigrations(db,migrations),[]);
});

test('individual onboarding migration preserves general invitations and existing device links',async t=>{
  const db=await database(t,true);
  const migration='0008_individual_onboarding.sql';
  await applyMigrations(db,migrations.filter(entry=>entry.name<migration));
  await seed(db);
  await db.batch([
    "INSERT INTO invitations(token_hash,workspace_id,created_by,expires_at) VALUES (printf('%064d',1),'w','owner',999)",
    "INSERT INTO invitations(token_hash,workspace_id,created_by,expires_at,target_user_id) VALUES (printf('%064d',2),'w','member',999,'member')",
  ],'write');
  const query='SELECT token_hash,workspace_id,created_by,expires_at,target_user_id,consumed_at,revoked_at FROM invitations ORDER BY token_hash';
  const before=(await db.execute(query)).rows;
  assert.deepEqual(await applyMigrations(db,migrations.filter(entry=>entry.name<=migration)),[migration]);
  assert.deepEqual((await db.execute(query)).rows,before);
  assert.deepEqual((await db.execute('SELECT DISTINCT initial_enrollment FROM invitations')).rows.map(row=>row.initial_enrollment),[0]);
  await assert.rejects(db.execute("UPDATE invitations SET initial_enrollment=1 WHERE target_user_id IS NULL"));
});

test('closed synthetic backup restores and upgrades without changing the source',async t=>{
  const dir=await mkdtemp(join(process.env.PROYECTA_TEST_TMP || tmpdir(),'proyecta-f7-'));
  t.after(async()=>{if(!process.env.PROYECTA_TEST_TMP) await rm(dir,{recursive:true,force:true});});
  const source=join(dir,'legacy.db');
  let db=createClient({url:pathToFileURL(source).href});
  await applyMigrations(db,migrations.slice(0,1));await seed(db);
  const before=(await db.execute('SELECT * FROM song_revisions')).rows;
  db.close();
  const backup=join(dir,'backup.db'),restore=join(dir,'restore.db');
  await copyFile(source,backup);await copyFile(backup,restore);
  db=createClient({url:pathToFileURL(restore).href});
  try {
    await db.execute('PRAGMA foreign_keys=ON');
    await applyMigrations(db,migrations);
    assert.deepEqual((await db.execute('SELECT * FROM song_revisions')).rows,before);
    assert.deepEqual(await applyMigrations(db,migrations),[]);
    assert.deepEqual((await db.execute('PRAGMA foreign_key_check')).rows,[]);
    assert.equal((await db.execute('PRAGMA integrity_check')).rows[0].integrity_check,'ok');
  } finally {db.close();}
  db=createClient({url:pathToFileURL(source).href});
  try {assert.equal((await db.execute('SELECT count(*) AS n FROM schema_migrations')).rows[0].n,1);}
  finally {db.close();}
});

test('failed upgrade rolls back expanded feed and registry, then retries safely',async t=>{
  const db=await database(t,true);await seed(db);
  const broken={...migrations[1],statements:[...migrations[1].statements,'INSERT INTO absent VALUES (1)']};
  await assert.rejects(applyMigrations(db,[migrations[0],broken]));
  assert.equal((await db.execute('SELECT count(*) AS n FROM schema_migrations')).rows[0].n,1);
  assert.equal((await db.execute('SELECT sequence FROM sync_changes')).rows[0].sequence,41);
  await assert.rejects(db.execute("INSERT INTO bands VALUES ('w','b','B',1,NULL)"));
  await applyMigrations(db,migrations);
  assert.deepEqual((await db.execute('PRAGMA integrity_check')).rows.map(r=>r.integrity_check),['ok']);
});

test('owner and last admin survive demotion, removal and soft deletion',async t=>{
  const db=await database(t);await seed(db);
  await assert.rejects(db.execute("UPDATE workspace_members SET role='viewer' WHERE user_id='owner'"));
  await assert.rejects(db.execute("DELETE FROM workspace_members WHERE user_id='owner'"));
  await db.execute("INSERT INTO workspace_owners VALUES ('w','owner')");
  await db.execute("UPDATE workspace_members SET role='admin' WHERE user_id='member'");
  await assert.rejects(db.execute("UPDATE workspace_members SET deleted_at='now' WHERE user_id='owner'"));
  await assert.rejects(db.execute('DELETE FROM workspace_owners'));
  await assert.rejects(db.execute("INSERT INTO workspace_owners VALUES ('other','member')"));
});

test('band isolation, device ownership and published pinned revisions are enforced',async t=>{
  const db=await database(t);await seed(db);
  await db.batch([
    "INSERT INTO bands(workspace_id,id,name) VALUES ('w','b','B')",
    "INSERT INTO band_members(workspace_id,band_id,user_id) VALUES ('w','b','member')",
    "INSERT INTO devices(id,user_id,label) VALUES ('d','member','Tablet')",
    "INSERT INTO setlists(workspace_id,id,name) VALUES ('w','l','Repertorio')",
    "INSERT INTO band_setlists VALUES ('w','l','b')",
    "INSERT INTO setlist_revisions VALUES ('w','l',1,'Repertorio','member')",
    "INSERT INTO setlist_revision_items VALUES ('w','l',1,'entry1',0,'song',1,'D')",
    "INSERT INTO setlist_revision_items VALUES ('w','l',1,'entry2',1,'song',1,'E')",
    "INSERT INTO setlist_publications(workspace_id,setlist_id,revision,published_by) VALUES ('w','l',1,'member')",
  ],'write');
  await assert.rejects(db.execute("INSERT INTO band_members(workspace_id,band_id,user_id) VALUES ('other','b','member')"));
  await assert.rejects(db.execute("UPDATE band_members SET role='director'"));
  await assert.rejects(db.execute("INSERT INTO sessions(token_hash,workspace_id,user_id,device_id,expires_at) VALUES (printf('%064d',0),'w','owner','d',99)"));
  await assert.rejects(db.execute("INSERT INTO setlist_revision_items VALUES ('w','l',1,'late',2,'song',1,'F')"));
  await assert.rejects(db.execute("UPDATE setlist_revision_items SET target_key='G'"));
  await assert.rejects(db.execute('DELETE FROM setlist_revisions'));
  await assert.rejects(db.execute("DELETE FROM song_revisions WHERE song_id='song'"));
  assert.deepEqual((await db.execute('SELECT target_key FROM setlist_revision_items ORDER BY position')).rows.map(r=>r.target_key),['D','E']);
  assert.deepEqual((await db.execute('PRAGMA foreign_key_check')).rows,[]);
});

test('proposals and decisions are immutable, single-decision, workspace scoped; audit append-only',async t=>{
  const db=await database(t);await seed(db);
  await db.batch([
    `INSERT INTO song_proposals(workspace_id,id,song_id,base_revision,author_user_id,song_json) VALUES ('w','p','song',1,'owner','{"id":"song"}')`,
    "INSERT INTO proposal_decisions(workspace_id,proposal_id,actor_user_id,decision) VALUES ('w','p','owner','approve')",
    "INSERT INTO audit_events(workspace_id,actor_user_id,operation_id,action,subject_id) VALUES ('w','owner','op','proposal.approve','p')",
  ],'write');
  await assert.rejects(db.execute("INSERT INTO proposal_decisions(workspace_id,proposal_id,actor_user_id,decision) VALUES ('w','p','owner','reject')"));
  await assert.rejects(db.execute('DELETE FROM song_proposals'));
  await assert.rejects(db.execute('DELETE FROM audit_events'));
  await assert.rejects(db.execute("INSERT INTO audit_events(workspace_id,actor_user_id,action,subject_id) VALUES ('other','owner','x','p')"));
});

test('legacy vs single_admin churches preserve model, reject automatic admin reassignment, and isolate legacy identities',async t=>{
  const db=await database(t,true);
  const split='0010_administrator_succession.sql';
  const before0010=migrations.filter(entry=>entry.name<split);
  await applyMigrations(db,before0010);

  // Existing legacy church before 0010 with two admins, one ordinary member and a general invitation.
  await db.batch([
    "INSERT INTO workspaces(id,name) VALUES ('w_legacy','Iglesia Legada')",
    "INSERT INTO users(id,display_name) VALUES ('leg_admin1','Admin Uno'),('leg_admin2','Admin Dos'),('leg_member','Integrante')",
    "INSERT INTO workspace_members(workspace_id,user_id,role) VALUES ('w_legacy','leg_admin1','admin'),('w_legacy','leg_admin2','admin'),('w_legacy','leg_member','viewer')",
    "INSERT INTO workspace_owners VALUES ('w_legacy','leg_admin1')",
    "INSERT INTO invitations(token_hash,workspace_id,created_by,expires_at) VALUES (printf('%064d',77),'w_legacy','leg_admin1',999999)",
  ],'write');

  // Upgrade to latest schema (0010..latest).
  await applyMigrations(db,migrations);
  const legacyModel=(await db.execute("SELECT identity_model FROM workspaces WHERE id='w_legacy'")).rows[0].identity_model;
  assert.equal(legacyModel,'legacy');
  const legacyAdmins=(await db.execute("SELECT user_id FROM workspace_members WHERE workspace_id='w_legacy' AND role='admin' ORDER BY user_id")).rows.map(r=>r.user_id);
  assert.deepEqual(legacyAdmins,['leg_admin1','leg_admin2']);
  const legacyOwner=(await db.execute("SELECT user_id FROM workspace_owners WHERE workspace_id='w_legacy'")).rows[0].user_id;
  assert.equal(legacyOwner,'leg_admin1');

  // New church uses single_admin model and rejects adding or promoting a second administrator automatically.
  await db.batch([
    "INSERT INTO workspaces(id,name,identity_model) VALUES ('w_new','Iglesia Nueva','single_admin')",
    "INSERT INTO users(id,display_name) VALUES ('new_owner','Titular Nuevo'),('new_member','Miembro Nuevo')",
    "INSERT INTO workspace_members(workspace_id,user_id,role) VALUES ('w_new','new_owner','admin'),('w_new','new_member','viewer')",
    "INSERT INTO workspace_owners VALUES ('w_new','new_owner')",
  ],'write');
  await assert.rejects(db.execute("UPDATE workspace_members SET role='admin' WHERE workspace_id='w_new' AND user_id='new_member'"));
  await assert.rejects(db.execute("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES ('w_new','leg_admin1','admin')"));
  // Legacy identity cannot become owner or member in the new church unless explicitly invited; owner stays isolated.
  await assert.rejects(db.execute("UPDATE workspace_owners SET user_id='leg_admin1' WHERE workspace_id='w_new'"));
  await assert.rejects(db.execute("UPDATE workspace_owners SET user_id='new_owner' WHERE workspace_id='w_legacy'"));
  assert.deepEqual((await db.execute('PRAGMA foreign_key_check')).rows,[]);
});
