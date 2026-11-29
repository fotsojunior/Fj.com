export const BG_SYNC_TAG = 'fj-publish-sync';
export const BG_BROADCAST_CHANNEL = 'fj-bg-publish';

const DB_NAME = 'fj_bg_sync_db';
const DB_VERSION = 1;
const STORE_NAME = 'publish_jobs';

export interface BgPublishJobRecord {
  id: string;
  docId: string;
  kind: 'video' | 'story';
  status: 'queued' | 'uploading' | 'done' | 'error';
  percent: number;
  statusText: string;
  errorMessage?: string;
  createdAtMs: number;
  updatedAtMs: number;
  firebaseConfig: {
    projectId: string;
    apiKey: string;
    firestoreDatabaseId: string;
    storageBucket?: string;
  };
  idToken: string;
  videoBlob: Blob | null;
  videoMimeType: string;
  thumbnailBlob: Blob | null;
  thumbnailMimeType: string;
  imageBlob: Blob | null;
  imageMimeType: string;
  audioBlob?: Blob | null;
  audioMimeType?: string;
  audioFileExtension?: string;
  audioStartSeconds?: number;
  audioMixMode?: 'replace' | 'mix';
  photoStoryDurationSeconds?: number;
  uploadedVideoUrl: string;
  uploadedThumbnailUrl: string;
  uploadedImageUrl: string;
  uploadSessionUrl?: string;
  uploadedOffset?: number;
  uploadObjectPath?: string;
  durationSeconds: number;
  payload: Record<string, unknown>;
}

export interface BgSyncBroadcastEvent {
  type: 'JOB_PROGRESS' | 'JOB_QUEUED' | 'JOB_DONE' | 'JOB_ERROR';
  jobId: string;
  kind: 'video' | 'story';
  title: string;
  percent: number;
  statusText: string;
  errorMessage?: string;
  status: 'queued' | 'uploading' | 'done' | 'error';
}

const IDB_TIMEOUT_MS = 4500;

function withTimeout<T>(promise: Promise<T>, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, IDB_TIMEOUT_MS);
    promise.then(
      (val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      }
    );
  });
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB non pris en charge'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Erreur IndexedDB'));
  });
}

export function generateFirestoreDocId(prefix: 'vid' | 'sto'): string {
  const rand = Math.random().toString(36).slice(2, 10).replace(/[^a-zA-Z0-9]/g, 'x');
  const time = Date.now().toString(36);
  return `${prefix}_${time}_${rand}`.slice(0, 64);
}

export async function saveBgPublishJob(job: BgPublishJobRecord): Promise<void> {
  await withTimeout(
    (async () => {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const req = tx.objectStore(STORE_NAME).put({ ...job, updatedAtMs: Date.now() });
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    })(),
    undefined
  );
}

export async function getBgPublishJob(id: string): Promise<BgPublishJobRecord | null> {
  return withTimeout(
    (async () => {
      const db = await openDb();
      return await new Promise<BgPublishJobRecord | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(id);
        req.onsuccess = () => resolve((req.result as BgPublishJobRecord) || null);
        req.onerror = () => reject(req.error);
      });
    })(),
    null
  );
}

export async function listBgPublishJobs(): Promise<BgPublishJobRecord[]> {
  return withTimeout(
    (async () => {
      const db = await openDb();
      return await new Promise<BgPublishJobRecord[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () =>
          resolve(Array.isArray(req.result) ? (req.result as BgPublishJobRecord[]) : []);
        req.onerror = () => reject(req.error);
      });
    })(),
    []
  );
}

export async function deleteBgPublishJob(id: string): Promise<void> {
  await withTimeout(
    (async () => {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const req = tx.objectStore(STORE_NAME).delete(id);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    })(),
    undefined
  );
}

export async function withBgJobLock<T>(jobId: string, fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request(`fj_publish_lock_${jobId}`, fn);
  }
  return fn();
}
