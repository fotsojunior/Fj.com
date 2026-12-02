import net from 'node:net';

export interface ServerlessRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  [Symbol.asyncIterator]?: () => AsyncIterator<Buffer | string>;
}

export interface ServerlessResponse {
  statusCode?: number;
  status?: (code: number) => ServerlessResponse;
  json?: (data: unknown) => void;
  setHeader: (name: string, value: string) => void;
  end: (chunk?: unknown) => void;
}

export interface StoredPushSubRow {
  endpoint: string;
  p256dh: string;
  auth: string;
  updated_at?: string;
}

export const SUPABASE_URL = (
  process.env.VITE_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  'https://hhdzdearjolykebtuyul.supabase.co'
).replace(/\/+$/, '');

export const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  'sb_publishable_cMKlwo4n16Iag8M3wJdgSA_8xIN0gKO';

export const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

export const ALLOWED_PUSH_TYPES = new Set([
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
]);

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

export function stripControlChars(raw: unknown, maxLen = 240): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

export function sendJson(
  res: ServerlessResponse,
  statusCode: number,
  payload: Record<string, unknown>
): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  const statusFn = res.status;
  if (typeof statusFn === 'function') {
    const chained = statusFn.call(res, statusCode);
    if (chained && typeof chained.json === 'function') {
      chained.json(payload);
      return;
    }
  }
  res.statusCode = statusCode;
  res.end(JSON.stringify(payload));
}

export async function parseJsonBody(
  req: ServerlessRequest
): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (Buffer.isBuffer(req.body)) {
    try {
      const parsed = JSON.parse(req.body.toString('utf-8'));
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (typeof req[Symbol.asyncIterator] === 'function') {
    try {
      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of req as AsyncIterable<Buffer | string>) {
        const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        total += buf.length;
        if (total > 64 * 1024) break;
        chunks.push(buf);
      }
      if (chunks.length > 0) {
        const raw = Buffer.concat(chunks).toString('utf-8').trim();
        if (raw) {
          const parsed = JSON.parse(raw);
          return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
        }
      }
    } catch {
      return {};
    }
  }
  return {};
}

export function getVapidConfig(): {
  publicKey: string;
  privateKey: string;
  subject: string;
} | null {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  if (!publicKey || !privateKey) {
    return null;
  }
  const rawSubject = (process.env.VAPID_SUBJECT || '').trim();
  const subject =
    rawSubject.startsWith('mailto:') || rawSubject.startsWith('https://')
      ? rawSubject
      : 'mailto:contact@fj-cameroun.cm';
  return { publicKey, privateKey, subject };
}

export function getBearerToken(req: ServerlessRequest): string {
  const raw = req.headers?.authorization || req.headers?.Authorization;
  const header = Array.isArray(raw) ? raw[0] || '' : raw || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

export async function authenticateSupabaseRequest(
  req: ServerlessRequest
): Promise<{ uid: string; token: string } | null> {
  const token = getBearerToken(req);
  if (!token) return null;
  try {
    const resp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!resp.ok) return null;
    const user = (await resp.json()) as { id?: string };
    if (!user?.id) return null;
    return { uid: user.id, token };
  } catch {
    return null;
  }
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

export function isTrustedPushHost(host: string): boolean {
  if (TRUSTED_PUSH_EXACT_HOSTS.has(host)) return true;
  return TRUSTED_PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

export function isSafePushEndpoint(rawUrl: string): boolean {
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
    if (!isTrustedPushHost(host)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function sanitizeNotificationPath(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return '/';
  const cleaned = stripControlChars(rawUrl, 240);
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

function getSupabaseRestHeaders(userToken?: string): Record<string, string> {
  const bearer = SUPABASE_SERVICE_ROLE_KEY || userToken || SUPABASE_ANON_KEY;
  const apiKey = SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY;
  return {
    apikey: apiKey,
    Authorization: `Bearer ${bearer}`,
    'Content-Type': 'application/json',
  };
}

export async function verifyPushNotificationContext(params: {
  senderUid: string;
  recipientUid: string;
  type: string;
  relatedId: string;
}): Promise<{ allowed: boolean; verifiedSenderName: string }> {
  if (!SUPABASE_SERVICE_ROLE_KEY) {
    return { allowed: true, verifiedSenderName: '' };
  }

  const headers = getSupabaseRestHeaders();
  let verifiedSenderName = '';

  try {
    const profileResp = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(
        params.senderUid
      )}&select=full_name&limit=1`,
      { headers }
    );
    if (profileResp.ok) {
      const profiles = (await profileResp.json()) as Array<{ full_name?: string }>;
      verifiedSenderName = stripControlChars(profiles?.[0]?.full_name || '', 80);
    }
  } catch {
    // Non-fatal profile lookup failure
  }

  try {
    if (params.type === 'video_comment') {
      const commentFilter = params.relatedId
        ? `author_uid=eq.${encodeURIComponent(params.senderUid)}&video_id=eq.${encodeURIComponent(
            params.relatedId
          )}&select=id&limit=1`
        : `author_uid=eq.${encodeURIComponent(params.senderUid)}&select=id&limit=1`;
      const commentResp = await fetch(
        `${SUPABASE_URL}/rest/v1/video_comments?${commentFilter}`,
        { headers }
      );
      if (commentResp.ok) {
        const rows = (await commentResp.json()) as Array<{ id?: string }>;
        return { allowed: Array.isArray(rows) && rows.length > 0, verifiedSenderName };
      }
      return { allowed: false, verifiedSenderName };
    }

    const notifResp = await fetch(
      `${SUPABASE_URL}/rest/v1/notifications?sender_uid=eq.${encodeURIComponent(
        params.senderUid
      )}&recipient_uid=eq.${encodeURIComponent(params.recipientUid)}&select=id&limit=1`,
      { headers }
    );
    if (notifResp.ok) {
      const rows = (await notifResp.json()) as Array<{ id?: string }>;
      return { allowed: Array.isArray(rows) && rows.length > 0, verifiedSenderName };
    }
  } catch {
    return { allowed: false, verifiedSenderName };
  }

  return { allowed: false, verifiedSenderName };
}

export async function listUserPushSubscriptions(
  userId: string,
  userToken?: string
): Promise<StoredPushSubRow[]> {
  if (!SUPABASE_SERVICE_ROLE_KEY && !userToken) return [];
  try {
    const url = `${SUPABASE_URL}/rest/v1/push_subscriptions?user_id=eq.${encodeURIComponent(
      userId
    )}&select=endpoint,p256dh,auth,updated_at&order=updated_at.desc&limit=10`;
    const resp = await fetch(url, { headers: getSupabaseRestHeaders(userToken) });
    if (!resp.ok) return [];
    const rows = (await resp.json()) as StoredPushSubRow[];
    return Array.isArray(rows) ? rows.filter((r) => isSafePushEndpoint(r.endpoint)) : [];
  } catch {
    return [];
  }
}

export async function upsertUserPushSubscription(
  userId: string,
  sub: { endpoint: string; p256dh: string; auth: string },
  userToken: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const url = `${SUPABASE_URL}/rest/v1/push_subscriptions?on_conflict=endpoint`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        ...getSupabaseRestHeaders(userToken),
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        user_id: userId,
        endpoint: sub.endpoint,
        p256dh: sub.p256dh,
        auth: sub.auth,
        updated_at: new Date().toISOString(),
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        ok: false,
        error:
          errText.includes('PGRST205') || errText.includes('push_subscriptions')
            ? 'Table push_subscriptions manquante dans Supabase.'
            : 'Impossible d’enregistrer cet appareil dans Supabase.',
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Erreur réseau lors de l’enregistrement push.' };
  }
}

export async function deleteUserPushSubscription(
  userId: string,
  endpoint: string,
  userToken?: string
): Promise<void> {
  const filter = endpoint
    ? `user_id=eq.${encodeURIComponent(userId)}&endpoint=eq.${encodeURIComponent(endpoint)}`
    : `user_id=eq.${encodeURIComponent(userId)}`;
  await fetch(`${SUPABASE_URL}/rest/v1/push_subscriptions?${filter}`, {
    method: 'DELETE',
    headers: getSupabaseRestHeaders(userToken),
  }).catch(() => {});
}

export async function deliverPushRows(
  userId: string,
  subs: StoredPushSubRow[],
  payload: Record<string, unknown>,
  userToken?: string
): Promise<{ sent: number; pruned: number }> {
  if (subs.length === 0) return { sent: 0, pruned: 0 };
  const cfg = getVapidConfig();
  if (!cfg) return { sent: 0, pruned: 0 };

  const webpushMod = await import('web-push');
  const wp = (webpushMod as unknown as { default?: typeof webpushMod }).default ?? webpushMod;
  wp.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);

  const serialized = JSON.stringify(payload);
  let sent = 0;
  const expiredEndpoints: string[] = [];

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await wp.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          serialized,
          { TTL: 86_400, urgency: 'high' }
        );
        sent += 1;
      } catch (err) {
        const statusCode = (err as { statusCode?: number } | null)?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          expiredEndpoints.push(sub.endpoint);
        }
      }
    })
  );

  for (const endpoint of expiredEndpoints) {
    await deleteUserPushSubscription(userId, endpoint, userToken);
  }

  return { sent, pruned: expiredEndpoints.length };
}
