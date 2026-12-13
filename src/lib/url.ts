function isLocalhostHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]';
}

function hasControlOrBackslash(value: string): boolean {
  return value.includes('\\') || /[\u0000-\u001F\u007F]/.test(value);
}

/**
 * Upgrades external http:// URLs to https:// (except local dev loopback) and blocks
 * protocol-relative redirects (//...) and unsafe schemes.
 */
export function enforceHttpsUrl(rawUrl?: string | null): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || hasControlOrBackslash(trimmed)) return '';
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) return '';
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return parsed.toString();
    if (parsed.protocol === 'http:') {
      if (isLocalhostHost(parsed.hostname)) return parsed.toString();
      parsed.protocol = 'https:';
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

/**
 * Validates that a media or avatar URL uses an allowed, safe scheme
 * (https:// or blob:), blocks legacy /api/media/ paths, and rejects
 * javascript:, data:, vbscript:, and protocol-relative URLs.
 */
export function sanitizeMediaUrl(rawUrl?: string | null): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || hasControlOrBackslash(trimmed)) return '';
  if (trimmed.startsWith('/api/') || trimmed === '/api' || trimmed.includes('/api/media/')) {
    return '';
  }
  if (trimmed.startsWith('blob:')) return trimmed;
  return enforceHttpsUrl(trimmed);
}

function normalizeDownloadFilename(suggestedName?: string): string {
  const raw = (suggestedName || 'fj-cameroun-media')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return raw || 'fj-cameroun-media';
}

export function isSupabaseStoragePublicUrl(rawUrl?: string | null): boolean {
  const safe = sanitizeMediaUrl(rawUrl);
  if (!safe || !safe.startsWith('https://')) return false;
  try {
    const parsed = new URL(safe);
    return (
      parsed.hostname.endsWith('.supabase.co') &&
      parsed.pathname.includes('/storage/v1/object/public/')
    );
  } catch {
    return false;
  }
}

/**
 * Builds a safe download href for https:// URLs. For Supabase Storage public URLs,
 * attaches ?download= so browsers force Content-Disposition: attachment instead of opening inline.
 */
export function buildMediaDownloadHref(rawUrl?: string | null, suggestedName?: string): string {
  const safe = sanitizeMediaUrl(rawUrl);
  if (!safe || safe.startsWith('blob:')) return safe;
  if (isSupabaseStoragePublicUrl(safe)) {
    try {
      const parsed = new URL(safe);
      const extMatch = /\.(mp4|webm|mov|webp|jpg|jpeg|png|gif|avif)(?:\?|$)/i.exec(parsed.pathname);
      const base = normalizeDownloadFilename(suggestedName);
      const ext = extMatch ? extMatch[1].toLowerCase().replace('jpeg', 'jpg') : '';
      const filename = ext && !base.endsWith(`.${ext}`) ? `${base}.${ext}` : base;
      parsed.searchParams.set('download', filename);
      return parsed.toString();
    } catch {
      return safe;
    }
  }
  return safe;
}

export function buildSameOriginMediaDownloadProxyHref(
  rawUrl?: string | null,
  suggestedName?: string
): string {
  const safe = sanitizeMediaUrl(rawUrl);
  if (!safe || !safe.startsWith('https://')) return '';
  const params = new URLSearchParams({
    url: safe,
    name: normalizeDownloadFilename(suggestedName),
  });
  return `/api/media/download?${params.toString()}`;
}

