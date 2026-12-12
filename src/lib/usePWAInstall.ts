import { useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface PWAInstallSnapshot {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
  isIOS: boolean;
}

function detectStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as unknown as { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    nav.standalone === true
  );
}

function detectIOSDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  const isIPadOS =
    window.navigator.platform === 'MacIntel' && (window.navigator.maxTouchPoints || 0) > 1;
  return /iphone|ipad|ipod/.test(ua) || isIPadOS;
}

const PWA_INSTALLED_STORAGE_KEY = 'fj_pwa_installed_v1';

function markPwaInstalledFlag(installed: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (installed) {
      localStorage.setItem(PWA_INSTALLED_STORAGE_KEY, '1');
      window.dispatchEvent(new CustomEvent('fj-pwa-installed'));
    } else {
      localStorage.removeItem(PWA_INSTALLED_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function isAppInstalledLocally(): boolean {
  if (detectStandaloneMode()) return true;
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(PWA_INSTALLED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

let sharedDeferredPrompt: BeforeInstallPromptEvent | null = null;
let sharedIsInstalled = detectStandaloneMode();
let listenersInitialized = false;
const subscribers = new Set<(snapshot: PWAInstallSnapshot) => void>();

function notifySubscribers() {
  const snapshot: PWAInstallSnapshot = {
    deferredPrompt: sharedDeferredPrompt,
    isInstalled: sharedIsInstalled || detectStandaloneMode(),
    isIOS: detectIOSDevice(),
  };
  subscribers.forEach((cb) => cb(snapshot));
}

function initPWAListeners() {
  if (listenersInitialized || typeof window === 'undefined') return;
  listenersInitialized = true;

  sharedIsInstalled = detectStandaloneMode();
  if (sharedIsInstalled) {
    markPwaInstalledFlag(true);
  }

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    sharedDeferredPrompt = e as BeforeInstallPromptEvent;
    markPwaInstalledFlag(false);
    notifySubscribers();
  });

  window.addEventListener('appinstalled', () => {
    sharedIsInstalled = true;
    sharedDeferredPrompt = null;
    markPwaInstalledFlag(true);
    notifySubscribers();
  });

  const displayMedia = window.matchMedia?.('(display-mode: standalone)');
  if (displayMedia && typeof displayMedia.addEventListener === 'function') {
    displayMedia.addEventListener('change', (ev) => {
      if (ev.matches) {
        sharedIsInstalled = true;
        sharedDeferredPrompt = null;
        markPwaInstalledFlag(true);
      } else {
        sharedIsInstalled = detectStandaloneMode();
      }
      notifySubscribers();
    });
  }
}

initPWAListeners();

export type PWAInstallTriggerResult = 'accepted' | 'dismissed' | 'unavailable';

export function usePWAInstall() {
  const [snapshot, setSnapshot] = useState<PWAInstallSnapshot>(() => {
    initPWAListeners();
    return {
      deferredPrompt: sharedDeferredPrompt,
      isInstalled: sharedIsInstalled || detectStandaloneMode(),
      isIOS: detectIOSDevice(),
    };
  });

  useEffect(() => {
    initPWAListeners();
    const sync = (next: PWAInstallSnapshot) => setSnapshot(next);
    subscribers.add(sync);
    sync({
      deferredPrompt: sharedDeferredPrompt,
      isInstalled: sharedIsInstalled || detectStandaloneMode(),
      isIOS: detectIOSDevice(),
    });
    return () => {
      subscribers.delete(sync);
    };
  }, []);

  const install = async (): Promise<PWAInstallTriggerResult> => {
    const promptEvent = sharedDeferredPrompt;
    if (!promptEvent) return 'unavailable';
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      sharedDeferredPrompt = null;
      if (outcome === 'accepted') {
        sharedIsInstalled = true;
        markPwaInstalledFlag(true);
        notifySubscribers();
        return 'accepted';
      }
      notifySubscribers();
      return 'dismissed';
    } catch {
      sharedDeferredPrompt = null;
      notifySubscribers();
      return 'unavailable';
    }
  };

  return {
    isInstallable: Boolean(snapshot.deferredPrompt),
    isInstalled: snapshot.isInstalled,
    isIOS: snapshot.isIOS,
    install,
  };
}
