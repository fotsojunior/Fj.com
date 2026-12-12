import { sanitizeMediaUrl } from './url';

export interface NetworkVideoBudget {
  isSlowNetwork: boolean;
  saveData: boolean;
  aheadCount: number;
  concurrency: number;
  preloadTimeoutMs: number;
}

interface NetworkInformationLike {
  effectiveType?: string;
  saveData?: boolean;
  downlink?: number;
}

export interface VideoWarmItem {
  videoUrl?: string | null;
  posterUrl?: string | null;
}

const preconnectedOrigins = new Set<string>();
const warmedPosters = new Set<string>();
const warmedVideoUrls = new Set<string>();
const MAX_WARMED_URLS = 60;

const inFlightUrls = new Set<string>();
let warmQueue: VideoWarmItem[] = [];
let activeWarmCount = 0;
let activeVideoUrl: string | null = null;
let activeVideoBusy = false;
let cancelCurrentWarm: (() => void) | null = null;

export function setActiveVideoPreloadState(url: string | null, busy: boolean): void {
  activeVideoUrl = sanitizeMediaUrl(url) || null;
  activeVideoBusy = busy;
  if (busy) {
    warmQueue = [];
    if (cancelCurrentWarm) {
      cancelCurrentWarm();
      cancelCurrentWarm = null;
    }
  }
}

export function getNetworkVideoBudget(): NetworkVideoBudget {
  if (typeof navigator === 'undefined') {
    return {
      isSlowNetwork: false,
      saveData: false,
      aheadCount: 2,
      concurrency: 1,
      preloadTimeoutMs: 3200,
    };
  }

  const nav = navigator as Navigator & { connection?: NetworkInformationLike };
  const conn = nav.connection;
  const saveData = Boolean(conn?.saveData);
  const eff = (conn?.effectiveType || '').toLowerCase();
  const downlink = typeof conn?.downlink === 'number' ? conn.downlink : 0;

  const isSlow =
    saveData ||
    eff === 'slow-2g' ||
    eff === '2g' ||
    eff === '3g' ||
    (downlink > 0 && downlink < 1.8);

  if (saveData || isSlow) {
    return {
      isSlowNetwork: true,
      saveData,
      aheadCount: 1,
      concurrency: 1,
      preloadTimeoutMs: 3600,
    };
  }

  return {
    isSlowNetwork: false,
    saveData: false,
    aheadCount: 2,
    concurrency: 1,
    preloadTimeoutMs: 3000,
  };
}

export function ensureOriginPreconnect(mediaUrl?: string | null): void {
  if (typeof document === 'undefined' || !mediaUrl) return;
  const safe = sanitizeMediaUrl(mediaUrl);
  if (!safe || !safe.startsWith('https://')) return;
  try {
    const origin = new URL(safe).origin;
    if (preconnectedOrigins.has(origin)) return;
    preconnectedOrigins.add(origin);

    const dns = document.createElement('link');
    dns.rel = 'dns-prefetch';
    dns.href = origin;
    document.head.appendChild(dns);

    const pre = document.createElement('link');
    pre.rel = 'preconnect';
    pre.href = origin;
    pre.crossOrigin = 'anonymous';
    document.head.appendChild(pre);
  } catch {
    // ignore malformed URLs
  }
}

export function warmMediaOrigins(urls: Array<string | null | undefined>): void {
  for (const url of urls) {
    if (url) ensureOriginPreconnect(url);
  }
}

export function warmMediaImage(imageUrl?: string | null): void {
  if (typeof Image === 'undefined' || !imageUrl) return;
  const safe = sanitizeMediaUrl(imageUrl);
  if (!safe || !safe.startsWith('https://') || warmedPosters.has(safe)) return;

  ensureOriginPreconnect(safe);

  if (warmedPosters.size >= MAX_WARMED_URLS) {
    const oldest = warmedPosters.values().next().value;
    if (oldest) warmedPosters.delete(oldest);
  }
  warmedPosters.add(safe);

  const img = new Image();
  img.decoding = 'async';
  img.src = safe;
}

function disposeTempVideo(el: HTMLVideoElement): void {
  try {
    el.pause();
    el.removeAttribute('src');
    el.load();
  } catch {
    // ignore cleanup errors
  }
}

/**
 * Gently warms the first frame & initial buffer of an upcoming video into the browser media cache
 * when the active video is not busy, then immediately releases the temporary decoder.
 */
function warmSingleVideo(url: string, timeoutMs: number, isSlowNetwork: boolean): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (activeVideoBusy || url === activeVideoUrl) return Promise.resolve();
  if (warmedVideoUrls.has(url) || inFlightUrls.has(url)) return Promise.resolve();

  inFlightUrls.add(url);
  ensureOriginPreconnect(url);

  return new Promise<void>((resolve) => {
    const el = document.createElement('video');
    el.muted = true;
    el.playsInline = true;
    el.preload = isSlowNetwork ? 'metadata' : 'auto';
    el.setAttribute('playsinline', '');
    el.setAttribute('webkit-playsinline', '');

    let settled = false;
    let timer = 0;

    const cleanupListeners = () => {
      el.removeEventListener('loadeddata', onReady);
      el.removeEventListener('canplay', onReady);
      el.removeEventListener('error', onErrorOrTimeout);
    };

    const finish = (markWarmed: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanupListeners();
      inFlightUrls.delete(url);
      if (cancelCurrentWarm === abortWarm) {
        cancelCurrentWarm = null;
      }
      disposeTempVideo(el);
      if (markWarmed) {
        if (warmedVideoUrls.size >= MAX_WARMED_URLS) {
          const oldest = warmedVideoUrls.values().next().value;
          if (oldest) warmedVideoUrls.delete(oldest);
        }
        warmedVideoUrls.add(url);
      }
      resolve();
    };

    const abortWarm = () => finish(false);
    cancelCurrentWarm = abortWarm;

    const onReady = () => finish(true);
    const onErrorOrTimeout = () => finish(el.readyState >= 2);

    timer = window.setTimeout(onErrorOrTimeout, timeoutMs);
    el.addEventListener('loadeddata', onReady, { once: true });
    el.addEventListener('canplay', onReady, { once: true });
    el.addEventListener('error', onErrorOrTimeout, { once: true });

    el.src = url;
    try {
      el.load();
    } catch {
      finish(false);
    }
  });
}

function drainWarmQueue(): void {
  if (activeVideoBusy) return;
  const budget = getNetworkVideoBudget();
  while (activeWarmCount < budget.concurrency && warmQueue.length > 0) {
    const next = warmQueue.shift();
    if (!next) continue;
    const safeVideo = sanitizeMediaUrl(next.videoUrl);
    if (!safeVideo || !safeVideo.startsWith('https://')) continue;
    if (safeVideo === activeVideoUrl || warmedVideoUrls.has(safeVideo) || inFlightUrls.has(safeVideo)) {
      continue;
    }

    activeWarmCount += 1;
    void warmSingleVideo(safeVideo, budget.preloadTimeoutMs, budget.isSlowNetwork).finally(() => {
      activeWarmCount = Math.max(0, activeWarmCount - 1);
      drainWarmQueue();
    });
  }
}

export function warmUpcomingVideos(items: VideoWarmItem[]): void {
  if (typeof window === 'undefined' || items.length === 0) return;

  const budget = getNetworkVideoBudget();
  const deduped: VideoWarmItem[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    if (item.posterUrl) {
      warmMediaImage(item.posterUrl);
    }
    const safeVideo = sanitizeMediaUrl(item.videoUrl);
    if (
      !safeVideo ||
      !safeVideo.startsWith('https://') ||
      safeVideo === activeVideoUrl ||
      seen.has(safeVideo)
    ) {
      continue;
    }
    seen.add(safeVideo);
    ensureOriginPreconnect(safeVideo);
    if (!warmedVideoUrls.has(safeVideo)) {
      deduped.push({ videoUrl: safeVideo, posterUrl: item.posterUrl });
    }
    if (deduped.length >= budget.aheadCount) break;
  }

  if (activeVideoBusy || budget.saveData) {
    return;
  }

  warmQueue = deduped;
  drainWarmQueue();
}

export function isVideoPrewarmed(videoUrl?: string | null): boolean {
  const safe = sanitizeMediaUrl(videoUrl);
  if (!safe) return false;
  return warmedVideoUrls.has(safe);
}
