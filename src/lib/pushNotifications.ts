import type { AppUser as User } from './supabase';
import { registerAppServiceWorker } from './serviceWorker';

export type WebPushPermission = NotificationPermission | 'unsupported';

export interface PushDispatchPayload {
  recipientUid: string;
  type: 'message' | 'service_request' | 'service_response' | 'video_comment';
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
  reason?: string;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function getWebPushPermission(): WebPushPermission {
  if (!isWebPushSupported()) return 'unsupported';
  return Notification.permission;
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
    const errBody = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || 'Service de notifications push indisponible.');
  }
  const data = (await resp.json()) as { publicKey?: string };
  if (!data.publicKey || typeof data.publicKey !== 'string') {
    throw new Error('Clé VAPID invalide.');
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
  if (!isWebPushSupported()) {
    return {
      ok: false,
      permission: 'unsupported',
      subscribed: false,
      reason: 'Votre navigateur ne prend pas encore en charge les notifications en arrière-plan.',
    };
  }

  let permission = Notification.permission;
  if (permission === 'default' && requestPermission) {
    try {
      permission = await Notification.requestPermission();
    } catch {
      permission = Notification.permission;
    }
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

  const reg = await registerAppServiceWorker();
  if (!reg) {
    return {
      ok: false,
      permission,
      subscribed: false,
      reason: 'Le service de notifications en arrière-plan est indisponible.',
    };
  }

  const publicKey = await fetchVapidPublicKey();
  const applicationServerKey = urlBase64ToUint8Array(publicKey);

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
  };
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
