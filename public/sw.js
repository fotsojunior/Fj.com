/* FJ Cameroun Service Worker — Offline Shell Cache + Background Sync API + Real-Time Web Push */
const CACHE_NAME = 'fj-cameroun-shell-v3';
const MAX_SHELL_CACHE_ENTRIES = 80;
const BG_SYNC_TAG = 'fj-publish-sync';
const DB_NAME = 'fj_bg_sync_db';
const DB_VERSION = 1;
const STORE_NAME = 'publish_jobs';
const BROADCAST_CHANNEL = 'fj-bg-publish';

const SHELL_ASSETS = [
  '/',
  '/manifest.webmanifest',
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
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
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

  // Never intercept cross-origin APIs (Firebase Auth, Firestore, Firebase Storage, Google Fonts, etc.)
  if (url.origin !== self.location.origin) return;

  // Never intercept media upload/streaming or Range requests
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/') || req.headers.has('range')) return;

  // Navigation requests: Network first with cached shell fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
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

// --- IndexedDB helpers ---
function openPublishDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB unavailable'));
  });
}

async function getAllJobs() {
  const db = await openPublishDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
    req.onerror = () => reject(req.error);
  });
}

async function getJob(id) {
  const db = await openPublishDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function putJob(job) {
  const db = await openPublishDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put({ ...job, updatedAtMs: Date.now() });
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function deleteJob(id) {
  const db = await openPublishDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = tx.objectStore ? store.delete(id) : tx.objectStore(STORE_NAME).delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

const canceledJobIds = new Set();
const activeJobStates = new Map();

function createCancelError() {
  const err = new Error('Envoi annulé par l’utilisateur.');
  err.name = 'AbortError';
  err.isCanceled = true;
  return err;
}

async function isJobCanceled(jobId) {
  if (canceledJobIds.has(jobId)) return true;
  const row = await getJob(jobId).catch(() => null);
  return !row;
}

// Firebase Storage single-request uploads cancel immediately via active AbortController.

async function broadcastUpdate(message) {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(BROADCAST_CHANNEL);
      ch.postMessage(message);
      ch.close();
    }
  } catch {
    // ignore BroadcastChannel failures
  }
  try {
    const windowClients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });
    for (const client of windowClients) {
      client.postMessage(message);
    }
  } catch {
    // ignore client postMessage errors
  }
}

// --- Firebase Auth Token Resolution in Service Worker ---
async function readFirebaseAuthFromIdb(expectedUid) {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open('firebaseLocalStorageDb');
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('firebaseLocalStorage')) {
          resolve(null);
          return;
        }
        const tx = db.transaction('firebaseLocalStorage', 'readonly');
        const store = tx.objectStore('firebaseLocalStorage');
        const getAllReq = store.getAll();
        getAllReq.onsuccess = () => {
          const rows = Array.isArray(getAllReq.result) ? getAllReq.result : [];
          for (const row of rows) {
            const val = row && (row.value || row);
            if (val && val.stsTokenManager && (!expectedUid || val.uid === expectedUid)) {
              resolve(val.stsTokenManager);
              return;
            }
          }
          resolve(null);
        };
        getAllReq.onerror = () => resolve(null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function getValidIdToken(job, forceRefresh = false) {
  const authorUid = job && job.payload ? job.payload.authorUid : undefined;
  const apiKey = job && job.firebaseConfig ? job.firebaseConfig.apiKey : '';
  const stm = await readFirebaseAuthFromIdb(authorUid);

  if (!forceRefresh && stm && stm.accessToken && stm.expirationTime > Date.now() + 60_000) {
    return stm.accessToken;
  }

  if (stm && stm.refreshToken && apiKey) {
    const resp = await fetch(
      `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(stm.refreshToken)}`,
      }
    );
    if (resp.ok) {
      const data = await resp.json();
      if (data && data.id_token) {
        return data.id_token;
      }
    }
  }

  if (job.idToken) return job.idToken;
  throw new Error('Session expirée. Veuillez vous reconnecter.');
}

function isNetworkFailure(err) {
  if (!err) return false;
  if (err.isRetryableNetwork) return true;
  if (err.name === 'TypeError') return true;
  const msg = String(err.message || err).toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('connexion') ||
    msg.includes('timeout') ||
    msg.includes('offline') ||
    (typeof navigator !== 'undefined' && !navigator.onLine)
  );
}

function waitMs(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// --- Firebase Storage Media Upload inside Service Worker ---
function inferExtFromMimeSw(mimeType, fallback) {
  const clean = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (clean === 'video/webm') return 'webm';
  if (clean === 'video/mp4' || clean === 'video/quicktime') return 'mp4';
  if (clean === 'image/webp') return 'webp';
  if (clean === 'image/jpeg' || clean === 'image/jpg') return 'jpg';
  if (clean === 'image/png') return 'png';
  return fallback;
}

const SW_CHUNK_SIZE = 2 * 1024 * 1024; // 2 Mo (exact multiple of 256 KiB for GCS resumable protocol)

function fetchWithTimeout(url, options, timeoutMs = 25000) {
  const controller = new AbortController();
  const parentSignal = options && options.signal;
  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort();
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => {
    clearTimeout(timer);
    if (parentSignal) {
      parentSignal.removeEventListener('abort', onParentAbort);
    }
  });
}

function buildDownloadUrlFromMetadata(bucket, objectPath, data) {
  const savedName = (data && data.name) || objectPath;
  const rawTokens = data && data.downloadTokens ? String(data.downloadTokens) : '';
  const dlToken = rawTokens.split(',')[0].trim();
  const baseUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(savedName)}?alt=media`;
  return dlToken ? `${baseUrl}&token=${encodeURIComponent(dlToken)}` : baseUrl;
}

let swFirebaseStorageUnavailable = false;

function isBucketMissingSwStatus(status) {
  return status === 404 || status === 403;
}

async function uploadToServerFallbackSw(blob, mimeType, folder, job, signal, onProgress) {
  let token = await getValidIdToken(job, false);
  const cleanMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  const canUseDirectVideo =
    folder === 'videos' &&
    blob.size <= 4 * 1024 * 1024 &&
    (cleanMime === 'video/mp4' || cleanMime === 'video/webm');
  if (folder !== 'videos' || canUseDirectVideo) {
    let resp = null;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      resp = await fetchWithTimeout('/api/media/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': cleanMime || (folder === 'videos' ? 'video/mp4' : 'image/webp'),
        },
        body: blob,
        signal,
      }, 30000);
      if (resp.status === 401 && attempt === 1) {
        token = await getValidIdToken(job, true);
        continue;
      }
      break;
    }
    if (!resp || !resp.ok) {
      throw new Error(`Échec relais média (${resp ? resp.status : 'réseau'}).`);
    }
    const data = await resp.json();
    return {
      url: data.url,
      thumbnailUrl: data.thumbnailUrl || '',
      durationSeconds: typeof data.durationSeconds === 'number' ? data.durationSeconds : undefined,
    };
  }

  let initResp = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    initResp = await fetchWithTimeout('/api/media/upload/init', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mimeType: mimeType || 'video/mp4',
        totalBytes: blob.size,
        compressVideo: true,
        generateThumbnail: folder === 'videos' && !job.uploadedThumbnailUrl && !job.thumbnailBlob,
        maxDurationSeconds: 60,
      }),
      signal,
    }, 15000);
    if (initResp.status === 401 && attempt === 1) {
      token = await getValidIdToken(job, true);
      continue;
    }
    break;
  }
  if (!initResp || !initResp.ok) {
    throw new Error(`Impossible d'initialiser le relais vidéo (${initResp ? initResp.status : 'réseau'}).`);
  }
  const initData = await initResp.json();
  const uploadId = initData.uploadId;
  const chunkSize = Math.max(512 * 1024, Math.min(SW_CHUNK_SIZE, initData.chunkSize || SW_CHUNK_SIZE));
  const chunks = [];
  for (let offset = 0; offset < blob.size; offset += chunkSize) {
    chunks.push({ offset, end: Math.min(blob.size, offset + chunkSize) });
  }

  let nextIdx = 0;
  let uploadedBytes = 0;
  const workerCount = Math.min(4, chunks.length);

  const runWorker = async () => {
    while (true) {
      if (signal?.aborted || (await isJobCanceled(job.id))) {
        throw createCancelError();
      }
      const myIdx = nextIdx;
      nextIdx += 1;
      if (myIdx >= chunks.length) return;
      const { offset, end } = chunks[myIdx];
      const slice = blob.slice(offset, end);
      let ok = false;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        const resp = await fetchWithTimeout(
          `/api/media/upload/chunk?uploadId=${encodeURIComponent(uploadId)}&offset=${offset}`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/octet-stream',
            },
            body: slice,
            signal,
          },
          25000
        );
        if (resp.ok) {
          ok = true;
          break;
        }
        if (resp.status === 401 && attempt < 3) {
          token = await getValidIdToken(job, true);
          continue;
        }
        if (resp.status < 500 && resp.status !== 429) {
          throw new Error(`Échec segment relais (${resp.status}).`);
        }
        await waitMs(400 * attempt);
      }
      if (!ok) {
        throw new Error('Connexion interrompue pendant le transfert en arrière-plan.');
      }
      uploadedBytes += end - offset;
      if (typeof onProgress === 'function') {
        const pct = Math.min(88, Math.max(10, Math.round((uploadedBytes / blob.size) * 85)));
        await onProgress(pct, `Envoi rapide en arrière-plan (${pct}%)...`);
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

  let completeResp = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    completeResp = await fetchWithTimeout('/api/media/upload/complete', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ uploadId }),
      signal,
    }, 35000);
    if (completeResp.status === 401 && attempt === 1) {
      token = await getValidIdToken(job, true);
      continue;
    }
    break;
  }
  if (!completeResp || !completeResp.ok) {
    throw new Error(`Impossible de finaliser la vidéo (${completeResp ? completeResp.status : 'réseau'}).`);
  }
  const completeData = await completeResp.json();
  if (completeData.status === 'done' && completeData.url) {
    return {
      url: completeData.url,
      thumbnailUrl: completeData.thumbnailUrl || '',
      durationSeconds:
        typeof completeData.durationSeconds === 'number' ? completeData.durationSeconds : undefined,
    };
  }
  for (let poll = 0; poll < 320; poll += 1) {
    if (signal?.aborted || (await isJobCanceled(job.id))) {
      throw createCancelError();
    }
    await waitMs(poll < 15 ? 400 : 600);
    let stResp = await fetchWithTimeout(
      `/api/media/upload/status/${encodeURIComponent(completeData.jobId)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      },
      12000
    );
    if (stResp.status === 401) {
      token = await getValidIdToken(job, true);
      stResp = await fetchWithTimeout(
        `/api/media/upload/status/${encodeURIComponent(completeData.jobId)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal,
        },
        12000
      );
    }
    if (!stResp.ok) throw new Error('Erreur vérification traitement vidéo.');
    const st = await stResp.json();
    if (st.status === 'done' && st.url) {
      return {
        url: st.url,
        thumbnailUrl: st.thumbnailUrl || '',
        durationSeconds:
          typeof st.durationSeconds === 'number' ? st.durationSeconds : undefined,
      };
    }
    if (st.status === 'error') throw new Error(st.error || 'Échec traitement vidéo.');
  }
  throw new Error('Délai dépassé lors de la finalisation vidéo.');
}

async function stageBlobSw(blob, mediaKind, mimeType, fileExtension, job, signal) {
  let token = await getValidIdToken(job, false);
  let initResp = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    initResp = await fetchWithTimeout(
      '/api/media/upload/init',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          mediaKind,
          mimeType,
          fileExtension,
          totalBytes: blob.size,
          compressVideo: false,
          generateThumbnail: false,
          maxDurationSeconds: 0,
        }),
        signal,
      },
      15000
    );
    if (initResp.status === 401 && attempt === 1) {
      token = await getValidIdToken(job, true);
      continue;
    }
    break;
  }
  if (!initResp || !initResp.ok) {
    throw new Error(`Impossible d'initialiser la fusion (${initResp ? initResp.status : 'réseau'}).`);
  }
  const initData = await initResp.json();
  const uploadId = initData.uploadId;
  const chunkSize = Math.max(
    512 * 1024,
    Math.min(SW_CHUNK_SIZE, initData.chunkSize || SW_CHUNK_SIZE)
  );
  const chunks = [];
  for (let offset = 0; offset < blob.size; offset += chunkSize) {
    chunks.push({ offset, end: Math.min(blob.size, offset + chunkSize) });
  }
  let nextIdx = 0;
  const workerCount = Math.min(3, chunks.length);
  const runWorker = async () => {
    while (true) {
      if (signal?.aborted || (await isJobCanceled(job.id))) throw createCancelError();
      const myIdx = nextIdx;
      nextIdx += 1;
      if (myIdx >= chunks.length) return;
      const { offset, end } = chunks[myIdx];
      const slice = blob.slice(offset, end);
      let ok = false;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        const resp = await fetchWithTimeout(
          `/api/media/upload/chunk?uploadId=${encodeURIComponent(uploadId)}&offset=${offset}`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/octet-stream',
            },
            body: slice,
            signal,
          },
          25000
        );
        if (resp.ok) {
          ok = true;
          break;
        }
        if (resp.status === 401 && attempt < 3) {
          token = await getValidIdToken(job, true);
          continue;
        }
        if (resp.status < 500 && resp.status !== 429) {
          throw new Error(`Échec segment fusion (${resp.status}).`);
        }
        await waitMs(400 * attempt);
      }
      if (!ok) throw new Error('Connexion interrompue pendant la fusion.');
    }
  };
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return uploadId;
}

async function mergeStoryMediaSw(job, signal, onProgress) {
  const baseType = job.videoBlob ? 'video' : 'image';
  const baseBlob = job.videoBlob || job.imageBlob;
  const baseMime = job.videoBlob
    ? job.videoMimeType || 'video/mp4'
    : job.imageMimeType || 'image/webp';
  if (!baseBlob || !job.audioBlob) {
    throw new Error('Fichiers manquants pour la fusion audio.');
  }
  if (typeof onProgress === 'function') {
    await onProgress(25, 'Envoi des médias pour fusion musicale...');
  }
  const [baseUploadId, audioUploadId] = await Promise.all([
    stageBlobSw(baseBlob, baseType, baseMime, '', job, signal),
    stageBlobSw(
      job.audioBlob,
      'audio',
      job.audioMimeType || 'audio/mpeg',
      job.audioFileExtension || 'mp3',
      job,
      signal
    ),
  ]);
  if (typeof onProgress === 'function') {
    await onProgress(70, 'Fusion de la musique en arrière-plan...');
  }
  let token = await getValidIdToken(job, false);
  let mergeResp = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    mergeResp = await fetchWithTimeout(
      '/api/media/story/merge',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          baseUploadId,
          audioUploadId,
          baseType,
          audioStartSeconds: Number(job.audioStartSeconds || 0),
          audioMixMode: job.audioMixMode === 'mix' ? 'mix' : 'replace',
          photoDurationSeconds: Number(job.photoStoryDurationSeconds || 0),
        }),
        signal,
      },
      35000
    );
    if (mergeResp.status === 401 && attempt === 1) {
      token = await getValidIdToken(job, true);
      continue;
    }
    break;
  }
  if (!mergeResp || !mergeResp.ok) {
    throw new Error(`Impossible de fusionner la musique (${mergeResp ? mergeResp.status : 'réseau'}).`);
  }
  const mergeData = await mergeResp.json();
  if (mergeData.status === 'done' && mergeData.url) {
    return {
      url: mergeData.url,
      thumbnailUrl: mergeData.thumbnailUrl || '',
      durationSeconds:
        typeof mergeData.durationSeconds === 'number' ? mergeData.durationSeconds : undefined,
    };
  }
  for (let poll = 0; poll < 320; poll += 1) {
    if (signal?.aborted || (await isJobCanceled(job.id))) throw createCancelError();
    await waitMs(poll < 15 ? 400 : 600);
    let stResp = await fetchWithTimeout(
      `/api/media/upload/status/${encodeURIComponent(mergeData.jobId)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      },
      12000
    );
    if (stResp.status === 401) {
      token = await getValidIdToken(job, true);
      stResp = await fetchWithTimeout(
        `/api/media/upload/status/${encodeURIComponent(mergeData.jobId)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal,
        },
        12000
      );
    }
    if (!stResp.ok) throw new Error('Erreur vérification fusion musicale.');
    const st = await stResp.json();
    if (st.status === 'done' && st.url) {
      return {
        url: st.url,
        thumbnailUrl: st.thumbnailUrl || '',
        durationSeconds: typeof st.durationSeconds === 'number' ? st.durationSeconds : undefined,
      };
    }
    if (st.status === 'error') throw new Error(st.error || 'Échec fusion musicale.');
  }
  throw new Error('Délai dépassé lors de la fusion musicale.');
}

async function uploadToFirebaseStorageSw(blob, mimeType, folder, job, signal, onProgress) {
  if (signal?.aborted || (await isJobCanceled(job.id))) {
    throw createCancelError();
  }
  const contentType = mimeType || (folder === 'videos' ? 'video/mp4' : 'image/webp');
  if (swFirebaseStorageUnavailable) {
    return uploadToServerFallbackSw(blob, contentType, folder, job, signal, onProgress);
  }
  const bucket =
    (job.firebaseConfig && job.firebaseConfig.storageBucket) ||
    'gen-lang-client-0987257069.firebasestorage.app';
  const authorUid = (job.payload && job.payload.authorUid) || 'anonymous';
  const ext = inferExtFromMimeSw(mimeType, folder === 'videos' ? 'mp4' : 'webp');
  const rand = Math.random().toString(36).slice(2, 10);
  const objectPath =
    (folder === 'videos' && job.uploadObjectPath) ||
    `${folder}/${authorUid}/${Date.now()}_${rand}.${ext}`;

  let token = await getValidIdToken(job, false);

  try {
    // Use chunked resumable upload for larger blobs (> 2 Mo) so background sync never loses progress
    if (folder === 'videos' && blob.size > SW_CHUNK_SIZE) {
      let sessionUrl = job.uploadSessionUrl || '';
      let offset = Number(job.uploadedOffset || 0);

      if (!sessionUrl) {
        const initUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o?uploadType=resumable&name=${encodeURIComponent(objectPath)}`;
        for (let initAttempt = 1; initAttempt <= 2; initAttempt += 1) {
          const initResp = await fetchWithTimeout(
            initUrl,
            {
              method: 'POST',
              headers: {
                Authorization: `Firebase ${token}`,
                'Content-Type': 'application/json; charset=UTF-8',
                'X-Upload-Content-Type': contentType,
                'X-Upload-Content-Length': String(blob.size),
              },
              body: JSON.stringify({
                name: objectPath,
                contentType,
                cacheControl: 'public,max-age=31536000',
              }),
              signal,
            },
            20000
          );
          if (isBucketMissingSwStatus(initResp.status)) {
            swFirebaseStorageUnavailable = true;
            throw new Error(`Firebase Storage bucket unavailable (${initResp.status})`);
          }
          if (initResp.status === 401 && initAttempt === 1) {
            token = await getValidIdToken(job, true);
            continue;
          }
          if (initResp.ok) {
            sessionUrl = initResp.headers.get('location') || '';
            if (sessionUrl) {
              job.uploadSessionUrl = sessionUrl;
              job.uploadObjectPath = objectPath;
              job.uploadedOffset = 0;
              offset = 0;
              await putJob(job);
            }
          }
          break;
        }
      }

      if (sessionUrl) {
        while (offset < blob.size) {
          if (signal?.aborted || (await isJobCanceled(job.id))) {
            throw createCancelError();
          }
          const end = Math.min(blob.size - 1, offset + SW_CHUNK_SIZE - 1);
          const slice = blob.slice(offset, end + 1);

          let chunkSettled = false;
          for (let attempt = 1; attempt <= 3; attempt += 1) {
            if (signal?.aborted || (await isJobCanceled(job.id))) {
              throw createCancelError();
            }
            const resp = await fetchWithTimeout(
              sessionUrl,
              {
                method: 'PUT',
                headers: {
                  'Content-Range': `bytes ${offset}-${end}/${blob.size}`,
                },
                body: slice,
                signal,
              },
              30000
            );

            if (resp.status === 200 || resp.status === 201) {
              const data = await resp.json();
              job.uploadSessionUrl = '';
              job.uploadedOffset = blob.size;
              await putJob(job);
              return { url: buildDownloadUrlFromMetadata(bucket, objectPath, data) };
            }

            if (resp.status === 308) {
              const rangeHdr = resp.headers.get('range');
              const rangeMatch = rangeHdr ? /bytes=0-(\d+)/i.exec(rangeHdr) : null;
              offset = rangeMatch ? Number.parseInt(rangeMatch[1], 10) + 1 : end + 1;
              job.uploadedOffset = offset;
              await putJob(job);
              if (typeof onProgress === 'function') {
                const pct = Math.min(97, Math.max(10, Math.round((offset / blob.size) * 96)));
                await onProgress(pct, `Envoi Firebase Storage (${pct}%)...`);
              }
              chunkSettled = true;
              break;
            }

            if (resp.status === 404 || resp.status === 410) {
              // Session expired -> clear and fall back cleanly
              job.uploadSessionUrl = '';
              job.uploadedOffset = 0;
              await putJob(job);
              break;
            }

            if ((resp.status >= 500 || resp.status === 429) && attempt < 3) {
              await waitMs(700 * attempt);
              continue;
            }
            throw new Error(`Échec segment Firebase Storage (${resp.status}).`);
          }

          if (!chunkSettled) {
            break;
          }
        }
      }
    }

    // Standard single-POST upload (small blobs <= 2 Mo or if resumable session header was unavailable)
    const uploadUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o?uploadType=media&name=${encodeURIComponent(objectPath)}`;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      if (signal?.aborted || (await isJobCanceled(job.id))) {
        throw createCancelError();
      }
      if (typeof onProgress === 'function') {
        await onProgress(folder === 'videos' ? Math.max(45, job.percent || 45) : 70, 'Envoi en arrière-plan...');
      }
      const resp = await fetchWithTimeout(
        uploadUrl,
        {
          method: 'POST',
          headers: {
            Authorization: `Firebase ${token}`,
            'Content-Type': contentType,
          },
          body: blob,
          signal,
        },
        20000
      );
      if (isBucketMissingSwStatus(resp.status)) {
        swFirebaseStorageUnavailable = true;
        throw new Error(`Firebase Storage bucket unavailable (${resp.status})`);
      }
      if (resp.status === 401 && attempt < 2) {
        token = await getValidIdToken(job, true);
        continue;
      }
      if ((resp.status >= 500 || resp.status === 429) && attempt < 2) {
        await waitMs(700 * attempt);
        continue;
      }
      if (!resp.ok) {
        const errBody = await resp.json().catch(() => ({}));
        const msg =
          (errBody && errBody.error && errBody.error.message) ||
          errBody.error ||
          `Échec Firebase Storage (${resp.status}).`;
        const err = new Error(msg);
        err.status = resp.status;
        if (resp.status >= 500 || resp.status === 429) {
          err.isRetryableNetwork = true;
        }
        throw err;
      }
      const data = await resp.json();
      return { url: buildDownloadUrlFromMetadata(bucket, objectPath, data) };
    }
    throw new Error("Impossible d'envoyer le fichier vers Firebase Storage.");
  } catch (err) {
    if ((err && (err.name === 'AbortError' || err.isCanceled)) || signal?.aborted) {
      if (await isJobCanceled(job.id)) {
        throw createCancelError();
      }
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw err;
    }
    // Online fallback to authenticated server relay so background uploads never stall
    return uploadToServerFallbackSw(blob, contentType, folder, job, signal, onProgress);
  }
}

function sanitizeUrlForFirestoreSw(rawUrl) {
  const clean = String(rawUrl || '').trim().slice(0, 1000);
  if (!clean) return '';
  if (clean.startsWith('/api/media/')) {
    const withoutQuery = clean.split('?')[0];
    return /^\/api\/media\/[a-f0-9-]+\.(webp|jpg|png|webm|mp4)$/i.test(withoutQuery)
      ? withoutQuery
      : '';
  }
  if (clean.startsWith('https://')) return clean;
  if (clean.startsWith('http://') && !clean.includes('localhost') && !clean.includes('127.0.0.1')) {
    return 'https://' + clean.slice(7);
  }
  return '';
}

// --- Firestore REST :commit with REQUEST_TIME ---
function buildFirestoreFields(job) {
  const p = job.payload || {};
  if (job.kind === 'video') {
    const steps = Array.isArray(p.steps)
      ? p.steps.map((s) => String(s || '').trim().slice(0, 160)).filter(Boolean).slice(0, 6)
      : [];
    const rawAuthor = String(p.authorName || '').trim().slice(0, 80);
    const safeAuthor = rawAuthor.length >= 2 ? rawAuthor : 'Technicien FJ';
    const rawCity = String(p.city || '').trim().slice(0, 50);
    const safeCity = rawCity.length >= 2 ? rawCity : 'Bertoua';
    const rawCategory = String(p.category || '').trim().slice(0, 50);
    const safeCategory = rawCategory.length >= 2 ? rawCategory : 'Électricité';
    const rawTitle = String(p.title || '').trim().slice(0, 120);
    const safeTitle = rawTitle.length >= 2 ? rawTitle : `Démonstration ${safeCategory} · ${safeCity}`;
    const safeDurationSeconds = Math.min(60, Math.max(0, Math.round(Number(job.durationSeconds || 0))));
    return {
      authorUid: { stringValue: String(p.authorUid || '') },
      authorName: { stringValue: safeAuthor },
      authorAvatarUrl: { stringValue: sanitizeUrlForFirestoreSw(p.authorAvatarUrl) },
      whatsappPhone: { stringValue: String(p.whatsappPhone || '').slice(0, 30) },
      title: { stringValue: safeTitle },
      city: { stringValue: safeCity },
      category: { stringValue: safeCategory },
      duration: { stringValue: String(p.duration || '00:30').slice(0, 15) },
      durationSeconds: { integerValue: String(safeDurationSeconds) },
      summary: { stringValue: String(p.summary || '').trim().slice(0, 1500) },
      steps: {
        arrayValue: {
          values: steps.map((s) => ({ stringValue: s })),
        },
      },
      mediaType: { stringValue: 'video' },
      postKind: { stringValue: 'video' },
      videoUrl: { stringValue: sanitizeUrlForFirestoreSw(job.uploadedVideoUrl) },
      thumbnailUrl: { stringValue: sanitizeUrlForFirestoreSw(job.uploadedThumbnailUrl) },
      accentColor: { stringValue: String(p.accentColor || '#2563EB').slice(0, 20) },
      viewsCount: { integerValue: '0' },
      sharesCount: { integerValue: '0' },
    };
  }

  let mediaType = 'text';
  let mediaUrl = '';
  let thumbnailUrl = '';
  if (job.audioBlob || job.videoBlob || job.uploadedVideoUrl) {
    mediaType = 'video';
    mediaUrl = sanitizeUrlForFirestoreSw(job.uploadedVideoUrl);
    thumbnailUrl = sanitizeUrlForFirestoreSw(job.uploadedThumbnailUrl);
  } else if (job.imageBlob || job.uploadedImageUrl) {
    mediaType = 'image';
    mediaUrl = sanitizeUrlForFirestoreSw(job.uploadedImageUrl);
  }

  const rawAuthor = String(p.authorName || '').trim().slice(0, 80);
  const safeAuthor = rawAuthor.length >= 2 ? rawAuthor : 'Membre FJ';
  const rawCity = String(p.city || '').trim().slice(0, 50);
  const safeCity = rawCity.length >= 2 ? rawCity : 'Bertoua';
  const rawCategory = String(p.category || '').trim().slice(0, 50);
  const safeCategory = rawCategory.length >= 2 ? rawCategory : 'Électricité';
  const rawTitle = String(p.title || '').trim().slice(0, 100);
  const safeTitle = rawTitle.length >= 2 ? rawTitle : `Statut ${safeCategory}`;
  const rawCaption = String(p.caption || '').trim().slice(0, 300);
  const safeCaption = rawCaption.length >= 4 ? rawCaption : `${safeTitle} (${safeCity})`.slice(0, 300);
  const rawAccent = String(p.accentColor || '#2563EB').trim().slice(0, 20);
  const safeAccent = rawAccent.length >= 3 ? rawAccent : '#2563EB';
  const safeDurationSeconds = Math.min(60, Math.max(0, Math.round(Number(job.durationSeconds || 0))));

  return {
    authorUid: { stringValue: String(p.authorUid || '') },
    authorName: { stringValue: safeAuthor },
    authorAvatarUrl: { stringValue: sanitizeUrlForFirestoreSw(p.authorAvatarUrl) },
    city: { stringValue: safeCity },
    category: { stringValue: safeCategory },
    title: { stringValue: safeTitle },
    caption: { stringValue: safeCaption },
    accentColor: { stringValue: safeAccent },
    mediaType: { stringValue: mediaType },
    mediaUrl: { stringValue: mediaUrl },
    thumbnailUrl: { stringValue: thumbnailUrl },
    durationSeconds: { integerValue: String(safeDurationSeconds) },
  };
}

async function commitJobToFirestore(job, signal) {
  if (signal?.aborted || (await isJobCanceled(job.id))) {
    throw createCancelError();
  }
  const { projectId, firestoreDatabaseId } = job.firebaseConfig || {};
  if (!projectId || !firestoreDatabaseId || !job.docId) {
    throw new Error('Configuration Firestore manquante pour la synchronisation.');
  }
  if (job.kind === 'video' && !sanitizeUrlForFirestoreSw(job.uploadedVideoUrl)) {
    throw new Error('La vidéo est requise avant la publication.');
  }
  const collectionName = job.kind === 'video' ? 'videos' : 'stories';
  const docName = `projects/${projectId}/databases/${firestoreDatabaseId}/documents/${collectionName}/${job.docId}`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents:commit`;

  const body = JSON.stringify({
    writes: [
      {
        update: {
          name: docName,
          fields: buildFirestoreFields(job),
        },
        currentDocument: { exists: false },
        updateTransforms: [
          {
            fieldPath: 'createdAt',
            setToServerValue: 'REQUEST_TIME',
          },
        ],
      },
    ],
  });

  let token = await getValidIdToken(job, false);
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    if (signal?.aborted || (await isJobCanceled(job.id))) {
      throw createCancelError();
    }
    const resp = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body,
      signal,
    });

    if (resp.status === 401 && attempt === 1) {
      token = await getValidIdToken(job, true);
      continue;
    }

    if (resp.status === 409) {
      // Document already committed by foreground tab — zero duplicates!
      return;
    }

    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      if (text.includes('ALREADY_EXISTS')) return;
      const err = new Error(`Firestore (${resp.status}): ${text.slice(0, 180)}`);
      err.status = resp.status;
      if (resp.status >= 500 || resp.status === 429) {
        err.isRetryableNetwork = true;
      }
      throw err;
    }
    return;
  }
}

async function notifyDoneIfBackgrounded(job) {
  try {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const hasVisibleClient = clients.some((c) => c.visibilityState === 'visible');
    if (hasVisibleClient || !self.registration || Notification.permission !== 'granted') {
      return;
    }
    const label =
      job.kind === 'video'
        ? `Votre vidéo « ${(job.payload && job.payload.title) || 'Démonstration'} » est publiée !`
        : `Votre statut « ${(job.payload && job.payload.title) || 'Statut 24 h'} » est publié !`;
    await self.registration.showNotification('FJ Cameroun', {
      body: label,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: `fj-pub-${job.id}`,
      data: { url: job.kind === 'video' ? '/?tab=videos' : '/' },
    });
  } catch {
    // Notifications are optional; ignore permission/OS errors
  }
}

async function processSingleJob(initialJob) {
  if (await isJobCanceled(initialJob.id)) return;
  const fresh = await getJob(initialJob.id);
  if (!fresh || fresh.status === 'done') return;

  const abortController = new AbortController();
  const state = { controller: abortController, uploadId: '', token: '' };
  activeJobStates.set(fresh.id, state);

  const job = { ...fresh, status: 'uploading' };
  const updateProgress = async (percent, statusText) => {
    if (abortController.signal.aborted || (await isJobCanceled(job.id))) {
      throw createCancelError();
    }
    job.percent = Math.max(job.percent || 0, Math.min(99, percent));
    if (statusText) job.statusText = statusText;
    await putJob(job);
    await broadcastUpdate({
      type: 'JOB_PROGRESS',
      jobId: job.id,
      kind: job.kind,
      title: (job.payload && job.payload.title) || '',
      percent: job.percent,
      statusText: job.statusText,
      status: 'uploading',
    });
  };

  try {
    await updateProgress(job.percent || 5, 'Reprise de la publication en arrière-plan...');

    if (job.audioBlob && (job.imageBlob || job.videoBlob) && !job.uploadedVideoUrl) {
      const mergedRes = await mergeStoryMediaSw(job, abortController.signal, updateProgress);
      job.uploadedVideoUrl = mergedRes.url;
      if (mergedRes.thumbnailUrl) {
        job.uploadedThumbnailUrl = mergedRes.thumbnailUrl;
      }
      if (mergedRes.durationSeconds && mergedRes.durationSeconds > 0) {
        job.durationSeconds = Math.min(60, Math.round(mergedRes.durationSeconds));
      }
      job.videoBlob = null;
      job.imageBlob = null;
      job.audioBlob = null;
      job.thumbnailBlob = null;
      await updateProgress(99, 'Enregistrement sur Firestore...');
    } else {
      if (job.thumbnailBlob && !job.uploadedThumbnailUrl) {
        const thumbRes = await uploadToFirebaseStorageSw(
          job.thumbnailBlob,
          job.thumbnailMimeType || 'image/webp',
          'thumbnails',
          job,
          abortController.signal
        );
        job.uploadedThumbnailUrl = thumbRes.url;
        if (abortController.signal.aborted || (await isJobCanceled(job.id))) {
          throw createCancelError();
        }
        await putJob(job);
      }

      if (job.imageBlob && !job.uploadedImageUrl) {
        const imgRes = await uploadToFirebaseStorageSw(
          job.imageBlob,
          job.imageMimeType || 'image/webp',
          'images',
          job,
          abortController.signal,
          updateProgress
        );
        job.uploadedImageUrl = imgRes.url;
        await updateProgress(95, 'Photo envoyée, enregistrement...');
      }

      if (job.videoBlob && !job.uploadedVideoUrl) {
        const vidRes = await uploadToFirebaseStorageSw(
          job.videoBlob,
          job.videoMimeType || 'video/mp4',
          'videos',
          job,
          abortController.signal,
          updateProgress
        );
        job.uploadedVideoUrl = vidRes.url;
        if (vidRes.thumbnailUrl && !job.uploadedThumbnailUrl) {
          job.uploadedThumbnailUrl = vidRes.thumbnailUrl;
        }
        if (vidRes.durationSeconds && vidRes.durationSeconds > 0 && (!job.durationSeconds || job.durationSeconds <= 0)) {
          job.durationSeconds = Math.min(60, Math.round(vidRes.durationSeconds));
        }
        await updateProgress(99, 'Enregistrement sur Firestore...');
      }
    }

    await updateProgress(99, 'Publication sur FJ Cameroun...');
    await commitJobToFirestore(job, abortController.signal);

    if (abortController.signal.aborted || (await isJobCanceled(job.id))) {
      await deleteJob(job.id).catch(() => {});
      return;
    }

    job.status = 'done';
    job.percent = 100;
    job.statusText = job.kind === 'video' ? 'Vidéo publiée !' : 'Statut publié (24 h) !';
    // Free binary blobs once persisted cleanly
    job.videoBlob = null;
    job.thumbnailBlob = null;
    job.imageBlob = null;
    job.audioBlob = null;
    await putJob(job);

    await broadcastUpdate({
      type: 'JOB_DONE',
      jobId: job.id,
      kind: job.kind,
      title: (job.payload && job.payload.title) || '',
      percent: 100,
      statusText: job.statusText,
      status: 'done',
    });
    await notifyDoneIfBackgrounded(job);
  } catch (err) {
    if (
      (err && (err.name === 'AbortError' || err.isCanceled)) ||
      abortController.signal.aborted ||
      (await isJobCanceled(job.id))
    ) {
      await deleteJob(job.id).catch(() => {});
      return;
    }

    if (isNetworkFailure(err)) {
      job.status = 'queued';
      job.statusText = 'En attente de connexion (reprise auto)...';
      await putJob(job);
      await broadcastUpdate({
        type: 'JOB_QUEUED',
        jobId: job.id,
        kind: job.kind,
        title: (job.payload && job.payload.title) || '',
        percent: job.percent || 0,
        statusText: job.statusText,
        status: 'queued',
      });
      throw err; // Signal Background Sync API to retry automatically when online
    }

    job.status = 'error';
    job.statusText = 'Échec de publication';
    job.errorMessage = err && err.message ? err.message : 'Erreur lors de la publication.';
    await putJob(job);
    await broadcastUpdate({
      type: 'JOB_ERROR',
      jobId: job.id,
      kind: job.kind,
      title: (job.payload && job.payload.title) || '',
      percent: job.percent || 0,
      statusText: job.statusText,
      errorMessage: job.errorMessage,
      status: 'error',
    });
  } finally {
    if (activeJobStates.get(fresh.id) === state) {
      activeJobStates.delete(fresh.id);
    }
  }
}

async function processPublishQueue() {
  const jobs = await getAllJobs();
  const pending = jobs.filter((j) => j.status === 'queued' || j.status === 'uploading');
  for (const job of pending) {
    if (await isJobCanceled(job.id)) continue;
    if (typeof navigator !== 'undefined' && navigator.locks && navigator.locks.request) {
      await navigator.locks.request(`fj_publish_lock_${job.id}`, async () => {
        await processSingleJob(job);
      });
    } else {
      await processSingleJob(job);
    }
  }
}

self.addEventListener('sync', (event) => {
  if (event.tag === BG_SYNC_TAG) {
    event.waitUntil(processPublishQueue());
  }
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (data.type === 'CANCEL_PUBLISH_JOB' && typeof data.jobId === 'string') {
    canceledJobIds.add(data.jobId);
    const active = activeJobStates.get(data.jobId);
    if (active) {
      active.controller.abort();
    }
    event.waitUntil(deleteJob(data.jobId).catch(() => {}));
    return;
  }
  if (data.type === 'PROCESS_PUBLISH_QUEUE') {
    event.waitUntil(processPublishQueue().catch(() => {}));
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
          ? payload.title.trim().slice(0, 120)
          : 'FJ Cameroun';
      const body =
        typeof payload.body === 'string' && payload.body.trim()
          ? payload.body.trim().slice(0, 240)
          : 'Nouvelle activité sur votre compte FJ Cameroun.';
      const rawUrl = typeof payload.url === 'string' && payload.url.startsWith('/') ? payload.url : '/';
      const tag =
        typeof payload.tag === 'string' && payload.tag.trim()
          ? payload.tag.trim().slice(0, 96)
          : `fj-push-${payload.type || 'alert'}-${payload.relatedId || Date.now()}`;
      const forceShow = Boolean(payload.forceShow);

      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      const hasFocusedVisibleClient = windowClients.some(
        (c) => c.visibilityState === 'visible' && Boolean(c.focused)
      );

      // When app is closed, minimized, or unfocused, show native OS push notification immediately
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
  const targetUrl =
    typeof notifData.url === 'string' && notifData.url.startsWith('/') ? notifData.url : '/';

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
