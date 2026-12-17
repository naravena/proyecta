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
      catch (error) { failure = error; tx.abort(); }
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
