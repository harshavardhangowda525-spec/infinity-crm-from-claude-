/* Shows Pulse alerts when no Pulse tab is open. It stores nothing. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => { let d = {}; try { d = e.data.json(); } catch (x) {} e.waitUntil(self.registration.showNotification(d.title || 'Pulse', { body: d.body || '', tag: d.tag, icon: '/assets/icon.png', data: { url: d.url || '/' } })); });
self.addEventListener('notificationclick', e => { e.notification.close(); const u = new URL(e.notification.data.url, self.location.origin).href; e.waitUntil(self.clients.matchAll({ type: 'window' }).then(L => { const w = L[0]; return w ? w.navigate(u).then(c => (c || w).focus()) : self.clients.openWindow(u); })); });
