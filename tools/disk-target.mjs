import { lstat, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const gib = 1024 ** 3;
const warningThreshold = 20 * gib;
const formatSize = bytes => `${(bytes / gib).toFixed(2)} GiB`;

async function readEntry(path, read) {
  try {
    return await read(path);
  } catch (error) {
    // A concurrent build may remove an entry after it was listed.
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function measure(path, entry) {
  if (!entry || entry.isSymbolicLink()) return 0;
  if (entry.isFile()) return entry.size;
  if (!entry.isDirectory()) return 0;

  let total = 0;
  for (const name of await readEntry(path, readdir) ?? []) {
    const child = join(path, name);
    total += await measure(child, await readEntry(child, lstat));
  }
  return total;
}

const target = resolve('target');
const entry = await readEntry(target, lstat);
if (!entry) {
  console.log(`No existe ${target}; no hay artefactos que medir.`);
} else if (entry.isSymbolicLink() || !entry.isDirectory()) {
  console.log(`No se mide ${target}: debe ser una carpeta, no un enlace ni una junction.`);
} else {
  let total = 0;
  const folders = [];
  for (const name of await readEntry(target, readdir) ?? []) {
    const path = join(target, name);
    const child = await readEntry(path, lstat);
    const bytes = await measure(path, child);
    total += bytes;
    if (child?.isDirectory() && !child.isSymbolicLink()) folders.push({ name, bytes });
  }

  console.log(`${target}: ${formatSize(total)} (tamaño lógico)`);
  folders.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
  for (const { name, bytes } of folders) console.log(`  ${name}/: ${formatSize(bytes)}`);
  if (total > warningThreshold) console.warn('Aviso: target supera 20 GiB. No se ha eliminado ningún archivo.');
}
