import type { AppUser as User } from './supabase';
import { registerAppServiceWorker } from './serviceWorker';

export type WebPushPermission = NotificationPermission | 'unsupported';

export interface PushDispatchPayload {
  recipientUid: string;
  type:
    | 'message'
    | 'service_request'
    | 'service_response'
    | 'video_comment'
    | 'follow'
    | 'publication'
    | 'statut'
    | 'comment'
    | 'like'
    | 'review'
    | 'order'
    | 'quote';
  title: string;
  body: string;
  url?: string;
  tag?: string;
  relatedId?: string;
  senderName?: string;
}

export interface WebPushEnableResult {
  ok: boolean;
  permission: WebPushPermission;
  subscribed: boolean;
  mode?: 'web-push' | 'realtime-local';
  reason?: string;
}

export async function showLocalSystemNotification(params: {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  type?: string;
  relatedId?: string;
  senderUid?: string;
  senderName?: string;
}): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    Notification.permission !== 'granted'
  ) {
    return false;
  }

  const title = (params.title || 'FJ Cameroun').trim().slice(0, 120);
  const body = (params.body || 'Nouvelle activité sur FJ Cameroun.').trim().slice(0, 240);
  const tag = params.tag || `fj-local-${Date.now()}`;

  try {
    const reg = await registerAppServiceWorker();
    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(title, {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag,
        data: {
          url: params.url || '/?tab=compte&subtab=requests',
          type: params.type || 'message',
          relatedId: params.relatedId || '',
          senderUid: params.senderUid || '',
          senderName: params.senderName || '',
        },
      });
      return true;
    }
  } catch {
    // Fall back to window.Notification
  }

  try {
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag,
    });
    return true;
  } catch {
    return false;
  }
}

export function isNotificationPermissionSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function isWebPushSupported(): boolean {
  return (
    isNotificationPermissionSupported() &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function getWebPushPermission(): WebPushPermission {
  if (!isNotificationPermissionSupported()) return 'unsupported';
  return Notification.permission;
}

let inFlightPermissionRequest: Promise<WebPushPermission> | null = null;

export function requestSystemNotificationPermission(): Promise<WebPushPermission> {
  if (!isNotificationPermissionSupported()) {
    return Promise.resolve('unsupported');
  }
  if (Notification.permission !== 'default') {
    return Promise.resolve(Notification.permission);
  }
  if (inFlightPermissionRequest) {
    return inFlightPermissionRequest;
  }

  inFlightPermissionRequest = new Promise<WebPushPermission>((resolve) => {
    let settled = false;
    const done = (perm: NotificationPermission) => {
      if (settled) return;
      settled = true;
      inFlightPermissionRequest = null;
      resolve(perm);
    };

    try {
      const maybePromise = Notification.requestPermission((perm) => done(perm));
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(done).catch(() => done(Notification.permission));
      }
    } catch {
      done(Notification.permission);
    }
  });

  return inFlightPermissionRequest;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputBuffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(outputBuffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function fetchVapidPublicKey(): Promise<string> {
  const resp = await fetch('/api/push/vapid-public-key', { cache: 'no-store' });
  if (!resp.ok) {
    throw new Error('Mode notifications directes actif.');
  }
  const data = (await resp.json()) as { publicKey?: string };
  if (!data.publicKey || typeof data.publicKey !== 'string') {
    throw new Error('Mode notifications directes actif.');
  }
  return data.publicKey;
}

export async function isBrowserPushSubscribed(): Promise<boolean> {
  if (!isWebPushSupported() || Notification.permission !== 'granted') {
    return false;
  }
  try {
    const reg = await registerAppServiceWorker();
    if (!reg) return false;
    const sub = await reg.pushManager.getSubscription();
    return Boolean(sub);
  } catch {
    return false;
  }
}

export async function ensureWebPushSubscribed(
  user: User,
  requestPermission: boolean
): Promise<WebPushEnableResult> {
  if (!isNotificationPermissionSupported()) {
    return {
      ok: false,
      permission: 'unsupported',
      subscribed: false,
      reason: 'Votre navigateur ne prend pas encore en charge les notifications en arrière-plan.',
    };
  }

  let permission: WebPushPermission = Notification.permission;
  if (permission === 'default' && requestPermission) {
    permission = await requestSystemNotificationPermission();
  }

  if (permission === 'denied') {
    return {
      ok: false,
      permission: 'denied',
      subscribed: false,
      reason:
        'Les notifications sont bloquées dans les réglages de votre navigateur ou téléphone. Autorisez-les puis réessayez.',
    };
  }

  if (permission !== 'granted') {
    return {
      ok: false,
      permission,
      subscribed: false,
      reason: 'Autorisation de notification requise.',
    };
  }

  if (!isWebPushSupported()) {
    return {
      ok: true,
      permission: 'granted',
      subscribed: false,
      mode: 'realtime-local',
      reason: 'Notifications automatiques en temps réel actives.',
    };
  }

  const reg = await registerAppServiceWorker();
  if (!reg) {
    return {
      ok: true,
      permission: 'granted',
      subscribed: false,
      mode: 'realtime-local',
      reason: 'Alertes système activées en direct (tant que l’application est ouverte).',
    };
  }

  try {
    const publicKey = await fetchVapidPublicKey();
    const applicationServerKey = urlBase64ToUint8Array(publicKey);
    if (applicationServerKey.length !== 65 || applicationServerKey[0] !== 0x04) {
      throw new Error('Mode notifications directes actif.');
    }

    let subscription = await reg.pushManager.getSubscription();
    if (subscription) {
      const existingAppServerKey = subscription.options?.applicationServerKey;
      if (existingAppServerKey) {
        const existingBytes = new Uint8Array(existingAppServerKey);
        const mismatch =
          existingBytes.length !== applicationServerKey.length ||
          existingBytes.some((b, idx) => b !== applicationServerKey[idx]);
        if (mismatch) {
          await subscription.unsubscribe().catch(() => {});
          subscription = null;
        }
      }
    }

    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    }

    const idToken = await user.getIdToken();
    const subResp = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ subscription: subscription.toJSON() }),
    });

    if (!subResp.ok) {
      const errBody = (await subResp.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error || "Impossible d'enregistrer cet appareil pour les notifications.");
    }

    return {
      ok: true,
      permission: 'granted',
      subscribed: true,
      mode: 'web-push',
    };
  } catch {
    // Graceful fallback: browser system notifications work automatically via Supabase Realtime
    return {
      ok: true,
      permission: 'granted',
      subscribed: false,
      mode: 'realtime-local',
      reason: 'Notifications automatiques en temps réel actives.',
    };
  }
}

export async function disableWebPushSubscription(user: User | null): Promise<void> {
  if (!isWebPushSupported()) return;
  try {
    const reg = await registerAppServiceWorker();
    const subscription = await reg?.pushManager.getSubscription();
    const endpoint = subscription?.endpoint || '';
    if (subscription) {
      await subscription.unsubscribe().catch(() => {});
    }
    if (user) {
      const idToken = await user.getIdToken();
      await fetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ endpoint }),
      }).catch(() => {});
    }
  } catch {
    // ignore unsubscribe cleanup failures
  }
}

export async function sendTestPushNotification(user: User): Promise<void> {
  const idToken = await user.getIdToken();
  const resp = await fetch('/api/push/test', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });
  if (!resp.ok) {
    const shownLocally = await showLocalSystemNotification({
      title: 'FJ Cameroun · Notifications actives',
      body: 'Vos notifications en temps réel sont actives pour vos messages, publications et abonnements.',
      tag: 'fj-local-test',
    });
    if (shownLocally) {
      return;
    }
    const errBody = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || "Impossible d'envoyer la notification de test.");
  }
}

export function dispatchBackgroundPushNotification(
  user: User | null,
  payload: PushDispatchPayload
): void {
  if (!user || !payload.recipientUid || payload.recipientUid === user.uid) return;
  void (async () => {
    try {
      const idToken = await user.getIdToken();
      await fetch('/api/push/notify', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
    } catch {
      // Background push delivery is best-effort and must never block Firestore writes
    }
  })();
}
