import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AppUser as User } from '../lib/supabase';
import {
  Building2,
  Download,
  FileText,
  ImagePlus,
  MapPin,
  Maximize2,
  MessageCircle,
  MessageSquare,
  Plus,
  Share2,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import {
  CAMEROON_CITIES,
  VALIDATION_LIMITS,
  formatFcfa,
} from '../data/cameroonData';
import { useBackHandler } from '../lib/backNavigation';
import { createSupabaseCompany, createSupabaseQuote } from '../lib/supabaseDb';
import { dispatchBackgroundPushNotification } from '../lib/pushNotifications';
import {
  compressImageFile,
  fastDownloadMedia,
  uploadCompressedMedia,
  type CompressedImageResult,
} from '../lib/mediaCompression';
import { buildProfileShareUrl } from '../lib/share';
import { trackAnalyticsEvent } from '../lib/consentAnalytics';
import { sanitizeMediaUrl } from '../lib/url';
import {
  HoneypotField,
  checkFormAntiSpam,
  validateCameroonPhone,
  validatePositiveFcfa,
  validateTextRange,
} from '../lib/validation';
import { buildWhatsAppUrl } from '../lib/whatsapp';
import type { ChatTarget, CompanyListing, ProfileViewTarget, UserAccount } from '../types';
import { AdBanner } from './AdBanner';
import type { LightboxPhoto } from './PhotoLightboxModal';
import { SocialShareBar } from './SocialShareBar';
import { StoryAvatarVisual } from './StoryAvatarVisual';

interface EntreprisesViewProps {
  remoteCompanies: CompanyListing[];
  currentUser: User | null;
  userAccount: UserAccount | null;
  hasMoreCompanies?: boolean;
  loadingMoreCompanies?: boolean;
  onLoadMoreCompanies?: () => void;
  requestedCompanyId?: string | null;
  onClearRequestedCompanyId?: () => void;
  onRequestAuth: () => void;
  onNotify: (msg: string) => void;
  onOpenPhotos: (photos: LightboxPhoto[], initialIndex: number) => void;
  onOpenChat: (target: ChatTarget) => void;
  onOpenProfile?: (target: ProfileViewTarget) => void;
  onCompanyPublished?: (companyName: string) => void;
}

export const EntreprisesView: React.FC<EntreprisesViewProps> = ({
  remoteCompanies,
  currentUser,
  userAccount,
  hasMoreCompanies = false,
  loadingMoreCompanies = false,
  onLoadMoreCompanies,
  requestedCompanyId,
  onClearRequestedCompanyId,
  onRequestAuth,
  onNotify,
  onOpenPhotos,
  onOpenChat,
  onOpenProfile,
  onCompanyPublished,
}) => {
  const [selectedCity, setSelectedCity] = useState('Toutes les villes');
  const [detailCompany, setDetailCompany] = useState<CompanyListing | null>(null);
  const [quoteCompany, setQuoteCompany] = useState<CompanyListing | null>(null);
  const [partnerModalOpen, setPartnerModalOpen] = useState(false);

  // Quote modal state
  const [clientName, setClientName] = useState(
    userAccount?.displayName || currentUser?.displayName || ''
  );
  const [clientPhone, setClientPhone] = useState(userAccount?.phone || '');
  const [projectType, setProjectType] = useState('Construction / Rénovation');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [quoteHoneypot, setQuoteHoneypot] = useState('');

  // Become partner company form state
  const [compName, setCompName] = useState('');
  const [compWhatsappPhone, setCompWhatsappPhone] = useState(userAccount?.phone || '');
  const [compSector, setCompSector] = useState('BTP · Gros œuvre & Rénovation');
  const [compCity, setCompCity] = useState(userAccount?.city || 'Douala');
  const [compNeighborhood, setCompNeighborhood] = useState('');
  const [compTeamSize, setCompTeamSize] = useState('10 techniciens & ingénieurs');
  const [compCerts, setCompCerts] = useState('Entreprise enregistrée RCCM · Garantie travaux');
  const [compBudget, setCompBudget] = useState('250000');
  const [compDesc, setCompDesc] = useState('');

  // Company portfolio media (up to 3 photos)
  const [mediaMode, setMediaMode] = useState<'none' | 'photos'>('none');
  const [compPhotos, setCompPhotos] = useState<CompressedImageResult[]>([]);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [savingCompany, setSavingCompany] = useState(false);
  const [compError, setCompError] = useState('');
  const [compHoneypot, setCompHoneypot] = useState('');

  const compPhotosRef = useRef<CompressedImageResult[]>([]);
  compPhotosRef.current = compPhotos;

  useEffect(() => {
    return () => {
      for (const p of compPhotosRef.current) URL.revokeObjectURL(p.previewUrl);
    };
  }, []);

  useBackHandler(detailCompany !== null, () => setDetailCompany(null));
  useBackHandler(partnerModalOpen, () => setPartnerModalOpen(false));
  useBackHandler(quoteCompany !== null, () => setQuoteCompany(null));

  useEffect(() => {
    if (!quoteCompany && !partnerModalOpen && !detailCompany) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (quoteCompany) setQuoteCompany(null);
      else if (partnerModalOpen) setPartnerModalOpen(false);
      else if (detailCompany) setDetailCompany(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [quoteCompany, partnerModalOpen, detailCompany]);

  React.useEffect(() => {
    if (userAccount) {
      setClientName((prev) => prev || userAccount.displayName);
      setClientPhone((prev) => prev || userAccount.phone);
      setCompWhatsappPhone((prev) => prev || userAccount.phone);
      setCompCity((prev) => prev || userAccount.city);
    } else if (currentUser?.displayName) {
      setClientName((prev) => prev || currentUser.displayName || '');
    }
  }, [userAccount, currentUser]);

  React.useEffect(() => {
    if (!requestedCompanyId || remoteCompanies.length === 0) return;
    const found = remoteCompanies.find((c) => c.id === requestedCompanyId);
    if (found) {
      setDetailCompany(found);
      onClearRequestedCompanyId?.();
    }
  }, [requestedCompanyId, remoteCompanies, onClearRequestedCompanyId]);

  const allCompanies = useMemo(() => remoteCompanies, [remoteCompanies]);

  const filteredCompanies = useMemo(() => {
    const filterLower = selectedCity.toLowerCase();
    return allCompanies.filter((c) => {
      if (selectedCity === 'Toutes les villes') return true;
      const compCityLower = c.city.toLowerCase();
      return compCityLower === filterLower || compCityLower.startsWith(`${filterLower} `);
    });
  }, [allCompanies, selectedCity]);

  const clearMedia = () => {
    for (const p of compPhotos) URL.revokeObjectURL(p.previewUrl);
    setCompPhotos([]);
    setUploadPct(null);
  };

  const handleSelectPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    setCompError('');
    const slots = Math.max(0, 3 - compPhotos.length);
    if (slots === 0) {
      setCompError('Maximum 3 photos sur la fiche entreprise.');
      return;
    }

    try {
      const next: CompressedImageResult[] = [];
      for (const f of files.slice(0, slots)) {
        const res = await compressImageFile(f, { maxDimension: 1080, quality: 0.78 });
        next.push(res);
      }
      setCompPhotos((prev) => [...prev, ...next]);
      setMediaMode('photos');
    } catch (err) {
      setCompError(err instanceof Error ? err.message : 'Erreur lors de la compression.');
    }
  };

  const handleQuoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !quoteCompany) {
      onRequestAuth();
      return;
    }

    const spamErr = checkFormAntiSpam('company-quote', quoteHoneypot, 5000);
    if (spamErr) {
      setErrorMsg(spamErr);
      return;
    }

    const cleanName = clientName.trim();
    const cleanPhone = clientPhone.trim();
    const cleanType = projectType.trim();
    const cleanDetails = details.trim();

    const nameErr = validateTextRange(
      cleanName,
      'Votre nom',
      VALIDATION_LIMITS.NAME_MIN,
      VALIDATION_LIMITS.NAME_MAX
    );
    if (nameErr) {
      setErrorMsg(nameErr);
      return;
    }
    const phoneErr = validateCameroonPhone(cleanPhone, true);
    if (phoneErr) {
      setErrorMsg(phoneErr);
      return;
    }
    const typeErr = validateTextRange(cleanType, 'La nature du projet', 3, 80);
    if (typeErr) {
      setErrorMsg(typeErr);
      return;
    }
    const detailsErr = validateTextRange(
      cleanDetails,
      'La description du projet',
      VALIDATION_LIMITS.QUOTE_DETAILS_MIN,
      VALIDATION_LIMITS.QUOTE_DETAILS_MAX
    );
    if (detailsErr) {
      setErrorMsg(detailsErr);
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      const safeClientName = cleanName.slice(0, VALIDATION_LIMITS.NAME_MAX);
      const createdQuote = await createSupabaseQuote({
        clientUid: currentUser.uid,
        clientName: safeClientName,
        clientPhone: cleanPhone.slice(0, VALIDATION_LIMITS.PHONE_MAX),
        clientAvatarUrl: (userAccount?.avatarUrl || currentUser.photoURL || '').slice(0, 1000),
        companyId: quoteCompany.id,
        companyOwnerUid: quoteCompany.ownerUid,
        companyName: quoteCompany.name.slice(0, 100),
        city: quoteCompany.city,
        projectType: cleanType.slice(0, 80),
        details: cleanDetails.slice(0, VALIDATION_LIMITS.QUOTE_DETAILS_MAX),
      });
      if (quoteCompany.ownerUid && quoteCompany.ownerUid !== currentUser.uid) {
        dispatchBackgroundPushNotification(currentUser, {
          recipientUid: quoteCompany.ownerUid,
          type: 'quote',
          title: `Demande de devis de ${safeClientName}`,
          body: `${cleanType.slice(0, 80)} · ${cleanDetails.slice(0, 140)}`,
          relatedId: createdQuote.id,
          senderName: safeClientName,
          url: '/?tab=compte&subtab=requests',
        });
      }
      trackAnalyticsEvent('quote_submit', { city: quoteCompany.city });
      setDetails('');
      setQuoteCompany(null);
      onNotify(`Demande de devis envoyée à ${quoteCompany.name}.`);
    } catch (error) {
      setErrorMsg(
        error instanceof Error
          ? error.message
          : "Impossible d'envoyer la demande de devis pour le moment."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequestAuth();
      return;
    }

    const spamErr = checkFormAntiSpam('register-company', compHoneypot, 6000);
    if (spamErr) {
      setCompError(spamErr);
      return;
    }

    const cleanName = compName.trim();
    const cleanPhone = (compWhatsappPhone || userAccount?.phone || '').trim();
    const cleanSector = compSector.trim();
    const cleanNeighborhood = compNeighborhood.trim();
    const cleanTeam = compTeamSize.trim();
    const cleanCerts = compCerts.trim();
    const cleanDesc = compDesc.trim();
    const budgetNum = Math.min(500000000, Math.max(0, Number(compBudget) || 0));
    const ownerName = (userAccount?.displayName || currentUser.displayName || 'Partenaire FJ')
      .trim()
      .slice(0, 80);
    const ownerAvatarUrl = (userAccount?.avatarUrl || currentUser.photoURL || '').slice(0, 1000);

    const nameErr = validateTextRange(cleanName, "Le nom de l'entreprise", 2, 100);
    if (nameErr) {
      setCompError(nameErr);
      return;
    }
    const phoneErr = validateCameroonPhone(cleanPhone, true);
    if (phoneErr) {
      setCompError(phoneErr);
      return;
    }
    const sectorErr = validateTextRange(cleanSector, "Le secteur d'activité", 2, 80);
    if (sectorErr) {
      setCompError(sectorErr);
      return;
    }
    const hoodErr = validateTextRange(cleanNeighborhood, 'Le quartier ou siège', 2, 80);
    if (hoodErr) {
      setCompError(hoodErr);
      return;
    }
    const budgetErr = validatePositiveFcfa(compBudget, 'Le budget minimum', 0, 500000000);
    if (budgetErr) {
      setCompError(budgetErr);
      return;
    }
    const descErr = validateTextRange(cleanDesc, 'La présentation des prestations', 10, 500);
    if (descErr) {
      setCompError(descErr);
      return;
    }

    setSavingCompany(true);
    setCompError('');
    if (mediaMode === 'photos' && compPhotos.length > 0 && uploadPct === null) {
      setUploadPct(0);
    }
    try {
      let finalMediaType: 'none' | 'photos' = 'none';
      const mediaUrls: string[] = [];

      if (mediaMode === 'photos' && compPhotos.length > 0) {
        finalMediaType = 'photos';
        for (let i = 0; i < compPhotos.length; i += 1) {
          const url = await uploadCompressedMedia(
            compPhotos[i].blob,
            compPhotos[i].mimeType,
            (pct) => {
              setUploadPct(Math.round(((i + pct / 100) / compPhotos.length) * 100));
            }
          );
          mediaUrls.push(url);
        }
      }

      await createSupabaseCompany({
        ownerUid: currentUser.uid,
        ownerName,
        ownerAvatarUrl,
        whatsappPhone: (compWhatsappPhone || userAccount?.phone || '').trim().slice(0, 30),
        name: cleanName.slice(0, 100),
        sector: cleanSector.slice(0, 80) || 'BTP & Services',
        city: compCity,
        neighborhood: cleanNeighborhood.slice(0, 80),
        teamSize: cleanTeam.slice(0, 60) || 'Équipe qualifiée',
        certifications: cleanCerts.slice(0, 120) || 'Partenaire FJ Cameroun',
        description: cleanDesc.slice(0, 500),
        startingBudgetFcfa: budgetNum,
        mediaType: finalMediaType,
        mediaUrls,
      });

      trackAnalyticsEvent('profile_publish', { kind: 'company', city: compCity });
      clearMedia();
      setMediaMode('none');
      setCompName('');
      setCompNeighborhood('');
      setCompDesc('');
      setPartnerModalOpen(false);
      onNotify(`${cleanName} est maintenant visible dans les Entreprises partenaires !`);
      onCompanyPublished?.(cleanName);
    } catch (error) {
      setCompError(
        error instanceof Error
          ? error.message
          : "Impossible d'enregistrer l'entreprise pour le moment."
      );
    } finally {
      setSavingCompany(false);
      setUploadPct(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Entreprises & Grands Travaux</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Sociétés qualifiées pour chantiers BTP, énergie solaire et froid industriel au Cameroun.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            data-tour="publish-company"
            onClick={() => setPartnerModalOpen(true)}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Building2 className="w-4 h-4" />
            Devenez entreprise partenaire
          </button>

          <select
            value={selectedCity}
            onChange={(e) => setSelectedCity(e.target.value)}
            className="min-h-[44px] bg-white border border-slate-300 text-slate-900 dark:bg-[#122449] dark:border-white/15 dark:text-white rounded-xl px-4 py-2 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
            aria-label="Filtrer les entreprises par ville"
          >
            {CAMEROON_CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filteredCompanies.length === 0 ? (
        <div className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-8 text-center space-y-4">
          <Building2 className="w-10 h-10 text-slate-400 mx-auto" />
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {allCompanies.length === 0
              ? 'Aucune entreprise partenaire publiée pour le moment.'
              : `Aucune entreprise répertoriée à ${selectedCity} pour le moment.`}
          </p>
          {allCompanies.length === 0 && (
            <button
              type="button"
              onClick={() => setPartnerModalOpen(true)}
              className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
            >
              Devenir entreprise partenaire
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredCompanies.map((company, compIdx) => (
            <React.Fragment key={company.id}>
            <article
              className="bg-white border border-slate-200 hover:border-blue-400 dark:bg-[#122449] dark:border-white/10 dark:hover:border-blue-400/50 rounded-2xl p-5 flex flex-col justify-between gap-4 transition-colors shadow-sm dark:shadow-none"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setDetailCompany(company)}
                    className="min-w-0 text-left cursor-pointer group"
                  >
                    <p className="text-xs font-medium text-blue-600 dark:text-blue-300">{company.sector}</p>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5 group-hover:text-blue-600 dark:group-hover:text-blue-200 transition-colors">
                      {company.name}
                    </h3>
                  </button>
                  <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
                </div>

                {/* Publisher Avatar & Name (clickable fullscreen when photo present) */}
                <div className="flex items-center gap-2.5">
                  {company.ownerAvatarUrl ? (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenPhotos(
                          [
                            {
                              url: company.ownerAvatarUrl!,
                              caption: `${company.name} · ${company.ownerName || ''}`,
                            },
                          ],
                          0
                        )
                      }
                      className="shrink-0 cursor-pointer hover:scale-105 transition-transform rounded-full"
                      aria-label={`Voir la photo de ${company.name} en plein écran`}
                    >
                      <StoryAvatarVisual
                        name={company.ownerName || company.name}
                        avatarUrl={company.ownerAvatarUrl}
                        size="sm"
                      />
                    </button>
                  ) : (
                    <StoryAvatarVisual
                      name={company.ownerName || company.name}
                      avatarUrl={company.ownerAvatarUrl}
                      size="sm"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const uid = company.ownerUid || company.id;
                      onOpenProfile?.({
                        uid,
                        name: company.ownerName || company.name,
                        avatarUrl: company.ownerAvatarUrl,
                        whatsappPhone: company.whatsappPhone,
                        city: company.city,
                        specialty: company.sector,
                      });
                    }}
                    className="text-xs text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-300 hover:underline truncate cursor-pointer text-left"
                  >
                    Publié par {company.ownerName || company.name}
                  </button>
                </div>

                {/* Large Company Portfolio Photos (clickable fullscreen) */}
                {company.mediaType === 'photos' && company.mediaUrls && company.mediaUrls.length > 0 && (
                  <div
                    className={`grid gap-2.5 ${
                      company.mediaUrls.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
                    }`}
                  >
                    {company.mediaUrls.slice(0, 3).map((url, idx) => (
                      <div
                        key={url}
                        className={`relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 dark:border-white/15 dark:bg-[#0B1A36] group ${
                          company.mediaUrls!.length === 1 ? 'h-60' : 'h-48'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onOpenPhotos(
                              company.mediaUrls!.map((u, i) => ({
                                url: u,
                                caption: `${company.name} — Réalisation ${i + 1}`,
                              })),
                              idx
                            )
                          }
                          className="w-full h-full block cursor-pointer"
                          aria-label={`Agrandir réalisation ${idx + 1} de ${company.name}`}
                        >
                          <img
                            src={url}
                            alt={`${company.name} réalisation ${idx + 1}`}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        </button>
                        <div className="absolute top-2 right-2 flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenPhotos(
                                company.mediaUrls!.map((u, i) => ({
                                  url: u,
                                  caption: `${company.name} — Réalisation ${i + 1}`,
                                })),
                                idx
                              )
                            }
                            className="w-8 h-8 rounded-lg bg-black/65 hover:bg-black/85 text-white flex items-center justify-center cursor-pointer"
                            title="Plein écran"
                            aria-label="Afficher en plein écran"
                          >
                            <Maximize2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              try {
                                await fastDownloadMedia(
                                  url,
                                  `${company.name}-photo-${idx + 1}`,
                                  undefined,
                                  { mediaKind: 'image' }
                                );
                                onNotify('Photo enregistrée dans vos téléchargements !');
                              } catch (err) {
                                onNotify(
                                  err instanceof Error && err.message
                                    ? err.message
                                    : 'Impossible de télécharger cette photo.'
                                );
                              }
                            }}
                            className="w-8 h-8 rounded-lg bg-black/65 hover:bg-black/85 text-white flex items-center justify-center cursor-pointer"
                            title="Télécharger la photo"
                            aria-label="Télécharger la photo"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{company.description}</p>

                <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 pt-1">
                  <p className="flex items-center gap-2">
                    <MapPin className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>
                      {company.city} · {company.neighborhood}
                    </span>
                  </p>
                  <p className="flex items-center gap-2">
                    <Users className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>
                      {company.teamSize} · {company.certifications}
                    </span>
                  </p>
                </div>
              </div>

              <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-white/10">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Projets à partir de</p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                      {formatFcfa(company.startingBudgetFcfa)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDetailCompany(company)}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/15 dark:text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Share2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-300" />
                      Détails
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuoteCompany(company)}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <FileText className="w-4 h-4" />
                      Demander un devis
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={buildWhatsAppUrl(
                      company.whatsappPhone,
                      `Bonjour ${company.name}, je vous contacte depuis FJ Cameroun à propos de vos prestations (${company.sector}).`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      trackAnalyticsEvent('whatsapp_click', {
                        context: 'company_card',
                        city: company.city,
                      })
                    }
                    className="min-h-[44px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    WhatsApp
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenChat({
                        recipientUid: company.ownerUid || company.id,
                        recipientName: company.name,
                        recipientAvatarUrl: company.ownerAvatarUrl,
                        whatsappPhone: company.whatsappPhone,
                        contextTitle: `${company.sector} · ${company.city}`,
                      })
                    }
                    className="min-h-[44px] px-3 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 dark:bg-white/10 dark:hover:bg-white/15 dark:border-transparent dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4" />
                    Discuter sur FJ
                  </button>
                </div>
              </div>
            </article>
            {(compIdx + 1) % 5 === 0 && (
              <AdBanner
                slotId={import.meta.env.VITE_ADSENSE_FEED_SLOT}
                variant="feed"
                className="col-span-full"
              />
            )}
            </React.Fragment>
          ))}
        </div>
      )}

      {hasMoreCompanies && onLoadMoreCompanies && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            disabled={loadingMoreCompanies}
            onClick={onLoadMoreCompanies}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 dark:bg-[#122449] dark:hover:bg-[#193368] dark:border-white/15 dark:text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
          >
            {loadingMoreCompanies ? 'Chargement des entreprises...' : "Charger plus d'entreprises"}
          </button>
        </div>
      )}

      {/* Devenez entreprise partenaire Modal */}
      {partnerModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPartnerModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg bg-white border border-slate-200 text-slate-900 dark:bg-[#0F2145] dark:border-white/15 dark:text-white rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl max-h-[92vh] overflow-y-auto space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-blue-600 dark:text-blue-300 font-medium">Réseau B2B & Grands Chantiers</p>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Devenez entreprise partenaire</h3>
              </div>
              <button
                type="button"
                onClick={() => setPartnerModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!currentUser ? (
              <div className="text-center py-6 space-y-4">
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Connectez-vous avec Google pour inscrire votre société dans l&apos;annuaire des entreprises partenaires FJ Cameroun et recevoir des demandes de devis.
                </p>
                <button
                  type="button"
                  onClick={onRequestAuth}
                  className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold cursor-pointer"
                >
                  Continuer avec Google
                </button>
              </div>
            ) : (
              <form onSubmit={handleRegisterCompany} noValidate className="relative space-y-3.5">
                <HoneypotField value={compHoneypot} onChange={setCompHoneypot} fieldName="company_reg_site" />
                {compError && (
                  <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-300 dark:bg-red-500/15 dark:border-red-400/30 rounded-xl px-3 py-2">
                    {compError}
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Raison sociale / Nom de l&apos;entreprise
                    </label>
                    <input
                      type="text"
                      value={compName}
                      onChange={(e) => setCompName(e.target.value)}
                      maxLength={100}
                      placeholder="Ex: Société Camerounaise d'Ingénierie SARL"
                      className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Téléphone / WhatsApp entreprise
                    </label>
                    <input
                      type="tel"
                      value={compWhatsappPhone}
                      onChange={(e) => setCompWhatsappPhone(e.target.value)}
                      maxLength={30}
                      placeholder="+237 6XX XX XX XX"
                      className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Secteur d&apos;activité
                  </label>
                  <input
                    type="text"
                    value={compSector}
                    onChange={(e) => setCompSector(e.target.value)}
                    maxLength={80}
                    placeholder="Ex: BTP, Énergie Solaire, Froid Industriel"
                    className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Ville</label>
                    <select
                      value={compCity}
                      onChange={(e) => setCompCity(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                    >
                      {CAMEROON_CITIES.filter((c) => c !== 'Toutes les villes').map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Quartier / Siège
                    </label>
                    <input
                      type="text"
                      value={compNeighborhood}
                      onChange={(e) => setCompNeighborhood(e.target.value)}
                      maxLength={80}
                      placeholder="Ex: Akwa, Bastos..."
                      className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Effectif / Équipe
                    </label>
                    <input
                      type="text"
                      value={compTeamSize}
                      onChange={(e) => setCompTeamSize(e.target.value)}
                      maxLength={60}
                      className="w-full bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Budget minimum (FCFA)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={500000000}
                      step={10000}
                      value={compBudget}
                      onChange={(e) => setCompBudget(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm tabular-nums focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Agréments / Certifications
                  </label>
                  <input
                    type="text"
                    value={compCerts}
                    onChange={(e) => setCompCerts(e.target.value)}
                    maxLength={120}
                    className="w-full bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Présentation des prestations
                  </label>
                  <textarea
                    rows={3}
                    value={compDesc}
                    onChange={(e) => setCompDesc(e.target.value)}
                    maxLength={500}
                    placeholder="Décrivez vos réalisations et types de marchés pris en charge..."
                    className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                    required
                  />
                </div>

                {/* Media Picker: up to 3 photos */}
                <div className="bg-slate-50 border border-slate-200 dark:bg-[#152B56] dark:border-white/15 rounded-2xl p-3.5 space-y-2.5">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    Réalisations en photos (3 photos maximum)
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        clearMedia();
                        setMediaMode('none');
                      }}
                      className={`min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                        mediaMode === 'none'
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-200 text-slate-700 dark:bg-[#0F2145] dark:text-slate-300'
                      }`}
                    >
                      Aucun
                    </button>
                    <label
                      className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                        mediaMode === 'photos'
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-200 text-slate-700 dark:bg-[#0F2145] dark:text-slate-300'
                      }`}
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      Photos (3)
                      <input
                        type="file"
                        accept="image/*,.jpg,.jpeg,.png,.webp,.heic,.heif"
                        multiple
                        onChange={handleSelectPhotos}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  {mediaMode === 'photos' && compPhotos.length > 0 && (
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      {compPhotos.map((p, idx) => (
                        <div key={p.previewUrl} className="relative aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 dark:border-white/15">
                          <img src={p.previewUrl} alt={`Aperçu réalisation ${idx + 1}`} className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => {
                              URL.revokeObjectURL(p.previewUrl);
                              const next = compPhotos.filter((_, i) => i !== idx);
                              setCompPhotos(next);
                              if (next.length === 0) setMediaMode('none');
                            }}
                            className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/75 text-white flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {uploadPct !== null && (
                  <div className="space-y-1.5">
                    <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-blue-500 transition-all"
                        style={{ width: `${uploadPct}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-blue-600 dark:text-blue-200 tabular-nums">
                      Envoi des photos : {uploadPct}%
                    </p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={savingCompany}
                  className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  {savingCompany ? 'Inscription...' : 'Enregistrer mon entreprise partenaire'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Quote Modal */}
      {quoteCompany && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Devis entreprise ${quoteCompany.name}`}
          onClick={() => setQuoteCompany(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg bg-white border border-slate-200 text-slate-900 dark:bg-[#0F2145] dark:border-white/15 dark:text-white rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-blue-600 dark:text-blue-300 font-medium">Devis entreprise</p>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">{quoteCompany.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setQuoteCompany(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!currentUser ? (
              <div className="text-center py-6 space-y-4">
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Connectez-vous avec Google pour envoyer une demande de devis officielle à cette entreprise.
                </p>
                <button
                  type="button"
                  onClick={onRequestAuth}
                  className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold cursor-pointer"
                >
                  Continuer avec Google
                </button>
              </div>
            ) : (
              <form onSubmit={handleQuoteSubmit} noValidate className="relative space-y-3.5">
                <HoneypotField value={quoteHoneypot} onChange={setQuoteHoneypot} fieldName="quote_site" />
                {errorMsg && (
                  <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-300 dark:bg-red-500/15 dark:border-red-400/30 rounded-xl px-3 py-2">
                    {errorMsg}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder="Votre nom"
                    className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                    required
                  />
                  <input
                    type="tel"
                    value={clientPhone}
                    onChange={(e) => setClientPhone(e.target.value)}
                    placeholder="+237 6XX XX XX XX"
                    className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                    required
                  />
                </div>
                <input
                  type="text"
                  value={projectType}
                  onChange={(e) => setProjectType(e.target.value)}
                  placeholder="Nature du projet (ex: Installation solaire, Immeuble R+1)"
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  required
                />
                <textarea
                  rows={4}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  maxLength={VALIDATION_LIMITS.QUOTE_DETAILS_MAX}
                  placeholder="Surface, localisation exacte, délais souhaités..."
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  required
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                >
                  {submitting ? 'Envoi...' : 'Envoyer la demande de devis'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
      {/* Company Detail Modal */}
      {detailCompany && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Fiche entreprise ${detailCompany.name}`}
          onClick={() => setDetailCompany(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-xl bg-white border border-slate-200 text-slate-900 dark:bg-[#0F2145] dark:border-white/15 dark:text-white rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                {detailCompany.ownerAvatarUrl ? (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenPhotos(
                        [
                          {
                            url: detailCompany.ownerAvatarUrl!,
                            caption: `${detailCompany.name} · ${detailCompany.ownerName || ''}`,
                          },
                        ],
                        0
                      )
                    }
                    className="relative group cursor-pointer shrink-0 rounded-full"
                    title="Afficher la photo en plein écran"
                  >
                    <StoryAvatarVisual
                      name={detailCompany.ownerName || detailCompany.name}
                      avatarUrl={detailCompany.ownerAvatarUrl}
                      size="lg"
                    />
                    <span className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center border border-white dark:border-[#0F2145]">
                      <Maximize2 className="w-3 h-3" />
                    </span>
                  </button>
                ) : (
                  <div className="w-14 h-14 rounded-2xl bg-blue-50 border border-blue-200 dark:bg-blue-600/20 dark:border-blue-400/30 flex items-center justify-center shrink-0">
                    <Building2 className="w-7 h-7 text-blue-600 dark:text-blue-300" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xl font-bold text-slate-900 dark:text-white truncate">{detailCompany.name}</h3>
                    <ShieldCheck
                      className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0"
                      aria-label="Entreprise partenaire"
                    />
                  </div>
                  <p className="text-sm text-blue-600 dark:text-blue-300 font-medium">{detailCompany.sector}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1 mt-1">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    {detailCompany.city} · {detailCompany.neighborhood}
                  </p>
                  {(detailCompany.ownerUid || detailCompany.ownerName) && onOpenProfile && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = detailCompany;
                        setDetailCompany(null);
                        onOpenProfile({
                          uid: target.ownerUid || target.id,
                          name: target.ownerName || target.name,
                          avatarUrl: target.ownerAvatarUrl,
                          whatsappPhone: target.whatsappPhone,
                          city: target.city,
                          specialty: target.sector,
                        });
                      }}
                      className="text-xs font-semibold text-blue-600 dark:text-blue-300 hover:underline mt-1 cursor-pointer text-left"
                    >
                      Responsable : {detailCompany.ownerName || detailCompany.name} (voir le profil →)
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailCompany(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white cursor-pointer shrink-0"
                aria-label="Fermer la fiche entreprise"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 dark:bg-[#132955] dark:border-white/10 rounded-2xl p-3.5">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Budget minimum</p>
                <p className="text-sm font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {formatFcfa(detailCompany.startingBudgetFcfa)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Équipe</p>
                <p className="text-xs font-semibold text-slate-900 dark:text-white mt-0.5">
                  {detailCompany.teamSize}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Certifications</p>
                <p className="text-xs font-semibold text-blue-700 dark:text-blue-200 mt-0.5">
                  {detailCompany.certifications}
                </p>
              </div>
            </div>

            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white mb-1.5">Présentation & Réalisations</h4>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{detailCompany.description}</p>
            </div>

            {detailCompany.mediaType === 'photos' &&
              detailCompany.mediaUrls &&
              detailCompany.mediaUrls.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Chantiers & réalisations ({detailCompany.mediaUrls.length})
                    </h4>
                    <span className="text-[11px] text-blue-600 dark:text-blue-300">Touchez pour agrandir</span>
                  </div>
                  <div
                    className={`grid gap-2.5 ${
                      detailCompany.mediaUrls.length === 1
                        ? 'grid-cols-1'
                        : 'grid-cols-1 sm:grid-cols-2'
                    }`}
                  >
                    {detailCompany.mediaUrls.map((url, idx) => {
                      const safeUrl = sanitizeMediaUrl(url);
                      if (!safeUrl) return null;
                      return (
                        <button
                          key={`${safeUrl}-${idx}`}
                          type="button"
                          onClick={() =>
                            onOpenPhotos(
                              detailCompany.mediaUrls!
                                .map((u, i) => ({
                                  url: sanitizeMediaUrl(u),
                                  caption: `${detailCompany.name} — Réalisation ${i + 1}`,
                                }))
                                .filter((p) => Boolean(p.url)),
                              idx
                            )
                          }
                          className={`relative group rounded-2xl overflow-hidden border border-slate-200 dark:border-white/15 bg-black/10 dark:bg-black/40 cursor-pointer ${
                            detailCompany.mediaUrls!.length === 1 ? 'h-56' : 'h-44'
                          }`}
                        >
                          <img
                            src={safeUrl}
                            alt={`Réalisation ${idx + 1} de ${detailCompany.name}`}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          <span className="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-lg bg-black/65 text-white flex items-center justify-center">
                            <Maximize2 className="w-4 h-4" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

            <div
              className={`grid grid-cols-1 ${
                !currentUser || currentUser.uid !== (detailCompany.ownerUid || detailCompany.id)
                  ? 'sm:grid-cols-2'
                  : ''
              } gap-2.5`}
            >
              <a
                href={buildWhatsAppUrl(
                  detailCompany.whatsappPhone,
                  `Bonjour ${detailCompany.name}, je vous contacte depuis FJ Cameroun à propos de vos prestations (${detailCompany.sector}).`
                )}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  trackAnalyticsEvent('whatsapp_click', {
                    context: 'company_detail',
                    city: detailCompany.city,
                  })
                }
                className="min-h-[46px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                WhatsApp
              </a>
              {(!currentUser || currentUser.uid !== (detailCompany.ownerUid || detailCompany.id)) && (
                <button
                  type="button"
                  onClick={() => {
                    const target = detailCompany;
                    setDetailCompany(null);
                    onOpenChat({
                      recipientUid: target.ownerUid || target.id,
                      recipientName: target.name,
                      recipientAvatarUrl: target.ownerAvatarUrl,
                      whatsappPhone: target.whatsappPhone,
                      contextTitle: `${target.sector} · ${target.city}`,
                    });
                  }}
                  className="min-h-[46px] px-4 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 dark:bg-[#152B56] dark:hover:bg-[#1D3970] dark:border-blue-400/40 dark:text-blue-200 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Discuter sur FJ
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                const target = detailCompany;
                setDetailCompany(null);
                setQuoteCompany(target);
              }}
              className="w-full min-h-[46px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              Demander un devis
            </button>

            <SocialShareBar
              title="Partager cette entreprise"
              shareUrl={buildProfileShareUrl('company', detailCompany.id)}
              shareText={`Découvrez l'entreprise « ${detailCompany.name} » (${detailCompany.sector} à ${detailCompany.city}) sur FJ Cameroun :`}
              onNotify={onNotify}
            />
          </div>
        </div>
      )}
    </div>
  );
};
