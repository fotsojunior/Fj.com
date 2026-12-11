/* FJ Cameroun Service Worker — Offline Shell Cache + Real-Time Web Push + Daily Re-engagement */
const CACHE_NAME = 'fj-cameroun-shell-v8';
const MAX_SHELL_CACHE_ENTRIES = 80;
const DB_NAME = 'fj_bg_sync_db';
const DB_VERSION = 1;
const STORE_NAME = 'publish_jobs';

const REENGAGEMENT_DB_NAME = 'fj_reengagement_db';
const REENGAGEMENT_DB_VERSION = 1;
const REENGAGEMENT_STORE = 'state';
const REENGAGEMENT_KEY = 'daily';
const REENGAGEMENT_MAX_DAYS = 4;
const REENGAGEMENT_INTERVAL_MS = 20 * 60 * 60 * 1000;
const REENGAGEMENT_MESSAGES = [
  {
    title: 'FJ-Tech Cameroun · Des techniciens près de chez vous',
    body: 'Revenez sur fj-tech.cc : plombiers, électriciens, frigoristes et statuts du jour vous attendent sur https://www.fj-tech.cc',
  },
  {
    title: 'FJ-Tech Cameroun · Nouveautés & quincaillerie',
    body: 'Découvrez les nouveaux chantiers publiés et les offres en FCFA près de chez vous sur https://www.fj-tech.cc',
  },
  {
    title: 'FJ-Tech Cameroun · Votre dépannage en 1 clic',
    body: 'Besoin d’un pro vérifié aujourd’hui ? Contactez un technicien disponible en 1 clic sur https://www.fj-tech.cc',
  },
  {
    title: 'FJ-Tech Cameroun · Restez connecté aux pros',
    body: 'Consultez les derniers statuts 24 h et vidéos de chantiers sur https://www.fj-tech.cc',
  },
];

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

function sanitizeTargetUrl(raw) {
  if (typeof raw !== 'string') return '/';
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 240);
  if (
    cleaned === 'https://www.fj-tech.cc' ||
    cleaned === 'https://www.fj-tech.cc/' ||
    cleaned === 'https://fj-tech.cc' ||
    cleaned === 'https://fj-tech.cc/'
  ) {
    return 'https://www.fj-tech.cc/';
  }
  if (
    cleaned.startsWith('/') &&
    !cleaned.startsWith('//') &&
    !cleaned.startsWith('/api/') &&
    cleaned !== '/api' &&
    !cleaned.includes('\\')
  ) {
    return cleaned;
  }
  return '/';
}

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

function openReengagementDb() {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(REENGAGEMENT_DB_NAME, REENGAGEMENT_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(REENGAGEMENT_STORE)) {
          db.createObjectStore(REENGAGEMENT_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readReengagementState() {
  const db = await openReengagementDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(REENGAGEMENT_STORE, 'readonly');
      const getReq = tx.objectStore(REENGAGEMENT_STORE).get(REENGAGEMENT_KEY);
      getReq.onsuccess = () => resolve(getReq.result || null);
      getReq.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeReengagementState(state) {
  const db = await openReengagementDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(REENGAGEMENT_STORE, 'readwrite');
      tx.objectStore(REENGAGEMENT_STORE).put(state, REENGAGEMENT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function checkAndTriggerLocalReengagement() {
  try {
    if (typeof self.Notification !== 'undefined' && self.Notification.permission !== 'granted') {
      return;
    }
    const state = await readReengagementState();
    if (!state || !state.lastVisitAt) return;

    const now = Date.now();
    const sentCount = Math.max(0, Number(state.sentCount || 0));
    const lastVisitAt = Number(state.lastVisitAt || 0);
    const lastSentAt = Number(state.lastSentAt || 0);

    if (sentCount >= REENGAGEMENT_MAX_DAYS) return;
    if (now - lastVisitAt < REENGAGEMENT_INTERVAL_MS) return;
    if (lastSentAt && now - lastSentAt < REENGAGEMENT_INTERVAL_MS) return;

    const windowClients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });
    const hasFocusedVisibleClient = windowClients.some(
      (c) => c.visibilityState === 'visible' && Boolean(c.focused)
    );
    if (hasFocusedVisibleClient) {
      return;
    }

    const msg = REENGAGEMENT_MESSAGES[sentCount % REENGAGEMENT_MESSAGES.length];
    const nextCount = sentCount + 1;

    await self.registration.showNotification(msg.title, {
      body: msg.body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: `fj-reengagement-day-${nextCount}`,
      renotify: true,
      vibrate: [200, 100, 200],
      data: {
        url: 'https://www.fj-tech.cc/',
        type: 'reengagement',
        relatedId: '',
        senderUid: '',
        senderName: 'FJ-Tech',
      },
    });

    await writeReengagementState({
      lastVisitAt,
      sentCount: nextCount,
      lastSentAt: now,
    });
  } catch {
    // ignore background periodic sync failures
  }
}

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (data.type === 'CANCEL_PUBLISH_JOB' && typeof data.jobId === 'string') {
    event.waitUntil(deleteJob(data.jobId));
    return;
  }
  if (data.type === 'UPDATE_REENGAGEMENT_VISIT' && data.state) {
    event.waitUntil(writeReengagementState(data.state));
    return;
  }
  if (data.type === 'CHECK_REENGAGEMENT') {
    event.waitUntil(checkAndTriggerLocalReengagement());
  }
});

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'fj-daily-reengagement') {
    event.waitUntil(checkAndTriggerLocalReengagement());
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
      const rawUrl = sanitizeTargetUrl(payload.url);
      const tag =
        typeof payload.tag === 'string' && payload.tag.trim()
          ? payload.tag.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 96)
          : `fj-push-${payload.type || 'alert'}-${payload.relatedId || Date.now()}`;
      const forceShow = Boolean(payload.forceShow);

      if (payload.type === 'reengagement') {
        const existing = (await readReengagementState()) || {};
        await writeReengagementState({
          lastVisitAt: Number(existing.lastVisitAt || Date.now()),
          sentCount: Math.min(
            REENGAGEMENT_MAX_DAYS,
            Math.max(Number(existing.sentCount || 0) + 1, 1)
          ),
          lastSentAt: Date.now(),
        });
      }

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
  const sanitizedTarget = sanitizeTargetUrl(notifData.url);
  const targetUrl =
    sanitizedTarget.startsWith('https://www.fj-tech.cc') &&
    !self.location.hostname.endsWith('fj-tech.cc')
      ? '/'
      : sanitizedTarget;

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
