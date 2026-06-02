const CACHE_NAME = 'notes-cache-v2';
const DYNAMIC_CACHE_NAME = 'dynamic-content-v1';
const ASSETS = [
  '/', '/index.html', '/app.js', '/style.css', '/manifest.json',
  '/icons/favicon-16x16.png', '/icons/favicon-32x32.png', '/icons/favicon-48x48.png',
  '/icons/favicon-64x64.png', '/icons/favicon-128x128.png', '/icons/favicon-192x192.png',
  '/icons/favicon-256x256.png', '/icons/favicon-512x512.png',
  '/content/home.html', '/content/about.html'
];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE_NAME && x !== DYNAMIC_CACHE_NAME).map(x => caches.delete(x)))).then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/content/')) {
    e.respondWith(fetch(e.request).then(r => {
      const c = r.clone();
      caches.open(DYNAMIC_CACHE_NAME).then(x => x.put(e.request, c));
      return r;
    }).catch(() => caches.match(e.request).then(c => c || caches.match('/content/home.html'))));
  } else {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
  }
});

self.addEventListener('push', e => {
  let data = { title: 'Новое уведомление', body: '', reminderId: null };
  if (e.data) data = e.data.json();
  
  const options = { 
    body: data.body, 
    icon: '/icons/favicon-128x128.png', 
    badge: '/icons/favicon-48x48.png', 
    data: { reminderId: data.reminderId }
  };
  
  if (data.reminderId) {
    options.actions = [{ action: 'snooze', title: '⏰ Отложить на 5 минут' }];
  }
  
  e.waitUntil(self.registration.showNotification(data.title, options));
});

self.addEventListener('notificationclick', e => {
  if (e.action === 'snooze') {
    const id = e.notification.data.reminderId;
    // ВАЖНО: полный URL бэкенда (порт 3001)
    e.waitUntil(
      fetch(`http://localhost:3001/snooze?reminderId=${id}`, { method: 'POST' })
        .then(() => e.notification.close())
        .catch(err => console.error('Snooze failed:', err))
    );
  } else {
    e.notification.close();
  }
});