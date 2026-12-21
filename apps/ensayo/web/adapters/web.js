import {
  music,
  backupPackWasm,
  backupInspectWasm,
  backupPreviewWasm,
  backupApplyWasm,
  backupPromoteDetachedWasm,
  backupRelinkDetachedWasm,
} from './music.js';
import {
  read,
  update,
  inspectLibraryRecord,
  replaceLibraryAndDetached,
  quarantineAndReplaceLibrary,
} from './storage.js';
const empty = () => ({revision:0, library:{songs:[],setlists:[]}});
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

function buildLocalRestoreState(stored, detachedRecord, official, includePreferences = null) {
  const officialIds = [...new Set([
    ...official.map(s => s.id),
    ...(stored?.library?.songs || []).map(s => s.id),
  ])];
  return {
    songs: stored?.library?.songs || [],
    setlists: stored?.library?.setlists || [],
    personalVariants: [],
    detachedVariants: detachedRecord?.items || [],
    singerKeys: [],
    knownBaseSongIds: officialIds,
    service: null,
    preferences: includePreferences || null,
  };
}

function applyEnsayoPreferences(preferences) {
  const ui = preferences?.ensayoUi;
  if (!ui || typeof ui !== 'object') return;
  try {
    if (typeof ui.dark === 'boolean') localStorage.setItem('ensayo-dark', String(ui.dark));
    if (typeof ui.font === 'number' && ui.font >= 16 && ui.font <= 34) localStorage.setItem('ensayo-font', String(ui.font));
  } catch { /* ignore storage restrictions */ }
}

async function autoRelinkDetachedWithOfficial(officialSongs) {
  if (!officialSongs?.length) return [];
  const det = await read('detached-variants');
  if (!det?.items?.length) return [];
  const stored = await read('library') || empty();
  const localState = buildLocalRestoreState(stored, det, officialSongs);
  const availableIds = officialSongs.map(s => s.id);
  const res = await backupRelinkDetachedWasm(localState, availableIds);
  if (res.relinked?.length) {
    await replaceLibraryAndDetached(stored.library, res.state.detachedVariants || []);
  }
  return res.relinked || [];
}

export async function invoke(command, args = {}) {
  if (command === 'shared_action') {
    const out = await (await import('./collaboration.js')).dispatch(args.request);
    try {
      const shared = await (await import('./collaboration.js')).sharedSongState();
      const official = shared.rows.map(row => row.document.song);
      await autoRelinkDetachedWithOfficial(official);
    } catch { /* keep sync resilient */ }
    return out;
  }
  if (command === 'backup_storage_status') {
    const check = await inspectLibraryRecord();
    return check.ok ? null : check.diagnostic;
  }
  if (command === 'backup_retry_open') {
    const check = await inspectLibraryRecord();
    if (!check.ok) return { recovered: false, quarantinedTo: null, diagnostic: check.diagnostic, library: null, restoredPreferences: null };
    const collaboration = await import('./collaboration.js');
    const shared = await collaboration.sharedSongState().catch(() => ({ rows: [], edits: {} }));
    const official = shared.rows.map(row => shared.edits[row.document.id]?.song || row.document.song);
    const stored = check.stored || empty();
    return {
      recovered: true,
      quarantinedTo: null,
      diagnostic: null,
      library: { ...stored.library, songs: mergeSongs(stored.library.songs, official) },
      restoredPreferences: null,
    };
  }
  if (command === 'backup_recover_fresh') {
    const quarantinedTo = await quarantineAndReplaceLibrary({ songs: [], setlists: [] }, []);
    const collaboration = await import('./collaboration.js');
    const shared = await collaboration.sharedSongState().catch(() => ({ rows: [], edits: {} }));
    const official = shared.rows.map(row => shared.edits[row.document.id]?.song || row.document.song);
    return {
      recovered: true,
      quarantinedTo,
      diagnostic: null,
      library: { songs: official, setlists: [] },
      restoredPreferences: null,
    };
  }
  if (command === 'backup_recover_from_bytes') {
    const bytes = Uint8Array.from(args.args?.bytes || args.bytes || []);
    const password = args.args?.password ?? args.password ?? null;
    const request = args.args?.request ?? args.request ?? { batchResolution: 'replace-with-backup' };
    const emptyLocal = buildLocalRestoreState(empty(), { items: [] }, []);
    const applied = await backupApplyWasm(emptyLocal, bytes, password, request);
    const nextLib = { songs: applied.state.songs || [], setlists: applied.state.setlists || [] };
    const nextDetached = applied.state.detachedVariants || [];
    const quarantinedTo = await quarantineAndReplaceLibrary(nextLib, nextDetached);
    if (request?.categories?.preferences !== false) applyEnsayoPreferences(applied.state.preferences);
    const collaboration = await import('./collaboration.js');
    const shared = await collaboration.sharedSongState().catch(() => ({ rows: [], edits: {} }));
    const official = shared.rows.map(row => shared.edits[row.document.id]?.song || row.document.song);
    return {
      recovered: true,
      quarantinedTo,
      diagnostic: null,
      library: { ...nextLib, songs: mergeSongs(nextLib.songs, official) },
      restoredPreferences: applied.state.preferences || null,
    };
  }
  if (command === 'backup_list_local') return [];
  if (command === 'backup_cancel') return null;
  if (command === 'backup_inspect_bytes') {
    return backupInspectWasm(Uint8Array.from(args.bytes || []));
  }

  const check = await inspectLibraryRecord();
  if (!check.ok) throw new Error(check.diagnostic.message);
  const stored = check.stored || empty();
  const detachedRecord = check.detached || { items: [] };
  const collaboration=await import('./collaboration.js');
  const shared=await collaboration.sharedSongState();
  if(command==='save_mobile_song' && args.expectedScope!==undefined && args.expectedScope!==(shared.scope || 'local')) throw new Error('La iglesia activa cambió mientras editabas; conserva el texto y vuelve a abrir la canción.');
  const official=shared.rows.map(row=>shared.edits[row.document.id]?.song || row.document.song);
  for(const edit of Object.values(shared.edits)) if(!official.some(song=>song.id===edit.song.id)) official.push(edit.song);
  const mergedLibrary = { ...stored.library, songs: mergeSongs(stored.library.songs, official) };
  if (command === 'get_mobile_library') return mergedLibrary;
  if (command === 'backup_create_bytes') {
    const reqArgs = args.args || args;
    const includePrefs = reqArgs.includePreferences !== false;
    const password = reqArgs.password || null;
    const salt = password ? crypto.getRandomValues(new Uint8Array(16)) : null;
    const seed = password ? crypto.getRandomValues(new Uint8Array(32)) : null;
    const now = Date.now();
    // Strictly own local songs + setlists + detached variants; exclude church shared catalog, sessions and tokens.
    const payload = {
      formatVersion: 1,
      songs: stored.library.songs || [],
      setlists: stored.library.setlists || [],
      personalVariants: [],
      detachedVariants: detachedRecord.items || [],
      singerKeys: [],
      service: null,
      preferences: includePrefs
        ? { ensayoUi: reqArgs.uiPreferences || {}, displayProfiles: {} }
        : null,
    };
    const bytes = await backupPackWasm({
      backupId: crypto.randomUUID(),
      appVersion: '0.1.0-pwa',
      createdAtMs: now,
      createdAtIso: new Date(now).toISOString(),
      platformWarnings: ['Copia generada en PWA sin medios multimedia ni copias automáticas en disco.'],
      payload,
    }, password, salt, seed);
    const manifest = await backupInspectWasm(bytes);
    return { bytes: Array.from(bytes), manifest };
  }
  if (command === 'backup_preview_bytes') {
    const reqArgs = args.args || args;
    const localState = buildLocalRestoreState(stored, detachedRecord, official);
    return backupPreviewWasm(localState, Uint8Array.from(reqArgs.bytes || []), reqArgs.password || null, reqArgs.categories || {});
  }
  if (command === 'backup_restore_bytes') {
    const reqArgs = args.args || args;
    const localState = buildLocalRestoreState(stored, detachedRecord, official);
    const res = await backupApplyWasm(localState, Uint8Array.from(reqArgs.bytes || []), reqArgs.password || null, reqArgs.request || {});
    const nextLibrary = { songs: res.state.songs || [], setlists: res.state.setlists || [] };
    const nextDetached = res.state.detachedVariants || [];
    await replaceLibraryAndDetached(nextLibrary, nextDetached);
    if (reqArgs.request?.categories?.preferences !== false) applyEnsayoPreferences(res.state.preferences);
    const updatedOfficial = await autoRelinkDetachedWithOfficial(shared.rows.map(r => r.document.song));
    return {
      outcome: {
        outcome: res.outcome,
        restoredPreferences: reqArgs.request?.categories?.preferences !== false ? (res.state.preferences || null) : null,
        relinkedCount: updatedOfficial.length,
      },
      library: { ...nextLibrary, songs: mergeSongs(nextLibrary.songs, official) },
    };
  }
  if (command === 'backup_list_detached') {
    return detachedRecord.items || [];
  }
  if (command === 'backup_promote_detached') {
    const localState = buildLocalRestoreState(stored, detachedRecord, official);
    const res = await backupPromoteDetachedWasm(localState, args.detachedId);
    const nextLibrary = { songs: res.state.songs || [], setlists: res.state.setlists || [] };
    await replaceLibraryAndDetached(nextLibrary, res.state.detachedVariants || []);
    return [res.promotedSong, { ...nextLibrary, songs: mergeSongs(nextLibrary.songs, official) }];
  }
  if (command === 'backup_relink_detached') {
    const officialIds = [...new Set([...official.map(s => s.id), ...stored.library.songs.map(s => s.id)])];
    const localState = buildLocalRestoreState(stored, detachedRecord, official);
    const res = await backupRelinkDetachedWasm(localState, officialIds);
    await replaceLibraryAndDetached(stored.library, res.state.detachedVariants || []);
    return res.relinked || [];
  }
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
