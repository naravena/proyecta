import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createClient} from '@libsql/client';
import {applyMigrations,readMigrations} from '../migrations.mjs';
import {executeImport,describeImportError} from '../initial-import.mjs';

const sql=await readFile(new URL('../../../database/imports/proyecta-inicial.sql',import.meta.url),'utf8');
async function database(t) {
 const dir=await mkdtemp(join(process.env.PROYECTA_TEST_TMP || tmpdir(),'proyecta-initial-'));
 const db=createClient({url:pathToFileURL(join(dir,'test.db')).href});
 t.after(async()=>{db.close();if(!process.env.PROYECTA_TEST_TMP) await rm(dir,{recursive:true,force:true});});
 await db.execute('PRAGMA foreign_keys=ON');await applyMigrations(db,await readMigrations());return db;
}

test('real initial songbook imports 87 songs and 689 slides, then repeats without duplication',async t=>{
 const db=await database(t);
 assert.equal(await executeImport(db,sql),87);
 const rows=(await db.execute('SELECT song_json FROM song_revisions')).rows;
 assert.equal(rows.length,87);
 assert.equal(rows.reduce((n,r)=>n+JSON.parse(r.song_json).slides.length,0),689);
 assert.equal(new Set(rows.map(r=>JSON.parse(r.song_json).sourceId)).size,87);
 assert.equal(await executeImport(db,sql),87);
 assert.equal((await db.execute('SELECT count(*) AS n FROM song_revisions')).rows[0].n,87);
 assert.deepEqual((await db.execute('PRAGMA foreign_key_check')).rows,[]);
});

test('reimport preserves later edits and deleted songs',async t=>{
 const db=await database(t);await executeImport(db,sql);
 const row=(await db.execute('SELECT workspace_id,song_id,song_json FROM song_revisions LIMIT 1')).rows[0];
 const edited={...JSON.parse(row.song_json),title:'Edición posterior a la carga'};
 await db.batch([
  {sql:'INSERT INTO song_revisions(workspace_id,song_id,revision,song_json) VALUES (?,?,2,?)',args:[row.workspace_id,row.song_id,JSON.stringify(edited)]},
  {sql:'UPDATE songs SET current_revision=2,version=2 WHERE workspace_id=? AND id=?',args:[row.workspace_id,row.song_id]},
 ],'write');
 assert.equal(await executeImport(db,sql),87);
 assert.equal((await db.execute({sql:'SELECT current_revision FROM songs WHERE id=?',args:[row.song_id]})).rows[0].current_revision,2);
 await db.execute({sql:"UPDATE songs SET deleted_at='2026-12-06T18:00:00Z' WHERE id=?",args:[row.song_id]});
 assert.equal(await executeImport(db,sql),86);
 assert.equal((await db.execute('SELECT count(*) AS n FROM songs')).rows[0].n,87);
});

test('ambiguous groups and a mid-import failure leave no partial song load',async t=>{
 const db=await database(t);
 await db.execute("INSERT INTO workspaces(id,name) VALUES ('g1','Uno'),('g2','Dos')");
 await assert.rejects(executeImport(db,sql));
 assert.equal((await db.execute('SELECT count(*) AS n FROM songs')).rows[0].n,0);
 await db.execute("DELETE FROM workspaces");
 await db.execute("CREATE TRIGGER reject_later_song BEFORE INSERT ON songs WHEN (SELECT count(*) FROM songs)>10 BEGIN SELECT RAISE(ABORT,'test failure'); END");
 await assert.rejects(executeImport(db,sql));
 assert.equal((await db.execute('SELECT count(*) AS n FROM songs')).rows[0].n,0);
 assert.equal((await db.execute('SELECT count(*) AS n FROM song_revisions')).rows[0].n,0);
 assert.equal((await db.execute('SELECT count(*) AS n FROM workspaces')).rows[0].n,0);
});

test('SQL diagnostics retain the cause without exposing the database token',()=>{
 const token='test-private-token';
 const diagnostic=describeImportError({code:'SQLITE_ERROR',message:`TEMP unsupported; Authorization: Bearer ${token}`},token);
 assert(diagnostic.includes('SQLITE_ERROR'));assert(diagnostic.includes('TEMP unsupported'));
 assert(!diagnostic.includes(token));
 assert(describeImportError({message:'x'.repeat(5000)},token).length<=1200);
});

test('cloud adapter uses parameter binding and one batch, never executeMultiple or TEMP objects',async t=>{
 const db=await database(t);
 const calls=[];
 const adapter={
  execute:statement=>db.execute(statement),
  batch:(statements,mode)=>{calls.push({statements,mode});return db.batch(statements,mode);},
  executeMultiple:()=>{throw new Error('HTTP sequence RPC must not be used');},
 };
 assert.equal(await executeImport(adapter,sql),87);
 assert.equal(calls.length,1);assert.equal(calls[0].mode,'write');
 assert.equal(calls[0].statements.length,3);
 for(const statement of calls[0].statements) {
  assert(statement.sql.length<1000);
  assert(!/\bTEMP\b|\bTRIGGER\b/i.test(statement.sql));
  assert(Array.isArray(statement.args));
 }
 assert.equal(await executeImport(adapter,sql),87);
 assert.equal(calls.length,1,'A repeat import must not issue another write batch');
});
