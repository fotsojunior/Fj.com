/* FJ Cameroun Service Worker — Offline Shell Cache + Real-Time Web Push */
const CACHE_NAME = 'fj-cameroun-shell-v7';
const MAX_SHELL_CACHE_ENTRIES = 80;
const DB_NAME = 'fj_bg_sync_db';
const DB_VERSION = 1;
const STORE_NAME = 'publish_jobs';

const SHELL_ASSETS = [
  '/',
  '/manifest.json',
  '/favicon.ico',
  '/favicon-96x96.png',
  '/apple-touch-icon.png',
  '/icon-512x512.png',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
];

async function putBoundedShellCache(req, response) {
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(req, response);
    const keys = await cache.keys();
    if (keys.length > MAX_SHELL_CACHE_ENTRIES) {
      const overflow = keys.length - MAX_SHELL_CACHE_ENTRIES;
      for (let i = 0; i < overflow; i += 1) {
        if (keys[i].url.endsWith('/')) continue;
        await cache.delete(keys[i]);
      }
    }
  } catch {
    // ignore storage quota errors
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          SHELL_ASSETS.map((asset) =>
            fetch(asset, { cache: 'reload' })
              .then((res) => (res && res.ok ? cache.put(asset, res) : undefined))
              .catch(() => undefined)
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Never intercept cross-origin APIs (Supabase, Google Fonts, etc.)
  if (url.origin !== self.location.origin) return;

  // Never intercept API, ads.txt, robots.txt, sitemap, or Range requests
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname === '/ads.txt' ||
    url.pathname === '/robots.txt' ||
    url.pathname === '/sitemap.xml' ||
    req.headers.has('range')
  ) {
    return;
  }

  // Navigation requests: Network first (bypassing HTTP cache) with offline shell fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(new Request(req, { cache: 'no-store' }))
        .then((res) => {
          if (res && res.ok) {
            void putBoundedShellCache('/', res.clone());
          }
          return res;
        })
        .catch(() => caches.match('/').then((cached) => cached || Response.error()))
    );
    return;
  }

  // Static local assets: Stale-while-revalidate with bounded cache
  if (
    url.pathname === '/manifest.json' ||
    url.pathname.startsWith('/assets/') ||
    /\.(js|css|png|svg|ico|webp|woff2?|webmanifest)$/i.test(url.pathname)
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const networkFetch = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              void putBoundedShellCache(req, res.clone());
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});

function deleteJob(id) {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          resolve();
          return;
        }
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      };
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (data.type === 'CANCEL_PUBLISH_JOB' && typeof data.jobId === 'string') {
    event.waitUntil(deleteJob(data.jobId));
  }
});

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let payload = {};
      if (event.data) {
        try {
          payload = event.data.json();
        } catch {
          try {
            payload = { body: event.data.text() };
          } catch {
            payload = {};
          }
        }
      }

      const title =
        typeof payload.title === 'string' && payload.title.trim()
          ? payload.title.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 120)
          : 'FJ Cameroun';
      const body =
        typeof payload.body === 'string' && payload.body.trim()
          ? payload.body.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 240)
          : 'Nouvelle activité sur votre compte FJ Cameroun.';
      const candidateUrl =
        typeof payload.url === 'string'
          ? payload.url.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 240)
          : '/';
      const rawUrl =
        candidateUrl.startsWith('/') &&
        !candidateUrl.startsWith('//') &&
        !candidateUrl.startsWith('/api/') &&
        candidateUrl !== '/api' &&
        !candidateUrl.includes('\\')
          ? candidateUrl
          : '/';
      const tag =
        typeof payload.tag === 'string' && payload.tag.trim()
          ? payload.tag.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 96)
          : `fj-push-${payload.type || 'alert'}-${payload.relatedId || Date.now()}`;
      const forceShow = Boolean(payload.forceShow);

      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      const hasFocusedVisibleClient = windowClients.some(
        (c) => c.visibilityState === 'visible' && Boolean(c.focused)
      );

      if (hasFocusedVisibleClient && !forceShow) {
        return;
      }

      await self.registration.showNotification(title, {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag,
        renotify: true,
        vibrate: [200, 100, 200],
        data: {
          url: rawUrl,
          type: payload.type || 'message',
          relatedId: payload.relatedId || '',
          senderUid: payload.senderUid || '',
          senderName: payload.senderName || '',
        },
      });
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const notifData = (event.notification && event.notification.data) || {};
  const candidateTarget =
    typeof notifData.url === 'string'
      ? notifData.url.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 240)
      : '/';
  const targetUrl =
    candidateTarget.startsWith('/') &&
    !candidateTarget.startsWith('//') &&
    !candidateTarget.startsWith('/api/') &&
    candidateTarget !== '/api' &&
    !candidateTarget.includes('\\')
      ? candidateTarget
      : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          try {
            await client.focus();
          } catch {
            // ignore focus failure
          }
          client.postMessage({
            type: 'OPEN_NOTIFICATION',
            notification: notifData,
          });
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
