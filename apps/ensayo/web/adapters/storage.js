let database;
export function openStore() {
  return database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('proyecta-ensayo', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('records');
    request.onerror = () => { database = null; reject(new Error('No se pudo abrir el almacenamiento; no borres los datos del navegador.')); };
    request.onblocked = () => reject(new Error('Cierra otras pestañas para actualizar el almacén.'));
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); database = null; };
      resolve(request.result);
    };
  });
}
export async function read(key) {
  const db = await openStore();
  return new Promise((resolve, reject) => {
    const request = db.transaction('records').objectStore('records').get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('No se pudieron leer los datos locales.'));
  });
}
// Callback must remain synchronous: no network/WASM awaits inside IDB transactions.
export async function update(key, change) {
  const db = await openStore();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('records', 'readwrite');
    const store = tx.objectStore('records');
    const request = store.get(key);
    let value, failure;
    request.onsuccess = () => {
      try { value = change(request.result); store.put(value, key); }
      catch (error) {
        failure = error?.name === 'QuotaExceededError'
          ? new Error('Guardado no confirmado: cuota de almacenamiento del navegador excedida (QuotaExceededError). Exporta una copia; no borres los datos.')
          : error;
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve(value);
    tx.onabort = tx.onerror = () => reject(failure || new Error('Guardado no confirmado: cuota o almacenamiento no disponible. Exporta una copia; no borres los datos.'));
  });
}
// Read the legacy revision and create the new profile index in one transaction.
export async function migrateProfiles(expectedRevision, profiles) {
  const db=await openStore();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('records','readwrite'),store=tx.objectStore('records');
    const source=store.get('vault'),destination=store.get('local-profiles');
    let remaining=2,failure,result;
    const verify=()=>{
      if(--remaining) return;
      if(!source.result || (source.result.revision || 0)!==expectedRevision){failure=new Error('Los perfiles anteriores cambiaron en otra pestaña. Vuelve a abrirlos antes de migrar.');tx.abort();return;}
      if(destination.result){failure=new Error('Ya existen perfiles locales; no se han sobrescrito.');tx.abort();return;}
      result={revision:1,profiles};store.put(result,'local-profiles');
    };
    source.onsuccess=verify;destination.onsuccess=verify;
    tx.oncomplete=()=>resolve(result);
    tx.onabort=tx.onerror=()=>reject(failure || new Error('No se pudo migrar; se conserva el almacén anterior.'));
  });
}

function validLibraryRecord(record) {
  return record === undefined || (
    record !== null &&
    typeof record === 'object' &&
    record.library !== null &&
    typeof record.library === 'object' &&
    Array.isArray(record.library.songs) &&
    Array.isArray(record.library.setlists)
  );
}

export async function inspectLibraryRecord() {
  try {
    const db = await openStore();
    return await new Promise((resolve) => {
      const tx = db.transaction('records', 'readonly');
      const store = tx.objectStore('records');
      const libReq = store.get('library');
      const detReq = store.get('detached-variants');
      tx.oncomplete = () => {
        if (!validLibraryRecord(libReq.result)) {
          resolve({
            ok: false,
            diagnostic: {
              kind: 'corrupt',
              message: 'El registro local de IndexedDB tiene estructura dañada o ilegible. El registro original permanece intacto para recuperación.',
              recoverable: true,
              databasePath: 'IndexedDB:proyecta-ensayo/records/library',
              quarantineCandidate: `corrupt-library-${Date.now()}`,
            },
          });
          return;
        }
        resolve({ ok: true, diagnostic: null, stored: libReq.result, detached: detReq.result });
      };
      tx.onerror = tx.onabort = () => resolve({
        ok: false,
        diagnostic: {
          kind: 'io-error',
          message: 'No se pudo leer el almacén IndexedDB del navegador.',
          recoverable: true,
          databasePath: 'IndexedDB:proyecta-ensayo',
          quarantineCandidate: null,
        },
      });
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const kind = /pestaña|blocked/i.test(msg) ? 'locked' : /cuota|quota|space/i.test(msg) ? 'no-space' : 'io-error';
    return {
      ok: false,
      diagnostic: {
        kind,
        message: msg,
        recoverable: true,
        databasePath: 'IndexedDB:proyecta-ensayo',
        quarantineCandidate: null,
      },
    };
  }
}

export async function replaceLibraryAndDetached(library, detached = []) {
  const db = await openStore();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('records', 'readwrite');
    const store = tx.objectStore('records');
    const currentReq = store.get('library');
    let failure = null;
    currentReq.onsuccess = () => {
      try {
        const rev = (currentReq.result?.revision || 0) + 1;
        store.put({ revision: rev, library }, 'library');
        store.put({ revision: rev, items: Array.isArray(detached) ? detached : [] }, 'detached-variants');
      } catch (err) {
        failure = err;
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve(true);
    tx.onabort = tx.onerror = () => reject(failure || new Error('Guardado no confirmado: cuota de almacenamiento del navegador excedida o bloqueada.'));
  });
}

export async function quarantineAndReplaceLibrary(nextLibrary, nextDetached = []) {
  const db = await openStore();
  const quarantineKey = `corrupt-library-${Date.now()}`;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('records', 'readwrite');
    const store = tx.objectStore('records');
    const libReq = store.get('library');
    const detReq = store.get('detached-variants');
    let remaining = 2;
    let failure = null;
    const commit = () => {
      if (--remaining) return;
      try {
        store.put({
          quarantinedAtMs: Date.now(),
          libraryRecord: libReq.result ?? null,
          detachedRecord: detReq.result ?? null,
        }, quarantineKey);
        store.put({ revision: 1, library: nextLibrary }, 'library');
        store.put({ revision: 1, items: Array.isArray(nextDetached) ? nextDetached : [] }, 'detached-variants');
      } catch (err) {
        failure = err;
        tx.abort();
      }
    };
    libReq.onsuccess = commit;
    detReq.onsuccess = commit;
    tx.oncomplete = () => resolve(quarantineKey);
    tx.onabort = tx.onerror = () => reject(failure || new Error('No se pudo aislar el almacén dañado; se conservan los datos actuales.'));
  });
}
