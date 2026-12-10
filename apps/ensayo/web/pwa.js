if(!window.__TAURI__ && 'serviceWorker' in navigator && isSecureContext) {
  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(registration=>{
    const notice=()=>{
      let box=document.querySelector('#pwa-update');
      if(box)return;
      box=document.createElement('p');box.id='pwa-update';box.setAttribute('role','status');
      box.textContent='Actualización lista. Guarda tus cambios y cierra todas las pestañas de Ensayo; la nueva versión se abrirá después. La cola local se conserva.';
      document.body.append(box);
    };
    if(registration.waiting)notice();
    registration.addEventListener('updatefound',()=>registration.installing?.addEventListener('statechange',()=>{if(registration.waiting && navigator.serviceWorker.controller)notice();}));
  }).catch(()=>{});
}
