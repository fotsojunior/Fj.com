export type CookieConsentStatus = 'unset' | 'accepted' | 'essential_only';

export type AnalyticsEventName =
  | 'page_view'
  | 'city_search'
  | 'category_filter'
  | 'whatsapp_click'
  | 'chat_open'
  | 'service_request_submit'
  | 'shop_order_submit'
  | 'quote_submit'
  | 'profile_publish'
  | 'cta_click';

const CONSENT_STORAGE_KEY = 'fj_cookie_consent_v1';
const ANALYTICS_LOCAL_LOG_KEY = 'fj_analytics_session_v1';

interface StoredConsent {
  status: 'accepted' | 'essential_only';
  updatedAt: number;
}

const consentListeners = new Set<() => void>();

export function getCookieConsentStatus(): CookieConsentStatus {
  if (typeof window === 'undefined') return 'unset';
  try {
    const raw = localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return 'unset';
    const parsed = JSON.parse(raw) as Partial<StoredConsent>;
    if (parsed.status === 'accepted' || parsed.status === 'essential_only') {
      return parsed.status;
    }
  } catch {
    // ignore storage errors
  }
  return 'unset';
}

export function setCookieConsentStatus(status: 'accepted' | 'essential_only'): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: StoredConsent = { status, updatedAt: Date.now() };
    localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(payload));
    if (status === 'essential_only') {
      localStorage.removeItem(ANALYTICS_LOCAL_LOG_KEY);
    }
  } catch {
    // ignore storage errors
  }
  for (const listener of consentListeners) {
    listener();
  }
}

export function reopenCookieConsentBanner(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(CONSENT_STORAGE_KEY);
  } catch {
    // ignore
  }
  for (const listener of consentListeners) {
    listener();
  }
}

export function subscribeCookieConsent(listener: () => void): () => void {
  consentListeners.add(listener);
  return () => {
    consentListeners.delete(listener);
  };
}

/**
 * Records audience/conversion events ONLY when the user explicitly accepted non-essential analytics.
 * Never sends PII (phone, email, names).
 */
export function trackAnalyticsEvent(
  eventName: AnalyticsEventName,
  metadata: Record<string, string | number | boolean> = {}
): void {
  if (typeof window === 'undefined') return;
  if (getCookieConsentStatus() !== 'accepted') return;

  const cleanMeta: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(metadata)) {
    if (typeof v === 'string') {
      cleanMeta[k.slice(0, 32)] = v.slice(0, 80);
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      cleanMeta[k.slice(0, 32)] = v;
    }
  }

  try {
    const prevRaw = localStorage.getItem(ANALYTICS_LOCAL_LOG_KEY);
    const counts = prevRaw ? (JSON.parse(prevRaw) as Record<string, number>) : {};
    counts[eventName] = (counts[eventName] || 0) + 1;
    localStorage.setItem(ANALYTICS_LOCAL_LOG_KEY, JSON.stringify(counts));
  } catch {
    // ignore
  }

  const body = JSON.stringify({
    event: eventName,
    path: window.location.pathname,
    meta: cleanMeta,
    ts: Date.now(),
  });

  try {
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: 'application/json' });
      navigator.sendBeacon('/api/analytics/event', blob);
      return;
    }
    void fetch('/api/analytics/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Never disrupt UX for analytics
  }
}
