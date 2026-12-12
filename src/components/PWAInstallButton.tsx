import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../lib/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showInstallGuide, setShowInstallGuide] = useState(false);

  useEffect(() => {
    if (!showInstallGuide) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowInstallGuide(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showInstallGuide]);

  // Masque automatiquement le bouton si l'application est déjà en mode standalone / installée
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const result = await install();
      if (result === 'unavailable') {
        setShowInstallGuide(true);
      }
      return;
    }
    setShowInstallGuide(true);
  };

  const guideModal =
    showInstallGuide && typeof document !== 'undefined'
      ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="fj-pwa-install-title"
            onClick={() => setShowInstallGuide(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#0F2145] border border-slate-200 dark:border-white/15 p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#F97316] text-white flex items-center justify-center shrink-0 shadow-md shadow-blue-600/20">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3
                      id="fj-pwa-install-title"
                      className="text-base font-bold text-slate-900 dark:text-white leading-tight"
                    >
                      Installer FJ-Tech
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-300 mt-0.5">
                      Accès rapide depuis votre écran d&apos;accueil
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowInstallGuide(false)}
                  aria-label="Fermer"
                  className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-white/10 dark:hover:bg-white/15 text-slate-700 dark:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {isIOS ? (
                <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-200 leading-relaxed bg-slate-50 dark:bg-[#0B1A36] border border-slate-200/80 dark:border-white/10 rounded-xl p-3.5">
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#2563EB] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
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
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#F97316] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span>
                      Faites défiler vers le bas puis sélectionnez{' '}
                      <strong className="text-slate-900 dark:text-white">
                        Sur l&apos;écran d&apos;accueil
                      </strong>
                      .
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#2563EB] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>
                      Appuyez sur <strong className="text-slate-900 dark:text-white">Ajouter</strong>{' '}
                      pour lancer FJ-Tech comme une application.
                    </span>
                  </li>
                </ol>
              ) : (
                <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-200 leading-relaxed bg-slate-50 dark:bg-[#0B1A36] border border-slate-200/80 dark:border-white/10 rounded-xl p-3.5">
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#2563EB] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      Ouvrez le menu de votre navigateur (<strong>⋮</strong> ou <strong>☰</strong>{' '}
                      en haut ou en bas de l&apos;écran).
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#F97316] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span>
                      Touchez{' '}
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
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#2563EB] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>
                      Confirmez pour retrouver <strong className="text-slate-900 dark:text-white">FJ-Tech</strong>{' '}
                      directement sur votre écran d&apos;accueil.
                    </span>
                  </li>
                </ol>
              )}

              <button
                type="button"
                onClick={() => setShowInstallGuide(false)}
                className="w-full min-h-[42px] rounded-xl bg-gradient-to-r from-[#2563EB] to-[#EA580C] hover:from-[#1D4ED8] hover:to-[#C2410C] text-white text-xs font-bold cursor-pointer transition-all"
              >
                Compris
              </button>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title="Installer FJ-Tech sur votre écran d'accueil"
        aria-label="Installer FJ-Tech"
        className={
          compact
            ? 'h-9 sm:h-10 px-2 sm:px-3 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white border border-[#F97316]/80 shadow-sm shadow-blue-600/20 text-[11px] sm:text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 whitespace-nowrap shrink-0'
            : 'w-full min-h-[44px] px-4 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white border border-[#F97316]/80 shadow-sm shadow-blue-600/20 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.99]'
        }
      >
        <span
          className={
            compact
              ? 'w-4 h-4 sm:w-5 sm:h-5 rounded-md bg-[#F97316] text-white flex items-center justify-center shrink-0'
              : 'w-5 h-5 rounded-md bg-[#F97316] text-white flex items-center justify-center shrink-0'
          }
        >
          <Download className={compact ? 'w-2.5 h-2.5 sm:w-3 sm:h-3 stroke-[2.5]' : 'w-3.5 h-3.5 stroke-[2.5]'} />
        </span>
        {compact ? (
          <span>
            Installer<span className="hidden min-[350px]:inline"> FJ-Tech</span>
          </span>
        ) : (
          <span>Installer FJ-Tech</span>
        )}
      </button>
      {guideModal}
    </>
  );
};
