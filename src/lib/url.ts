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

/**
 * Builds a safe download href for https:// URLs. Returns empty string if the URL is unsafe.
 */
export function buildMediaDownloadHref(rawUrl?: string | null, _suggestedName?: string): string {
  return sanitizeMediaUrl(rawUrl);
}
