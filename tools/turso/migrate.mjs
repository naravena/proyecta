import { createClient } from '@libsql/client';
import { applyMigrations, MigrationError, readMigrations } from './migrations.mjs';

let client;
try {
  const url = process.env.TURSO_DATABASE_URL?.trim();
  const authToken = process.env.TURSO_AUTH_TOKEN?.trim();
  if (!url || !authToken) throw new MigrationError('Configura TURSO_DATABASE_URL y el secreto TURSO_AUTH_TOKEN.');
  const parsed = new URL(url);
  if (parsed.protocol !== 'libsql:' || !parsed.hostname.endsWith('.turso.io') || parsed.username || parsed.password || parsed.port || parsed.search || parsed.hash || !['','/'].includes(parsed.pathname)) {
    throw new MigrationError('Se requiere una URL libsql:// de Turso sin credenciales ni parámetros.');
  }
  const migrations = await readMigrations();
  client = createClient({ url, authToken });
  const applied = await applyMigrations(client, migrations);
  console.log(applied.length ? `Migraciones aplicadas: ${applied.join(', ')}` : 'La base ya está actualizada; no se ha modificado.');
} catch (error) {
  // Never serialize the SDK error/request: it may contain connection credentials.
  console.error(error instanceof MigrationError ? error.message : `Inicialización fallida (${error.code || 'ERROR'}). Revisa el token, su permiso de escritura y la conexión. Una ejecución repetida comprobará el estado confirmado del servidor.`);
  process.exitCode = 1;
} finally {
  client?.close();
}
