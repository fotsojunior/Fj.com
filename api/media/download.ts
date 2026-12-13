import dns from 'node:dns/promises';
import net from 'node:net';
import { Readable } from 'node:stream';
import { sendJson, type ServerlessRequest, type ServerlessResponse } from '../_lib/pushUtils.js';

interface MediaDownloadRequest extends ServerlessRequest {
  url?: string;
  query?: Record<string, string | string[] | undefined>;
}

interface NodeWritableResponse extends ServerlessResponse {
  write?: (chunk: Buffer) => boolean;
  headersSent?: boolean;
}

const MAX_PROXY_DOWNLOAD_BYTES = 32 * 1024 * 1024; // 32 Mo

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
  return true;
}

async function assertSafePublicMediaUrl(rawUrl: string): Promise<URL> {
  if (!rawUrl || rawUrl.length > 2000) {
    throw new Error('URL média invalide.');
  }
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Seules les URL HTTPS sont autorisées.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL non autorisée.');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error('Port non autorisé.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Hôte non autorisé.');
  }
  if (net.isIP(host)) {
    if (isPrivateOrDisallowedIp(host)) {
      throw new Error('Adresse IP non autorisée.');
    }
    return parsed;
  }
  const resolved = await dns.lookup(host, { all: true, verbatim: true });
  if (!resolved || resolved.length === 0) {
    throw new Error('Hôte introuvable.');
  }
  for (const entry of resolved) {
    if (isPrivateOrDisallowedIp(entry.address)) {
      throw new Error('Adresse IP cible non autorisée.');
    }
  }
  return parsed;
}

function sanitizeAttachmentFilename(rawName: string, contentType: string): string {
  const base = (rawName || 'fj-cameroun-media')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9._-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'fj-cameroun-media';

  const cleanMime = contentType.split(';')[0].trim().toLowerCase();
  const extByMime: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
  };
  const ext = extByMime[cleanMime];
  if (!ext) return base;
  const withoutExt = base.replace(/\.[a-z0-9]{2,5}$/i, '');
  return `${withoutExt || 'fj-cameroun-media'}.${ext}`;
}

function extractQueryParam(req: MediaDownloadRequest, key: string): string {
  const qVal = req.query?.[key];
  if (typeof qVal === 'string') return qVal;
  if (Array.isArray(qVal) && typeof qVal[0] === 'string') return qVal[0];
  if (req.url) {
    try {
      const parsed = new URL(req.url, 'https://www.fj-tech.cc');
      return parsed.searchParams.get(key) || '';
    } catch {
      return '';
    }
  }
  return '';
}

export default async function handler(
  req: MediaDownloadRequest,
  res: NodeWritableResponse
): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Méthode non autorisée.' });
    return;
  }

  const rawUrl = extractQueryParam(req, 'url').trim();
  const rawName = extractQueryParam(req, 'name').trim();

  let currentUrl: URL;
  try {
    currentUrl = await assertSafePublicMediaUrl(rawUrl);
  } catch (err) {
    sendJson(res, 400, {
      error: err instanceof Error ? err.message : 'Lien média invalide.',
    });
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);

  try {
    let upstream: Response | null = null;
    for (let hop = 0; hop < 4; hop += 1) {
      const resp = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
      });
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) break;
        const nextResolved = new URL(loc, currentUrl).toString();
        currentUrl = await assertSafePublicMediaUrl(nextResolved);
        continue;
      }
      upstream = resp;
      break;
    }

    if (!upstream) {
      sendJson(res, 502, { error: 'Trop de redirections média.' });
      return;
    }
    if (upstream.status === 404) {
      sendJson(res, 404, { error: 'Média introuvable.' });
      return;
    }
    if (!upstream.ok) {
      sendJson(res, 502, { error: `Média indisponible (HTTP ${upstream.status}).` });
      return;
    }

    const contentType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const isMediaMime =
      (contentType.startsWith('image/') && contentType !== 'image/svg+xml') ||
      contentType.startsWith('video/');
    if (!isMediaMime) {
      sendJson(res, 415, { error: 'Type de fichier média non autorisé.' });
      return;
    }

    const contentLen = Number(upstream.headers.get('content-length') || 0);
    if (Number.isFinite(contentLen) && contentLen > MAX_PROXY_DOWNLOAD_BYTES) {
      sendJson(res, 413, { error: 'Ce fichier dépasse la taille maximale autorisée.' });
      return;
    }

    const filename = sanitizeAttachmentFilename(rawName, contentType);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (Number.isFinite(contentLen) && contentLen > 0) {
      res.setHeader('Content-Length', String(contentLen));
    }

    if (!upstream.body) {
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.statusCode = 200;
      res.end(buf);
      return;
    }

    res.statusCode = 200;
    const nodeStream = Readable.fromWeb(
      upstream.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>
    );
    let totalBytes = 0;

    await new Promise<void>((resolve, reject) => {
      nodeStream.on('data', (chunk: Buffer) => {
        totalBytes += chunk.length;
        if (totalBytes > MAX_PROXY_DOWNLOAD_BYTES) {
          nodeStream.destroy(new Error('MAX_BYTES_EXCEEDED'));
          return;
        }
        if (typeof res.write === 'function') {
          res.write(chunk);
        }
      });
      nodeStream.on('end', () => {
        res.end();
        resolve();
      });
      nodeStream.on('error', (streamErr) => {
        reject(streamErr);
      });
    });
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, 502, {
        error:
          err instanceof Error && err.name === 'AbortError'
            ? 'Délai dépassé lors du téléchargement.'
            : 'Impossible de télécharger ce média.',
      });
    } else {
      res.end();
    }
  } finally {
    clearTimeout(timeout);
  }
}
