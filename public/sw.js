// Network first, so numbers are never stale while online; the last copy is used offline.
self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(clients.claim()));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin)return;
 e.respondWith(fetch(e.request).then(r=>{if(r.ok){const c=r.clone();caches.open('v1').then(k=>k.put(e.request,c))}return r}).catch(()=>caches.match(e.request).then(r=>r||Response.error())))});
