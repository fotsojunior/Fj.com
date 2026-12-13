import React, { useEffect, useMemo, useState } from 'react';
import type { AppUser as User } from '../lib/supabase';
import {
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  Heart,
  MapPin,
  Maximize2,
  MessageCircle,
  MessageSquarePlus,
  Phone,
  Play,
  Send,
  ShieldCheck,
  Star,
  Store,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { VALIDATION_LIMITS, formatFcfa } from '../data/cameroonData';
import { getTimestampMillis, isValidFirestoreId } from '../lib/notifications';
import { dispatchBackgroundPushNotification } from '../lib/pushNotifications';
import {
  createSupabaseReview,
  fetchMySupabaseTechnician,
  fetchPublicSupabaseProfile,
  fetchSupabaseReviews,
  type PublicProfileInfo,
} from '../lib/supabaseDb';
import { trackAnalyticsEvent } from '../lib/consentAnalytics';
import { buildProfileShareUrl } from '../lib/share';
import { sanitizeMediaUrl } from '../lib/url';
import { checkFormAntiSpam, HoneypotField, validateTextRange } from '../lib/validation';
import { buildWhatsAppUrl } from '../lib/whatsapp';
import type {
  BoutiqueProduct,
  ChatTarget,
  CompanyListing,
  ProfileViewTarget,
  ReviewItem,
  ShopStorefront,
  TechnicianProfile,
  UserAccount,
  VideoPost,
} from '../types';
import type { LightboxPhoto } from './PhotoLightboxModal';
import { SocialShareBar } from './SocialShareBar';
import { StoryAvatarVisual } from './StoryAvatarVisual';

interface ProfileDetailModalProps {
  target: ProfileViewTarget | null;
  allTechnicians: TechnicianProfile[];
  remoteVideos: VideoPost[];
  remoteCompanies: CompanyListing[];
  remoteShops: ShopStorefront[];
  remoteProducts: BoutiqueProduct[];
  reviews: ReviewItem[];
  currentUser: User | null;
  userAccount: UserAccount | null;
  followedIds: Set<string>;
  favoriteTechIds: Set<string>;
  onToggleFollow: (techId: string, techName: string, avatarUrl?: string) => Promise<void>;
  onToggleFavorite: (tech: TechnicianProfile) => Promise<void>;
  onRequestAuth: () => void;
  onBook: (tech: TechnicianProfile) => void;
  onOpenPhotos: (photos: LightboxPhoto[], initialIndex: number) => void;
  onOpenChat: (chatTarget: ChatTarget) => void;
  onOpenVideo?: (video: VideoPost) => void;
  onOpenShop?: (shop: ShopStorefront) => void;
  onOpenCompany?: (company: CompanyListing) => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export const ProfileDetailModal: React.FC<ProfileDetailModalProps> = ({
  target,
  allTechnicians,
  remoteVideos,
  remoteCompanies,
  remoteShops,
  remoteProducts,
  reviews,
  currentUser,
  userAccount,
  followedIds,
  favoriteTechIds,
  onToggleFollow,
  onToggleFavorite,
  onRequestAuth,
  onBook,
  onOpenPhotos,
  onOpenChat,
  onOpenVideo,
  onOpenShop,
  onOpenCompany,
  onClose,
  onNotify,
}) => {
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [reviewHoneypot, setReviewHoneypot] = useState('');
  const [scopedReviews, setScopedReviews] = useState<ReviewItem[]>([]);
  const [fetchedTech, setFetchedTech] = useState<TechnicianProfile | null>(null);
  const [publicProfile, setPublicProfile] = useState<PublicProfileInfo | null>(null);
  const [loadingExtra, setLoadingExtra] = useState(false);

  const matchedTech = useMemo(() => {
    if (!target) return null;
    if (target.technician) return target.technician;
    return (
      allTechnicians.find(
        (t) => t.uid === target.uid || t.id === target.uid
      ) || null
    );
  }, [allTechnicians, target]);

  const technician = matchedTech || fetchedTech;
  const resolvedUid = technician?.uid || target?.uid || '';

  useEffect(() => {
    setReviewError('');
    setComment('');
    setScopedReviews([]);
    setFetchedTech(null);
    setPublicProfile(null);
  }, [target?.uid, target?.technician?.id]);

  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    setLoadingExtra(true);

    const tasks: Promise<void>[] = [];

    if (!matchedTech && target.uid) {
      tasks.push(
        fetchMySupabaseTechnician(target.uid)
          .then((tech) => {
            if (!cancelled && tech) setFetchedTech(tech);
          })
          .catch(() => {})
      );
    }

    if (target.uid) {
      tasks.push(
        fetchPublicSupabaseProfile(target.uid)
          .then((profile) => {
            if (!cancelled && profile) setPublicProfile(profile);
          })
          .catch(() => {})
      );
    }

    void Promise.all(tasks).finally(() => {
      if (!cancelled) setLoadingExtra(false);
    });

    return () => {
      cancelled = true;
    };
  }, [matchedTech, target]);

  useEffect(() => {
    if (!technician?.uid) return;
    let cancelled = false;
    void fetchSupabaseReviews(technician.uid, 50)
      .then((items) => {
        if (cancelled) return;
        items.sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
        setScopedReviews(items);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [technician?.uid]);

  useEffect(() => {
    if (!target) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [target, onClose]);

  const ownedCompanies = useMemo(() => {
    if (!resolvedUid) return [];
    return remoteCompanies.filter(
      (c) => c.ownerUid === resolvedUid || c.id === resolvedUid
    );
  }, [remoteCompanies, resolvedUid]);

  const ownedShops = useMemo(() => {
    if (!resolvedUid) return [];
    return remoteShops.filter(
      (s) => s.ownerUid === resolvedUid || s.id === resolvedUid
    );
  }, [remoteShops, resolvedUid]);

  const ownedProductsCount = useMemo(() => {
    if (!resolvedUid) return 0;
    return remoteProducts.filter((p) => p.ownerUid === resolvedUid).length;
  }, [remoteProducts, resolvedUid]);

  const authorPosts = useMemo(() => {
    if (!resolvedUid) return [];
    return remoteVideos
      .filter(
        (v) =>
          v.authorUid === resolvedUid ||
          v.technicianId === resolvedUid ||
          (technician && v.technicianId === technician.id)
      )
      .sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
  }, [remoteVideos, resolvedUid, technician]);

  const techReviews = useMemo(() => {
    if (!technician) return [];
    const byId = new Map<string, ReviewItem>();
    for (const r of scopedReviews) {
      byId.set(r.id, r);
    }
    for (const r of reviews) {
      if (r.technicianId === technician.uid && !byId.has(r.id)) {
        byId.set(r.id, r);
      }
    }
    return Array.from(byId.values()).sort(
      (a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt)
    );
  }, [reviews, scopedReviews, technician]);

  if (!target) return null;

  const primaryCompany = ownedCompanies[0] || null;
  const primaryShop = ownedShops[0] || null;

  const displayName =
    technician?.name ||
    publicProfile?.displayName ||
    primaryShop?.ownerName ||
    primaryCompany?.ownerName ||
    target.name ||
    'Membre FJ';

  const displayAvatar = sanitizeMediaUrl(
    technician?.avatarUrl ||
      publicProfile?.avatarUrl ||
      primaryShop?.ownerAvatarUrl ||
      primaryCompany?.ownerAvatarUrl ||
      target.avatarUrl
  );

  const displayCity =
    technician?.city ||
    primaryCompany?.city ||
    primaryShop?.city ||
    publicProfile?.city ||
    target.city ||
    'Cameroun';

  const displayNeighborhood =
    technician?.neighborhood || primaryCompany?.neighborhood || '';

  const displayPhone =
    technician?.whatsappPhone ||
    primaryCompany?.whatsappPhone ||
    primaryShop?.whatsappPhone ||
    target.whatsappPhone ||
    '';

  const displaySpecialty =
    technician?.specialty ||
    primaryCompany?.sector ||
    primaryShop?.category ||
    target.specialty ||
    (publicProfile?.accountType === 'technician'
      ? 'Technicien FJ Cameroun'
      : 'Membre FJ Cameroun');

  const displayRoleLabel = technician
    ? technician.verified
      ? 'Technicien vérifié'
      : 'Technicien professionnel'
    : primaryCompany
      ? 'Entreprise partenaire'
      : primaryShop
        ? 'Vendeur / Boutique'
        : publicProfile?.accountType === 'technician'
          ? 'Compte Technicien'
          : 'Membre FJ Cameroun';

  const displayBio =
    technician?.bio ||
    primaryCompany?.description ||
    primaryShop?.description ||
    `Membre actif de la communauté FJ Cameroun à ${displayCity}.`;

  const isOwnProfile = Boolean(
    currentUser &&
      (currentUser.uid === target.uid ||
        (technician && currentUser.uid === technician.uid))
  );
  const isFollowed = followedIds.has(resolvedUid);
  const isFavorite = Boolean(technician && favoriteTechIds.has(technician.uid));

  const techPhotos = (technician?.mediaUrls || [])
    .map((u) => sanitizeMediaUrl(u))
    .filter(Boolean);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!technician) return;
    if (!currentUser) {
      onRequestAuth();
      return;
    }
    if (currentUser.uid === technician.uid) {
      setReviewError('Vous ne pouvez pas laisser un avis sur votre propre profil.');
      return;
    }
    const cleanComment = comment.trim();
    const spamErr = checkFormAntiSpam(`review_${technician.uid}`, reviewHoneypot, 6000);
    if (spamErr) {
      setReviewError(spamErr);
      return;
    }
    const commentErr = validateTextRange(
      cleanComment,
      'Votre avis',
      VALIDATION_LIMITS.REVIEW_MIN,
      VALIDATION_LIMITS.REVIEW_MAX
    );
    if (commentErr) {
      setReviewError(commentErr);
      return;
    }

    setSubmitting(true);
    setReviewError('');
    try {
      const authorName = (userAccount?.displayName || currentUser.displayName || 'Client FJ')
        .trim()
        .slice(0, 80);
      const created = await createSupabaseReview({
        authorUid: currentUser.uid,
        authorName,
        authorAvatarUrl: (userAccount?.avatarUrl || currentUser.photoURL || '').slice(0, 1000),
        technicianId: technician.uid,
        rating,
        comment: cleanComment.slice(0, VALIDATION_LIMITS.REVIEW_MAX),
      });
      if (technician.uid !== currentUser.uid && isValidFirestoreId(technician.uid)) {
        dispatchBackgroundPushNotification(currentUser, {
          recipientUid: technician.uid,
          type: 'review',
          title: `Nouvel avis (${rating}★) de ${authorName}`,
          body: cleanComment.slice(0, 220),
          relatedId: created.id,
          senderName: authorName,
          url: '/?tab=compte&subtab=requests',
        });
      }
      setScopedReviews((prev) => [created, ...prev]);
      setComment('');
      onNotify('Merci ! Votre avis a été publié.');
    } catch (error) {
      setReviewError(
        error instanceof Error
          ? error.message
          : "Impossible d'enregistrer votre avis pour le moment."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Profil de ${displayName}`}
      onClick={onClose}
      className="fixed inset-0 z-[65] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl bg-white border border-slate-200 text-slate-900 dark:bg-[#0F2145] dark:border-white/15 dark:text-white rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5"
      >
        {/* Mobile grab handle */}
        <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-600 rounded-full mx-auto sm:hidden" />

        {/* Profile Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            {displayAvatar ? (
              <button
                type="button"
                onClick={() =>
                  onOpenPhotos(
                    [
                      {
                        url: displayAvatar,
                        caption: `${displayName} — ${displaySpecialty}`,
                      },
                    ],
                    0
                  )
                }
                className="relative group cursor-pointer shrink-0 rounded-full"
                title="Afficher la photo en plein écran"
                aria-label={`Agrandir la photo de ${displayName}`}
              >
                <StoryAvatarVisual
                  name={displayName}
                  avatarUrl={displayAvatar}
                  variant={technician?.avatarVariant}
                  specialty={technician?.specialty}
                  size="lg"
                />
                <span className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center border border-white dark:border-[#0F2145]">
                  <Maximize2 className="w-3 h-3" />
                </span>
              </button>
            ) : (
              <StoryAvatarVisual
                name={displayName}
                avatarUrl={displayAvatar}
                variant={technician?.avatarVariant}
                specialty={technician?.specialty}
                size="lg"
              />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white truncate">
                  {displayName}
                </h3>
                {technician?.verified && (
                  <ShieldCheck
                    className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0"
                    aria-label="Profil vérifié"
                  />
                )}
              </div>
              <p className="text-sm text-blue-600 dark:text-blue-300 font-semibold truncate">
                {displaySpecialty}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5 mt-1 flex-wrap">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  {displayCity}
                  {displayNeighborhood ? ` · ${displayNeighborhood}` : ''}
                </span>
                {technician && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`inline-flex items-center gap-1 font-medium ${
                        technician.available
                          ? 'text-emerald-600 dark:text-emerald-300'
                          : 'text-amber-600 dark:text-amber-300'
                      }`}
                    >
                      {technician.available ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                      )}
                      {technician.available ? 'Disponible maintenant' : 'Sur rendez-vous'}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {technician && !isOwnProfile && (
              <button
                type="button"
                onClick={() => onToggleFavorite(technician)}
                className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                  isFavorite
                    ? 'bg-rose-50 border-rose-200 text-rose-600 dark:bg-rose-500/20 dark:border-rose-400/40 dark:text-rose-300'
                    : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-600 dark:bg-white/10 dark:hover:bg-white/20 dark:border-white/10 dark:text-slate-200'
                }`}
                aria-label={isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                title={isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
              >
                <Heart className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white cursor-pointer"
              aria-label="Fermer le profil"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Key Profile Metrics */}
        {technician ? (
          <div className="grid grid-cols-3 gap-3 bg-slate-50 border border-slate-200 dark:bg-[#132955] dark:border-white/10 rounded-2xl p-3.5">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Tarif de base</p>
              <p className="text-sm font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {formatFcfa(technician.hourlyRateFcfa)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Note clients</p>
              <p className="text-sm font-bold text-amber-600 dark:text-amber-300 flex items-center gap-1 tabular-nums mt-0.5">
                <Star className="w-3.5 h-3.5 fill-amber-500 dark:fill-amber-300" />
                {technician.rating.toFixed(1)} ({technician.reviewCount + techReviews.length})
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Expérience</p>
              <p className="text-sm font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {technician.experienceYears} ans
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-3 bg-slate-50 border border-slate-200 dark:bg-[#132955] dark:border-white/10 rounded-2xl p-3.5">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Statut</p>
              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                {displayRoleLabel}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Publications</p>
              <p className="text-sm font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {authorPosts.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Ville</p>
              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                {displayCity}
              </p>
            </div>
          </div>
        )}

        {/* Complete Information & Bio */}
        <div className="space-y-3">
          <div>
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white mb-1.5">
              Présentation & Informations
            </h4>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {displayBio}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#132955] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2.5">
              <Briefcase className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Profil</p>
                <p className="font-semibold text-slate-900 dark:text-white truncate">
                  {displayRoleLabel}
                </p>
              </div>
            </div>

            {displayPhone ? (
              <a
                href={`tel:${displayPhone.replace(/\s+/g, '')}`}
                className="flex items-center gap-2 text-slate-600 dark:text-slate-300 bg-slate-50 hover:bg-slate-100 dark:bg-[#132955] dark:hover:bg-[#183266] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2.5 transition-colors"
              >
                <Phone className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Téléphone / WhatsApp</p>
                  <p className="font-semibold text-slate-900 dark:text-white tabular-nums truncate">
                    {displayPhone}
                  </p>
                </div>
              </a>
            ) : (
              <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#132955] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2.5">
                <MapPin className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Zone d&apos;activité</p>
                  <p className="font-semibold text-slate-900 dark:text-white truncate">
                    {displayCity}
                    {displayNeighborhood ? ` · ${displayNeighborhood}` : ''}
                  </p>
                </div>
              </div>
            )}
          </div>
          {loadingExtra && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Chargement des informations complémentaires...
            </p>
          )}
        </div>

        {/* Portfolio Photos (clickable fullscreen) */}
        {technician?.mediaType === 'photos' && techPhotos.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                Réalisations en photos ({techPhotos.length})
              </h4>
              <span className="text-[11px] text-blue-600 dark:text-blue-300">
                Touchez pour agrandir
              </span>
            </div>
            <div
              className={`grid gap-2.5 ${
                techPhotos.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
              }`}
            >
              {techPhotos.map((safePhotoUrl, idx) => (
                <button
                  key={`${safePhotoUrl}-${idx}`}
                  type="button"
                  onClick={() =>
                    onOpenPhotos(
                      techPhotos.map((u, i) => ({
                        url: u,
                        caption: `${displayName} — Réalisation ${i + 1}`,
                      })),
                      idx
                    )
                  }
                  className={`relative group rounded-2xl overflow-hidden border border-slate-200 dark:border-white/15 bg-black/10 dark:bg-black/40 cursor-pointer ${
                    techPhotos.length === 1
                      ? 'h-60'
                      : idx === 0 && techPhotos.length === 3
                        ? 'sm:col-span-2 h-56'
                        : 'h-48'
                  }`}
                >
                  <img
                    src={safePhotoUrl}
                    alt={`Réalisation ${idx + 1} de ${displayName}`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <span className="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-lg bg-black/65 text-white flex items-center justify-center">
                    <Maximize2 className="w-4 h-4" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Linked Company & Shop (if user owns any) */}
        {(primaryCompany || primaryShop) && (
          <div className="space-y-2.5">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
              Activités & Vitrine
            </h4>
            <div className="space-y-2">
              {primaryCompany && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCompany?.(primaryCompany);
                  }}
                  className="w-full text-left bg-slate-50 hover:bg-slate-100 dark:bg-[#132955] dark:hover:bg-[#19356C] border border-slate-200 dark:border-white/10 rounded-2xl p-3.5 flex items-center justify-between gap-3 cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-600/20 dark:text-blue-300 flex items-center justify-center shrink-0">
                      <Building2 className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {primaryCompany.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-300 truncate">
                        Entreprise · {primaryCompany.sector} · {primaryCompany.city}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-blue-600 dark:text-blue-300 shrink-0 whitespace-nowrap">
                    Voir →
                  </span>
                </button>
              )}

              {primaryShop && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenShop?.(primaryShop);
                  }}
                  className="w-full text-left bg-slate-50 hover:bg-slate-100 dark:bg-[#132955] dark:hover:bg-[#19356C] border border-slate-200 dark:border-white/10 rounded-2xl p-3.5 flex items-center justify-between gap-3 cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/20 dark:text-amber-300 flex items-center justify-center shrink-0">
                      <Store className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {primaryShop.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-300 truncate tabular-nums">
                        Boutique · {primaryShop.city}
                        {ownedProductsCount > 0 ? ` · ${ownedProductsCount} produit${ownedProductsCount > 1 ? 's' : ''}` : ''}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-blue-600 dark:text-blue-300 shrink-0 whitespace-nowrap">
                    Ouvrir →
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Recent Publications by this profile */}
        {authorPosts.length > 0 && (
          <div className="space-y-2.5">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Video className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Publications récentes ({authorPosts.length})
            </h4>
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {authorPosts.slice(0, 6).map((post) => {
                const postPhotos = (post.photoUrls || []).map(sanitizeMediaUrl).filter(Boolean);
                const hasVid = Boolean(sanitizeMediaUrl(post.videoUrl));
                const thumb = sanitizeMediaUrl(post.thumbnailUrl) || postPhotos[0] || '';
                return (
                  <button
                    key={post.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenVideo?.(post);
                    }}
                    className="w-full text-left bg-slate-50 hover:bg-slate-100 border border-slate-200 dark:bg-[#132955] dark:hover:bg-[#19356C] dark:border-white/10 rounded-2xl p-3 flex items-center gap-3 transition-colors cursor-pointer group"
                  >
                    <div
                      className="relative w-16 h-12 rounded-xl overflow-hidden shrink-0 bg-slate-900 flex items-center justify-center"
                      style={{
                        background: `linear-gradient(135deg, ${
                          post.accentColor === 'plain' ? '#2563EB' : post.accentColor
                        }66, #09152B)`,
                      }}
                    >
                      {thumb && (
                        <img
                          src={thumb}
                          alt={post.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      )}
                      {hasVid && (
                        <span className="absolute inset-0 bg-black/35 flex items-center justify-center">
                          <Play className="w-4 h-4 text-white fill-white" />
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1">
                        {post.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-300 truncate mt-0.5 tabular-nums">
                        {post.category} · {post.city} · {post.viewsCount || 0} vues
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Primary Contact Actions */}
        <div className={`grid grid-cols-1 ${!isOwnProfile ? 'sm:grid-cols-2' : ''} gap-2.5`}>
          {displayPhone && (
            <a
              href={buildWhatsAppUrl(
                displayPhone,
                `Bonjour ${displayName}, je vous contacte depuis votre profil sur FJ Cameroun (${displayCity}).`
              )}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() =>
                trackAnalyticsEvent('whatsapp_click', {
                  target: 'profile_modal',
                  city: displayCity,
                })
              }
              className="min-h-[46px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              WhatsApp
            </a>
          )}
          {!isOwnProfile && resolvedUid && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenChat({
                  recipientUid: resolvedUid,
                  recipientName: displayName,
                  recipientAvatarUrl: displayAvatar,
                  whatsappPhone: displayPhone || undefined,
                  contextTitle: `${displaySpecialty} · ${displayCity}`,
                });
              }}
              className="min-h-[46px] px-4 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 dark:bg-[#152B56] dark:hover:bg-[#1D3970] dark:border-blue-400/40 dark:text-blue-200 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Discuter sur FJ
            </button>
          )}
        </div>

        {!isOwnProfile && resolvedUid && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onToggleFollow(resolvedUid, displayName, displayAvatar)}
              className={`min-h-[46px] px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                technician ? '' : 'flex-1'
              } ${
                isFollowed
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-400/40'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-white/10 dark:hover:bg-white/15 dark:text-white'
              }`}
            >
              {isFollowed ? <UserCheck className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
              {isFollowed ? 'Abonné' : "S'abonner"}
            </button>
            {technician && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onBook(technician);
                }}
                className="flex-1 min-h-[46px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" />
                Demander une intervention
              </button>
            )}
          </div>
        )}

        {technician && (
          <SocialShareBar
            title="Partager ce profil technicien"
            shareUrl={buildProfileShareUrl('technician', technician.id)}
            shareText={`Découvrez ${technician.name} (${technician.specialty} à ${technician.city}) sur FJ Cameroun :`}
            onNotify={onNotify}
          />
        )}

        {/* Reviews section (for Technicians) */}
        {technician && (
          <div className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-3">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <MessageSquarePlus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Avis clients ({techReviews.length})
            </h4>

            {techReviews.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Aucun avis publié récemment ici. Soyez le premier à partager votre retour.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-48 overflow-y-auto pr-1">
                {techReviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="bg-slate-50 border border-slate-200 dark:bg-[#132955] dark:border-white/10 rounded-2xl p-3"
                  >
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {rev.authorName}
                      </span>
                      <span className="text-amber-600 dark:text-amber-300 flex items-center gap-1 tabular-nums">
                        <Star className="w-3 h-3 fill-amber-500 dark:fill-amber-300" />
                        {rev.rating}/5
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{rev.comment}</p>
                  </div>
                ))}
              </div>
            )}

            {!isOwnProfile && (
              <form onSubmit={handleReviewSubmit} noValidate className="space-y-2.5 pt-2">
                <HoneypotField
                  value={reviewHoneypot}
                  onChange={setReviewHoneypot}
                  fieldName="review_hp"
                />
                {reviewError && (
                  <p
                    role="alert"
                    className="text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-300 dark:bg-red-500/15 dark:border-red-400/30 rounded-xl px-3 py-2"
                  >
                    {reviewError}
                  </p>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-600 dark:text-slate-300">Laisser une note :</span>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRating(star)}
                        className="p-1.5 cursor-pointer"
                        aria-label={`${star} étoiles`}
                      >
                        <Star
                          className={`w-4 h-4 ${
                            star <= rating
                              ? 'text-amber-500 fill-amber-500 dark:text-amber-300 dark:fill-amber-300'
                              : 'text-slate-300 dark:text-slate-500'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    maxLength={VALIDATION_LIMITS.REVIEW_MAX}
                    placeholder="Votre avis sur l'intervention..."
                    className="flex-1 bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  />
                  <button
                    type="submit"
                    disabled={submitting || comment.trim().length < VALIDATION_LIMITS.REVIEW_MIN}
                    className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                  >
                    Envoyer
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
