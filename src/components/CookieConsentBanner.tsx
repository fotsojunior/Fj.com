import React, { useEffect, useState } from 'react';
import { Cookie, ShieldCheck, X } from 'lucide-react';
import {
  getCookieConsentStatus,
  setCookieConsentStatus,
  subscribeCookieConsent,
  type CookieConsentStatus,
} from '../lib/consentAnalytics';

interface CookieConsentBannerProps {
  onOpenPrivacy: () => void;
}

export const CookieConsentBanner: React.FC<CookieConsentBannerProps> = ({
  onOpenPrivacy,
}) => {
  const [status, setStatus] = useState<CookieConsentStatus>(() => getCookieConsentStatus());

  useEffect(() => {
    return subscribeCookieConsent(() => {
      setStatus(getCookieConsentStatus());
    });
  }, []);

  if (status !== 'unset') return null;

  return (
    <aside
      role="region"
      aria-label="Gestion des cookies et du stockage local"
      className="fixed bottom-[76px] md:bottom-5 left-3 right-3 md:left-6 md:right-auto md:max-w-md z-40 rounded-2xl bg-white/95 dark:bg-[#0F2145]/95 backdrop-blur-md border border-slate-200 dark:border-blue-400/30 shadow-2xl p-4 space-y-3 transition-colors"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300 flex items-center justify-center shrink-0 mt-0.5">
            <Cookie className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
              Cookies &amp; stockage local FJ-Tech
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mt-1">
              Nous utilisons le stockage essentiel (connexion, panier FCFA, mode hors ligne PWA) et, avec votre accord, une mesure d&apos;audience anonyme par ville.{' '}
              <button
                type="button"
                onClick={onOpenPrivacy}
                className="font-semibold text-blue-700 hover:text-blue-800 dark:text-blue-300 dark:hover:text-white underline underline-offset-2 cursor-pointer"
              >
                Politique de confidentialité
              </button>
              .
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setCookieConsentStatus('essential_only')}
          className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-white dark:hover:bg-white/10 flex items-center justify-center cursor-pointer shrink-0"
          aria-label="Continuer avec les cookies essentiels uniquement"
          title="Essentiels uniquement"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setCookieConsentStatus('essential_only')}
          className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 dark:bg-white/10 dark:hover:bg-white/15 dark:border-white/15 dark:text-slate-100 text-xs font-semibold cursor-pointer transition-colors"
        >
          Refuser les non-essentiels
        </button>
        <button
          type="button"
          onClick={() => setCookieConsentStatus('accepted')}
          className="min-h-[44px] px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-sm"
        >
          <ShieldCheck className="w-4 h-4 shrink-0" />
          Accepter et continuer
        </button>
      </div>
    </aside>
  );
};
