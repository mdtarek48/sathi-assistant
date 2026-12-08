const CACHE_NAME = 'my-assistant-v25';
const ASSETS = ['/', '/index.html', '/styles.css', '/app.js', '/manifest.json', '/icon-192.png', '/icon-512.png'];
const IS_LOCALHOST = self.location.hostname === 'localhost' || self.location.hostname === '127.0.0.1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(ASSETS.map((url) => cache.add(url)))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

async function fetchWithTimeout(request, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function isValidAssetResponse(request, res) {
  if (!res || !res.ok) return false;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const url = new URL(request.url);
  if (request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    if (!ct.includes('text/html')) return false;
    const text = await res.clone().text();
    // Guard against Render/proxy waking or error interstitial pages overwriting our app shell
    return text.includes('My Assistant') && text.includes('chatForm');
  }
  // Static JS/CSS/JSON/icon files should never be replaced by an HTML error page
  if (ct.includes('text/html')) return false;
  return true;
}

async function revalidateInBackground(request) {
  try {
    const res = await fetchWithTimeout(request, 6000);
    if (await isValidAssetResponse(request, res)) {
      const cache = await caches.open(CACHE_NAME);
      const cacheKey = request.mode === 'navigate' ? '/' : request;
      await cache.put(cacheKey, res.clone());
    }
  } catch {
    // Ignore background update errors while server is sleeping/offline
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) {
    return;
  }

  // On localhost, always fetch latest local edits first
  if (IS_LOCALHOST) {
    event.respondWith(
      fetchWithTimeout(request, 6000).catch(() => caches.match(request, { ignoreSearch: true }))
    );
    return;
  }

  if (request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith(
      (async () => {
        const cached = (await caches.match('/')) || (await caches.match('/index.html'));
        if (cached) {
          event.waitUntil(revalidateInBackground(request));
          return cached;
        }
        try {
          const res = await fetchWithTimeout(request, 10000);
          if (await isValidAssetResponse(request, res)) {
            const cache = await caches.open(CACHE_NAME);
            await cache.put('/', res.clone());
          }
          return res;
        } catch {
          return new Response('অফলাইন মোড — অনুগ্রহ করে ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        }
      })()
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cached = await caches.match(request, { ignoreSearch: true });
      if (cached) {
        event.waitUntil(revalidateInBackground(request));
        return cached;
      }
      const res = await fetch(request);
      if (await isValidAssetResponse(request, res)) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, res.clone());
      }
      return res;
    })()
  );
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'রিমাইন্ডার — My Assistant',
    body: 'আপনার নির্ধারিত কাজের সময় হয়েছে!',
    url: '/'
  };
  try {
    if (event.data) {
      payload = { ...payload, ...event.data.json() };
    }
  } catch {
    if (event.data) {
      payload.body = event.data.text();
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      vibrate: [300, 150, 300, 150, 300],
      requireInteraction: true,
      tag: payload.id || 'sathi-reminder',
      data: { url: payload.url || '/', id: payload.id }
    })
  );
});

let swReminders = [];
const swFiredIds = new Set();
let swNextTimer = null;

function checkSwDueReminders() {
  const now = Date.now();
  for (const r of swReminders) {
    if (!r || r.status !== 'pending' || swFiredIds.has(r.id)) continue;
    const dueMs = new Date(r.dueAt).getTime();
    if (!Number.isNaN(dueMs) && dueMs <= now) {
      swFiredIds.add(r.id);
      self.registration.showNotification('তোমার একটা কাজ আছে! — My Assistant', {
        body: r.title,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        vibrate: [400, 150, 400, 150, 400],
        requireInteraction: true,
        tag: r.id || 'sathi-reminder',
        data: { url: '/', id: r.id }
      }).catch(() => {});

      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          client.postMessage({ type: 'REMINDER_DUE_FROM_SW', reminder: r });
        }
      }).catch(() => {});
    }
  }
}

function scheduleSwNextReminder() {
  if (swNextTimer) {
    clearTimeout(swNextTimer);
    swNextTimer = null;
  }
  checkSwDueReminders();
  const now = Date.now();
  let earliestMs = Infinity;
  for (const r of swReminders) {
    if (!r || r.status !== 'pending' || swFiredIds.has(r.id)) continue;
    const diff = new Date(r.dueAt).getTime() - now;
    if (diff > 0 && diff < earliestMs) {
      earliestMs = diff;
    }
  }
  if (Number.isFinite(earliestMs) && earliestMs < 24 * 60 * 60 * 1000) {
    swNextTimer = setTimeout(() => {
      scheduleSwNextReminder();
    }, Math.min(earliestMs + 50, 60000));
  }
}

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SYNC_REMINDERS') {
    swReminders = Array.isArray(event.data.reminders) ? event.data.reminders : [];
    scheduleSwNextReminder();
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
