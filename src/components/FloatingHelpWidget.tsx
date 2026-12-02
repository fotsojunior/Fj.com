import React, { useEffect, useState } from 'react';
import {
  Bell,
  Building2,
  ChevronRight,
  HardHat,
  HelpCircle,
  MessageCircle,
  Plus,
  Search,
  Store,
  UserCheck,
  X,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation';
import { buildWhatsAppUrl } from '../lib/whatsapp';
import type { AccountSubTab, TabId } from '../types';

const CUSTOMER_SUPPORT_PHONE = '692520423';
const CUSTOMER_SUPPORT_DISPLAY = '692 52 04 23';

interface FloatingHelpWidgetProps {
  onNavigate: (tab: TabId, subTab?: AccountSubTab) => void;
  hideTrigger?: boolean;
}

interface FeatureGuideItem {
  id: string;
  title: string;
  description: string;
  actionLabel: string;
  tab: TabId;
  subTab?: AccountSubTab;
  icon: React.ReactNode;
}

const FEATURE_GUIDE_ITEMS: FeatureGuideItem[] = [
  {
    id: 'search-tech',
    title: 'Trouver un technicien près de chez vous',
    description:
      'Filtrez par métier, ville ou quartier, consultez les tarifs en FCFA, les photos et avis, puis envoyez une demande d’intervention directe.',
    actionLabel: 'Voir l’annuaire',
    tab: 'accueil',
    icon: <Search className="w-4 h-4 text-blue-600 dark:text-blue-400" />,
  },
  {
    id: 'feed-stories',
    title: 'Fil d’actualité & Statuts 24 h',
    description:
      'Publiez des photos, textes ou vidéos courtes (jusqu’à 30 s) pour montrer vos réalisations et partager des statuts visibles 24 heures.',
    actionLabel: 'Ouvrir le fil',
    tab: 'videos',
    icon: <Plus className="w-4 h-4 text-blue-600 dark:text-blue-400" />,
  },
  {
    id: 'requests-alerts',
    title: 'Messagerie FJ, suivi & alertes en direct',
    description:
      'Discutez directement avec les artisans, suivez vos demandes (en attente, acceptée, terminée) et recevez des notifications instantanées.',
    actionLabel: 'Mon espace',
    tab: 'compte',
    subTab: 'requests',
    icon: <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400" />,
  },
  {
    id: 'boutique',
    title: 'Boutique & équipements techniques',
    description:
      'Commandez du matériel auprès des boutiques vérifiées ou ouvrez votre propre vitrine avec paiement à la livraison ou Mobile Money.',
    actionLabel: 'Explorer la boutique',
    tab: 'boutique',
    icon: <Store className="w-4 h-4 text-blue-600 dark:text-blue-400" />,
  },
  {
    id: 'companies',
    title: 'Entreprises partenaires & devis BTP',
    description:
      'Demandez un devis gratuit aux entreprises certifiées pour vos chantiers ou enregistrez votre société sur FJ Cameroun.',
    actionLabel: 'Voir les entreprises',
    tab: 'entreprises',
    icon: <Building2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />,
  },
  {
    id: 'become-tech',
    title: 'Devenir technicien partenaire',
    description:
      'Activez votre fiche professionnelle dans votre compte (spécialité, quartier, tarif horaire et WhatsApp) pour recevoir des clients.',
    actionLabel: 'Créer ma fiche',
    tab: 'compte',
    subTab: 'profile',
    icon: <UserCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />,
  },
];

export const FloatingHelpWidget: React.FC<FloatingHelpWidgetProps> = ({
  onNavigate,
  hideTrigger = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  useBackHandler(isOpen, () => setIsOpen(false));

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const supportWhatsAppUrl = buildWhatsAppUrl(
    CUSTOMER_SUPPORT_PHONE,
    'Bonjour le service client FJ Cameroun, je souhaite avoir de l’aide concernant l’application.'
  );

  return (
    <>
      {!hideTrigger && (
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          aria-label="Aide et guide d'utilisation FJ Cameroun"
          className="fixed bottom-[82px] right-3.5 md:bottom-6 md:right-6 z-30 min-h-[46px] px-3.5 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-xl shadow-blue-600/30 border border-white/20 flex items-center gap-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-transform duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2"
        >
          <HelpCircle className="w-5 h-5 shrink-0" />
          <span>Aide</span>
        </button>
      )}

      {isOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-end sm:justify-end p-0 sm:p-6"
          onClick={() => setIsOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="fj-help-dialog-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white text-slate-900 border border-slate-200 dark:bg-[#0F2145] dark:text-white dark:border-white/15 rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[86vh] flex flex-col overflow-hidden"
          >
            {/* Mobile drag handle */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-1">
              <span className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20" />
            </div>

            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-600/20 dark:text-blue-300 flex items-center justify-center shrink-0">
                  <HardHat className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h2
                    id="fj-help-dialog-title"
                    className="font-display text-base font-bold text-slate-900 dark:text-white leading-tight truncate"
                  >
                    Guide &amp; Aide FJ Cameroun
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                    Fonctionnalités clés · Support client direct
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Fermer l'aide"
                className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/15 dark:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Feature explanations */}
            <div className="flex-1 overflow-y-auto px-5 py-3 divide-y divide-slate-100 dark:divide-white/10">
              {FEATURE_GUIDE_ITEMS.map((item) => (
                <div key={item.id} className="py-3.5 first:pt-1 last:pb-2 flex items-start gap-3">
                  <span className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-white/10 flex items-center justify-center shrink-0 mt-0.5">
                    {item.icon}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {item.description}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setIsOpen(false);
                        onNavigate(item.tab, item.subTab);
                      }}
                      className="inline-flex items-center gap-1 min-h-[36px] text-xs font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-300 dark:hover:text-blue-200 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>{item.actionLabel}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Pinned Customer Service WhatsApp Footer */}
            <div className="p-4 sm:p-5 border-t border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B1933]/80 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span>Besoin d&apos;assistance rapide ?</span>
                <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                  {CUSTOMER_SUPPORT_DISPLAY}
                </span>
              </div>

              <a
                href={supportWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[46px] px-4 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>WhatsApp Service Client · {CUSTOMER_SUPPORT_DISPLAY}</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
