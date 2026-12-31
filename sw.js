// 只缓存引擎和模型（大文件），页面本身每次都拿最新的
const C = 'engine-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  const big = e.request.url.includes('/engine/');
  e.respondWith(caches.open(C).then(async c => {
    const hit = await c.match(e.request);
    if (big && hit) return hit;
    try { const r = await fetch(e.request); if (r.status === 200) await c.put(e.request, r.clone()); return r; }
    catch (x) { if (hit) return hit; throw x; }
  }));
});
