import { music } from './music.js';
import { read, update } from './storage.js';
const empty = () => ({revision:0, library:{songs:[],setlists:[]}});
const status = () => ({configured:false,url:'',workspaceId:'',writeEnabled:false,pending:0,conflicts:[],versions:{}});
const writes = new Set(['save_mobile_song','delete_mobile_song','save_mobile_setlist','delete_mobile_setlist','import_mobile_songs']);
const setlistWrites = new Set(['save_mobile_setlist','delete_mobile_setlist']);
function mergeSongs(local, official) {
  const merged = [...local];
  for (const song of official) {
    const index = merged.findIndex(item => item.id === song.id);
    if (index >= 0) merged[index] = song;
    else merged.push(song);
  }
  return merged;
}
export async function invoke(command, args = {}) {
  if (command === 'get_cloud_status') return status();
  if (command === 'shared_action') return (await import('./collaboration.js')).dispatch(args.request);
  const stored = await read('library') || empty();
  const collaboration=await import('./collaboration.js');
  const shared=await collaboration.sharedSongState();
  if(command==='save_mobile_song' && args.expectedScope!==undefined && args.expectedScope!==(shared.scope || 'local')) throw new Error('La iglesia activa cambió mientras editabas; conserva el texto y vuelve a abrir la canción.');
  const official=shared.rows.map(row=>shared.edits[row.document.id]?.song || row.document.song);
  for(const edit of Object.values(shared.edits)) if(!official.some(song=>song.id===edit.song.id)) official.push(edit.song);
  const mergedLibrary = { ...stored.library, songs: mergeSongs(stored.library.songs, official) };
  if (command === 'get_mobile_library') return mergedLibrary;
  if (command === 'download_mobile_songbook') throw new Error('Abre la página HTTP/QR de Escenario del PC por separado y exporta/importa el cancionero. El navegador no permite eludir mixed content ni CORS.');
  if (command.includes('cloud')) throw new Error('En web utiliza perfiles HTTPS de Biblioteca compartida; no se admiten tokens Turso.');
  const result = await music(command, mergedLibrary, args);
  if (writes.has(command)) {
    if(command==='save_mobile_song' && shared.scope && args.draft?.id){
      const source=shared.rows.find(row=>row.document.id===args.draft.id)?.document || (shared.edits[args.draft.id] ? {version:shared.edits[args.draft.id].baseVersion,revision:shared.edits[args.draft.id].baseRevision} : null);
      const song=result.library.songs.find(item=>item.id===args.draft.id);
      if(source && song){
        await collaboration.saveSharedSong(shared.scope,song,source,args.original);
        return result.result;
      }
    }
    const nextSongs = setlistWrites.has(command) ? stored.library.songs : result.library.songs.filter(song => !official.some(o => o.id === song.id) || stored.library.songs.some(l => l.id === song.id));
    await update('library', current => {
      current ||= empty();
      if (current.revision !== stored.revision) throw new Error('La biblioteca cambió en otra pestaña. Reabre antes de guardar; tu edición no se ha sobrescrito.');
      return {revision:current.revision + 1, library:{songs:nextSongs, setlists:result.library.setlists}};
    });
  }
  return result.result;
}
