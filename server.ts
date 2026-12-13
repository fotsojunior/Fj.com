import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import * as webpush from 'web-push';

const PORT = Number(process.env.PORT || 3000);
const PUSH_DATA_DIR = path.resolve(process.cwd(), 'data');
const VAPID_KEYS_PATH = path.resolve(PUSH_DATA_DIR, 'vapid-keys.json');
const PUSH_SUBS_PATH = path.resolve(PUSH_DATA_DIR, 'push-subscriptions.json');
fs.mkdirSync(PUSH_DATA_DIR, { recursive: true });

const SUPABASE_URL = (
  process.env.VITE_SUPABASE_URL || 'https://hhdzdearjolykebtuyul.supabase.co'
).replace(/\/+$/, '');
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_cMKlwo4n16Iag8M3wJdgSA_8xIN0gKO';

interface AuthenticatedRequest extends Request {
  authUid?: string;
}

const verifiedTokenCache = new Map<string, { uid: string; expiresAt: number }>();

function asyncHandler(
  fn: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void> | void
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function cacheVerifiedToken(tokenHash: string, uid: string): void {
  if (verifiedTokenCache.size > 500) {
    const now = Date.now();
    for (const [k, v] of verifiedTokenCache.entries()) {
      if (v.expiresAt <= now) verifiedTokenCache.delete(k);
    }
    if (verifiedTokenCache.size > 500) verifiedTokenCache.clear();
  }
  verifiedTokenCache.set(tokenHash, {
    uid,
    expiresAt: Date.now() + 4 * 60 * 1000,
  });
}

async function verifySupabaseAccessToken(accessToken: string): Promise<{ uid: string } | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !accessToken) return null;

  const tokenHash = crypto
    .createHash('sha256')
    .update(`sb:${accessToken}`)
    .digest('hex');
  const cached = verifiedTokenCache.get(tokenHash);
  if (cached && cached.expiresAt > Date.now()) {
    return { uid: cached.uid };
  }

  try {
    const resp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      id?: string;
      email?: string;
    };
    if (!data?.id) return null;
    cacheVerifiedToken(tokenHash, data.id);
    return { uid: data.id };
  } catch {
    return null;
  }
}

async function requireAppAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }

    const verified = await verifySupabaseAccessToken(token);
    if (!verified) {
      res.status(401).json({ error: 'Session invalide ou expirée.' });
      return;
    }
    req.authUid = verified.uid;
    next();
  } catch (err) {
    next(err);
  }
}

interface StoredPushSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  updatedAt: number;
  lastVisitAt?: number;
  retentionSentCount?: number;
  lastRetentionSentAt?: number | null;
  retentionActive?: boolean;
  appInstalled?: boolean;
}

const MAX_PUSH_SUBSCRIPTIONS_PER_USER = 10;
const REENGAGEMENT_DAILY_PHASE_COUNT = 3; // 1 notification/jour pendant 3 jours
const REENGAGEMENT_DAILY_INTERVAL_MS = 20 * 60 * 60 * 1000;
const REENGAGEMENT_WEEKLY_INTERVAL_ODD_MS = 68 * 60 * 60 * 1000;
const REENGAGEMENT_WEEKLY_INTERVAL_EVEN_MS = 92 * 60 * 60 * 1000;

function getReengagementRequiredIntervalMs(sentCount: number): number {
  if (sentCount < REENGAGEMENT_DAILY_PHASE_COUNT) {
    return REENGAGEMENT_DAILY_INTERVAL_MS;
  }
  return (sentCount - REENGAGEMENT_DAILY_PHASE_COUNT) % 2 === 0
    ? REENGAGEMENT_WEEKLY_INTERVAL_ODD_MS
    : REENGAGEMENT_WEEKLY_INTERVAL_EVEN_MS;
}

function getReengagementMessage(isConnected: boolean): { title: string; body: string } {
  if (isConnected) {
    return {
      title: 'FJ-Tech Cameroun',
      body: 'Téléchargez FJ-Tech pour bénéficier de nos fonctionnalités · Lien : https://www.fj-tech.cc',
    };
  }
  return {
    title: 'FJ-Tech Cameroun',
    body: 'Connectez-vous et téléchargez FJ-Tech pour bénéficier de nos fonctionnalités · Lien : https://www.fj-tech.cc',
  };
}
const ALLOWED_PUSH_TYPES = new Set([
  'message',
  'service_request',
  'service_response',
  'video_comment',
  'follow',
  'publication',
  'statut',
  'comment',
  'like',
  'review',
  'order',
  'quote',
  'reengagement',
]);
let vapidPublicKey = '';
const pushSubscriptionsByUid = new Map<string, StoredPushSubscription[]>();
let pushSaveChain: Promise<void> = Promise.resolve();
const pushNotifyBuckets = new Map<string, { count: number; resetAt: number }>();

function initVapidConfig(): void {
  const envPublic = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const rawSubject = (process.env.VAPID_SUBJECT || '').trim();
  const subject =
    rawSubject.startsWith('mailto:') || rawSubject.startsWith('https://')
      ? rawSubject
      : 'mailto:contact@fj-cameroun.cm';

  let publicKey = envPublic;
  let privateKey = envPrivate;

  if (!publicKey || !privateKey) {
    try {
      if (fs.existsSync(VAPID_KEYS_PATH)) {
        const parsed = JSON.parse(fs.readFileSync(VAPID_KEYS_PATH, 'utf-8')) as {
          publicKey?: string;
          privateKey?: string;
        };
        if (parsed.publicKey && parsed.privateKey) {
          publicKey = parsed.publicKey;
          privateKey = parsed.privateKey;
        }
      }
    } catch {
      // Regenerate below if unreadable
    }
  }

  if (!publicKey || !privateKey) {
    const generated = webpush.generateVAPIDKeys();
    publicKey = generated.publicKey;
    privateKey = generated.privateKey;
    try {
      fs.writeFileSync(
        VAPID_KEYS_PATH,
        JSON.stringify({ publicKey, privateKey, createdAt: Date.now() }, null, 2),
        { mode: 0o600 }
      );
    } catch (err) {
      console.error('Unable to persist generated VAPID keys:', err);
    }
  }

  webpush.setVapidDetails(subject, publicKey, privateKey);
  vapidPublicKey = publicKey;
}

function isPrivateOrDisallowedIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower.startsWith('::ffff:')) {
    return isPrivateOrDisallowedIp(lower.slice(7));
  }
  const version = net.isIP(lower);
  if (version === 4) {
    const parts = lower.split('.').map((n) => Number.parseInt(n, 10));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
      return true;
    }
    if (lower.startsWith('ff')) return true;
    return false;
  }
  return false;
}

const TRUSTED_PUSH_EXACT_HOSTS = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'web.push.apple.com',
]);

const TRUSTED_PUSH_HOST_SUFFIXES = [
  '.fcm.googleapis.com',
  '.push.services.mozilla.com',
  '.push.apple.com',
  '.notify.windows.com',
];

function stripControlChars(raw: unknown, maxLen = 240): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function isSafePushEndpoint(rawUrl: string): boolean {
  if (!rawUrl || rawUrl.length > 1500) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!host) return false;
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    if (net.isIP(host) && isPrivateOrDisallowedIp(host)) {
      return false;
    }
    if (
      !TRUSTED_PUSH_EXACT_HOSTS.has(host) &&
      !TRUSTED_PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isValidAnonymousDeviceId(raw: unknown): raw is string {
  return typeof raw === 'string' && /^dev_[a-zA-Z0-9_-]{12,64}$/.test(raw.trim());
}

async function resolveOptionalPushOwner(
  req: AuthenticatedRequest,
  deviceIdRaw: unknown
): Promise<{ ownerId: string; mode: 'authenticated' | 'device' } | null> {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (token) {
    const verified = await verifySupabaseAccessToken(token);
    if (verified) {
      return { ownerId: verified.uid, mode: 'authenticated' };
    }
  }
  if (isValidAnonymousDeviceId(deviceIdRaw)) {
    return { ownerId: deviceIdRaw.trim(), mode: 'device' };
  }
  return null;
}

function sanitizeNotificationPath(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return '/';
  const cleaned = stripControlChars(rawUrl, 240);
  if (
    cleaned === 'https://www.fj-tech.cc' ||
    cleaned === 'https://www.fj-tech.cc/' ||
    cleaned === 'https://fj-tech.cc' ||
    cleaned === 'https://fj-tech.cc/'
  ) {
    return 'https://www.fj-tech.cc/';
  }
  if (
    !cleaned.startsWith('/') ||
    cleaned.startsWith('//') ||
    cleaned.startsWith('/api/') ||
    cleaned === '/api' ||
    cleaned.includes('\\')
  ) {
    return '/';
  }
  return cleaned;
}

function loadPushSubscriptions(): void {
  try {
    if (!fs.existsSync(PUSH_SUBS_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(PUSH_SUBS_PATH, 'utf-8')) as Record<
      string,
      StoredPushSubscription[]
    >;
    if (!raw || typeof raw !== 'object') return;
    for (const [uid, list] of Object.entries(raw)) {
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(uid) || !Array.isArray(list)) continue;
      const valid = list
        .filter(
          (item) =>
            item &&
            typeof item.endpoint === 'string' &&
            isSafePushEndpoint(item.endpoint) &&
            typeof item.keys?.p256dh === 'string' &&
            typeof item.keys?.auth === 'string'
        )
        .slice(-MAX_PUSH_SUBSCRIPTIONS_PER_USER);
      if (valid.length > 0) {
        pushSubscriptionsByUid.set(uid, valid);
      }
    }
  } catch {
    // ignore corrupt subscription store
  }
}

function persistPushSubscriptions(): Promise<void> {
  const snapshot: Record<string, StoredPushSubscription[]> = {};
  for (const [uid, subs] of pushSubscriptionsByUid.entries()) {
    if (subs.length > 0) {
      snapshot[uid] = subs;
    }
  }
  pushSaveChain = pushSaveChain
    .then(async () => {
      const tmpPath = `${PUSH_SUBS_PATH}.tmp`;
      await fs.promises.writeFile(tmpPath, JSON.stringify(snapshot), { mode: 0o600 });
      await fs.promises.rename(tmpPath, PUSH_SUBS_PATH);
    })
    .catch((err) => {
      console.error('Failed to persist push subscriptions:', err);
    });
  return pushSaveChain;
}

async function deliverPushToUser(
  recipientUid: string,
  payload: Record<string, unknown>
): Promise<{ sent: number; pruned: number }> {
  const subs = pushSubscriptionsByUid.get(recipientUid);
  if (!subs || subs.length === 0) {
    return { sent: 0, pruned: 0 };
  }
  const serialized = JSON.stringify(payload);
  let sent = 0;
  const expiredEndpoints = new Set<string>();

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: sub.keys },
          serialized,
          { TTL: 86_400, urgency: 'high' }
        );
        sent += 1;
      } catch (err) {
        const statusCode = (err as { statusCode?: number } | null)?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          expiredEndpoints.add(sub.endpoint);
        }
      }
    })
  );

  if (expiredEndpoints.size > 0) {
    const remaining = subs.filter((s) => !expiredEndpoints.has(s.endpoint));
    if (remaining.length > 0) {
      pushSubscriptionsByUid.set(recipientUid, remaining);
    } else {
      pushSubscriptionsByUid.delete(recipientUid);
    }
    await persistPushSubscriptions();
  }

  return { sent, pruned: expiredEndpoints.size };
}

async function runServerDailyReengagement(): Promise<{
  checked: number;
  sent: number;
  pruned: number;
}> {
  if (!vapidPublicKey || pushSubscriptionsByUid.size === 0) {
    return { checked: 0, sent: 0, pruned: 0 };
  }

  const nowMs = Date.now();
  let checked = 0;
  let sent = 0;
  let pruned = 0;
  let dirty = false;

  for (const [uid, subs] of Array.from(pushSubscriptionsByUid.entries())) {
    const remaining: StoredPushSubscription[] = [];
    const isConnected = Boolean(uid && !uid.startsWith('dev_'));

    for (const sub of subs) {
      const sentCount = Math.max(0, Number(sub.retentionSentCount || 0));
      const anchorAt =
        sentCount === 0
          ? Number(sub.lastVisitAt || sub.updatedAt || nowMs)
          : Number(sub.lastRetentionSentAt || sub.lastVisitAt || sub.updatedAt || nowMs);
      const active = sub.retentionActive !== false && sub.appInstalled !== true;
      const requiredIntervalMs = getReengagementRequiredIntervalMs(sentCount);

      const isDue = active && nowMs - anchorAt >= requiredIntervalMs;

      if (!isDue) {
        remaining.push(sub);
        continue;
      }

      checked += 1;
      const msg = getReengagementMessage(isConnected);
      const nextCount = sentCount + 1;

      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: sub.keys },
          JSON.stringify({
            type: 'reengagement',
            title: msg.title,
            body: msg.body,
            url: 'https://www.fj-tech.cc/',
            tag: `fj-reengagement-${nextCount}`,
            forceShow: true,
          }),
          { TTL: 86_400, urgency: 'high' }
        );
        sent += 1;
        dirty = true;
        remaining.push({
          ...sub,
          retentionSentCount: nextCount,
          lastRetentionSentAt: nowMs,
          retentionActive: true,
        });
      } catch (err) {
        const statusCode = (err as { statusCode?: number } | null)?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          pruned += 1;
          dirty = true;
        } else {
          remaining.push(sub);
        }
      }
    }

    if (remaining.length > 0) {
      pushSubscriptionsByUid.set(uid, remaining);
    } else {
      pushSubscriptionsByUid.delete(uid);
    }
  }

  if (dirty) {
    await persistPushSubscriptions();
  }

  return { checked, sent, pruned };
}

async function startServer() {
  initVapidConfig();
  loadPushSubscriptions();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers & HTTPS enforcement (in production behind proxy)
  app.use((req: Request, res: Response, next: NextFunction) => {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const host = String(req.headers.host || '');
    const isLocalHost =
      host.startsWith('localhost') || host.startsWith('127.0.0.1') || host.startsWith('[::1]');

    if (
      process.env.NODE_ENV === 'production' &&
      forwardedProto === 'http' &&
      host &&
      !isLocalHost
    ) {
      res.redirect(301, `https://${host}${req.originalUrl}`);
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
    if (req.secure || forwardedProto === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // In-memory sliding-window anti-spam & abuse rate limiter for /api/*
  const apiRateBuckets = new Map<string, { count: number; resetAt: number }>();
  const analyticsCounters = new Map<string, number>();

  function createRateLimiter(maxRequests: number, windowMs: number) {
    return (req: Request, res: Response, next: NextFunction) => {
      const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
      const key = `${clientIp}:${req.path}`;
      const now = Date.now();
      const existing = apiRateBuckets.get(key);
      if (!existing || existing.resetAt <= now) {
        if (apiRateBuckets.size > 2000) {
          for (const [k, v] of apiRateBuckets.entries()) {
            if (v.resetAt <= now) apiRateBuckets.delete(k);
          }
        }
        apiRateBuckets.set(key, { count: 1, resetAt: now + windowMs });
        next();
        return;
      }
      existing.count += 1;
      if (existing.count > maxRequests) {
        const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
        res.setHeader('Retry-After', String(retrySec));
        res.status(429).json({
          error: `Trop de requêtes envoyées. Patientez ${retrySec} s avant de réessayer.`,
        });
        return;
      }
      next();
    };
  }

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      const originHeader = req.headers.origin;
      const hostHeader = String(req.headers.host || '').toLowerCase();
      if (typeof originHeader === 'string' && originHeader.trim() && hostHeader) {
        try {
          const parsedOrigin = new URL(originHeader);
          if (parsedOrigin.host.toLowerCase() !== hostHeader) {
            res.status(403).json({ error: 'Origine de requête non autorisée.' });
            return;
          }
        } catch {
          res.status(403).json({ error: 'Origine de requête invalide.' });
          return;
        }
      }
    }
    next();
  });

  app.use('/api', createRateLimiter(240, 60_000));

  // Consent-gated lightweight audience event endpoint (zero PII stored)
  const ALLOWED_ANALYTICS_EVENTS = new Set([
    'page_view',
    'city_search',
    'category_filter',
    'whatsapp_click',
    'chat_open',
    'service_request_submit',
    'shop_order_submit',
    'quote_submit',
    'profile_publish',
    'cta_click',
  ]);

  app.post(
    '/api/analytics/event',
    express.json({ limit: '4kb' }),
    (req: Request, res: Response) => {
      const body = req.body as { event?: unknown; meta?: Record<string, unknown> } | undefined;
      const eventName = typeof body?.event === 'string' ? body.event : '';
      if (!ALLOWED_ANALYTICS_EVENTS.has(eventName)) {
        res.status(400).json({ error: 'Événement non reconnu.' });
        return;
      }
      const cityTag =
        typeof body?.meta?.city === 'string'
          ? `:${body.meta.city.trim().slice(0, 32)}`
          : '';
      const counterKey = `${eventName}${cityTag}`;
      analyticsCounters.set(counterKey, (analyticsCounters.get(counterKey) || 0) + 1);
      res.status(204).end();
    }
  );

  // --- Real-Time Web Push Endpoints (delivered even when the app is closed) ---
  app.get('/api/push/vapid-public-key', (_req: Request, res: Response) => {
    if (!vapidPublicKey) {
      res.status(503).json({ error: 'Service de notifications push indisponible.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ publicKey: vapidPublicKey });
  });

  app.get('/api/push/status', requireAppAuth, (req: AuthenticatedRequest, res: Response) => {
    const subs = pushSubscriptionsByUid.get(req.authUid!) || [];
    res.json({ subscribed: subs.length > 0, deviceCount: subs.length });
  });

  app.post(
    '/api/push/subscribe',
    express.json({ limit: '16kb' }),
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const body = (req.body || {}) as {
        deviceId?: unknown;
        isInstalled?: unknown;
        subscription?: {
          endpoint?: unknown;
          keys?: { p256dh?: unknown; auth?: unknown };
        };
      };

      const owner = await resolveOptionalPushOwner(req, body.deviceId);
      if (!owner) {
        res.status(401).json({ error: 'Session ou identifiant appareil requis.' });
        return;
      }

      const sub = body.subscription;
      const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
      const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
      const auth = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';

      if (
        !isSafePushEndpoint(endpoint) ||
        p256dh.length < 16 ||
        p256dh.length > 512 ||
        auth.length < 8 ||
        auth.length > 256
      ) {
        res.status(400).json({ error: 'Abonnement de notification invalide.' });
        return;
      }

      const now = Date.now();
      const appInstalled = body.isInstalled === true;
      let previousRetention: Partial<StoredPushSubscription> | undefined;
      for (const [existingOwner, list] of Array.from(pushSubscriptionsByUid.entries())) {
        const match = list.find((item) => item.endpoint === endpoint);
        if (match) {
          previousRetention = match;
          if (existingOwner !== owner.ownerId) {
            const without = list.filter((item) => item.endpoint !== endpoint);
            if (without.length > 0) {
              pushSubscriptionsByUid.set(existingOwner, without);
            } else {
              pushSubscriptionsByUid.delete(existingOwner);
            }
          }
        }
      }

      const existing = pushSubscriptionsByUid.get(owner.ownerId) || [];
      const filtered = existing.filter((item) => item.endpoint !== endpoint);
      const sentCount = Math.max(0, Number(previousRetention?.retentionSentCount || 0));
      filtered.push({
        endpoint,
        keys: { p256dh, auth },
        updatedAt: now,
        lastVisitAt: now,
        retentionSentCount: sentCount,
        lastRetentionSentAt: previousRetention?.lastRetentionSentAt ?? null,
        retentionActive: !appInstalled,
        appInstalled,
      });
      const bounded = filtered.slice(-MAX_PUSH_SUBSCRIPTIONS_PER_USER);
      pushSubscriptionsByUid.set(owner.ownerId, bounded);
      await persistPushSubscriptions();

      res.status(200).json({ ok: true, mode: owner.mode, deviceCount: bounded.length });
    })
  );

  app.post(
    '/api/push/visit',
    express.json({ limit: '8kb' }),
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const body = (req.body || {}) as {
        deviceId?: unknown;
        endpoint?: unknown;
        isInstalled?: unknown;
      };
      const owner = await resolveOptionalPushOwner(req, body.deviceId);
      if (!owner) {
        res.status(400).json({ error: 'Identifiant requis.' });
        return;
      }

      const rawEndpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
      const safeEndpoint = rawEndpoint && isSafePushEndpoint(rawEndpoint) ? rawEndpoint : '';
      const appInstalled = body.isInstalled === true;
      const now = Date.now();

      // If an authenticated user previously had an anonymous dev_ subscription, migrate it to their uid
      if (owner.mode === 'authenticated' && isValidAnonymousDeviceId(body.deviceId)) {
        const anonId = body.deviceId.trim();
        const anonSubs = pushSubscriptionsByUid.get(anonId) || [];
        if (anonSubs.length > 0) {
          const userSubs = pushSubscriptionsByUid.get(owner.ownerId) || [];
          const merged = [...userSubs];
          for (const item of anonSubs) {
            if (!merged.some((u) => u.endpoint === item.endpoint)) {
              merged.push(item);
            }
          }
          pushSubscriptionsByUid.set(owner.ownerId, merged.slice(-MAX_PUSH_SUBSCRIPTIONS_PER_USER));
          pushSubscriptionsByUid.delete(anonId);
        }
      }

      const subs = pushSubscriptionsByUid.get(owner.ownerId) || [];
      if (subs.length > 0) {
        const updated = subs.map((item) => {
          if (safeEndpoint && item.endpoint !== safeEndpoint) return item;
          return {
            ...item,
            updatedAt: now,
            lastVisitAt: now,
            retentionSentCount: Math.max(0, Number(item.retentionSentCount || 0)),
            retentionActive: !appInstalled,
            appInstalled,
          };
        });
        pushSubscriptionsByUid.set(owner.ownerId, updated);
        await persistPushSubscriptions();
      }
      res.status(200).json({ ok: true });
    })
  );

  app.all(
    '/api/push/reengagement',
    asyncHandler(async (req: Request, res: Response) => {
      if (req.method !== 'GET' && req.method !== 'POST') {
        res.status(405).json({ error: 'Méthode non autorisée.' });
        return;
      }
      const cronSecret = (process.env.CRON_SECRET || '').trim();
      const authHeader = req.headers.authorization || '';
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const clientIp = String(req.ip || req.socket.remoteAddress || '').toLowerCase();
      const isLoopback =
        clientIp === '127.0.0.1' || clientIp === '::1' || clientIp === '::ffff:127.0.0.1';

      if (cronSecret ? bearer !== cronSecret : !isLoopback) {
        res.status(401).json({ error: 'Accès non autorisé.' });
        return;
      }

      const summary = await runServerDailyReengagement();
      res.status(200).json({ ok: true, ...summary });
    })
  );

  app.post(
    '/api/push/unsubscribe',
    requireAppAuth,
    express.json({ limit: '8kb' }),
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUid!;
      const body = (req.body || {}) as { endpoint?: unknown };
      const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
      const existing = pushSubscriptionsByUid.get(uid) || [];
      if (existing.length > 0) {
        if (endpoint) {
          const remaining = existing.filter((item) => item.endpoint !== endpoint);
          if (remaining.length > 0) {
            pushSubscriptionsByUid.set(uid, remaining);
          } else {
            pushSubscriptionsByUid.delete(uid);
          }
        } else {
          pushSubscriptionsByUid.delete(uid);
        }
        await persistPushSubscriptions();
      }
      res.status(200).json({ ok: true });
    })
  );

  app.post(
    '/api/push/notify',
    requireAppAuth,
    express.json({ limit: '16kb' }),
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const senderUid = req.authUid!;
      const now = Date.now();
      const bucket = pushNotifyBuckets.get(senderUid);
      if (!bucket || bucket.resetAt <= now) {
        if (pushNotifyBuckets.size > 2000) {
          for (const [k, v] of pushNotifyBuckets.entries()) {
            if (v.resetAt <= now) pushNotifyBuckets.delete(k);
          }
        }
        pushNotifyBuckets.set(senderUid, { count: 1, resetAt: now + 60_000 });
      } else {
        bucket.count += 1;
        if (bucket.count > 40) {
          res.status(429).json({ error: 'Trop de notifications envoyées.' });
          return;
        }
      }

      const body = (req.body || {}) as {
        recipientUid?: unknown;
        type?: unknown;
        title?: unknown;
        body?: unknown;
        url?: unknown;
        tag?: unknown;
        relatedId?: unknown;
        senderName?: unknown;
      };

      const recipientUid = typeof body.recipientUid === 'string' ? body.recipientUid.trim() : '';
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(recipientUid) || recipientUid === senderUid) {
        res.status(400).json({ error: 'Destinataire invalide.' });
        return;
      }

      const type = typeof body.type === 'string' ? body.type.trim() : '';
      if (!ALLOWED_PUSH_TYPES.has(type)) {
        res.status(400).json({ error: 'Type de notification non reconnu.' });
        return;
      }

      const title = stripControlChars(body.title, 120) || 'FJ Cameroun';
      const notifBody =
        stripControlChars(body.body, 240) || 'Nouvelle activité sur FJ Cameroun.';
      const url = sanitizeNotificationPath(body.url);
      const relatedId = stripControlChars(body.relatedId, 128);
      const senderName = stripControlChars(body.senderName, 80);
      const rawTag = stripControlChars(body.tag, 96).replace(/[^a-zA-Z0-9_.:-]/g, '-');
      const tag =
        rawTag ||
        (relatedId ? `fj-push-${type}-${relatedId}` : `fj-push-${type}-${Date.now()}`);

      const result = await deliverPushToUser(recipientUid, {
        type,
        title,
        body: notifBody,
        url,
        tag,
        relatedId,
        senderUid,
        senderName,
      });

      res.status(200).json({ ok: true, ...result });
    })
  );

  app.post(
    '/api/push/test',
    requireAppAuth,
    express.json({ limit: '4kb' }),
    asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUid!;
      const subs = pushSubscriptionsByUid.get(uid) || [];
      if (subs.length === 0) {
        res.status(400).json({
          error: "Aucun appareil inscrit. Activez d'abord les notifications en temps réel.",
        });
        return;
      }
      const result = await deliverPushToUser(uid, {
        type: 'service_response',
        title: 'FJ Cameroun · Alertes actives',
        body: 'Vous recevrez vos messages, demandes et commentaires en temps réel même lorsque l’application est fermée.',
        url: '/?tab=compte&subtab=requests',
        tag: 'fj-push-test',
        forceShow: true,
      });
      if (result.sent === 0) {
        res.status(400).json({
          error: 'Votre appareil doit renouveler son autorisation de notification.',
        });
        return;
      }
      res.status(200).json({ ok: true, ...result });
    })
  );

  // Lightweight OAuth popup callback relay (for iframe preview contexts)
  app.get(['/auth/callback', '/auth/callback/'], (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(`<!DOCTYPE html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>Connexion Google · FJ Cameroun</title>
  </head>
  <body style="font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#0B1933;color:#fff;text-align:center;padding:24px;">
    <p id="msg">Finalisation de la connexion Google...</p>
    <script>
      (function () {
        var payload = {
          type: 'FJ_SUPABASE_OAUTH',
          hash: window.location.hash || '',
          search: window.location.search || '',
          href: window.location.href || ''
        };
        if (window.opener && window.opener !== window) {
          try {
            window.opener.postMessage(payload, window.location.origin);
          } catch (e) {}
          document.getElementById('msg').textContent = 'Connexion réussie ! Fermeture...';
          setTimeout(function () {
            window.close();
          }, 250);
        } else {
          window.location.replace('/' + (window.location.search || '') + (window.location.hash || ''));
        }
      })();
    </script>
  </body>
</html>`);
  });

  // Safe same-origin media download proxy (forces Content-Disposition: attachment for external non-CORS media)
  app.get(
    '/api/media/download',
    asyncHandler(async (req: Request, res: Response) => {
      const mod = await import('./api/media/download.js');
      await mod.default(
        req as unknown as Parameters<typeof mod.default>[0],
        res as unknown as Parameters<typeof mod.default>[1]
      );
    })
  );

  // Unknown API route JSON fallback (prevents HTML SPA response for broken API calls)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Point de terminaison API introuvable.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Global Express JSON error handler
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const typed = err as { type?: string; status?: number };
    if (typed?.type === 'entity.too.large' || typed?.status === 413) {
      res.status(413).json({ error: 'Le fichier ou la requête dépasse la taille maximale autorisée.' });
      return;
    }
    if (typed?.type === 'entity.parse.failed' || typed?.status === 400) {
      res.status(400).json({ error: 'Corps de requête JSON invalide.' });
      return;
    }
    console.error('Unhandled server error on', req.path, err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Erreur interne du serveur.' });
    }
  });

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`FJ Cameroun server listening on http://0.0.0.0:${PORT}`);
  });
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;
  httpServer.requestTimeout = 0;

  // Daily re-engagement scheduler for persistent Node runtime (at most 1 notification/day for 4 days)
  const initialReengagementTimer = setTimeout(() => {
    void runServerDailyReengagement().catch(() => {});
  }, 60_000);
  initialReengagementTimer.unref();

  const hourlyReengagementTimer = setInterval(() => {
    void runServerDailyReengagement().catch(() => {});
  }, 60 * 60 * 1000);
  hourlyReengagementTimer.unref();
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
