import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@libsql/client';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { applyMigrations, readMigrations, MigrationError } from '../migrations.mjs';

const migrations = await readMigrations();
const stmt = (sql, ...args) => ({ sql, args });
async function database(t, initialize=true) {
  const dir = await mkdtemp(join(process.env.PROYECTA_TEST_TMP || tmpdir(),'proyecta-schema-'));
  const db = createClient({ url:pathToFileURL(join(dir,'test.db')).href });
  t.after(async()=>{db.close();if(!process.env.PROYECTA_TEST_TMP) await rm(dir,{recursive:true,force:true});});
  await db.execute('PRAGMA foreign_keys=ON');
  assert.equal((await db.execute('PRAGMA foreign_keys')).rows[0].foreign_keys,1);
  if(initialize) await applyMigrations(db,migrations);
  return db;
}
function song(id,title='Canción',key='C') {
  return JSON.stringify({id,title,author:'',artist:'',key,chords:'C G',bpm:72.5,timeSignature:'4/4',notes:'Ensayo',slides:[{id:'slide-1',body:'Una luz',label:'Verso',chordsBody:'[C]Una [G]luz',imagePath:null}]});
}
async function seed(db) {
  await db.batch([
    "INSERT INTO workspaces(id,name) VALUES ('g1','Grupo uno'),('g2','Grupo dos')",
    "INSERT INTO users(id,display_name) VALUES ('u1','Usuario')",
    "INSERT INTO workspace_members(workspace_id,user_id,role) VALUES ('g1','u1','admin')",
    "INSERT INTO people(workspace_id,id,display_name) VALUES ('g1','p1','Músico')",
    "INSERT INTO songs(workspace_id,id,current_revision) VALUES ('g1','s1',1)",
    stmt('INSERT INTO song_revisions(workspace_id,song_id,revision,song_json) VALUES (?,?,?,?)','g1','s1',1,song('s1')),
    "INSERT INTO events(workspace_id,id,name,kind,starts_at) VALUES ('g1','e1','Domingo','service','2026-12-06T10:00:00Z')",
    "INSERT INTO setlists(workspace_id,id,event_id,name) VALUES ('g1','l1','e1','Domingo')",
  ],'write');
}

test('initialization is repeatable and contains no sample or user data',async t=>{
  const db=await database(t);
  assert.deepEqual(await applyMigrations(db,migrations),[]);
  assert.equal((await db.execute('SELECT count(*) AS n FROM schema_migrations')).rows[0].n,migrations.length);
  assert.equal((await db.execute('SELECT count(*) AS n FROM songs')).rows[0].n,0);
  assert.equal((await db.execute('SELECT count(*) AS n FROM users')).rows[0].n,0);
  assert.deepEqual((await db.execute('PRAGMA foreign_key_check')).rows,[]);
});

test('edited or missing applied migrations are rejected without modifying data',async t=>{
  const db=await database(t);await seed(db);
  const before=await db.execute('SELECT * FROM schema_migrations');
  await assert.rejects(applyMigrations(db,[{...migrations[0],checksum:'0'.repeat(64)}]),MigrationError);
  await assert.rejects(applyMigrations(db,[]),MigrationError);
  assert.deepEqual((await db.execute('SELECT * FROM schema_migrations')).rows,before.rows);
  assert.equal((await db.execute('SELECT count(*) AS n FROM songs')).rows[0].n,1);
});

test('initialization refuses an unmanaged database and preserves its data',async t=>{
  const db=await database(t,false);
  await db.execute('CREATE TABLE unrelated(value TEXT)');
  await db.execute("INSERT INTO unrelated VALUES ('conservar')");
  await assert.rejects(applyMigrations(db,migrations),MigrationError);
  assert.equal((await db.execute('SELECT value FROM unrelated')).rows[0].value,'conservar');
  assert.equal((await db.execute("SELECT count(*) AS n FROM sqlite_schema WHERE name='schema_migrations'")).rows[0].n,0);
});

test('SQL failure rolls back every pending migration including its registry',async t=>{
  const db=await database(t,false);
  const bad={name:'0002_broken.sql',checksum:'a'.repeat(64),statements:['CREATE TABLE transient(id TEXT)','INSERT INTO missing_table VALUES (1)']};
  await assert.rejects(applyMigrations(db,[...migrations,bad]));
  assert.deepEqual((await db.execute("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'")).rows,[]);
  assert.deepEqual(await applyMigrations(db,migrations),migrations.map(m=>m.name));
});

test('cross-group songs, events, people and revisions cannot be linked',async t=>{
  const db=await database(t);await seed(db);
  await db.execute("INSERT INTO setlists(workspace_id,id,name) VALUES ('g2','l2','Otro')");
  await assert.rejects(db.execute("INSERT INTO setlist_items(workspace_id,id,setlist_id,song_id,position) VALUES ('g2','i2','l2','s1',0)"));
  await assert.rejects(db.execute("INSERT INTO setlists(workspace_id,id,event_id,name) VALUES ('g2','wrong','e1','Otro')"));
  await assert.rejects(db.execute("INSERT INTO event_assignments(workspace_id,id,event_id,person_id,part) VALUES ('g2','a2','e1','p1','guitarra')"));
  await assert.rejects(db.batch(["INSERT INTO songs(workspace_id,id,current_revision) VALUES ('g2','s2',1)"],'write'));
  assert.deepEqual((await db.execute('PRAGMA foreign_key_check')).rows,[]);
});

test('repeated song entries keep independent absolute keys and deletion retains their identity',async t=>{
  const db=await database(t);await seed(db);
  await db.batch([
    "INSERT INTO setlist_items(workspace_id,id,setlist_id,song_id,position,target_key) VALUES ('g1','i1','l1','s1',0,'D')",
    "INSERT INTO setlist_items(workspace_id,id,setlist_id,song_id,position,target_key) VALUES ('g1','i2','l1','s1',1,'E')",
    "UPDATE setlist_items SET target_key='Eb',version=version+1 WHERE workspace_id='g1' AND id='i1'",
  ],'write');
  assert.deepEqual((await db.execute('SELECT target_key FROM setlist_items ORDER BY position')).rows.map(r=>r.target_key),['Eb','E']);
  assert.equal(JSON.parse((await db.execute('SELECT song_json FROM song_revisions')).rows[0].song_json).key,'C');
  await db.execute("UPDATE setlist_items SET deleted_at='2026-12-06T11:00:00Z',version=version+1 WHERE id='i1'");
  await db.execute("INSERT INTO setlist_items(workspace_id,id,setlist_id,song_id,position,target_key) VALUES ('g1','i3','l1','s1',0,'F')");
  assert.equal((await db.execute('SELECT count(*) AS n FROM setlist_items')).rows[0].n,3);
});

test('recorded history retains song version, key, musician and part after later edits',async t=>{
  const db=await database(t);await seed(db);
  await db.batch([
    "INSERT INTO performances(workspace_id,id,event_id,event_kind,event_name_snapshot,song_id,song_revision,performed_key,performed_at) VALUES ('g1','h1','e1','service','Domingo','s1',1,'D','2026-12-06T10:30:00Z')",
    "INSERT INTO performance_participants(workspace_id,performance_id,person_id,part,display_name_snapshot) VALUES ('g1','h1','p1','guitarra','Músico')",
    "UPDATE performances SET sealed_at='2026-12-06T10:35:00Z' WHERE id='h1'",
  ],'write');
  await db.batch([
    stmt('INSERT INTO song_revisions(workspace_id,song_id,revision,song_json) VALUES (?,?,?,?)','g1','s1',2,song('s1','Título editado','G')),
    "UPDATE songs SET current_revision=2,version=2 WHERE id='s1'",
    "UPDATE people SET display_name='Nombre editado',version=2 WHERE id='p1'",
    "UPDATE events SET name='Evento corregido',kind='rehearsal',version=2 WHERE id='e1'",
  ],'write');
  const row=(await db.execute('SELECT * FROM performed_song_history')).rows[0];
  assert.equal(row.event_kind,'service');assert.equal(row.event_name_snapshot,'Domingo');
  assert.equal(row.title,'Canción');assert.equal(row.performed_key,'D');assert.equal(row.song_revision,1);
  assert.equal((await db.execute('SELECT display_name_snapshot FROM performance_participants')).rows[0].display_name_snapshot,'Músico');
  await assert.rejects(db.execute("UPDATE song_revisions SET song_json='{}' WHERE revision=1"));
  await assert.rejects(db.execute("DELETE FROM song_revisions WHERE revision=1"));
  await assert.rejects(db.execute("UPDATE performances SET performed_key='G' WHERE id='h1'"));
  await assert.rejects(db.execute("UPDATE performances SET sealed_at=NULL WHERE id='h1'"));
  await assert.rejects(db.execute("INSERT INTO performance_participants(workspace_id,performance_id,person_id,part,display_name_snapshot) VALUES ('g1','h1','p1','voz','Nombre')"));
  await assert.rejects(db.execute("UPDATE performance_participants SET part='voz' WHERE performance_id='h1'"));
  await assert.rejects(db.execute("DELETE FROM performance_participants WHERE performance_id='h1'"));
  await db.execute("INSERT INTO performance_voids(workspace_id,performance_id,reason) VALUES ('g1','h1','Registro duplicado')");
  assert.equal((await db.execute('SELECT count(*) AS n FROM performed_song_history')).rows[0].n,0);
  assert.equal((await db.execute('SELECT count(*) AS n FROM performances')).rows[0].n,1);
});

test('operation IDs cannot be applied twice; the change feed is ordered and preserves tombstones',async t=>{
  const db=await database(t);await seed(db);
  await db.batch([
    stmt('INSERT INTO sync_operations(workspace_id,id,actor_user_id,request_hash,result_json) VALUES (?,?,?,?,?)','g1','op1','u1','a'.repeat(64),'{}'),
    "INSERT INTO sync_changes(workspace_id,operation_id,entity_type,entity_id,entity_version,action,document_json) VALUES ('g1','op1','song','s1',1,'upsert','{}')",
    "INSERT INTO sync_changes(workspace_id,operation_id,entity_type,entity_id,entity_version,action,document_json) VALUES ('g1','op1','song','s1',2,'delete','{}')",
  ],'write');
  await assert.rejects(db.execute(stmt('INSERT INTO sync_operations(workspace_id,id,actor_user_id,request_hash,result_json) VALUES (?,?,?,?,?)','g1','op1','u1','a'.repeat(64),'{}')));
  const changes=(await db.execute("SELECT sequence,action FROM sync_changes WHERE workspace_id='g1' ORDER BY sequence")).rows;
  assert(changes[1].sequence>changes[0].sequence);assert.equal(changes[1].action,'delete');
  await assert.rejects(db.execute("UPDATE sync_changes SET action='upsert' WHERE action='delete'"));
  await assert.rejects(db.execute("DELETE FROM sync_changes"));
});
