export const ADSENSE_PUBLISHER_ID = 'ca-pub-1754521563367610';

export const ADSENSE_FEED_SLOT = (import.meta.env.VITE_ADSENSE_FEED_SLOT || '').trim();
export const ADSENSE_MODAL_SLOT = (import.meta.env.VITE_ADSENSE_MODAL_SLOT || '').trim();

export type PublishSuccessKind =
  | 'post'
  | 'statut'
  | 'technician'
  | 'company'
  | 'product';

export interface PostPublishModalData {
  kind: PublishSuccessKind;
  title: string;
  subtitle?: string;
}

const SESSION_AD_CAP_KEY = 'fj_adsense_post_publish_cap_v1';
const MIN_INTERVAL_MS = 90_000;
const MIN_PUBLISHES_BETWEEN_ADS = 3;

interface SessionAdCapState {
  lastShownAt: number;
  publishesSinceLastAd: number;
}

let memoryCapState: SessionAdCapState = {
  lastShownAt: 0,
  publishesSinceLastAd: 0,
};

function readSessionCapState(): SessionAdCapState {
  if (typeof window === 'undefined') return memoryCapState;
  try {
    const raw = window.sessionStorage.getItem(SESSION_AD_CAP_KEY);
    if (!raw) return memoryCapState;
    const parsed = JSON.parse(raw) as Partial<SessionAdCapState>;
    const lastShownAt =
      typeof parsed.lastShownAt === 'number' && Number.isFinite(parsed.lastShownAt)
        ? parsed.lastShownAt
        : 0;
    const publishesSinceLastAd =
      typeof parsed.publishesSinceLastAd === 'number' &&
      Number.isFinite(parsed.publishesSinceLastAd)
        ? parsed.publishesSinceLastAd
        : 0;
    return { lastShownAt, publishesSinceLastAd };
  } catch {
    return memoryCapState;
  }
}

function writeSessionCapState(next: SessionAdCapState): void {
  memoryCapState = next;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SESSION_AD_CAP_KEY, JSON.stringify(next));
  } catch {
    // ignore storage access errors in restricted contexts
  }
}

/**
 * Enforces a per-session anti-spam frequency cap:
 * - First successful publication in the session shows the confirmation screen.
 * - Subsequent displays require BOTH at least 3 publications AND at least 90 seconds
 *   since the previous display.
 */
export function consumePostPublishAdEligibility(nowMs: number = Date.now()): boolean {
  const current = readSessionCapState();

  if (current.lastShownAt === 0) {
    writeSessionCapState({
      lastShownAt: nowMs,
      publishesSinceLastAd: 0,
    });
    return true;
  }

  const nextPublishCount = current.publishesSinceLastAd + 1;
  const elapsedMs = nowMs - current.lastShownAt;

  if (nextPublishCount >= MIN_PUBLISHES_BETWEEN_ADS && elapsedMs >= MIN_INTERVAL_MS) {
    writeSessionCapState({
      lastShownAt: nowMs,
      publishesSinceLastAd: 0,
    });
    return true;
  }

  writeSessionCapState({
    lastShownAt: current.lastShownAt,
    publishesSinceLastAd: nextPublishCount,
  });
  return false;
}

type AdsByGoogleQueue = unknown[] & { loaded?: boolean };

declare global {
  interface Window {
    adsbygoogle?: AdsByGoogleQueue;
  }
  interface ImportMetaEnv {
    readonly VITE_ADSENSE_FEED_SLOT?: string;
    readonly VITE_ADSENSE_MODAL_SLOT?: string;
  }
}

let scriptBlockedDetected = false;
let scriptProbeAttached = false;

export function isAdSenseScriptBlocked(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return true;
  if (scriptBlockedDetected) return true;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return false;
}

export function attachAdSenseScriptMonitor(onBlocked: () => void): () => void {
  if (typeof document === 'undefined') return () => {};
  const scriptEl = document.querySelector<HTMLScriptElement>(
    'script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]'
  );
  if (!scriptEl) {
    scriptBlockedDetected = true;
    onBlocked();
    return () => {};
  }

  const handleError = () => {
    scriptBlockedDetected = true;
    onBlocked();
  };

  if (!scriptProbeAttached) {
    scriptProbeAttached = true;
    scriptEl.addEventListener('error', () => {
      scriptBlockedDetected = true;
    });
  }

  scriptEl.addEventListener('error', handleError);
  return () => {
    scriptEl.removeEventListener('error', handleError);
  };
}
