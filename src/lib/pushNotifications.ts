import type { AppUser as User } from './supabase';
import { registerAppServiceWorker } from './serviceWorker';
import { isAppInstalledLocally } from './usePWAInstall';

export type WebPushPermission = NotificationPermission | 'unsupported';

const PUSH_DEVICE_ID_KEY = 'fj_push_device_id_v1';
const REENGAGEMENT_LOCAL_KEY = 'fj_reengagement_state_v1';
const REENGAGEMENT_VISIT_PING_KEY = 'fj_reengagement_visit_ping_v1';
const REENGAGEMENT_DB_NAME = 'fj_reengagement_db';
const REENGAGEMENT_DB_VERSION = 1;
const REENGAGEMENT_STORE = 'state';
const REENGAGEMENT_KEY = 'daily';
const VISIT_PING_MIN_INTERVAL_MS = 10 * 60 * 1000;

interface ReengagementLocalState {
  firstVisitAt: number;
  lastVisitAt: number;
  sentCount: number;
  lastSentAt: number;
  isConnected: boolean;
  isInstalled: boolean;
}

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

export function getOrCreatePushDeviceId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const existing = localStorage.getItem(PUSH_DEVICE_ID_KEY) || '';
    if (/^dev_[a-zA-Z0-9_-]{12,64}$/.test(existing)) {
      return existing;
    }
    const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-';
    const bytes = new Uint8Array(24);
    if (window.crypto?.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    let id = 'dev_';
    for (let i = 0; i < bytes.length; i += 1) {
      id += alphabet[bytes[i] % alphabet.length];
    }
    localStorage.setItem(PUSH_DEVICE_ID_KEY, id);
    return id;
  } catch {
    return '';
  }
}

function readLocalReengagementState(): ReengagementLocalState | null {
  try {
    const raw = localStorage.getItem(REENGAGEMENT_LOCAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ReengagementLocalState>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      firstVisitAt: Number(parsed.firstVisitAt || parsed.lastVisitAt || 0),
      lastVisitAt: Number(parsed.lastVisitAt || 0),
      sentCount: Math.max(0, Number(parsed.sentCount || 0)),
      lastSentAt: Number(parsed.lastSentAt || 0),
      isConnected: Boolean(parsed.isConnected),
      isInstalled: Boolean(parsed.isInstalled),
    };
  } catch {
    return null;
  }
}

function writeLocalReengagementState(state: ReengagementLocalState): void {
  try {
    localStorage.setItem(REENGAGEMENT_LOCAL_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

async function syncReengagementStateToDbAndSw(state: ReengagementLocalState): Promise<void> {
  if (typeof window !== 'undefined' && 'indexedDB' in window) {
    await new Promise<void>((resolve) => {
      try {
        const req = window.indexedDB.open(REENGAGEMENT_DB_NAME, REENGAGEMENT_DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(REENGAGEMENT_STORE)) {
            db.createObjectStore(REENGAGEMENT_STORE);
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(REENGAGEMENT_STORE)) {
            resolve();
            return;
          }
          const tx = db.transaction(REENGAGEMENT_STORE, 'readwrite');
          tx.objectStore(REENGAGEMENT_STORE).put(state, REENGAGEMENT_KEY);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        };
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  try {
    if ('serviceWorker' in navigator) {
      const reg = await registerAppServiceWorker();
      const target = reg?.active || navigator.serviceWorker.controller;
      target?.postMessage({ type: 'UPDATE_REENGAGEMENT_VISIT', state });
      const periodicSync = (reg as (ServiceWorkerRegistration & {
        periodicSync?: {
          register: (tag: string, options?: { minInterval?: number }) => Promise<void>;
        };
      }) | null)?.periodicSync;
      if (periodicSync && typeof periodicSync.register === 'function') {
        await periodicSync
          .register('fj-daily-reengagement', { minInterval: 24 * 60 * 60 * 1000 })
          .catch(() => {});
      }
    }
  } catch {
    // periodicSync is progressive enhancement only
  }
}

export async function recordAppVisitAndScheduleReengagement(
  user: User | null,
  forcePing = false
): Promise<void> {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  const prev = readLocalReengagementState();
  const isInstalled = isAppInstalledLocally();

  const nextState: ReengagementLocalState = {
    firstVisitAt: prev?.firstVisitAt && prev.firstVisitAt > 0 ? prev.firstVisitAt : now,
    lastVisitAt: now,
    sentCount: prev?.sentCount ?? 0,
    lastSentAt: prev?.lastSentAt ?? 0,
    isConnected: Boolean(user),
    isInstalled,
  };

  writeLocalReengagementState(nextState);
  await syncReengagementStateToDbAndSw(nextState);

  let shouldPing = forcePing || (prev ? prev.isInstalled !== isInstalled || prev.isConnected !== Boolean(user) : false);
  if (!shouldPing) {
    try {
      const lastPing = Number(localStorage.getItem(REENGAGEMENT_VISIT_PING_KEY) || '0');
      shouldPing = !lastPing || now - lastPing >= VISIT_PING_MIN_INTERVAL_MS;
    } catch {
      shouldPing = true;
    }
  }
  if (!shouldPing) return;

  const deviceId = getOrCreatePushDeviceId();
  if (!user && !deviceId) return;

  try {
    let endpoint = '';
    if (isWebPushSupported() && Notification.permission === 'granted') {
      const reg = await registerAppServiceWorker();
      const sub = await reg?.pushManager.getSubscription();
      endpoint = sub?.endpoint || '';
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (user) {
      const idToken = await user.getIdToken();
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
    }

    const resp = await fetch('/api/push/visit', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        deviceId,
        endpoint: endpoint || undefined,
        isInstalled,
      }),
    });
    if (resp.ok) {
      try {
        localStorage.setItem(REENGAGEMENT_VISIT_PING_KEY, String(now));
      } catch {
        // ignore storage errors
      }
    }
  } catch {
    // Visit sync is best-effort
  }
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
        renotify: true,
        silent: false,
        vibrate: [200, 100, 200],
        data: {
          url: params.url || '/?tab=compte&subtab=requests',
          type: params.type || 'message',
          relatedId: params.relatedId || '',
          senderUid: params.senderUid || '',
          senderName: params.senderName || '',
        },
      } as NotificationOptions & { renotify?: boolean; vibrate?: number[] });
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

async function waitForActiveServiceWorker(
  timeoutMs = 5000
): Promise<ServiceWorkerRegistration | null> {
  const reg = await registerAppServiceWorker();
  if (!reg) return null;
  if (reg.active) return reg;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return reg;

  try {
    const readyReg = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), timeoutMs)),
    ]);
    return readyReg || reg;
  } catch {
    return reg;
  }
}

export async function isBrowserPushSubscribed(user?: User | null): Promise<boolean> {
  if (!isWebPushSupported() || Notification.permission !== 'granted') {
    return false;
  }
  try {
    const reg = await waitForActiveServiceWorker(2500);
    if (!reg) return false;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return false;

    if (user) {
      try {
        const idToken = await user.getIdToken();
        if (idToken) {
          const resp = await fetch('/api/push/status', {
            method: 'GET',
            headers: { Authorization: `Bearer ${idToken}` },
            cache: 'no-store',
          });
          if (resp.ok) {
            const data = (await resp.json()) as { subscribed?: boolean };
            return Boolean(data.subscribed);
          }
        }
      } catch {
        // Fall back to local subscription check on transient network issues
      }
    }
    return true;
  } catch {
    return false;
  }
}

export async function ensureWebPushSubscribed(
  user: User | null,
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
    await recordAppVisitAndScheduleReengagement(user).catch(() => {});
    return {
      ok: true,
      permission: 'granted',
      subscribed: false,
      mode: 'realtime-local',
      reason: 'Notifications automatiques en temps réel actives.',
    };
  }

  const reg = await waitForActiveServiceWorker();
  if (!reg) {
    await recordAppVisitAndScheduleReengagement(user).catch(() => {});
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

    const deviceId = getOrCreatePushDeviceId();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (user) {
      const idToken = await user.getIdToken();
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
    }

    const subResp = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        deviceId,
        isInstalled: isAppInstalledLocally(),
        subscription: subscription.toJSON(),
      }),
    });

    if (!subResp.ok) {
      const errBody = (await subResp.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error || "Impossible d'enregistrer cet appareil pour les notifications.");
    }

    await recordAppVisitAndScheduleReengagement(user, true).catch(() => {});

    return {
      ok: true,
      permission: 'granted',
      subscribed: true,
      mode: 'web-push',
    };
  } catch (err) {
    await recordAppVisitAndScheduleReengagement(user).catch(() => {});
    const errMsg = err instanceof Error && err.message ? err.message : '';
    // Graceful fallback: browser system notifications work automatically via Supabase Realtime
    return {
      ok: true,
      permission: 'granted',
      subscribed: false,
      mode: 'realtime-local',
      reason:
        errMsg && errMsg !== 'Mode notifications directes actif.'
          ? errMsg
          : 'Alertes activées tant que l’application est ouverte. Les alertes en arrière-plan seront actives dès que le service push du serveur sera configuré.',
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

export async function sendTestPushNotification(user: User): Promise<{ mode: 'server-push' | 'local' }> {
  await ensureWebPushSubscribed(user, true);
  let idToken = await user.getIdToken();
  let resp = await fetch('/api/push/test', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });
  if (resp.status === 401) {
    idToken = await user.getIdToken(true);
    resp = await fetch('/api/push/test', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
  }
  if (resp.ok) {
    return { mode: 'server-push' };
  }
  const errBody = (await resp.json().catch(() => ({}))) as { error?: string };
  const shownLocally = await showLocalSystemNotification({
    title: 'FJ Cameroun · Notifications actives',
    body: 'Vos alertes en direct sont actives sur cet appareil.',
    tag: 'fj-local-test',
  });
  if (shownLocally && resp.status >= 500) {
    return { mode: 'local' };
  }
  throw new Error(errBody.error || "Impossible d'envoyer la notification de test.");
}

export function dispatchBackgroundPushNotification(
  user: User | null,
  payload: PushDispatchPayload
): void {
  if (!user || !payload.recipientUid || payload.recipientUid === user.uid) return;
  void (async () => {
    try {
      let idToken = await user.getIdToken();
      let resp = await fetch('/api/push/notify', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      if (resp.status === 401) {
        idToken = await user.getIdToken(true);
        resp = await fetch('/api/push/notify', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        });
      }
      if (!resp.ok) {
        console.warn('Push notify status:', resp.status);
      }
    } catch {
      // Background push delivery is best-effort and must never block writes
    }
  })();
}

export function dispatchBulkBackgroundPushNotifications(
  user: User | null,
  payloads: PushDispatchPayload[]
): void {
  if (!user || payloads.length === 0) return;
  const seenRecipients = new Set<string>();
  const uniquePayloads = payloads
    .filter((p) => {
      if (!p.recipientUid || p.recipientUid === user.uid || seenRecipients.has(p.recipientUid)) {
        return false;
      }
      seenRecipients.add(p.recipientUid);
      return true;
    })
    .slice(0, 25);

  for (const item of uniquePayloads) {
    dispatchBackgroundPushNotification(user, item);
  }
}

export interface AdminReengagementReport {
  ok: boolean;
  reason?: string;
  schemaOutdated?: boolean;
  totalSubscriptions: number;
  installedCount: number;
  eligible: number;
  connectedEligible: number;
  visitorEligible: number;
  connectedWaiting: number;
  visitorWaiting: number;
  checked: number;
  sent: number;
  failed: number;
  pruned: number;
  lastError?: string;
}

export async function runAdminReengagementCampaign(
  user: User,
  options?: { dryRun?: boolean; forceImmediate?: boolean }
): Promise<AdminReengagementReport> {
  let idToken = await user.getIdToken();
  const exec = (token: string) =>
    fetch('/api/push/reengagement', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        dryRun: Boolean(options?.dryRun),
        forceImmediate: Boolean(options?.forceImmediate),
      }),
    });

  let resp = await exec(idToken);
  if (resp.status === 401) {
    idToken = await user.getIdToken(true);
    resp = await exec(idToken);
  }
  const data = (await resp.json().catch(() => ({}))) as Partial<AdminReengagementReport> & {
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(data.error || 'Impossible de vérifier les rappels push.');
  }
  return {
    ok: Boolean(data.ok),
    reason: data.reason,
    schemaOutdated: Boolean(data.schemaOutdated),
    totalSubscriptions: Number(data.totalSubscriptions || 0),
    installedCount: Number(data.installedCount || 0),
    eligible: Number(data.eligible || 0),
    connectedEligible: Number(data.connectedEligible || 0),
    visitorEligible: Number(data.visitorEligible || 0),
    connectedWaiting: Number(data.connectedWaiting || 0),
    visitorWaiting: Number(data.visitorWaiting || 0),
    checked: Number(data.checked || 0),
    sent: Number(data.sent || 0),
    failed: Number(data.failed || 0),
    pruned: Number(data.pruned || 0),
    lastError: data.lastError,
  };
}

let lastFaviconBadgeCount = -1;
let baseFaviconImagePromise: Promise<HTMLImageElement | null> | null = null;

function loadBaseFaviconImage(): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (baseFaviconImagePromise) return baseFaviconImagePromise;
  baseFaviconImagePromise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = '/favicon-96x96.png';
  });
  return baseFaviconImagePromise;
}

async function updateTabFaviconBadge(count: number): Promise<void> {
  if (typeof document === 'undefined') return;
  if (lastFaviconBadgeCount === count) return;
  lastFaviconBadgeCount = count;

  const iconLink =
    document.querySelector<HTMLLinkElement>('link[rel="icon"][sizes="96x96"]') ||
    document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!iconLink) return;

  if (count <= 0) {
    iconLink.href = '/favicon-96x96.png';
    return;
  }

  try {
    const baseImg = await loadBaseFaviconImage();
    if (lastFaviconBadgeCount !== count) return;
    const size = 96;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (baseImg) {
      ctx.drawImage(baseImg, 0, 0, size, size);
    } else {
      ctx.fillStyle = '#0B1A36';
      ctx.fillRect(0, 0, size, size);
    }

    const label = count > 9 ? '9+' : String(count);
    const radius = label.length > 1 ? 25 : 22;
    const cx = size - radius - 2;
    const cy = radius + 2;

    ctx.beginPath();
    ctx.arc(cx, cy, radius + 3, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#DC2626';
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${label.length > 1 ? 24 : 28}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy + 1);

    iconLink.href = canvas.toDataURL('image/png');
  } catch {
    // Ignore canvas/DOM errors on restricted environments
  }
}

export async function syncAppIconBadge(
  unreadCount: number,
  options?: { ensureOsBadge?: boolean }
): Promise<void> {
  if (typeof window === 'undefined') return;
  const safeCount = Math.max(0, Math.floor(Number(unreadCount) || 0));

  void updateTabFaviconBadge(safeCount);

  try {
    const nav = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (safeCount > 0 && typeof nav.setAppBadge === 'function') {
      await nav.setAppBadge(safeCount).catch(() => {});
    } else if (safeCount === 0 && typeof nav.clearAppBadge === 'function') {
      await nav.clearAppBadge().catch(() => {});
    }
  } catch {
    // App Badging API is progressive enhancement (supported on installed PWAs on iOS/Desktop)
  }

  if ('indexedDB' in window) {
    await new Promise<void>((resolve) => {
      try {
        const req = window.indexedDB.open(REENGAGEMENT_DB_NAME, REENGAGEMENT_DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(REENGAGEMENT_STORE)) {
            db.createObjectStore(REENGAGEMENT_STORE);
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(REENGAGEMENT_STORE)) {
            resolve();
            return;
          }
          const tx = db.transaction(REENGAGEMENT_STORE, 'readwrite');
          tx.objectStore(REENGAGEMENT_STORE).put(safeCount, 'app_badge_count');
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        };
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  try {
    if ('serviceWorker' in navigator) {
      const payload = {
        type: 'SET_APP_BADGE',
        count: safeCount,
        ensureOsBadge: Boolean(options?.ensureOsBadge),
      };
      navigator.serviceWorker.controller?.postMessage(payload);
      const reg = await waitForActiveServiceWorker(2500);
      if (reg?.active && reg.active !== navigator.serviceWorker.controller) {
        reg.active.postMessage(payload);
      }
    }
  } catch {
    // ignore SW postMessage failures
  }
}



