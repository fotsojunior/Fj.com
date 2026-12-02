import net from 'node:net';
import * as webpush from 'web-push';

export interface ServerlessRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface ServerlessResponse {
  status: (code: number) => ServerlessResponse;
  json: (data: unknown) => void;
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
]);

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

export function configureWebPush(): { publicKey: string } | null {
  const cfg = getVapidConfig();
  if (!cfg) return null;
  webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
  return { publicKey: cfg.publicKey };
}

export function getBearerToken(req: ServerlessRequest): string {
  const raw = req.headers.authorization || req.headers.Authorization;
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
    return true;
  } catch {
    return false;
  }
}

export function sanitizeNotificationPath(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return '/';
  const cleaned = rawUrl.trim().slice(0, 240);
  if (
    !cleaned.startsWith('/') ||
    cleaned.startsWith('//') ||
    cleaned.includes('\\') ||
    /[\r\n\0]/.test(cleaned)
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

export async function listUserPushSubscriptions(
  userId: string,
  userToken?: string
): Promise<StoredPushSubRow[]> {
  if (!SUPABASE_SERVICE_ROLE_KEY && !userToken) return [];
  const url = `${SUPABASE_URL}/rest/v1/push_subscriptions?user_id=eq.${encodeURIComponent(
    userId
  )}&select=endpoint,p256dh,auth,updated_at&order=updated_at.desc&limit=10`;
  const resp = await fetch(url, { headers: getSupabaseRestHeaders(userToken) });
  if (!resp.ok) return [];
  const rows = (await resp.json()) as StoredPushSubRow[];
  return Array.isArray(rows) ? rows.filter((r) => isSafePushEndpoint(r.endpoint)) : [];
}

export async function upsertUserPushSubscription(
  userId: string,
  sub: { endpoint: string; p256dh: string; auth: string },
  userToken: string
): Promise<{ ok: boolean; error?: string }> {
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
  const serialized = JSON.stringify(payload);
  let sent = 0;
  const expiredEndpoints: string[] = [];

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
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
