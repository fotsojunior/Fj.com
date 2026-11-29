import React from 'react';
import {
  ArrowLeft,
  Cookie,
  FileText,
  Lock,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';

interface LegalPageProps {
  mode: 'privacy' | 'terms';
  onGoHome: () => void;
  onSwitchMode: (next: 'privacy' | 'terms') => void;
  onOpenCookiePrefs: () => void;
}

export const LegalPages: React.FC<LegalPageProps> = ({
  mode,
  onGoHome,
  onSwitchMode,
  onOpenCookiePrefs,
}) => {
  const isPrivacy = mode === 'privacy';

  return (
    <article className="max-w-4xl mx-auto space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onGoHome}
          className="min-h-[44px] px-4 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 dark:bg-[#122449] dark:hover:bg-[#173061] dark:border-white/15 dark:text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Retour à l&apos;accueil
        </button>

        <div className="inline-flex items-center p-1 rounded-xl bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10">
          <button
            type="button"
            onClick={() => onSwitchMode('privacy')}
            className={`min-h-[44px] px-3.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              isPrivacy
                ? 'bg-[#2563EB] text-white'
                : 'text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white'
            }`}
          >
            Confidentialité
          </button>
          <button
            type="button"
            onClick={() => onSwitchMode('terms')}
            className={`min-h-[44px] px-3.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              !isPrivacy
                ? 'bg-[#2563EB] text-white'
                : 'text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white'
            }`}
          >
            Conditions (CGU / CGV)
          </button>
        </div>
      </div>

      {isPrivacy ? (
        <section className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-3xl p-6 sm:p-8 space-y-6 shadow-sm dark:shadow-none">
          <header className="space-y-2 border-b border-slate-200 dark:border-white/10 pb-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300 text-xs font-semibold">
              <Lock className="w-3.5 h-3.5" />
              Protection des données personnelles — Cameroun
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
              Politique de confidentialité — FJ-Tech / FJ Cameroun
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Dernière mise à jour : 26 novembre 2026 · Applicable à Douala, Yaoundé, Bertoua, Bafoussam, Garoua, Kribi et sur l&apos;ensemble du territoire camerounais.
            </p>
          </header>

          <div className="space-y-5 text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                1. Responsable de la plateforme &amp; finalité
              </h2>
              <p>
                <strong>FJ-Tech (FJ Cameroun)</strong> met en relation les particuliers et entreprises du Cameroun avec des techniciens qualifiés (électriciens, plombiers, frigoristes, mécaniciens, artisans du bâtiment) ainsi que des vendeurs et quincailleries locales. La présente politique explique quelles données sont collectées, comment elles sont hébergées et quels droits vous détenez.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                2. Données collectées
              </h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong>Identité et authentification :</strong> nom complet, adresse e-mail et photo de profil fournis lors de la connexion Google via Firebase Authentication.
                </li>
                <li>
                  <strong>Coordonnées et localisation :</strong> ville et quartier d&apos;intervention ou de livraison (ex. Douala, Yaoundé, Bertoua, Bafoussam, Garoua, Kribi) et numéro de téléphone / WhatsApp saisi volontairement pour recevoir des appels, messages ou devis.
                </li>
                <li>
                  <strong>Historique d&apos;activité :</strong> demandes d&apos;intervention, commandes boutique en FCFA, demandes de devis entreprises, avis clients, messages directs FJ et médias publiés (photos, vidéos, statuts 24 h).
                </li>
                <li>
                  <strong>Paiements &amp; Mobile Money (Orange Money / MTN MoMo) :</strong> lorsqu&apos;une prestation ou commande mentionne un règlement en FCFA par Mobile Money ou paiement à la livraison, FJ-Tech ne collecte ni ne stocke jamais votre code secret PIN Orange Money / MTN MoMo ni vos coordonnées bancaires privées. Seules les références de commande (montant en FCFA, statut, ville et mode convenu) sont conservées pour le suivi entre le client et le prestataire.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                3. Hébergement, sécurité et conservation
              </h2>
              <p>
                Les comptes et données applicatives sont stockés de manière chiffrée via <strong>Google Firebase (Authentication &amp; Cloud Firestore)</strong> avec contrôle d&apos;accès strict par règles de sécurité serveur (vérification d&apos;identité sur chaque écriture, interdiction d&apos;accès aux demandes ou messages d&apos;autrui). Les photos et vidéos téléversées sont validées côté serveur HTTPS, compressées et servies avec contrôle de type MIME.
              </p>
              <p>
                Les données de session hors ligne (cache PWA, panier, brouillons d&apos;envoi en arrière-plan dans IndexedDB) restent uniquement sur votre appareil et peuvent être effacées à tout moment depuis les paramètres de votre navigateur.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                4. Cookies &amp; mesure d&apos;audience
              </h2>
              <p>
                Les cookies et clés de stockage local essentiels servent à maintenir votre session connectée, votre thème d&apos;affichage, votre quartier favori et la file de publication hors ligne. Les événements de mesure d&apos;audience (recherches par ville, clics sur les appels d&apos;action) ne sont enregistrés qu&apos;après votre consentement explicite via le bandeau cookies.
              </p>
              <button
                type="button"
                onClick={onOpenCookiePrefs}
                className="min-h-[44px] px-4 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-800 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 dark:border-blue-400/30 dark:text-blue-200 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Cookie className="w-4 h-4" />
                Modifier mes préférences cookies
              </button>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                5. Vos droits (accès, rectification, suppression)
              </h2>
              <p>
                Conformément aux principes de protection des données applicables au Cameroun (Loi n° 2010/012 relative à la cybersécurité et la cybercriminalité) et aux standards internationaux, vous pouvez à tout moment modifier ou supprimer votre fiche technicien, vos produits, vos vidéos, vos statuts ou vos notifications directement depuis l&apos;onglet <strong>Compte</strong>, ou retirer votre consentement analytique.
              </p>
            </section>
          </div>
        </section>
      ) : (
        <section className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-3xl p-6 sm:p-8 space-y-6 shadow-sm dark:shadow-none">
          <header className="space-y-2 border-b border-slate-200 dark:border-white/10 pb-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 text-xs font-semibold">
              <FileText className="w-3.5 h-3.5" />
              Conditions Générales d&apos;Utilisation &amp; de Vente
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
              Conditions Générales (CGU / CGV) — FJ-Tech Cameroun
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              En vigueur au Cameroun · Tarifs exprimés en Francs CFA (XAF / FCFA).
            </p>
          </header>

          <div className="space-y-5 text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                1. Objet de la plateforme
              </h2>
              <p>
                <strong>FJ-Tech (FJ Cameroun)</strong> est une plateforme numérique de mise en relation et de vitrine commerciale destinée aux clients, techniciens indépendants, entreprises du bâtiment/énergie et vendeurs de quincaillerie au Cameroun (Douala, Yaoundé, Bertoua, Bafoussam, Garoua, Kribi et toutes les communes).
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                2. Règles applicables aux Clients
              </h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  Les clients s&apos;engagent à fournir un nom, une localisation (ville et quartier) et un numéro de téléphone exacts lors de toute demande d&apos;intervention, commande boutique ou demande de devis.
                </li>
                <li>
                  Les avis publiés doivent refléter une expérience réelle et rester respectueux. Tout contenu diffamatoire ou spam est interdit.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                3. Obligations des Techniciens &amp; Entreprises Partenaires
              </h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  Chaque technicien ou entreprise est seul responsable de l&apos;exactitude de ses compétences déclarées, de son tarif de base en FCFA, de ses agréments et de l&apos;exécution conforme des prestations selon les règles de l&apos;art.
                </li>
                <li>
                  Les statuts publiés expirent automatiquement après <strong>24 heures</strong>. Les vidéos de démonstration et photos de réalisations doivent appartenir à leur auteur et respecter la sécurité sur chantier.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                4. Vendeurs Quincaillerie, Commandes &amp; Prix en FCFA
              </h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  Tous les prix affichés sur la Boutique Quincaillerie sont indiqués en <strong>FCFA (XAF)</strong>. Les vendeurs s&apos;engagent à tenir à jour la disponibilité de leur stock par ville et les garanties applicables.
                </li>
                <li>
                  Le règlement des commandes s&apos;effectue selon les modalités convenues avec le vendeur : <strong>paiement à la livraison</strong> ou règlement direct via <strong>Orange Money / MTN Mobile Money (MoMo)</strong> après validation de la disponibilité du matériel.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                5. Abonnements Pro &amp; Recharges en FCFA
              </h2>
              <p>
                L&apos;inscription de base et la création d&apos;une fiche technicien ou boutique sur FJ Cameroun sont accessibles gratuitement lors du lancement. D&apos;éventuelles options de mise en avant sponsorisée ou recharges Pro en FCFA (payables par Orange Money ou MTN MoMo) font toujours l&apos;objet d&apos;un récapitulatif clair de durée et de tarif en FCFA avant validation par l&apos;utilisateur, sans prélèvement automatique caché.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                6. Sécurité, Anti-spam &amp; Modération
              </h2>
              <p>
                Toute tentative d&apos;envoi automatisé (spam), usurpation d&apos;identité, publication frauduleuse ou contournement de sécurité entraîne la suppression immédiate des contenus concernés et la suspension du compte utilisateur.
              </p>
            </section>
          </div>
        </section>
      )}
    </article>
  );
};
