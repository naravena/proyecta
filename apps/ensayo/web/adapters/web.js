import { music } from './music.js';
import { read, update } from './storage.js';
const empty = () => ({revision:0, library:{songs:[],setlists:[]}});
const status = () => ({configured:false,url:'',workspaceId:'',writeEnabled:false,pending:0,conflicts:[],versions:{}});
const writes = new Set(['save_mobile_song','delete_mobile_song','save_mobile_setlist','delete_mobile_setlist','import_mobile_songs']);
export async function invoke(command, args = {}) {
  if (command === 'get_cloud_status') return status();
  if (command === 'shared_action') return (await import('./collaboration.js')).dispatch(args.request);
  const stored = await read('library') || empty();
  if (command === 'get_mobile_library') return stored.library;
  if (command === 'download_mobile_songbook') throw new Error('Abre la página HTTP/QR de Escenario del PC por separado y exporta/importa el cancionero. El navegador no permite eludir mixed content ni CORS.');
  if (command.includes('cloud')) throw new Error('En web utiliza perfiles HTTPS de Biblioteca compartida; no se admiten tokens Turso.');
  const result = await music(command, stored.library, args);
  if (writes.has(command)) await update('library', current => {
    current ||= empty();
    if (current.revision !== stored.revision) throw new Error('La biblioteca cambió en otra pestaña. Reabre antes de guardar; tu edición no se ha sobrescrito.');
    return {revision:current.revision + 1, library:result.library};
  });
  return result.result;
}
