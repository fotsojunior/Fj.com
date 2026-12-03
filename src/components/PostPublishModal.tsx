import React, { useEffect } from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import type { PostPublishModalData, PublishSuccessKind } from '../lib/adsense';
import { AdBanner } from './AdBanner';

interface PostPublishModalProps {
  data: PostPublishModalData | null;
  onClose: () => void;
}

const HEADING_BY_KIND: Record<PublishSuccessKind, string> = {
  post: 'Publication en ligne !',
  statut: 'Statut 24 h publié !',
  technician: 'Profil technicien publié !',
  company: 'Entreprise partenaire publiée !',
  product: 'Produit ajouté à la boutique !',
};

const DEFAULT_SUBTITLE_BY_KIND: Record<PublishSuccessKind, string> = {
  post: 'Votre publication est maintenant visible dans le fil FJ Cameroun.',
  statut: 'Votre statut reste visible pendant 24 heures pour toute la communauté.',
  technician: 'Votre fiche professionnelle est désormais visible dans l’annuaire.',
  company: 'Votre société apparaît maintenant dans le répertoire des partenaires.',
  product: 'Votre article est prêt à être commandé en FCFA dans votre boutique.',
};

export const PostPublishModal: React.FC<PostPublishModalProps> = ({ data, onClose }) => {
  useEffect(() => {
    if (!data) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [data, onClose]);

  if (!data) return null;

  const heading = HEADING_BY_KIND[data.kind];
  const subtitle = data.subtitle || DEFAULT_SUBTITLE_BY_KIND[data.kind];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="post-publish-modal-title"
      className="fixed inset-0 z-[70] bg-slate-50/95 dark:bg-[#0B1A36]/95 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
    >
      <div className="w-full max-w-xl bg-white dark:bg-[#122449] border border-slate-200 dark:border-white/15 rounded-3xl p-6 sm:p-8 shadow-2xl text-center space-y-5">
        <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-8 h-8" />
        </div>

        <div className="space-y-1.5">
          <h2
            id="post-publish-modal-title"
            className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white text-balance"
          >
            {heading}
          </h2>
          {data.title && (
            <p className="text-sm font-semibold text-blue-700 dark:text-blue-300 line-clamp-2">
              {data.title}
            </p>
          )}
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-md mx-auto">
            {subtitle}
          </p>
        </div>

        <AdBanner slotId={import.meta.env.VITE_ADSENSE_MODAL_SLOT} variant="modal" />

        <div className="pt-1">
          <button
            type="button"
            onClick={onClose}
            autoFocus
            className="w-full sm:w-auto min-w-[220px] min-h-[48px] px-8 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg shadow-blue-600/25 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
          >
            Continuer
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
