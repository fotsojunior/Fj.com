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
  user_id?: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  first_visit_at?: string;
  last_visit_at?: string;
  retention_sent_count?: number;
  last_retention_sent_at?: string | null;
  retention_active?: boolean;
  app_installed?: boolean;
  updated_at?: string;
}

export const REENGAGEMENT_DAILY_PHASE_COUNT = 3; // 1 notification/jour pendant 3 jours
export const REENGAGEMENT_FIRST_INTERVAL_MS = 10 * 60 * 60 * 1000; // 1er rappel des le lendemain matin (cron 10h UTC)
export const REENGAGEMENT_DAILY_INTERVAL_MS = 20 * 60 * 60 * 1000; // Rappels jours 2 et 3
export const REENGAGEMENT_WEEKLY_INTERVAL_ODD_MS = 68 * 60 * 60 * 1000; // +3 jours
export const REENGAGEMENT_WEEKLY_INTERVAL_EVEN_MS = 92 * 60 * 60 * 1000; // +4 jours => 2 fois/semaine

export function getReengagementRequiredIntervalMs(sentCount: number): number {
  if (sentCount <= 0) {
    return REENGAGEMENT_FIRST_INTERVAL_MS;
  }
  if (sentCount < REENGAGEMENT_DAILY_PHASE_COUNT) {
    return REENGAGEMENT_DAILY_INTERVAL_MS;
  }
  return (sentCount - REENGAGEMENT_DAILY_PHASE_COUNT) % 2 === 0
    ? REENGAGEMENT_WEEKLY_INTERVAL_ODD_MS
    : REENGAGEMENT_WEEKLY_INTERVAL_EVEN_MS;
}

export function getReengagementMessage(isConnected: boolean): { title: string; body: string } {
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

export function readServerEnv(name: string): string {
  const raw = (process.env[name] || '').trim();
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  ) {
    return raw.slice(1, -1).trim();
  }
  return raw;
}

export function getSupabaseUrl(): string {
  return (
    readServerEnv('VITE_SUPABASE_URL') ||
    readServerEnv('SUPABASE_URL') ||
    'https://hhdzdearjolykebtuyul.supabase.co'
  ).replace(/\/+$/, '');
}

export function getSupabaseAnonKey(): string {
  return (
    readServerEnv('VITE_SUPABASE_ANON_KEY') ||
    readServerEnv('SUPABASE_ANON_KEY') ||
    'sb_publishable_cMKlwo4n16Iag8M3wJdgSA_8xIN0gKO'
  );
}

export function getSupabaseServiceRoleKey(): string {
  return readServerEnv('SUPABASE_SERVICE_ROLE_KEY');
}

export const SUPABASE_URL = getSupabaseUrl();
export const SUPABASE_ANON_KEY = getSupabaseAnonKey();
export const SUPABASE_SERVICE_ROLE_KEY = getSupabaseServiceRoleKey();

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
  'reengagement',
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
  const publicKey = readServerEnv('VAPID_PUBLIC_KEY');
  const privateKey = readServerEnv('VAPID_PRIVATE_KEY');
  if (!publicKey || !privateKey) {
    return null;
  }
  const rawSubject = readServerEnv('VAPID_SUBJECT');
  const subject =
    rawSubject.startsWith('mailto:') || rawSubject.startsWith('https://')
      ? rawSubject
      : rawSubject.includes('@')
        ? `mailto:${rawSubject}`
        : 'mailto:contact@fj-tech.cc';
  return { publicKey, privateKey, subject };
}

export function getBearerToken(req: ServerlessRequest): string {
  const raw = req.headers?.authorization || req.headers?.Authorization;
  const header = Array.isArray(raw) ? raw[0] || '' : raw || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

export async function authenticateSupabaseRequest(
  req: ServerlessRequest
): Promise<{ uid: string; token: string; email?: string; emailConfirmed?: boolean } | null> {
  const token = getBearerToken(req);
  if (!token) return null;
  try {
    const resp = await fetch(`${getSupabaseUrl()}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: getSupabaseAnonKey(),
        Authorization: `Bearer ${token}`,
      },
    });
    if (!resp.ok) return null;
    const user = (await resp.json()) as {
      id?: string;
      email?: string;
      email_confirmed_at?: string | null;
      confirmed_at?: string | null;
    };
    if (!user?.id) return null;
    return {
      uid: user.id,
      token,
      email: typeof user.email === 'string' ? user.email.trim().toLowerCase() : '',
      emailConfirmed: Boolean(user.email_confirmed_at || user.confirmed_at),
    };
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

export function isValidAnonymousDeviceId(raw: unknown): raw is string {
  return typeof raw === 'string' && /^dev_[a-zA-Z0-9_-]{12,64}$/.test(raw.trim());
}

function getSupabaseRestHeaders(userToken?: string): Record<string, string> {
  const serviceKey = getSupabaseServiceRoleKey();
  const anonKey = getSupabaseAnonKey();
  const bearer = serviceKey || userToken || anonKey;
  const apiKey = serviceKey || anonKey;
  return {
    apikey: apiKey,
    Authorization: `Bearer ${bearer}`,
    'Content-Type': 'application/json',
  };
}

async function hasSupabaseMatchingRow(
  table: string,
  filterQuery: string,
  headers: Record<string, string>
): Promise<boolean> {
  try {
    const resp = await fetch(
      `${getSupabaseUrl()}/rest/v1/${table}?${filterQuery}&select=id&limit=1`,
      { headers }
    );
    if (!resp.ok) return false;
    const rows = (await resp.json()) as Array<{ id?: string }>;
    return Array.isArray(rows) && rows.length > 0;
  } catch {
    return false;
  }
}

function buildSourceTableVerificationQuery(params: {
  senderUid: string;
  recipientUid: string;
  type: string;
  relatedId: string;
}): { table: string; query: string } | null {
  const sender = encodeURIComponent(params.senderUid);
  const recipient = encodeURIComponent(params.recipientUid);
  const related = encodeURIComponent(params.relatedId);

  switch (params.type) {
    case 'message':
      return {
        table: 'fj_messages',
        query: `sender_uid=eq.${sender}&recipient_uid=eq.${recipient}`,
      };
    case 'service_request':
      return {
        table: 'service_requests',
        query: `client_uid=eq.${sender}&technician_uid=eq.${recipient}`,
      };
    case 'service_response':
      return {
        table: 'service_requests',
        query: `or=(and(client_uid.eq.${sender},technician_uid.eq.${recipient}),and(client_uid.eq.${recipient},technician_uid.eq.${sender}))`,
      };
    case 'video_comment':
    case 'comment':
      return {
        table: 'video_comments',
        query: params.relatedId
          ? `author_uid=eq.${sender}&video_id=eq.${related}`
          : `author_uid=eq.${sender}`,
      };
    case 'like':
      return {
        table: 'video_likes',
        query: params.relatedId
          ? `user_uid=eq.${sender}&video_id=eq.${related}`
          : `user_uid=eq.${sender}`,
      };
    case 'follow':
      return {
        table: 'follows',
        query: `follower_uid=eq.${sender}&target_tech_id=eq.${recipient}`,
      };
    case 'review':
      return {
        table: 'reviews',
        query: `author_uid=eq.${sender}&technician_id=eq.${recipient}`,
      };
    case 'order':
      return {
        table: 'orders',
        query: `buyer_uid=eq.${sender}`,
      };
    case 'quote':
      return {
        table: 'quotes',
        query: `client_uid=eq.${sender}`,
      };
    case 'publication':
      return {
        table: 'posts',
        query: `user_id=eq.${sender}`,
      };
    case 'statut':
      return {
        table: 'statuts',
        query: `user_id=eq.${sender}`,
      };
    default:
      return null;
  }
}

export async function verifyPushNotificationContext(params: {
  senderUid: string;
  recipientUid: string;
  type: string;
  relatedId: string;
}): Promise<{ allowed: boolean; verifiedSenderName: string }> {
  if (!getSupabaseServiceRoleKey()) {
    return { allowed: true, verifiedSenderName: '' };
  }

  const baseUrl = getSupabaseUrl();
  const headers = getSupabaseRestHeaders();
  let verifiedSenderName = '';

  try {
    const profileResp = await fetch(
      `${baseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(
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

  const notifQuery = `sender_uid=eq.${encodeURIComponent(
    params.senderUid
  )}&recipient_uid=eq.${encodeURIComponent(params.recipientUid)}`;
  const sourceCheck = buildSourceTableVerificationQuery(params);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const checks: Promise<boolean>[] = [
      hasSupabaseMatchingRow('notifications', notifQuery, headers),
    ];
    if (sourceCheck) {
      checks.push(hasSupabaseMatchingRow(sourceCheck.table, sourceCheck.query, headers));
    }
    const results = await Promise.all(checks);
    if (results.some(Boolean)) {
      return { allowed: true, verifiedSenderName };
    }
    if (attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  return { allowed: false, verifiedSenderName };
}

export async function listUserPushSubscriptions(
  userId: string,
  userToken?: string
): Promise<StoredPushSubRow[]> {
  if (!getSupabaseServiceRoleKey() && !userToken) return [];
  try {
    const url = `${getSupabaseUrl()}/rest/v1/push_subscriptions?user_id=eq.${encodeURIComponent(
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
  userToken?: string,
  isInstalled = false
): Promise<{ ok: boolean; error?: string }> {
  if (!getSupabaseServiceRoleKey() && !userToken) {
    return {
      ok: false,
      error: 'Clé serveur Supabase (SUPABASE_SERVICE_ROLE_KEY) manquante pour enregistrer les visiteurs.',
    };
  }
  try {
    const nowIso = new Date().toISOString();
    const url = `${getSupabaseUrl()}/rest/v1/push_subscriptions?on_conflict=endpoint`;
    // Omit first_visit_at / last_visit_at so PostgreSQL DEFAULT now() sets them on initial insert
    // without resetting the Day-1 timer when an existing device reopens the app.
    const basePayload = {
      user_id: userId,
      endpoint: sub.endpoint,
      p256dh: sub.p256dh,
      auth: sub.auth,
      updated_at: nowIso,
    };

    let resp = await fetch(url, {
      method: 'POST',
      headers: {
        ...getSupabaseRestHeaders(userToken),
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        ...basePayload,
        retention_active: !isInstalled,
        app_installed: isInstalled,
      }),
    });

    if (!resp.ok) {
      resp = await fetch(url, {
        method: 'POST',
        headers: {
          ...getSupabaseRestHeaders(userToken),
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify({
          ...basePayload,
          retention_active: !isInstalled,
        }),
      });
    }

    if (!resp.ok) {
      resp = await fetch(url, {
        method: 'POST',
        headers: {
          ...getSupabaseRestHeaders(userToken),
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(basePayload),
      });
    }

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      console.warn('upsertUserPushSubscription failed:', resp.status, errText.slice(0, 200));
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

export async function recordPushVisit(
  userId: string,
  endpoint?: string,
  userToken?: string,
  isInstalled = false,
  previousDeviceId?: string
): Promise<void> {
  const serviceKey = getSupabaseServiceRoleKey();
  if (!serviceKey && !userToken) return;
  try {
    const baseUrl = getSupabaseUrl();
    const nowIso = new Date().toISOString();
    const isConnected = !userId.startsWith('dev_');

    // If an anonymous device just logged in, migrate its device push subscription to its authenticated user_id
    if (isConnected && serviceKey && (previousDeviceId || endpoint)) {
      const migrateFilter = endpoint
        ? `endpoint=eq.${encodeURIComponent(endpoint)}`
        : `user_id=eq.${encodeURIComponent(previousDeviceId!)}`;
      await fetch(`${baseUrl}/rest/v1/push_subscriptions?${migrateFilter}`, {
        method: 'PATCH',
        headers: getSupabaseRestHeaders(),
        body: JSON.stringify({
          user_id: userId,
          updated_at: nowIso,
        }),
      }).catch(() => {});
    }

    const filter = endpoint
      ? `user_id=eq.${encodeURIComponent(userId)}&endpoint=eq.${encodeURIComponent(endpoint)}`
      : `user_id=eq.${encodeURIComponent(userId)}`;

    // Preserve first_visit_at / last_visit_at so opening the app again never delays Day-1 reminders
    const patchBody: Record<string, unknown> = {
      retention_active: !isInstalled,
      updated_at: nowIso,
    };

    const resp = await fetch(`${baseUrl}/rest/v1/push_subscriptions?${filter}`, {
      method: 'PATCH',
      headers: getSupabaseRestHeaders(userToken),
      body: JSON.stringify({
        ...patchBody,
        app_installed: isInstalled,
      }),
    });

    if (!resp.ok) {
      await fetch(`${baseUrl}/rest/v1/push_subscriptions?${filter}`, {
        method: 'PATCH',
        headers: getSupabaseRestHeaders(userToken),
        body: JSON.stringify(patchBody),
      }).catch(() => {});
    }
  } catch {
    // Non-fatal visit update
  }
}

export interface ReengagementBroadcastSummary {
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

export async function runDailyReengagementBroadcast(options?: {
  dryRun?: boolean;
  forceImmediate?: boolean;
}): Promise<ReengagementBroadcastSummary> {
  const dryRun = Boolean(options?.dryRun);
  const forceImmediate = Boolean(options?.forceImmediate);

  if (!getSupabaseServiceRoleKey()) {
    return {
      ok: false,
      reason: 'missing_service_role_key',
      totalSubscriptions: 0,
      installedCount: 0,
      eligible: 0,
      connectedEligible: 0,
      visitorEligible: 0,
      connectedWaiting: 0,
      visitorWaiting: 0,
      checked: 0,
      sent: 0,
      failed: 0,
      pruned: 0,
    };
  }

  const cfg = getVapidConfig();
  if (!cfg) {
    return {
      ok: false,
      reason: 'missing_vapid_keys',
      totalSubscriptions: 0,
      installedCount: 0,
      eligible: 0,
      connectedEligible: 0,
      visitorEligible: 0,
      connectedWaiting: 0,
      visitorWaiting: 0,
      checked: 0,
      sent: 0,
      failed: 0,
      pruned: 0,
    };
  }

  const baseUrl = getSupabaseUrl();
  const headers = getSupabaseRestHeaders();
  const selectAttempts = [
    {
      select:
        'user_id,endpoint,p256dh,auth,first_visit_at,last_visit_at,retention_sent_count,last_retention_sent_at,retention_active,app_installed,updated_at',
      schemaOutdated: false,
    },
    {
      select:
        'user_id,endpoint,p256dh,auth,last_visit_at,retention_sent_count,last_retention_sent_at,retention_active,app_installed,updated_at',
      schemaOutdated: false,
    },
    {
      select:
        'user_id,endpoint,p256dh,auth,last_visit_at,retention_sent_count,last_retention_sent_at,retention_active,updated_at',
      schemaOutdated: true,
    },
    {
      select: 'user_id,endpoint,p256dh,auth,updated_at',
      schemaOutdated: true,
    },
  ];

  let rows: StoredPushSubRow[] | null = null;
  let schemaOutdated = false;
  let lastQueryStatus = 0;

  for (const attempt of selectAttempts) {
    const resp = await fetch(
      `${baseUrl}/rest/v1/push_subscriptions?select=${attempt.select}&order=updated_at.asc&limit=500`,
      { headers }
    );
    lastQueryStatus = resp.status;
    if (resp.ok) {
      const parsed = (await resp.json()) as StoredPushSubRow[];
      if (Array.isArray(parsed)) {
        rows = parsed;
        schemaOutdated = attempt.schemaOutdated;
        break;
      }
    }
  }

  if (!rows) {
    return {
      ok: false,
      reason: lastQueryStatus === 404 ? 'missing_push_subscriptions_table' : 'supabase_query_failed',
      schemaOutdated: true,
      totalSubscriptions: 0,
      installedCount: 0,
      eligible: 0,
      connectedEligible: 0,
      visitorEligible: 0,
      connectedWaiting: 0,
      visitorWaiting: 0,
      checked: 0,
      sent: 0,
      failed: 0,
      pruned: 0,
    };
  }

  const safeRows = rows.filter((row) => isSafePushEndpoint(row.endpoint));
  const nowMs = Date.now();
  let installedCount = 0;
  let connectedEligible = 0;
  let visitorEligible = 0;
  let connectedWaiting = 0;
  let visitorWaiting = 0;
  const dueRows: StoredPushSubRow[] = [];

  for (const row of safeRows) {
    if (row.app_installed === true || row.retention_active === false) {
      installedCount += 1;
      continue;
    }

    const isConnected = Boolean(row.user_id && !row.user_id.startsWith('dev_'));
    const sentCount = Math.max(0, Number(row.retention_sent_count || 0));
    const requiredIntervalMs = getReengagementRequiredIntervalMs(sentCount);
    const anchorIso =
      sentCount === 0
        ? row.first_visit_at || row.last_visit_at || row.updated_at
        : row.last_retention_sent_at || row.first_visit_at || row.last_visit_at || row.updated_at;
    const anchorMs = anchorIso ? Date.parse(anchorIso) : 0;
    const intervalReady =
      Boolean(anchorMs && !Number.isNaN(anchorMs)) && nowMs - anchorMs >= requiredIntervalMs;

    if (forceImmediate || intervalReady) {
      dueRows.push(row);
      if (isConnected) connectedEligible += 1;
      else visitorEligible += 1;
    } else {
      if (isConnected) connectedWaiting += 1;
      else visitorWaiting += 1;
    }
  }

  if (dryRun || dueRows.length === 0) {
    return {
      ok: true,
      schemaOutdated,
      totalSubscriptions: safeRows.length,
      installedCount,
      eligible: dueRows.length,
      connectedEligible,
      visitorEligible,
      connectedWaiting,
      visitorWaiting,
      checked: dueRows.length,
      sent: 0,
      failed: 0,
      pruned: 0,
      reason:
        safeRows.length === 0
          ? 'no_subscriptions'
          : dueRows.length === 0
            ? 'waiting_schedule_window'
            : undefined,
    };
  }

  let sent = 0;
  let failed = 0;
  let pruned = 0;
  let lastError = '';
  const webpushMod = await import('web-push');
  const wp = (webpushMod as unknown as { default?: typeof webpushMod }).default ?? webpushMod;
  wp.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);

  for (const row of dueRows) {
    const sentCount = Math.max(0, Number(row.retention_sent_count || 0));
    const isConnected = Boolean(row.user_id && !row.user_id.startsWith('dev_'));
    const msg = getReengagementMessage(isConnected);
    const nextCount = sentCount + 1;

    const badgeCount =
      isConnected && row.user_id
        ? Math.max(1, await countUnreadUserNotifications(row.user_id))
        : 1;

    try {
      await wp.sendNotification(
        {
          endpoint: row.endpoint,
          keys: { p256dh: row.p256dh, auth: row.auth },
        },
        JSON.stringify({
          type: 'reengagement',
          title: msg.title,
          body: msg.body,
          url: 'https://www.fj-tech.cc/',
          tag: `fj-reengagement-${nextCount}`,
          badgeCount,
          forceShow: true,
        }),
        { TTL: 86_400, urgency: 'high' }
      );
      sent += 1;
      await fetch(
        `${baseUrl}/rest/v1/push_subscriptions?endpoint=eq.${encodeURIComponent(row.endpoint)}`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            retention_sent_count: nextCount,
            last_retention_sent_at: new Date().toISOString(),
            retention_active: true,
          }),
        }
      ).catch(() => {});
    } catch (err) {
      const typedErr = err as { statusCode?: number; body?: string; message?: string } | null;
      const statusCode = typedErr?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        pruned += 1;
        if (row.user_id) {
          await deleteUserPushSubscription(row.user_id, row.endpoint);
        }
      } else {
        failed += 1;
        lastError = String(typedErr?.body || typedErr?.message || statusCode || 'push_failed').slice(
          0,
          160
        );
        console.warn('reengagement web-push error:', statusCode || 'unknown', lastError);
      }
    }
  }

  return {
    ok: true,
    schemaOutdated,
    totalSubscriptions: safeRows.length,
    installedCount,
    eligible: dueRows.length,
    connectedEligible,
    visitorEligible,
    connectedWaiting,
    visitorWaiting,
    checked: dueRows.length,
    sent,
    failed,
    pruned,
    lastError: lastError || undefined,
  };
}

export async function deleteUserPushSubscription(
  userId: string,
  endpoint: string,
  userToken?: string
): Promise<void> {
  const filter = endpoint
    ? `user_id=eq.${encodeURIComponent(userId)}&endpoint=eq.${encodeURIComponent(endpoint)}`
    : `user_id=eq.${encodeURIComponent(userId)}`;
  await fetch(`${getSupabaseUrl()}/rest/v1/push_subscriptions?${filter}`, {
    method: 'DELETE',
    headers: getSupabaseRestHeaders(userToken),
  }).catch(() => {});
}

export async function countUnreadUserNotifications(
  userId: string,
  userToken?: string
): Promise<number> {
  if (!userId || userId.startsWith('dev_')) return 0;
  try {
    const resp = await fetch(
      `${getSupabaseUrl()}/rest/v1/notifications?recipient_uid=eq.${encodeURIComponent(userId)}&read=eq.false&select=id&limit=1`,
      {
        method: 'GET',
        headers: {
          ...getSupabaseRestHeaders(userToken),
          Prefer: 'count=exact',
        },
      }
    );
    if (!resp.ok) return 0;
    const range = resp.headers.get('content-range') || '';
    const match = /\/(\d+)$/.exec(range);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    }
    const rows = (await resp.json().catch(() => [])) as unknown[];
    return Array.isArray(rows) ? rows.length : 0;
  } catch {
    return 0;
  }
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
        const typedErr = err as { statusCode?: number; body?: string; message?: string } | null;
        const statusCode = typedErr?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          expiredEndpoints.push(sub.endpoint);
        } else {
          console.warn(
            'web-push delivery error:',
            statusCode || 'unknown',
            typedErr?.body || typedErr?.message || err
          );
        }
      }
    })
  );

  for (const endpoint of expiredEndpoints) {
    await deleteUserPushSubscription(userId, endpoint, userToken);
  }

  return { sent, pruned: expiredEndpoints.length };
}
