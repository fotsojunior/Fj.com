const SAFE_LOCAL_MEDIA_RE = /^\/api\/media\/[a-f0-9-]+\.(webp|jpg|png|webm|mp4)(\?.*)?$/i;

function isLocalhostHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]';
}

/**
 * Upgrades external http:// URLs to https:// (except local dev loopback) and blocks unsafe schemes.
 */
export function enforceHttpsUrl(rawUrl?: string | null): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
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
 * (/api/media/..., https://, or blob:), automatically upgrading external http:// to https://
 * to prevent mixed-content loads, and rejects javascript:, data:, vbscript:, etc.
 */
export function sanitizeMediaUrl(rawUrl?: string | null): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (SAFE_LOCAL_MEDIA_RE.test(trimmed)) return trimmed;
  if (trimmed.startsWith('blob:')) return trimmed;
  return enforceHttpsUrl(trimmed);
}

/**
 * Builds a safe download href for local /api/media/... URLs (appending ?download=1 and optional name)
 * or external https:// URLs. Returns empty string if the URL is unsafe.
 */
export function buildMediaDownloadHref(rawUrl?: string | null, suggestedName?: string): string {
  const safe = sanitizeMediaUrl(rawUrl);
  if (!safe || safe.startsWith('blob:')) return safe;
  if (safe.startsWith('/api/media/')) {
    const [pathPart, queryPart = ''] = safe.split('?');
    const params = new URLSearchParams(queryPart);
    params.set('download', '1');
    if (suggestedName) {
      const cleanName = suggestedName
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
      if (cleanName) {
        params.set('name', cleanName);
      }
    }
    return `${pathPart}?${params.toString()}`;
  }
  return safe;
}
