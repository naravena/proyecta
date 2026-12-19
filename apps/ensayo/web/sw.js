// Generated manifest contains public static files only, never API/session data.
importScripts('./public-assets.js');
self.addEventListener('install', event => event.waitUntil((async()=>{
  const cache=await caches.open(self.PUBLIC_CACHE);
  await cache.addAll(self.PUBLIC_ASSETS.map(path=>new Request(path,{cache:'reload',credentials:'omit'})));
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys()) if(name.startsWith('ensayo-public-') && name!==self.PUBLIC_CACHE) await caches.delete(name);
  await self.clients.claim();
})()));
// No skipWaiting: an update activates only after the previous app tabs close.
// IndexedDB is deliberately untouched throughout the worker lifecycle.
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url), base=new URL(self.registration.scope);
  if(url.origin!==base.origin || url.search || event.request.headers.has('authorization'))return;
  const relative=url.pathname.slice(base.pathname.length);
  if(relative==='admin' || relative.startsWith('admin/') || relative.startsWith('.well-known/'))return;
  const asset=event.request.mode==='navigate' && url.pathname.startsWith(base.pathname) ? './index.html' : './'+relative;
  if(!self.PUBLIC_ASSETS.includes(asset))return;
  event.respondWith(caches.open(self.PUBLIC_CACHE).then(async cache=>{
    const cached=await cache.match(new URL(asset,base).href);
    if(!cached)return fetch(event.request);
    // Pages redirects /index.html to /. A navigation with redirect:manual
    // cannot reuse that redirected Response, even when its body is cached.
    if(event.request.mode==='navigate' && cached.redirected){
      if(new URL(cached.url).origin!==base.origin)return fetch(event.request);
      return new Response(cached.body,{status:cached.status,headers:cached.headers});
    }
    return cached;
  }));
});
