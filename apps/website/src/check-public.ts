import { lstat } from 'node:fs/promises';

const allowed = [
  '404.html', '_headers', '_routes.json', 'assets', 'assets/balance.webp', 'assets/coast.webp',
  'assets/forms.webp', 'assets/menu.js', 'assets/mountains.webp', 'assets/site.css', 'assets/workspace.css', 'assets/workspace.js', 'index.html',
];
const files = await Array.fromAsync(new Bun.Glob('**/*').scan({ cwd: 'public', dot: true, onlyFiles: false, followSymlinks: false }));
const normalized = files.map(file => file.replaceAll('\\', '/'));
if (JSON.stringify(normalized.sort()) !== JSON.stringify(allowed.sort())) {
  throw new Error('El directorio publicado no coincide con la lista de archivos revisados.');
}
for (const path of files) {
  const stat = await lstat('public/' + path);
  if (stat.isSymbolicLink() || (path === 'assets' ? !stat.isDirectory() : !stat.isFile())) throw new Error('Entrada pública no autorizada: ' + path);
}
