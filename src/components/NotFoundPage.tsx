import React from 'react';
import { HardHat, Home, Search, Store } from 'lucide-react';

interface NotFoundPageProps {
  onGoHome: () => void;
  onFindTechnician: () => void;
  onOpenBoutique: () => void;
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({
  onGoHome,
  onFindTechnician,
  onOpenBoutique,
}) => {
  return (
    <section
      aria-labelledby="not-found-heading"
      className="max-w-2xl mx-auto my-8 bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/15 rounded-3xl p-8 sm:p-10 text-center space-y-6 shadow-sm dark:shadow-none"
    >
      <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-200 text-blue-700 dark:bg-blue-600/20 dark:border-blue-400/30 dark:text-blue-300 flex items-center justify-center mx-auto">
        <HardHat className="w-8 h-8" />
      </div>

      <div className="space-y-2">
        <p className="text-xs font-extrabold uppercase tracking-widest text-blue-700 dark:text-blue-300">
          Erreur 404 · Page introuvable
        </p>
        <h1
          id="not-found-heading"
          className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white"
        >
          Oups, ce chantier est introuvable !
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
          Le lien que vous avez suivi n&apos;existe plus ou a été déplacé. Retournez rapidement vers les techniciens vérifiés ou la boutique quincaillerie FJ-Tech Cameroun.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
        <button
          type="button"
          onClick={onGoHome}
          className="min-h-[48px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
        >
          <Home className="w-4 h-4 shrink-0" />
          Accueil
        </button>
        <button
          type="button"
          onClick={onFindTechnician}
          className="min-h-[48px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 dark:bg-[#152B56] dark:hover:bg-[#1D3970] dark:border-white/15 dark:text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
        >
          <Search className="w-4 h-4 shrink-0" />
          Techniciens
        </button>
        <button
          type="button"
          onClick={onOpenBoutique}
          className="min-h-[48px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
        >
          <Store className="w-4 h-4 shrink-0" />
          Boutique FCFA
        </button>
      </div>
    </section>
  );
};
