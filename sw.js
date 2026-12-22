// MLFL Pick'em: shows push notifications from the relay and opens the site when one is tapped.
// (No caching here: the site always loads fresh.)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch (err) { m = { title: 'MLFL', body: e.data ? e.data.text() : '' }; }
  // Apple's form of the same message (see the relay).
  if (m.web_push === 8030 && m.notification) { const n = m.notification; m = { title: n.title, body: n.body, tag: n.tag, url: String(n.navigate || '').replace(/^[^#]*/, '') }; }
  // Tell any open copy of the site, so it can refresh (a new trade offer shows up right away).
  self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((L) => L.forEach((c) => c.postMessage({ mlflPush: m.tag || 1 }))).catch(() => {});
  e.waitUntil(self.registration.showNotification(m.title || 'MLFL Pick\'em', {
    body: m.body || '', icon: 'icon-192.png', badge: 'favicon-32.png', tag: m.tag || undefined, renotify: !!m.tag, data: { url: m.url || '' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const hash = (e.notification.data && e.notification.data.url) || '', base = self.registration.scope;
  e.waitUntil((async () => {
    // Leave a note of where to go: a phone can open the app at its front page instead of the link.
    if (hash) try { await (await caches.open('mlfl-nav')).put('nav', new Response(JSON.stringify({ h: hash, at: Date.now() }))); } catch (err) {}
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const c = all.find((w) => w.url.startsWith(base));
    if (c) { await c.focus(); if (hash) c.postMessage({ mlflNav: hash }); return; }
    await self.clients.openWindow(base + hash);
  })());
});
