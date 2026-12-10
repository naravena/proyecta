import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const migrationsDirectory = fileURLToPath(new URL('../../database/migrations/', import.meta.url));
export class MigrationError extends Error {}

export async function readMigrations(directory = migrationsDirectory) {
  const names = (await readdir(directory)).filter(name => name.endsWith('.sql')).sort();
  if(names.some(name => !/^\d{4}_[a-z0-9_]+\.sql$/.test(name))) throw new MigrationError('Nombre de migración SQL no válido. Usa 0001_nombre.sql.');
  if (!names.length) throw new MigrationError('No hay migraciones SQL.');
  const migrations = [];
  for (const [index, name] of names.entries()) {
    if (Number(name.slice(0,4)) !== index + 1) throw new MigrationError('Las migraciones deben ser consecutivas desde 0001.');
    const source = await readFile(join(directory, name), 'utf8');
    const statements = source.split(/^-- statement-breakpoint\s*$/m).map(sql => sql.trim()).filter(Boolean);
    if (!statements.length) throw new MigrationError(`Migración vacía: ${name}`);
    migrations.push({ name, checksum: createHash('sha256').update(source).digest('hex'), statements });
  }
  return migrations;
}

// A server-side batch commits every pending migration and its registry together,
// or rolls back everything. No multi-roundtrip interactive transaction timeout.
export async function applyMigrations(client, migrations) {
  const tables = (await client.execute("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'")).rows.map(row => row.name);
  const registered = tables.includes('schema_migrations');
  if (!registered && tables.length) throw new MigrationError('La base contiene tablas ajenas sin registro de migraciones. No se ha modificado.');
  const applied = registered ? (await client.execute('SELECT name, checksum FROM schema_migrations ORDER BY name')).rows : [];
  if (!applied.length && tables.some(name => name !== 'schema_migrations')) throw new MigrationError('Hay tablas sin una migración registrada. No se ha modificado.');
  for (let index = 0; index < applied.length; index++) {
    if (applied[index].name !== migrations[index]?.name || applied[index].checksum !== migrations[index]?.checksum) {
      throw new MigrationError('El historial SQL no coincide con los archivos versionados. Añade migraciones nuevas; no edites las aplicadas.');
    }
  }
  const pending = migrations.slice(applied.length);
  if (!pending.length) return [];
  const statements = [`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY NOT NULL,
    checksum TEXT NOT NULL CHECK(length(checksum)=64),
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) STRICT`];
  for (const migration of pending) {
    statements.push(...migration.statements, {
      sql: 'INSERT INTO schema_migrations(name, checksum) VALUES (?, ?)',
      args: [migration.name, migration.checksum],
    });
  }
  await client.batch(statements, 'write');
  return pending.map(migration => migration.name);
}
