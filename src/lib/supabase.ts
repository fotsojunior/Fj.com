import { createClient, type Session, type User as SupabaseUser } from '@supabase/supabase-js';
import type { StoryItem, VideoPost } from '../types';
import { sanitizeMediaUrl } from './url';

const DEFAULT_SUPABASE_URL = 'https://hhdzdearjolykebtuyul.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_cMKlwo4n16Iag8M3wJdgSA_8xIN0gKO';

export const SUPABASE_URL =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || DEFAULT_SUPABASE_URL;

export const SUPABASE_ANON_KEY =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ||
  DEFAULT_SUPABASE_ANON_KEY;

export const FJ_MEDIA_BUCKET = 'fj-tech-media';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

if (typeof window !== 'undefined' && window.opener && window.opener !== window) {
  const hash = window.location.hash || '';
  const search = window.location.search || '';
  const hasOAuthParams =
    hash.includes('access_token=') ||
    hash.includes('error=') ||
    search.includes('code=') ||
    search.includes('error=');
  if (hasOAuthParams) {
    try {
      window.opener.postMessage(
        { type: 'FJ_SUPABASE_OAUTH', hash, search, href: window.location.href },
        window.location.origin
      );
    } catch {
      // ignore postMessage failure
    }
    window.close();
  }
}

export interface AppUser {
  id: string;
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  user_metadata: Record<string, unknown>;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
}

export interface SupabaseProfileRow {
  id: string;
  email: string;
  full_name: string;
  avatar_url: string;
  created_at?: string;
  updated_at?: string;
}

export interface SupabasePostRow {
  id: string | number;
  user_id: string;
  caption?: string | null;
  media_url?: string | null;
  media_type?: string | null;
  created_at?: string | null;
  profiles?: SupabaseProfileRow | SupabaseProfileRow[] | null;
}

export interface SupabaseStatutRow {
  id: string | number;
  user_id: string;
  media_url?: string | null;
  media_type?: string | null;
  caption?: string | null;
  title?: string | null;
  city?: string | null;
  category?: string | null;
  accent_color?: string | null;
  whatsapp_phone?: string | null;
  created_at?: string | null;
  expires_at?: string | null;
  profiles?: SupabaseProfileRow | SupabaseProfileRow[] | null;
}

function extractOAuthDisplayName(user: SupabaseUser): string {
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const fullName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    '';
  if (fullName) return fullName;

  const givenName =
    (typeof meta.given_name === 'string' && meta.given_name.trim()) ||
    (typeof meta.first_name === 'string' && meta.first_name.trim()) ||
    '';
  const familyName =
    (typeof meta.family_name === 'string' && meta.family_name.trim()) ||
    (typeof meta.last_name === 'string' && meta.last_name.trim()) ||
    '';
  const combined = [givenName, familyName].filter(Boolean).join(' ').trim();
  if (combined) return combined;

  const emailLocal = user.email?.split('@')[0] || '';
  if (emailLocal && !user.email?.endsWith('@privaterelay.appleid.com')) {
    return emailLocal;
  }
  return 'Membre FJ';
}

export function mapSupabaseUser(
  user: SupabaseUser | null,
  session?: Session | null
): AppUser | null {
  if (!user) return null;
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const fullName = extractOAuthDisplayName(user);
  const avatarUrl =
    (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
    (typeof meta.picture === 'string' && meta.picture.trim()) ||
    null;

  return {
    id: user.id,
    uid: user.id,
    email: user.email ?? null,
    displayName: fullName,
    photoURL: avatarUrl,
    emailVerified: Boolean(
      user.email &&
        (user.email_confirmed_at ||
          user.app_metadata?.provider === 'google' ||
          user.app_metadata?.provider === 'apple' ||
          meta.email_verified !== false)
    ),
    user_metadata: meta,
    getIdToken: async (forceRefresh = false) => {
      if (!forceRefresh && session?.access_token) {
        return session.access_token;
      }
      if (forceRefresh) {
        const { data } = await supabase.auth.refreshSession();
        if (data.session?.access_token) return data.session.access_token;
      }
      const { data } = await supabase.auth.getSession();
      return data.session?.access_token || '';
    },
  };
}

export type OAuthProviderId = 'google' | 'apple';

export function formatOAuthErrorMessage(
  provider: OAuthProviderId,
  error: unknown
): string {
  const raw =
    (error as { message?: string } | null)?.message ||
    (typeof error === 'string' ? error : '') ||
    '';
  const lower = raw.toLowerCase();
  const label = provider === 'apple' ? 'Apple (iCloud)' : 'Google';

  if (
    provider === 'apple' &&
    (lower.includes('unsupported provider') ||
      lower.includes('provider is not enabled') ||
      lower.includes('not enabled'))
  ) {
    return "La connexion Apple (iCloud) n'est pas encore activée dans Supabase Auth (Authentication → Providers → Apple).";
  }
  if (lower.includes('popup') || lower.includes('blocked')) {
    return `Fenêtre bloquée : autorisez les popups ou ouvrez l'application dans un nouvel onglet pour vous connecter avec ${label}.`;
  }
  if (lower.includes('cancel') || lower.includes('annul')) {
    return `Connexion ${label} annulée.`;
  }
  if (raw.trim()) return raw;
  return `Impossible de démarrer la connexion ${label}.`;
}

function isEmbeddedInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function isTrustedOAuthOrigin(origin: string): boolean {
  if (typeof window === 'undefined') return false;
  return origin === window.location.origin;
}

async function signInWithOAuthProvider(
  provider: OAuthProviderId
): Promise<AppUser | null> {
  const providerLabel = provider === 'apple' ? 'Apple (iCloud)' : 'Google';

  if (!isEmbeddedInIframe()) {
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: window.location.origin,
      },
    });
    if (error) {
      throw new Error(formatOAuthErrorMessage(provider, error));
    }
    const { data } = await supabase.auth.getSession();
    return mapSupabaseUser(data.session?.user ?? null, data.session);
  }

  // Inside an iframe (e.g. AI Studio Preview), OAuth providers refuse X-Frame-Options.
  // Open the popup synchronously before async calls so mobile/desktop browsers do not block it.
  const popup = window.open(
    'about:blank',
    provider === 'apple' ? 'fj_apple_oauth' : 'fj_google_oauth',
    'width=520,height=680,menubar=no,toolbar=no,status=no'
  );
  if (!popup) {
    throw new Error(
      `Fenêtre bloquée : autorisez les popups ou ouvrez l'application dans un nouvel onglet pour vous connecter avec ${providerLabel}.`
    );
  }

  try {
    const doc = popup.document;
    const p = doc.createElement('p');
    p.textContent = `Redirection vers ${providerLabel} en cours...`;
    p.style.fontFamily = 'system-ui, sans-serif';
    p.style.textAlign = 'center';
    p.style.marginTop = '40vh';
    p.style.color = '#1e293b';
    doc.body.replaceChildren(p);
  } catch {
    // ignore popup DOM setup error
  }

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: `${window.location.origin}/auth/callback`,
      skipBrowserRedirect: true,
    },
  });

  if (error || !data?.url) {
    try {
      popup.close();
    } catch {
      // ignore close error
    }
    throw new Error(
      formatOAuthErrorMessage(
        provider,
        error || `Impossible de démarrer la connexion ${providerLabel}.`
      )
    );
  }

  let safeOAuthUrl = '';
  try {
    const parsedOAuth = new URL(data.url);
    const expectedOrigin = new URL(SUPABASE_URL).origin;
    if (parsedOAuth.protocol === 'https:' && parsedOAuth.origin === expectedOrigin) {
      safeOAuthUrl = parsedOAuth.toString();
    }
  } catch {
    safeOAuthUrl = '';
  }

  if (!safeOAuthUrl) {
    try {
      popup.close();
    } catch {
      // ignore close error
    }
    throw new Error('URL de redirection OAuth invalide.');
  }

  popup.location.href = safeOAuthUrl;

  return new Promise<AppUser | null>((resolve, reject) => {
    let settled = false;
    let pollTimer = 0;
    let timeoutTimer = 0;

    const cleanup = () => {
      window.removeEventListener('message', handleMessage);
      if (pollTimer) window.clearInterval(pollTimer);
      if (timeoutTimer) window.clearTimeout(timeoutTimer);
    };

    const handleMessage = async (event: MessageEvent) => {
      if (event.source !== popup || !isTrustedOAuthOrigin(event.origin)) return;
      const msg = event.data as {
        type?: string;
        hash?: string;
        search?: string;
      } | null;
      if (!msg || msg.type !== 'FJ_SUPABASE_OAUTH') return;

      if (settled) return;
      settled = true;
      cleanup();
      try {
        popup.close();
      } catch {
        // ignore close error
      }

      try {
        const hashParams = new URLSearchParams((msg.hash || '').replace(/^#/, ''));
        const searchParams = new URLSearchParams((msg.search || '').replace(/^\?/, ''));

        const oauthError =
          hashParams.get('error_description') ||
          hashParams.get('error') ||
          searchParams.get('error_description') ||
          searchParams.get('error');
        if (oauthError) {
          reject(new Error(formatOAuthErrorMessage(provider, oauthError)));
          return;
        }

        const accessToken = hashParams.get('access_token');
        const refreshToken = hashParams.get('refresh_token');
        const code = searchParams.get('code');

        if (accessToken && refreshToken) {
          const { data: sessData, error: sessError } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (sessError) {
            reject(sessError);
            return;
          }
          if (sessData.session?.user) {
            await upsertUserProfile(sessData.session.user);
          }
          resolve(mapSupabaseUser(sessData.session?.user ?? null, sessData.session));
          return;
        }

        if (code) {
          const { data: codeData, error: codeError } =
            await supabase.auth.exchangeCodeForSession(code);
          if (codeError) {
            reject(codeError);
            return;
          }
          if (codeData.session?.user) {
            await upsertUserProfile(codeData.session.user);
          }
          resolve(mapSupabaseUser(codeData.session?.user ?? null, codeData.session));
          return;
        }

        const { data: fallback } = await supabase.auth.getSession();
        resolve(mapSupabaseUser(fallback.session?.user ?? null, fallback.session));
      } catch (err) {
        reject(err);
      }
    };

    window.addEventListener('message', handleMessage);

    pollTimer = window.setInterval(() => {
      if (!settled && popup.closed) {
        window.setTimeout(async () => {
          if (settled) return;
          settled = true;
          cleanup();
          const { data: current } = await supabase.auth.getSession();
          if (current.session?.user) {
            resolve(mapSupabaseUser(current.session.user, current.session));
          } else {
            reject(new Error(`Connexion ${providerLabel} annulée.`));
          }
        }, 500);
      }
    }, 400);

    timeoutTimer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        popup.close();
      } catch {
        // ignore close error
      }
      reject(new Error(`Délai de connexion ${providerLabel} dépassé.`));
    }, 180_000);
  });
}

export async function signInWithGoogle(): Promise<AppUser | null> {
  return signInWithOAuthProvider('google');
}

export async function signInWithApple(): Promise<AppUser | null> {
  return signInWithOAuthProvider('apple');
}

export async function signOutUser(): Promise<void> {
  await supabase.auth.signOut();
}

export async function upsertUserProfile(user: SupabaseUser): Promise<void> {
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const oauthName = extractOAuthDisplayName(user);
  const oauthAvatar =
    (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
    (typeof meta.picture === 'string' && meta.picture.trim()) ||
    '';

  const { data: existing } = await supabase
    .from('profiles')
    .select('id, full_name, avatar_url, email')
    .eq('id', user.id)
    .maybeSingle();

  if (existing) {
    const patch: Record<string, string> = {};
    if (!String(existing.full_name || '').trim() && oauthName) {
      patch.full_name = oauthName;
    }
    if (!String(existing.avatar_url || '').trim() && oauthAvatar) {
      patch.avatar_url = oauthAvatar;
    }
    if (user.email && existing.email !== user.email) {
      patch.email = user.email;
    }
    if (Object.keys(patch).length > 0) {
      const { error } = await supabase.from('profiles').update(patch).eq('id', user.id);
      if (error) {
        console.warn('Supabase profiles sync update error:', error.message);
      }
    }
    return;
  }

  const { error } = await supabase.from('profiles').upsert(
    {
      id: user.id,
      email: user.email || '',
      full_name: oauthName,
      avatar_url: oauthAvatar,
    },
    { onConflict: 'id' }
  );

  if (error) {
    console.warn('Supabase profiles upsert error:', error.message);
  }
}

function sanitizeStorageFileName(rawName: string, mimeType: string): string {
  const fallbackExt = mimeType.includes('mp4')
    ? 'mp4'
    : mimeType.includes('webm')
      ? 'webm'
      : mimeType.includes('jpeg') || mimeType.includes('jpg')
        ? 'jpg'
        : mimeType.includes('png')
          ? 'png'
          : 'webp';

  const cleaned = (rawName || `media.${fallbackExt}`)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '');

  if (!cleaned) {
    return `media.${fallbackExt}`;
  }
  if (!cleaned.includes('.')) {
    return `${cleaned}.${fallbackExt}`;
  }
  return cleaned.slice(0, 96);
}

function createAbortError(message = 'Envoi annulé.'): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function uploadViaXhrToSupabaseStorage(
  objectPath: string,
  blob: Blob,
  mimeType: string,
  accessToken: string,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }

    const encodedPath = objectPath
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const endpoint = `${SUPABASE_URL}/storage/v1/object/${FJ_MEDIA_BUCKET}/${encodedPath}`;

    const xhr = new XMLHttpRequest();
    let settled = false;

    const onAbort = () => {
      if (settled) return;
      settled = true;
      try {
        xhr.abort();
      } catch {
        // ignore abort error
      }
      reject(createAbortError());
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const cleanup = () => {
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
    };

    xhr.open('POST', endpoint, true);
    xhr.timeout = 180_000;
    xhr.setRequestHeader('apikey', SUPABASE_ANON_KEY);
    xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    xhr.setRequestHeader('x-upsert', 'false');

    xhr.upload.onprogress = (ev) => {
      if (settled || !ev.lengthComputable || ev.total <= 0) return;
      const pct = Math.min(99, Math.max(1, Math.round((ev.loaded / ev.total) * 99)));
      onProgress?.(pct);
    };

    xhr.onload = () => {
      cleanup();
      if (settled) return;
      settled = true;
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
        return;
      }
      let msg = `Erreur Supabase Storage (${xhr.status})`;
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as {
          message?: string;
          error?: string;
        };
        if (parsed.message || parsed.error) {
          msg = parsed.message || parsed.error || msg;
        }
      } catch {
        // ignore non-json response
      }
      const err = new Error(msg) as Error & { status?: number };
      err.status = xhr.status;
      reject(err);
    };

    xhr.onerror = () => {
      cleanup();
      if (settled) return;
      settled = true;
      reject(new Error('Micro-coupure réseau détectée pendant le transfert.'));
    };

    xhr.ontimeout = () => {
      cleanup();
      if (settled) return;
      settled = true;
      reject(new Error("Délai d'envoi dépassé sur votre connexion mobile."));
    };

    xhr.onabort = () => {
      cleanup();
      if (settled) return;
      settled = true;
      reject(createAbortError());
    };

    const formData = new FormData();
    formData.append('cacheControl', '31536000');
    formData.append('', new File([blob], objectPath.split('/').pop() || 'media', { type: mimeType }));
    xhr.send(formData);
  });
}

function waitForOnlineOrDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    let timerId: number | null = null;
    const onAbort = () => {
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener('online', onOnline);
      reject(createAbortError());
    };
    const onOnline = () => {
      if (timerId !== null) window.clearTimeout(timerId);
      signal?.removeEventListener('abort', onAbort);
      window.removeEventListener('online', onOnline);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && !navigator.onLine) {
      window.addEventListener('online', onOnline, { once: true });
      timerId = window.setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        window.removeEventListener('online', onOnline);
        resolve();
      }, Math.max(ms, 8000));
    } else {
      timerId = window.setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        window.removeEventListener('online', onOnline);
        resolve();
      }, ms);
    }
  });
}

const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/webm',
]);
const MAX_STORAGE_UPLOAD_BYTES = 26_214_400; // 25 Mo

export async function uploadBlobToFjTechMedia(options: {
  folder: 'posts' | 'statuts' | 'uploads';
  blob: Blob;
  mimeType: string;
  fileName?: string;
  onProgress?: (percent: number) => void;
  onStatus?: (status: string) => void;
  signal?: AbortSignal;
}): Promise<{ publicUrl: string; path: string }> {
  const normalizedMime = (options.mimeType || options.blob.type || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(normalizedMime)) {
    throw new Error('Format de fichier non autorisé (JPG, PNG, WebP, MP4, WebM uniquement).');
  }
  if (options.blob.size <= 0 || options.blob.size > MAX_STORAGE_UPLOAD_BYTES) {
    throw new Error('La taille du fichier doit être comprise entre 1 octet et 25 Mo.');
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const session = sessionData.session;
  const user = session?.user;
  if (!session?.access_token || !user) {
    throw new Error('Connectez-vous avec Google pour publier un média.');
  }

  const safeName = sanitizeStorageFileName(options.fileName || '', normalizedMime);
  const objectPath = `${options.folder}/${user.id}/${Date.now()}_${safeName}`;

  const tryOfficialSdkUpload = async (): Promise<{ publicUrl: string; path: string } | null> => {
    const { error: sdkError } = await supabase.storage
      .from(FJ_MEDIA_BUCKET)
      .upload(objectPath, options.blob, {
        contentType: normalizedMime,
        cacheControl: '31536000',
        upsert: false,
      });
    if (sdkError) {
      return null;
    }
    options.onProgress?.(100);
    const { data: urlData } = supabase.storage.from(FJ_MEDIA_BUCKET).getPublicUrl(objectPath);
    if (!urlData?.publicUrl) return null;
    return { publicUrl: urlData.publicUrl, path: objectPath };
  };

  const maxAttempts = 5;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (options.signal?.aborted) {
      throw createAbortError();
    }
    try {
      const { data: latestSession } = await supabase.auth.getSession();
      const token = latestSession.session?.access_token || session.access_token;
      await uploadViaXhrToSupabaseStorage(
        objectPath,
        options.blob,
        normalizedMime,
        token,
        options.onProgress,
        options.signal
      );

      const { data: urlData } = supabase.storage.from(FJ_MEDIA_BUCKET).getPublicUrl(objectPath);
      if (!urlData?.publicUrl) {
        throw new Error('URL publique Supabase introuvable après envoi.');
      }
      return { publicUrl: urlData.publicUrl, path: objectPath };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' || options.signal?.aborted) {
        throw err;
      }
      const status = (err as { status?: number })?.status;
      if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
        const sdkResult = await tryOfficialSdkUpload();
        if (sdkResult) return sdkResult;
        throw new Error(err instanceof Error ? err.message : "Échec de l'envoi.");
      }
      // On mobile WebViews where XHR FormData fails without HTTP status, try official SDK upload before waiting
      if (attempt >= 2 && (typeof navigator === 'undefined' || navigator.onLine)) {
        const sdkResult = await tryOfficialSdkUpload().catch(() => null);
        if (sdkResult) return sdkResult;
      }
      lastError = err;
      if (attempt < maxAttempts) {
        options.onStatus?.(
          typeof navigator !== 'undefined' && !navigator.onLine
            ? 'Réseau coupé · Reprise automatique...'
            : `Micro-coupure · Reprise automatique (${attempt}/${maxAttempts - 1})...`
        );
        await waitForOnlineOrDelay(1500 * attempt, options.signal);
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Impossible d'envoyer le média vers Supabase.");
}

function resolveEmbeddedProfile(
  raw: SupabaseProfileRow | SupabaseProfileRow[] | null | undefined,
  fallbackMap?: Map<string, SupabaseProfileRow>,
  userId?: string
): SupabaseProfileRow | undefined {
  if (Array.isArray(raw)) {
    if (raw[0]) return raw[0];
  } else if (raw && typeof raw === 'object') {
    return raw;
  }
  return userId ? fallbackMap?.get(userId) : undefined;
}

async function fetchProfilesMapByIds(userIds: string[]): Promise<Map<string, SupabaseProfileRow>> {
  const map = new Map<string, SupabaseProfileRow>();
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return map;

  const publicRes = await supabase
    .from('public_profiles')
    .select('id, full_name, avatar_url')
    .in('id', uniqueIds);

  if (!publicRes.error && Array.isArray(publicRes.data)) {
    for (const row of publicRes.data as Array<{ id: string; full_name?: string; avatar_url?: string }>) {
      map.set(row.id, {
        id: row.id,
        email: '',
        full_name: row.full_name || '',
        avatar_url: sanitizeMediaUrl(row.avatar_url || ''),
      });
    }
    return map;
  }

  const fallbackRes = await supabase
    .from('profiles')
    .select('id, full_name, avatar_url')
    .in('id', uniqueIds);

  if (!fallbackRes.error && Array.isArray(fallbackRes.data)) {
    for (const row of fallbackRes.data as Array<{ id: string; full_name?: string; avatar_url?: string }>) {
      map.set(row.id, {
        id: row.id,
        email: '',
        full_name: row.full_name || '',
        avatar_url: sanitizeMediaUrl(row.avatar_url || ''),
      });
    }
  }
  return map;
}

function mapPostRowToVideoPost(
  row: SupabasePostRow,
  profileMap?: Map<string, SupabaseProfileRow>
): VideoPost {
  const profile = resolveEmbeddedProfile(row.profiles, profileMap, row.user_id);
  const authorName = (profile?.full_name || '').trim() || 'Membre FJ';
  const authorAvatarUrl = sanitizeMediaUrl(profile?.avatar_url || '');
  const rawCaption = String(row.caption || '').trim();
  const lines = rawCaption
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const title = lines.length > 1 ? lines[0].slice(0, 120) : rawCaption.slice(0, 80) || 'Publication FJ';
  const summary = lines.length > 1 ? lines.slice(1).join('\n') : rawCaption;

  const mediaUrl = sanitizeMediaUrl(String(row.media_url || '').trim());
  const rawMediaType = String(row.media_type || '').toLowerCase();
  const isVideo =
    rawMediaType === 'video' ||
    (rawMediaType !== 'image' &&
      rawMediaType !== 'photos' &&
      rawMediaType !== 'text' &&
      /\.(mp4|webm|mov)(\?|$)/i.test(mediaUrl));
  const isPhoto =
    rawMediaType === 'image' ||
    rawMediaType === 'photos' ||
    (!isVideo && Boolean(mediaUrl) && rawMediaType !== 'text');

  return {
    id: String(row.id),
    authorUid: String(row.user_id || ''),
    authorName,
    authorAvatarUrl,
    whatsappPhone: '',
    technicianId: String(row.user_id || ''),
    title,
    city: 'Cameroun',
    category: 'Terrain & Chantier',
    duration: isVideo ? '00:30' : isPhoto ? '1 photo' : 'Texte',
    durationSeconds: isVideo ? 30 : 0,
    viewsLabel: 'Nouveau',
    viewsCount: 0,
    sharesCount: 0,
    summary,
    steps: [],
    mediaType: isVideo ? 'video' : isPhoto ? 'photos' : 'text',
    postKind: isVideo ? 'video' : isPhoto ? 'chantier' : 'text',
    photoUrls: isPhoto && mediaUrl ? [mediaUrl] : [],
    videoUrl: isVideo ? mediaUrl : '',
    thumbnailUrl: isPhoto ? mediaUrl : '',
    accentColor: '#2563EB',
    createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
  };
}

const FJ_TEXT_STATUT_PREFIX = 'fjtext:';

function isSafeHexColor(value?: string | null): string {
  const trimmed = String(value || '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(trimmed) ? trimmed : '#2563EB';
}

function encodeTextStatutEnvelope(payload: {
  caption: string;
  title: string;
  city: string;
  category: string;
  accentColor: string;
  whatsappPhone?: string;
}): string {
  const build = (captionSlice: string) =>
    `${FJ_TEXT_STATUT_PREFIX}${encodeURIComponent(
      JSON.stringify({
        c: captionSlice,
        t: payload.title.slice(0, 80),
        ci: payload.city.slice(0, 40),
        ca: payload.category.slice(0, 40),
        ac: payload.accentColor,
        wp: (payload.whatsappPhone || '').slice(0, 30),
      })
    )}`;

  let captionText = payload.caption.slice(0, 400);
  let encoded = build(captionText);
  while (encoded.length > 980 && captionText.length > 10) {
    captionText = captionText.slice(0, Math.max(10, Math.floor(captionText.length * 0.8)));
    encoded = build(captionText);
  }
  return encoded.slice(0, 1000);
}

function decodeTextStatutEnvelope(rawMediaUrl: string): {
  caption?: string;
  title?: string;
  city?: string;
  category?: string;
  accentColor?: string;
  whatsappPhone?: string;
} | null {
  if (!rawMediaUrl.startsWith(FJ_TEXT_STATUT_PREFIX)) return null;
  try {
    const jsonStr = decodeURIComponent(rawMediaUrl.slice(FJ_TEXT_STATUT_PREFIX.length));
    const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      caption: typeof parsed.c === 'string' ? parsed.c : '',
      title: typeof parsed.t === 'string' ? parsed.t : '',
      city: typeof parsed.ci === 'string' ? parsed.ci : '',
      category: typeof parsed.ca === 'string' ? parsed.ca : '',
      accentColor: typeof parsed.ac === 'string' ? parsed.ac : '',
      whatsappPhone: typeof parsed.wp === 'string' ? parsed.wp : '',
    };
  } catch {
    return null;
  }
}

function mapStatutRowToStoryItem(
  row: SupabaseStatutRow,
  profileMap?: Map<string, SupabaseProfileRow>
): StoryItem {
  const profile = resolveEmbeddedProfile(row.profiles, profileMap, row.user_id);
  const authorName = (profile?.full_name || '').trim() || 'Membre FJ';
  const authorAvatarUrl = sanitizeMediaUrl(profile?.avatar_url || '');
  const rawMediaField = String(row.media_url || '').trim();
  const textEnvelope = decodeTextStatutEnvelope(rawMediaField);
  const mediaUrl = textEnvelope ? '' : sanitizeMediaUrl(rawMediaField);
  const rawMediaType = String(row.media_type || '').toLowerCase();
  const mediaType: StoryItem['mediaType'] =
    rawMediaType === 'video'
      ? 'video'
      : rawMediaType === 'image' || rawMediaType === 'photo'
        ? 'image'
        : mediaUrl
          ? /\.(mp4|webm|mov)(\?|$)/i.test(mediaUrl)
            ? 'video'
            : 'image'
          : 'text';

  const caption = String(row.caption || textEnvelope?.caption || '').trim();
  const customTitle = String(row.title || textEnvelope?.title || '').trim();
  const city = String(row.city || textEnvelope?.city || '').trim() || 'Cameroun';
  const category = String(row.category || textEnvelope?.category || '').trim() || 'Statut 24 h';
  const accentColor = isSafeHexColor(row.accent_color || textEnvelope?.accentColor);
  const whatsappPhone = String(row.whatsapp_phone || textEnvelope?.whatsappPhone || '').trim();
  const resolvedTitle =
    customTitle || (caption ? caption.slice(0, 60) : `Statut de ${authorName}`);

  return {
    id: String(row.id),
    authorUid: String(row.user_id || ''),
    authorName,
    authorAvatarUrl,
    whatsappPhone,
    city,
    category,
    title: resolvedTitle,
    caption,
    accentColor,
    mediaType,
    mediaUrl,
    thumbnailUrl: mediaType === 'image' ? mediaUrl : '',
    durationSeconds: mediaType === 'video' ? 30 : 0,
    variant: 'default',
    createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
  };
}

export async function fetchSupabasePosts(limitCount = 60): Promise<VideoPost[]> {
  const plain = await supabase
    .from('posts')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limitCount);

  if (plain.error || !Array.isArray(plain.data)) {
    if (plain.error) {
      console.warn('Supabase posts fetch error:', plain.error.message);
    }
    return [];
  }

  const rows = plain.data as SupabasePostRow[];
  const profileMap = await fetchProfilesMapByIds(rows.map((r) => r.user_id));
  return rows.map((row) => mapPostRowToVideoPost(row, profileMap));
}

export async function fetchSupabasePostById(postId: string): Promise<VideoPost | null> {
  const plain = await supabase.from('posts').select('*').eq('id', postId).maybeSingle();
  if (plain.error || !plain.data) return null;
  const row = plain.data as SupabasePostRow;
  const profileMap = await fetchProfilesMapByIds([row.user_id]);
  return mapPostRowToVideoPost(row, profileMap);
}

export async function createSupabasePost(params: {
  userId: string;
  caption: string;
  mediaUrl: string;
  mediaType: 'video' | 'image' | 'text';
}): Promise<VideoPost | null> {
  const { data, error } = await supabase
    .from('posts')
    .insert({
      user_id: params.userId,
      caption: params.caption,
      media_url: params.mediaUrl,
      media_type: params.mediaType,
    })
    .select('*')
    .single();

  if (error) {
    throw new Error(error.message || 'Impossible de enregistrer la publication.');
  }
  const row = data as SupabasePostRow;
  const profileMap = await fetchProfilesMapByIds([row.user_id]);
  return mapPostRowToVideoPost(row, profileMap);
}

export async function deleteSupabasePost(postId: string): Promise<void> {
  const { error } = await supabase.from('posts').delete().eq('id', postId);
  if (error) {
    throw new Error(error.message || 'Impossible de supprimer la publication.');
  }
}

export async function fetchActiveSupabaseStatuts(limitCount = 60): Promise<StoryItem[]> {
  const nowIso = new Date().toISOString();

  // Read statuts without requesting private profile emails
  let plain = await supabase
    .from('statuts')
    .select('*')
    .gt('expires_at', nowIso)
    .order('created_at', { ascending: false })
    .limit(limitCount);

  if (plain.error) {
    const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    plain = await supabase
      .from('statuts')
      .select('*')
      .gt('created_at', cutoffIso)
      .order('created_at', { ascending: false })
      .limit(limitCount);
  }

  if (plain.error || !Array.isArray(plain.data)) {
    if (plain.error) {
      console.warn('Supabase statuts fetch error:', plain.error.message);
    }
    return [];
  }

  const rows = plain.data as SupabaseStatutRow[];
  const profileMap = await fetchProfilesMapByIds(rows.map((r) => r.user_id));
  return rows.map((row) => mapStatutRowToStoryItem(row, profileMap));
}

export async function createSupabaseStatut(params: {
  userId: string;
  mediaUrl: string;
  mediaType: 'video' | 'image' | 'text';
  caption?: string;
  title?: string;
  city?: string;
  category?: string;
  accentColor?: string;
  whatsappPhone?: string;
}): Promise<StoryItem | null> {
  const expiresAtIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const cleanCaption = String(params.caption || '').trim().slice(0, 1000);
  const cleanTitle = String(params.title || '').trim().slice(0, 150);
  const cleanCity = String(params.city || '').trim().slice(0, 80) || 'Cameroun';
  const cleanCategory = String(params.category || '').trim().slice(0, 80) || 'Statut 24 h';
  const cleanAccent = isSafeHexColor(params.accentColor);
  const cleanWhatsappPhone = String(params.whatsappPhone || '').trim().slice(0, 30);
  const safeMediaUrl = params.mediaType === 'text' ? '' : sanitizeMediaUrl(params.mediaUrl).slice(0, 1000);

  let res = await supabase
    .from('statuts')
    .insert({
      user_id: params.userId,
      media_url: safeMediaUrl,
      media_type: params.mediaType,
      caption: cleanCaption,
      title: cleanTitle,
      city: cleanCity,
      category: cleanCategory,
      accent_color: cleanAccent,
      whatsapp_phone: cleanWhatsappPhone,
      expires_at: expiresAtIso,
    })
    .select('*')
    .single();

  if (res.error) {
    // Fallback without whatsapp_phone column if SQL migration hasn't been applied yet
    res = await supabase
      .from('statuts')
      .insert({
        user_id: params.userId,
        media_url: safeMediaUrl,
        media_type: params.mediaType,
        caption: cleanCaption,
        title: cleanTitle,
        city: cleanCity,
        category: cleanCategory,
        accent_color: cleanAccent,
        expires_at: expiresAtIso,
      })
      .select('*')
      .single();
  }

  if (res.error) {
    // Fallback if extended text/metadata columns have not yet been applied to the database schema
    const fallbackMediaUrl =
      params.mediaType === 'text' && (cleanCaption || cleanTitle)
        ? encodeTextStatutEnvelope({
            caption: cleanCaption,
            title: cleanTitle,
            city: cleanCity,
            category: cleanCategory,
            accentColor: cleanAccent,
            whatsappPhone: cleanWhatsappPhone,
          })
        : safeMediaUrl;

    res = await supabase
      .from('statuts')
      .insert({
        user_id: params.userId,
        media_url: fallbackMediaUrl,
        media_type: params.mediaType,
        expires_at: expiresAtIso,
      })
      .select('*')
      .single();

    if (res.error) {
      res = await supabase
        .from('statuts')
        .insert({
          user_id: params.userId,
          media_url: fallbackMediaUrl,
          media_type: params.mediaType,
        })
        .select('*')
        .single();
    }
  }

  if (res.error) {
    throw new Error(res.error.message || 'Impossible de publier le statut.');
  }

  const row = res.data as SupabaseStatutRow;
  const profileMap = await fetchProfilesMapByIds([row.user_id]);
  const mapped = mapStatutRowToStoryItem(row, profileMap);
  if (!mapped.whatsappPhone && cleanWhatsappPhone) {
    mapped.whatsappPhone = cleanWhatsappPhone;
  }
  return mapped;
}

export async function deleteSupabaseStatut(statutId: string): Promise<void> {
  const { error } = await supabase.from('statuts').delete().eq('id', statutId);
  if (error) {
    throw new Error(error.message || 'Impossible de supprimer ce statut.');
  }
}

export async function fetchSupabaseProfiles(limitCount = 250): Promise<SupabaseProfileRow[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, full_name, avatar_url, created_at, updated_at')
    .limit(limitCount);

  if (error || !Array.isArray(data)) {
    return [];
  }
  return data as SupabaseProfileRow[];
}
