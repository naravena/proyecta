import {readMigrations} from './migrations.mjs';

const initialWorkspace='eb42c8ea-89d5-5f97-97d5-a5e0fa436c33';
const normalized=value=>String(value || '').trim().toLowerCase();
const credit=song=>JSON.stringify([normalized(song.title),normalized(song.artist)]);
const source=song=>song.sourceId && song.sourceFormat ? JSON.stringify([song.sourceFormat,String(song.sourceId)]) : null;

// The checked-in SQL is also a downloadable offline import. Read its canonical
// Song payload, but send only short parameterized statements to the cloud API.
export function readInitialSongs(sql) {
  const marker="\nFROM json_each('";
  const start=sql.lastIndexOf(marker);
  const end=sql.indexOf("');\nSELECT CASE",start+marker.length);
  if(start<0 || end<0) throw new Error('No se encuentra el cancionero inicial.');
  const songs=JSON.parse(sql.slice(start+marker.length,end).replaceAll("''","'"));
  if(!Array.isArray(songs) || !songs.length || songs.some(song=>!song || typeof song.id!=='string' || typeof song.title!=='string' || !Array.isArray(song.slides))) throw new Error('Cancionero inicial no válido.');
  return songs;
}

export async function executeImport(client,sql) {
  const songs=readInitialSongs(sql);
  const migrations=await readMigrations();
  const applied=(await client.execute({sql:'SELECT checksum FROM schema_migrations WHERE name=?',args:[migrations[0].name]})).rows;
  if(applied[0]?.checksum!==migrations[0].checksum) throw new Error('El esquema inicial de Proyecta no coincide.');
  const groups=(await client.execute('SELECT id FROM workspaces WHERE deleted_at IS NULL')).rows;
  if(groups.length>1) throw new Error('Hay varios grupos activos: selecciona el grupo antes de importar.');
  const workspace=groups[0]?.id || initialWorkspace;
  const old=(await client.execute({sql:'SELECT deleted_at FROM workspaces WHERE id=?',args:[workspace]})).rows;
  if(old[0]?.deleted_at) throw new Error('El grupo de destino está eliminado; no se reactivará automáticamente.');
  // Include tombstones so an initial import never resurrects a deleted song.
  const rows=(await client.execute({sql:`SELECT s.id,
    json_extract(r.song_json,'$.sourceId') AS sourceId,
    json_extract(r.song_json,'$.sourceFormat') AS sourceFormat,
    json_extract(r.song_json,'$.title') AS title,
    json_extract(r.song_json,'$.artist') AS artist
    FROM songs s JOIN song_revisions r
      ON r.workspace_id=s.workspace_id AND r.song_id=s.id AND r.revision=s.current_revision
    WHERE s.workspace_id=?`,args:[workspace]})).rows;
  const ids=new Set(rows.map(song=>song.id));
  const sources=new Set(rows.map(source).filter(Boolean));
  const credits=new Set(rows.map(credit));
  const pending=[];
  for(const song of songs) {
    const origin=source(song),name=credit(song);
    if(ids.has(song.id) || (origin && sources.has(origin)) || credits.has(name)) continue;
    pending.push(song);ids.add(song.id);credits.add(name);if(origin)sources.add(origin);
  }
  if(pending.length) {
    const payload=JSON.stringify(pending);
    const statements=[];
    if(!groups.length) statements.push({
      sql:`INSERT INTO workspaces(id,name) SELECT ?,'Proyecta'
        WHERE NOT EXISTS (SELECT 1 FROM workspaces WHERE deleted_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM workspaces WHERE id=?)`,args:[workspace,workspace],
    });
    statements.push({
      sql:`INSERT INTO songs(workspace_id,id,current_revision,version)
        SELECT (SELECT id FROM workspaces WHERE id=? AND deleted_at IS NULL),
          json_extract(value,'$.id'),1,1 FROM json_each(?)`,args:[workspace,payload],
    },{
      sql:`INSERT INTO song_revisions(workspace_id,song_id,revision,song_json)
        SELECT ?,json_extract(value,'$.id'),1,value FROM json_each(?)`,args:[workspace,payload],
    });
    // One server-side transaction, no TEMP schema and no executeMultiple RPC.
    // A concurrent conflicting insert fails atomically; rerun reads fresh state.
    await client.batch(statements,'write');
  }
  const result=await client.execute('SELECT count(*) AS total FROM songs WHERE deleted_at IS NULL');
  return Number(result.rows[0].total);
}

export function describeImportError(error,token) {
  let message=String(error?.message || 'Error desconocido');
  if(token) message=message.split(token).join('[REDACTED]');
  message=message.replace(/Bearer\s+[^\s"']+/gi,'Bearer [REDACTED]');
  return `${String(error?.code || 'ERROR')}: ${message}`.slice(0,1200);
}
