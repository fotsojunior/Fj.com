import { BG_BROADCAST_CHANNEL, BG_SYNC_TAG, type BgSyncBroadcastEvent } from './backgroundPublishDb';

interface SyncManagerLike {
  register: (tag: string) => Promise<void>;
}

type SwRegWithSync = ServiceWorkerRegistration & { sync?: SyncManagerLike };

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function registerAppServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve(null);
  }
  if (swRegistrationPromise) return swRegistrationPromise;

  const hadController = Boolean(navigator.serviceWorker.controller);
  let hasReloaded = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || hasReloaded) return;
    try {
      const lastReload = Number(sessionStorage.getItem('fj_sw_reload_at') || '0');
      if (Date.now() - lastReload < 15_000) return;
      sessionStorage.setItem('fj_sw_reload_at', String(Date.now()));
    } catch {
      // ignore storage failure
    }
    hasReloaded = true;
    window.location.reload();
  });

  swRegistrationPromise = navigator.serviceWorker
    .register('/sw.js', { scope: '/', updateViaCache: 'none' })
    .then((reg) => {
      if (reg.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
        });
      });
      void reg.update().catch(() => {});
      return reg;
    })
    .catch((err) => {
      console.warn('Enregistrement du Service Worker impossible:', err);
      return null;
    });

  return swRegistrationPromise;
}

export async function triggerBackgroundPublishSync(): Promise<boolean> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }
  try {
    const reg = (await navigator.serviceWorker.ready) as SwRegWithSync;
    if (reg.sync && typeof reg.sync.register === 'function') {
      await reg.sync.register(BG_SYNC_TAG);
      return true;
    }
    const target = reg.active || navigator.serviceWorker.controller;
    target?.postMessage({ type: 'PROCESS_PUBLISH_QUEUE' });
    return Boolean(target);
  } catch {
    try {
      navigator.serviceWorker.controller?.postMessage({ type: 'PROCESS_PUBLISH_QUEUE' });
    } catch {
      // ignore
    }
    return false;
  }
}

export async function notifyServiceWorkerCancelJob(jobId: string): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !jobId) {
    return;
  }
  const msg = { type: 'CANCEL_PUBLISH_JOB', jobId };
  try {
    navigator.serviceWorker.controller?.postMessage(msg);
  } catch {
    // ignore
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    reg.active?.postMessage(msg);
    reg.waiting?.postMessage(msg);
  } catch {
    // ignore
  }
}

export function subscribeBgSyncUpdates(
  onEvent: (event: BgSyncBroadcastEvent) => void
): () => void {
  const cleanups: Array<() => void> = [];

  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel(BG_BROADCAST_CHANNEL);
    const handler = (ev: MessageEvent<BgSyncBroadcastEvent>) => {
      if (ev.data && typeof ev.data.jobId === 'string') {
        onEvent(ev.data);
      }
    };
    channel.addEventListener('message', handler);
    cleanups.push(() => {
      channel.removeEventListener('message', handler);
      channel.close();
    });
  }

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    const swMsgHandler = (ev: MessageEvent<BgSyncBroadcastEvent>) => {
      if (ev.data && typeof ev.data.jobId === 'string') {
        onEvent(ev.data);
      }
    };
    navigator.serviceWorker.addEventListener('message', swMsgHandler);
    cleanups.push(() => navigator.serviceWorker.removeEventListener('message', swMsgHandler));
  }

  return () => {
    for (const fn of cleanups) fn();
  };
}
