import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Bell,
  Check,
  Clock,
  Download,
  HardHat,
  Share,
  Zap,
} from 'lucide-react';
import { isAppInstalledLocally, usePWAInstall } from '../lib/usePWAInstall';

const SESSION_DISMISS_KEY = 'fj_pwa_entry_dismissed_v1';

function readDismissedInSession(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(SESSION_DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

function writeDismissedInSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SESSION_DISMISS_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

interface PWAInstallEntryModalProps {
  onVisibilityChange?: (visible: boolean) => void;
}

export const PWAInstallEntryModal: React.FC<PWAInstallEntryModalProps> = ({
  onVisibilityChange,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [dismissed, setDismissed] = useState<boolean>(() => readDismissedInSession());
  const [showGuide, setShowGuide] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [iconFailed, setIconFailed] = useState(false);

  const alreadyInstalled = isInstalled || isAppInstalledLocally();
  const isOpen = !alreadyInstalled && !dismissed;

  useEffect(() => {
    onVisibilityChange?.(isOpen);
  }, [isOpen, onVisibilityChange]);

  useEffect(() => {
    if (!isOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        writeDismissedInSession();
        setDismissed(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleDismiss = () => {
    writeDismissedInSession();
    setDismissed(true);
  };

  const handleInstallClick = async () => {
    if (installing) return;

    if (isInstallable) {
      setInstalling(true);
      try {
        const result = await install();
        if (result === 'accepted') {
          writeDismissedInSession();
          setDismissed(true);
          return;
        }
        if (result === 'unavailable') {
          setShowGuide(true);
        }
      } finally {
        setInstalling(false);
      }
      return;
    }

    setShowGuide(true);
  };

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="fj-install-entry-title"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 backdrop-blur-md p-4 sm:p-6 transition-opacity duration-200"
    >
      <div className="w-full max-w-[380px] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[28px] bg-white dark:bg-[#0F2145] border border-slate-100 dark:border-white/10 shadow-2xl px-6 py-8 sm:px-8 sm:py-9 text-center">
        {/* Brand Lockup */}
        <div className="flex items-center justify-center gap-3">
          {!iconFailed ? (
            <img
              src="/pwa-192x192.png"
              alt="FJ-Tech"
              referrerPolicy="no-referrer"
              onError={() => setIconFailed(true)}
              className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl object-cover shadow-md shadow-blue-600/20 shrink-0"
            />
          ) : (
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-[#2563EB] flex items-center justify-center shadow-md shadow-blue-600/25 shrink-0">
              <HardHat className="w-7 h-7 text-white" />
            </div>
          )}
          <span className="font-display text-3xl sm:text-[34px] font-extrabold tracking-tight leading-none whitespace-nowrap">
            <span className="text-slate-900 dark:text-white">FJ</span>
            <span className="text-[#2563EB] dark:text-[#60A5FA]">-Tech</span>
          </span>
        </div>

        {!showGuide ? (
          <>
            <h2
              id="fj-install-entry-title"
              className="font-display text-2xl sm:text-[26px] font-extrabold text-slate-900 dark:text-white tracking-tight mt-6 text-balance"
            >
              Installer FJ-Tech
            </h2>
            <p className="text-[15px] leading-relaxed text-slate-600 dark:text-slate-300 mt-2.5 max-w-[300px] mx-auto">
              Installez notre application pour une meilleure expérience avec des notifications instantanées.
            </p>

            {/* Benefits List */}
            <div className="mt-7 space-y-3 text-left">
              <div className="flex items-center gap-4 rounded-2xl bg-slate-50 dark:bg-[#0B1A36] px-5 py-4">
                <Zap
                  className="w-5 h-5 text-slate-800 dark:text-slate-100 shrink-0"
                  strokeWidth={1.9}
                />
                <span className="text-[15px] font-medium text-slate-800 dark:text-slate-100">
                  Accès plus rapide
                </span>
              </div>
              <div className="flex items-center gap-4 rounded-2xl bg-slate-50 dark:bg-[#0B1A36] px-5 py-4">
                <Bell
                  className="w-5 h-5 text-slate-800 dark:text-slate-100 shrink-0"
                  strokeWidth={1.9}
                />
                <span className="text-[15px] font-medium text-slate-800 dark:text-slate-100">
                  Notifications instantanées
                </span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="mt-7 space-y-3">
              <button
                type="button"
                onClick={() => void handleInstallClick()}
                disabled={installing}
                className="w-full min-h-[48px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.99] disabled:opacity-70 text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2.5 shadow-sm transition-all cursor-pointer whitespace-nowrap"
              >
                <Download className="w-[18px] h-[18px] stroke-[2.2] shrink-0" />
                <span>{installing ? 'Ouverture...' : 'Installer maintenant'}</span>
              </button>

              <button
                type="button"
                onClick={handleDismiss}
                className="w-full min-h-[48px] px-5 rounded-xl border-[1.5px] border-[#059669] dark:border-[#34D399] bg-transparent hover:bg-emerald-50 dark:hover:bg-emerald-500/10 active:scale-[0.99] text-[#059669] dark:text-[#34D399] text-[15px] font-semibold inline-flex items-center justify-center gap-2.5 transition-all cursor-pointer whitespace-nowrap"
              >
                <Clock className="w-[18px] h-[18px] stroke-[2.2] shrink-0" />
                <span>Plus tard</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <h2
              id="fj-install-entry-title"
              className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight mt-6 text-balance"
            >
              {isIOS ? 'Installer sur iPhone / iPad' : 'Comment installer FJ-Tech'}
            </h2>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300 mt-2">
              Ajoutez l&apos;application directement sur votre écran d&apos;accueil en quelques secondes.
            </p>

            {isIOS ? (
              <ol className="mt-6 space-y-3 text-left text-sm text-slate-700 dark:text-slate-200 leading-relaxed bg-slate-50 dark:bg-[#0B1A36] rounded-2xl p-4">
                <li className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-[#2563EB] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                    1
                  </span>
                  <span>
                    Touchez le bouton{' '}
                    <strong className="inline-flex items-center gap-1 text-slate-900 dark:text-white">
                      Partager <Share className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                    </strong>{' '}
                    dans la barre de Safari.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-[#2563EB] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                    2
                  </span>
                  <span>
                    Choisissez{' '}
                    <strong className="text-slate-900 dark:text-white">
                      Sur l&apos;écran d&apos;accueil
                    </strong>
                    .
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-[#2563EB] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                    3
                  </span>
                  <span>
                    Appuyez sur <strong className="text-slate-900 dark:text-white">Ajouter</strong>{' '}
                    en haut à droite.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="mt-6 space-y-3 text-left text-sm text-slate-700 dark:text-slate-200 leading-relaxed bg-slate-50 dark:bg-[#0B1A36] rounded-2xl p-4">
                <li className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-[#2563EB] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                    1
                  </span>
                  <span>
                    Ouvrez le menu de votre navigateur (<strong>⋮</strong> ou <strong>☰</strong>).
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-[#2563EB] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                    2
                  </span>
                  <span>
                    Appuyez sur{' '}
                    <strong className="text-slate-900 dark:text-white">
                      Installer l&apos;application
                    </strong>{' '}
                    ou{' '}
                    <strong className="text-slate-900 dark:text-white">
                      Ajouter à l&apos;écran d&apos;accueil
                    </strong>
                    .
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-[#2563EB] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                    3
                  </span>
                  <span>
                    Confirmez pour retrouver <strong className="text-slate-900 dark:text-white">FJ-Tech</strong>{' '}
                    sur votre téléphone.
                  </span>
                </li>
              </ol>
            )}

            <div className="mt-6 space-y-3">
              <button
                type="button"
                onClick={handleDismiss}
                className="w-full min-h-[48px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.99] text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap"
              >
                <Check className="w-[18px] h-[18px] stroke-[2.2] shrink-0" />
                <span>Compris, continuer</span>
              </button>

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full min-h-[48px] px-5 rounded-xl border-[1.5px] border-[#059669] dark:border-[#34D399] bg-transparent hover:bg-emerald-50 dark:hover:bg-emerald-500/10 active:scale-[0.99] text-[#059669] dark:text-[#34D399] text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-[18px] h-[18px] stroke-[2.2] shrink-0" />
                <span>Retour</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
};
