import React, { useEffect, useRef, useState } from 'react';
import type { AppUser as User } from '../lib/supabase';
import { collection, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import {
  BellOff,
  BellRing,
  Briefcase,
  Camera,
  CheckCircle2,
  Eye,
  FileText,
  HardHat,
  Heart,
  ImagePlus,
  LogIn,
  LogOut,
  MapPin,
  MessageSquare,
  Package,
  Phone,
  Send,
  Share2,
  ShieldCheck,
  User as UserIcon,
  UserCheck,
  Users,
  Video,
  Wrench,
  X,
} from 'lucide-react';
import {
  CAMEROON_CITIES,
  SERVICE_CATEGORIES,
  VALIDATION_LIMITS,
  formatFcfa,
} from '../data/cameroonData';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  compressImageFile,
  uploadCompressedMedia,
  type CompressedImageResult,
} from '../lib/mediaCompression';
import { buildNotificationPayload, isValidFirestoreId } from '../lib/notifications';
import {
  dispatchBackgroundPushNotification,
  type WebPushPermission,
} from '../lib/pushNotifications';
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
import type {
  AccountSubTab,
  BoutiqueOrder,
  ChatTarget,
  CompanyQuote,
  FavoriteItem,
  FjMessage,
  FollowItem,
  ServiceRequest,
  ServiceRequestStatus,
  TechnicianProfile,
  UserAccount,
  VideoComment,
  VideoLike,
  VideoPost,
} from '../types';
import { StoryAvatarVisual } from './StoryAvatarVisual';

interface AccountViewProps {
  currentUser: User | null;
  userAccount: UserAccount | null;
  myTechnicianProfile: TechnicianProfile | null;
  allTechnicians: TechnicianProfile[];
  favorites: FavoriteItem[];
  follows: FollowItem[];
  followers: FollowItem[];
  myVideos: VideoPost[];
  videoLikes: VideoLike[];
  videoComments: VideoComment[];
  sentRequests: ServiceRequest[];
  receivedRequests: ServiceRequest[];
  orders: BoutiqueOrder[];
  quotes: CompanyQuote[];
  fjMessages: FjMessage[];
  initialSubTab?: AccountSubTab;
  onSubTabChange?: (subTab: AccountSubTab) => void;
  onToggleFollow: (techId: string, techName: string, targetAvatarUrl?: string) => Promise<void>;
  onToggleFavorite: (tech: TechnicianProfile) => Promise<void>;
  onViewTechnician: (tech: TechnicianProfile) => void;
  onBookTechnician: (tech: TechnicianProfile) => void;
  onOpenVideosTab: () => void;
  onOpenCreateStory: () => void;
  onOpenChat: (target: ChatTarget) => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onNotify: (msg: string) => void;
  pushPermission?: WebPushPermission;
  pushSubscribed?: boolean;
  pushBusy?: boolean;
  onEnablePush?: () => Promise<void> | void;
  onDisablePush?: () => Promise<void> | void;
  onTestPush?: () => Promise<void> | void;
}

const STATUS_LABELS: Record<ServiceRequestStatus, { label: string; style: string }> = {
  pending: {
    label: 'En attente',
    style:
      'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-500/15 dark:border-amber-400/30',
  },
  accepted: {
    label: 'Acceptée',
    style:
      'text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-300 dark:bg-blue-500/15 dark:border-blue-400/30',
  },
  in_progress: {
    label: 'En cours',
    style:
      'text-sky-700 bg-sky-50 border-sky-200 dark:text-sky-300 dark:bg-sky-500/15 dark:border-sky-400/30',
  },
  completed: {
    label: 'Terminée',
    style:
      'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-500/15 dark:border-emerald-400/30',
  },
  cancelled: {
    label: 'Annulée',
    style:
      'text-slate-600 bg-slate-100 border-slate-200 dark:text-slate-400 dark:bg-white/5 dark:border-white/10',
  },
};

const ORDER_STATUS_LABELS: Record<BoutiqueOrder['status'], { label: string; style: string }> = {
  pending: {
    label: 'En attente',
    style:
      'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-500/15 dark:border-amber-400/30',
  },
  confirmed: {
    label: 'Confirmée',
    style:
      'text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-300 dark:bg-blue-500/15 dark:border-blue-400/30',
  },
  delivered: {
    label: 'Livrée',
    style:
      'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-500/15 dark:border-emerald-400/30',
  },
  cancelled: {
    label: 'Annulée',
    style:
      'text-slate-600 bg-slate-100 border-slate-200 dark:text-slate-400 dark:bg-white/5 dark:border-white/10',
  },
};

const QUOTE_STATUS_LABELS: Record<CompanyQuote['status'], { label: string; style: string }> = {
  pending: {
    label: 'En attente',
    style:
      'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-500/15 dark:border-amber-400/30',
  },
  reviewed: {
    label: 'Examinée',
    style:
      'text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-300 dark:bg-blue-500/15 dark:border-blue-400/30',
  },
  closed: {
    label: 'Clôturée',
    style:
      'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-500/15 dark:border-emerald-400/30',
  },
};

export const AccountView: React.FC<AccountViewProps> = ({
  currentUser,
  userAccount,
  myTechnicianProfile,
  allTechnicians,
  favorites,
  follows,
  followers,
  myVideos,
  videoLikes,
  videoComments,
  sentRequests,
  receivedRequests,
  orders,
  quotes,
  fjMessages,
  initialSubTab = 'requests',
  onSubTabChange,
  onToggleFollow,
  onToggleFavorite,
  onViewTechnician,
  onBookTechnician,
  onOpenVideosTab,
  onOpenCreateStory,
  onOpenChat,
  onSignIn,
  onSignOut,
  onNotify,
  pushPermission = 'unsupported',
  pushSubscribed = false,
  pushBusy = false,
  onEnablePush,
  onDisablePush,
  onTestPush,
}) => {
  const [subTab, setSubTab] = useState<AccountSubTab>(initialSubTab);

  React.useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const selectSubTab = (next: AccountSubTab) => {
    setSubTab(next);
    onSubTabChange?.(next);
  };

  const [displayName, setDisplayName] = useState(
    userAccount?.displayName || currentUser?.displayName || ''
  );
  const [phone, setPhone] = useState(userAccount?.phone || '');
  const [city, setCity] = useState(userAccount?.city || 'Bertoua');
  const [accountType, setAccountType] = useState<'client' | 'technician'>(
    userAccount?.accountType || 'client'
  );
  const [avatarUrl, setAvatarUrl] = useState(
    userAccount?.avatarUrl || currentUser?.photoURL || ''
  );
  const [pendingAvatar, setPendingAvatar] = useState<CompressedImageResult | null>(null);
  const [avatarUploadPct, setAvatarUploadPct] = useState<number | null>(null);

  // Technician profile state
  const [whatsappPhone, setWhatsappPhone] = useState(
    myTechnicianProfile?.whatsappPhone || userAccount?.phone || ''
  );
  const [specialty, setSpecialty] = useState(myTechnicianProfile?.specialty || 'Électricité');
  const [techCity, setTechCity] = useState(myTechnicianProfile?.city || 'Bertoua');
  const [neighborhood, setNeighborhood] = useState(myTechnicianProfile?.neighborhood || '');
  const [hourlyRate, setHourlyRate] = useState(
    String(myTechnicianProfile?.hourlyRateFcfa || 5000)
  );
  const [experienceYears, setExperienceYears] = useState(
    String(myTechnicianProfile?.experienceYears || 3)
  );
  const [bio, setBio] = useState(myTechnicianProfile?.bio || '');
  const [available, setAvailable] = useState(myTechnicianProfile?.available ?? true);

  // Technician portfolio media (max 3 photos)
  const [techMediaMode, setTechMediaMode] = useState<'none' | 'photos'>(
    myTechnicianProfile?.mediaType === 'photos' ? 'photos' : 'none'
  );
  const [existingMediaUrls, setExistingMediaUrls] = useState<string[]>(
    myTechnicianProfile?.mediaType === 'photos' ? myTechnicianProfile.mediaUrls || [] : []
  );
  const [newPhotos, setNewPhotos] = useState<CompressedImageResult[]>([]);
  const [techUploadPct, setTechUploadPct] = useState<number | null>(null);

  const [savingUser, setSavingUser] = useState(false);
  const [savingTech, setSavingTech] = useState(false);
  const [userFormError, setUserFormError] = useState('');
  const [techFormError, setTechFormError] = useState('');
  const [userHoneypot, setUserHoneypot] = useState('');
  const [techHoneypot, setTechHoneypot] = useState('');
  const [updatingReqId, setUpdatingReqId] = useState<string | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [responseDrafts, setResponseDrafts] = useState<Record<string, string>>({});

  const pendingAvatarRef = useRef<CompressedImageResult | null>(null);
  const newPhotosRef = useRef<CompressedImageResult[]>([]);
  pendingAvatarRef.current = pendingAvatar;
  newPhotosRef.current = newPhotos;

  useEffect(() => {
    return () => {
      if (pendingAvatarRef.current) URL.revokeObjectURL(pendingAvatarRef.current.previewUrl);
      for (const p of newPhotosRef.current) URL.revokeObjectURL(p.previewUrl);
    };
  }, []);

  React.useEffect(() => {
    if (userAccount) {
      setDisplayName(userAccount.displayName);
      setPhone(userAccount.phone);
      setWhatsappPhone((prev) => prev || userAccount.phone);
      setCity(userAccount.city);
      setAccountType(userAccount.accountType);
      setAvatarUrl(userAccount.avatarUrl || currentUser?.photoURL || '');
    } else if (currentUser) {
      setDisplayName(currentUser.displayName || 'Utilisateur FJ');
      setAvatarUrl(currentUser.photoURL || '');
    }
  }, [userAccount, currentUser]);

  React.useEffect(() => {
    if (myTechnicianProfile) {
      setWhatsappPhone(myTechnicianProfile.whatsappPhone || userAccount?.phone || '');
      setSpecialty(myTechnicianProfile.specialty);
      setTechCity(myTechnicianProfile.city);
      setNeighborhood(myTechnicianProfile.neighborhood);
      setHourlyRate(String(myTechnicianProfile.hourlyRateFcfa));
      setExperienceYears(String(myTechnicianProfile.experienceYears));
      setBio(myTechnicianProfile.bio);
      setAvailable(myTechnicianProfile.available);
      const isPhotos = myTechnicianProfile.mediaType === 'photos';
      setTechMediaMode(isPhotos ? 'photos' : 'none');
      setExistingMediaUrls(isPhotos ? myTechnicianProfile.mediaUrls || [] : []);
    }
  }, [myTechnicianProfile, userAccount?.phone]);

  const likesCountByVideoId = React.useMemo(() => {
    const map: Record<string, number> = {};
    for (const l of videoLikes) {
      map[l.videoId] = (map[l.videoId] || 0) + 1;
    }
    return map;
  }, [videoLikes]);

  const commentsByVideoId = React.useMemo(() => {
    const map: Record<string, VideoComment[]> = {};
    for (const c of videoComments) {
      if (!map[c.videoId]) map[c.videoId] = [];
      map[c.videoId].push(c);
    }
    return map;
  }, [videoComments]);

  const videoStatsTotals = React.useMemo(() => {
    let views = 0;
    let likes = 0;
    let comments = 0;
    let shares = 0;
    for (const vid of myVideos) {
      views += vid.viewsCount || 0;
      likes += likesCountByVideoId[vid.id] || 0;
      comments += (commentsByVideoId[vid.id] || []).length;
      shares += vid.sharesCount || 0;
    }
    return { views, likes, comments, shares };
  }, [myVideos, likesCountByVideoId, commentsByVideoId]);

  if (!currentUser) {
    return (
      <div className="max-w-lg mx-auto bg-white border border-slate-200 shadow-sm dark:shadow-none dark:bg-[#122449] dark:border-white/10 rounded-3xl p-8 text-center space-y-5">
        <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-600/20 dark:text-blue-400 flex items-center justify-center mx-auto">
          <UserIcon className="w-8 h-8" />
        </div>
        <div className="space-y-2">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Votre Espace FJ Cameroun</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Connectez-vous avec Google pour gérer vos demandes d&apos;intervention, vos techniciens favoris, importer votre photo de profil et publier vos réalisations technicien.
          </p>
        </div>
        <button
          type="button"
          onClick={onSignIn}
          className="w-full min-h-[48px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <LogIn className="w-4 h-4" />
          Se connecter avec Google
        </button>
      </div>
    );
  }

  const handleAvatarFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, { maxDimension: 400, quality: 0.82 });
      if (pendingAvatar) URL.revokeObjectURL(pendingAvatar.previewUrl);
      setPendingAvatar(compressed);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur lors du traitement de la photo.');
    }
    e.target.value = '';
  };

  const clearNewTechMedia = () => {
    for (const p of newPhotos) URL.revokeObjectURL(p.previewUrl);
    setNewPhotos([]);
    setTechUploadPct(null);
  };

  const handleTechPhotosSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const currentExistingCount = techMediaMode === 'photos' ? existingMediaUrls.length : 0;
    const slots = Math.max(0, 3 - (currentExistingCount + newPhotos.length));
    if (slots === 0) {
      onNotify('Maximum 3 photos sur votre profil technicien.');
      return;
    }

    try {
      if (techMediaMode !== 'photos') {
        setExistingMediaUrls([]);
      }
      const added: CompressedImageResult[] = [];
      for (const f of files.slice(0, slots)) {
        const res = await compressImageFile(f, { maxDimension: 1080, quality: 0.78 });
        added.push(res);
      }
      setNewPhotos((prev) => [...prev, ...added]);
      setTechMediaMode('photos');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur lors de la compression des photos.');
    }
  };

  const handleSaveUserAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const spamErr = checkFormAntiSpam('save-user-account', userHoneypot, 4000);
    if (spamErr) {
      setUserFormError(spamErr);
      onNotify(spamErr);
      return;
    }

    const cleanName = displayName.trim();
    const nameErr = validateTextRange(
      cleanName,
      'Votre nom complet',
      VALIDATION_LIMITS.NAME_MIN,
      VALIDATION_LIMITS.NAME_MAX
    );
    if (nameErr) {
      setUserFormError(nameErr);
      onNotify(nameErr);
      return;
    }
    const phoneErr = validateCameroonPhone(phone, false);
    if (phoneErr) {
      setUserFormError(phoneErr);
      onNotify(phoneErr);
      return;
    }

    setUserFormError('');
    setSavingUser(true);
    setAvatarUploadPct(pendingAvatar ? 0 : null);
    const path = `users/${currentUser.uid}`;
    try {
      let nextAvatarUrl = avatarUrl;
      if (pendingAvatar) {
        nextAvatarUrl = await uploadCompressedMedia(
          pendingAvatar.blob,
          pendingAvatar.mimeType,
          setAvatarUploadPct
        );
        URL.revokeObjectURL(pendingAvatar.previewUrl);
        setPendingAvatar(null);
        setAvatarUrl(nextAvatarUrl);
      }

      const safeAvatar = (nextAvatarUrl || '').slice(0, 1000);

      if (userAccount) {
        await updateDoc(doc(db, 'users', currentUser.uid), {
          displayName: cleanName.slice(0, VALIDATION_LIMITS.NAME_MAX),
          phone: phone.trim().slice(0, VALIDATION_LIMITS.PHONE_MAX),
          city,
          accountType,
          avatarUrl: safeAvatar,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'users', currentUser.uid), {
          uid: currentUser.uid,
          displayName: cleanName.slice(0, VALIDATION_LIMITS.NAME_MAX),
          email: (currentUser.email || 'user@fjcameroun.cm').slice(0, 160),
          phone: phone.trim().slice(0, VALIDATION_LIMITS.PHONE_MAX),
          city,
          accountType,
          avatarUrl: safeAvatar,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      onNotify('Profil utilisateur et photo enregistrés.');
    } catch (error) {
      onNotify(
        error instanceof Error && !error.message.startsWith('{') && !('code' in error)
          ? error.message
          : 'Impossible d’enregistrer votre profil pour le moment.'
      );
      handleFirestoreError(error, OperationType.WRITE, path);
    } finally {
      setSavingUser(false);
      setAvatarUploadPct(null);
    }
  };

  const handleSaveTechnician = async (e: React.FormEvent) => {
    e.preventDefault();
    const spamErr = checkFormAntiSpam('save-technician', techHoneypot, 4000);
    if (spamErr) {
      setTechFormError(spamErr);
      onNotify(spamErr);
      return;
    }

    const cleanName = (displayName || currentUser.displayName || 'Technicien FJ').trim();
    const cleanNeighborhood = neighborhood.trim();
    const cleanBio = bio.trim();
    const safePhoneInput = (whatsappPhone || phone).trim();

    const hoodErr = validateTextRange(
      cleanNeighborhood,
      "Le quartier d'intervention",
      VALIDATION_LIMITS.NEIGHBORHOOD_MIN,
      VALIDATION_LIMITS.NEIGHBORHOOD_MAX
    );
    if (hoodErr) {
      setTechFormError(hoodErr);
      onNotify(hoodErr);
      return;
    }
    const phoneErr = validateCameroonPhone(safePhoneInput, true);
    if (phoneErr) {
      setTechFormError(phoneErr);
      onNotify(phoneErr);
      return;
    }
    const rateErr = validatePositiveFcfa(hourlyRate, 'Le tarif de base', 500, 5000000);
    if (rateErr) {
      setTechFormError(rateErr);
      onNotify(rateErr);
      return;
    }
    const bioErr = validateTextRange(
      cleanBio,
      'Votre présentation professionnelle',
      VALIDATION_LIMITS.BIO_MIN,
      VALIDATION_LIMITS.BIO_MAX
    );
    if (bioErr) {
      setTechFormError(bioErr);
      onNotify(bioErr);
      return;
    }

    setTechFormError('');
    setSavingTech(true);
    if (newPhotos.length > 0 && techUploadPct === null) {
      setTechUploadPct(0);
    }
    const path = `technicians/${currentUser.uid}`;
    try {
      let resolvedAvatarUrl = avatarUrl;
      if (pendingAvatar) {
        resolvedAvatarUrl = await uploadCompressedMedia(
          pendingAvatar.blob,
          pendingAvatar.mimeType
        );
        URL.revokeObjectURL(pendingAvatar.previewUrl);
        setPendingAvatar(null);
        setAvatarUrl(resolvedAvatarUrl);
      }

      let finalMediaType: 'none' | 'photos' = 'none';
      let finalMediaUrls: string[] = [];

      if (techMediaMode === 'photos') {
        const baseUrls = [...existingMediaUrls];
        for (let i = 0; i < newPhotos.length; i += 1) {
          const url = await uploadCompressedMedia(
            newPhotos[i].blob,
            newPhotos[i].mimeType,
            (pct) => {
              setTechUploadPct(Math.round(((i + pct / 100) / newPhotos.length) * 100));
            }
          );
          baseUrls.push(url);
        }
        finalMediaUrls = baseUrls.slice(0, 3);
        finalMediaType = finalMediaUrls.length > 0 ? 'photos' : 'none';
      }

      const safeAvatar = (resolvedAvatarUrl || '').slice(0, 1000);
      const safeWhatsapp = (whatsappPhone || phone).trim().slice(0, 30);
      const clampedRate = Math.min(5000000, Math.max(0, Number(hourlyRate) || 5000));
      const clampedYears = Math.min(70, Math.max(0, Number(experienceYears) || 1));

      if (myTechnicianProfile) {
        await updateDoc(doc(db, 'technicians', currentUser.uid), {
          name: cleanName.slice(0, VALIDATION_LIMITS.NAME_MAX),
          avatarUrl: safeAvatar,
          whatsappPhone: safeWhatsapp,
          specialty,
          city: techCity,
          neighborhood: cleanNeighborhood.slice(0, VALIDATION_LIMITS.NEIGHBORHOOD_MAX),
          bio: cleanBio.slice(0, VALIDATION_LIMITS.BIO_MAX),
          hourlyRateFcfa: clampedRate,
          experienceYears: clampedYears,
          available,
          mediaType: finalMediaType,
          mediaUrls: finalMediaUrls,
          thumbnailUrl: '',
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'technicians', currentUser.uid), {
          uid: currentUser.uid,
          name: cleanName.slice(0, VALIDATION_LIMITS.NAME_MAX),
          avatarUrl: safeAvatar,
          whatsappPhone: safeWhatsapp,
          specialty,
          city: techCity,
          neighborhood: cleanNeighborhood.slice(0, VALIDATION_LIMITS.NEIGHBORHOOD_MAX),
          bio: cleanBio.slice(0, VALIDATION_LIMITS.BIO_MAX),
          hourlyRateFcfa: clampedRate,
          experienceYears: clampedYears,
          rating: 5,
          reviewCount: 0,
          available,
          verified: false,
          mediaType: finalMediaType,
          mediaUrls: finalMediaUrls,
          thumbnailUrl: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      trackAnalyticsEvent('profile_publish', { kind: 'technician', city: techCity, specialty });
      clearNewTechMedia();
      setExistingMediaUrls(finalMediaUrls);
      setTechMediaMode(finalMediaType);
      onNotify('Votre fiche technicien est en ligne dans l’annuaire !');
    } catch (error) {
      const errMsg =
        error instanceof Error && !error.message.startsWith('{') && !('code' in error)
          ? error.message
          : 'Impossible d’enregistrer votre fiche technicien.';
      setTechFormError(errMsg);
      onNotify(errMsg);
      handleFirestoreError(error, OperationType.WRITE, path);
    } finally {
      setSavingTech(false);
      setTechUploadPct(null);
    }
  };

  const handleUpdateRequestStatus = async (
    req: ServiceRequest,
    nextStatus: ServiceRequestStatus,
    optionalNote?: string
  ) => {
    setUpdatingReqId(req.id);
    try {
      const batch = writeBatch(db);
      const reqRef = doc(db, 'serviceRequests', req.id);
      const cleanNote = optionalNote?.trim().slice(0, 400);

      const updatePayload: Record<string, unknown> = {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      };
      if (cleanNote) {
        updatePayload.responseNote = cleanNote;
      }
      batch.update(reqRef, updatePayload);

      const isTechActing = req.technicianUid === currentUser.uid;
      const recipientUid = isTechActing ? req.clientUid : req.technicianUid;
      const actorName = (
        userAccount?.displayName ||
        currentUser.displayName ||
        (isTechActing ? req.technicianName : req.clientName)
      )
        .trim()
        .slice(0, 80);
      const actorAvatar = (userAccount?.avatarUrl || currentUser.photoURL || '').slice(0, 1000);

      if (recipientUid !== currentUser.uid && isValidFirestoreId(recipientUid)) {
        const notifRef = doc(collection(db, 'notifications'));
        const actionSummary =
          nextStatus === 'accepted'
            ? `${actorName} a accepté votre demande (${req.category}).`
            : nextStatus === 'in_progress'
              ? `${actorName} a démarré votre intervention (${req.category}).`
              : nextStatus === 'completed'
                ? `${actorName} a marqué l'intervention comme terminée (${req.category}).`
                : isTechActing
                  ? `${actorName} a décliné votre demande (${req.category}).`
                  : `${actorName} a annulé la demande (${req.category}).`;

        batch.set(
          notifRef,
          buildNotificationPayload({
            recipientUid,
            senderUid: currentUser.uid,
            senderName: actorName,
            senderAvatarUrl: actorAvatar,
            type: 'service_response',
            title: `Mise à jour : ${STATUS_LABELS[nextStatus].label}`,
            body: cleanNote ? `${actionSummary} « ${cleanNote} »` : actionSummary,
            contextTitle: `${req.category} · ${req.city}`,
            relatedId: req.id,
          })
        );
      }

      const pushActionSummary =
        nextStatus === 'accepted'
          ? `${actorName} a accepté votre demande (${req.category}).`
          : nextStatus === 'in_progress'
            ? `${actorName} a démarré votre intervention (${req.category}).`
            : nextStatus === 'completed'
              ? `${actorName} a marqué l'intervention comme terminée (${req.category}).`
              : isTechActing
                ? `${actorName} a décliné votre demande (${req.category}).`
                : `${actorName} a annulé la demande (${req.category}).`;

      await batch.commit();
      if (recipientUid !== currentUser.uid && isValidFirestoreId(recipientUid)) {
        dispatchBackgroundPushNotification(currentUser, {
          recipientUid,
          type: 'service_response',
          title: `Mise à jour : ${STATUS_LABELS[nextStatus].label}`,
          body: cleanNote ? `${pushActionSummary} « ${cleanNote} »` : pushActionSummary,
          relatedId: req.id,
          senderName: actorName,
          url: '/?tab=compte&subtab=requests',
        });
      }
      if (cleanNote) {
        setResponseDrafts((prev) => {
          const next = { ...prev };
          delete next[req.id];
          return next;
        });
      }
      onNotify(`Statut mis à jour : ${STATUS_LABELS[nextStatus].label}`);
    } catch (error) {
      onNotify('Impossible de mettre à jour le statut de la demande.');
      handleFirestoreError(error, OperationType.UPDATE, `serviceRequests/${req.id}`);
    } finally {
      setUpdatingReqId(null);
    }
  };

  const handleSendRequestResponse = async (req: ServiceRequest) => {
    const cleanNote = (responseDrafts[req.id] || '').trim().slice(0, 400);
    if (!cleanNote) return;

    setUpdatingReqId(req.id);
    try {
      const batch = writeBatch(db);
      const reqRef = doc(db, 'serviceRequests', req.id);
      batch.update(reqRef, {
        responseNote: cleanNote,
        updatedAt: serverTimestamp(),
      });

      const actorName = (
        userAccount?.displayName ||
        currentUser.displayName ||
        req.technicianName
      )
        .trim()
        .slice(0, 80);
      const actorAvatar = (userAccount?.avatarUrl || currentUser.photoURL || '').slice(0, 1000);

      if (req.clientUid !== currentUser.uid && isValidFirestoreId(req.clientUid)) {
        const notifRef = doc(collection(db, 'notifications'));
        batch.set(
          notifRef,
          buildNotificationPayload({
            recipientUid: req.clientUid,
            senderUid: currentUser.uid,
            senderName: actorName,
            senderAvatarUrl: actorAvatar,
            type: 'service_response',
            title: `Réponse de ${actorName} à votre demande`,
            body: cleanNote,
            contextTitle: `${req.category} · ${req.city}`,
            relatedId: req.id,
          })
        );
      }

      await batch.commit();
      if (req.clientUid !== currentUser.uid && isValidFirestoreId(req.clientUid)) {
        dispatchBackgroundPushNotification(currentUser, {
          recipientUid: req.clientUid,
          type: 'service_response',
          title: `Réponse de ${actorName} à votre demande`,
          body: cleanNote.slice(0, 220),
          relatedId: req.id,
          senderName: actorName,
          url: '/?tab=compte&subtab=requests',
        });
      }
      setResponseDrafts((prev) => {
        const next = { ...prev };
        delete next[req.id];
        return next;
      });
      onNotify('Réponse envoyée au client !');
    } catch (error) {
      onNotify('Impossible d’envoyer la réponse au client.');
      handleFirestoreError(error, OperationType.UPDATE, `serviceRequests/${req.id}`);
    } finally {
      setUpdatingReqId(null);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    setCancellingOrderId(orderId);
    try {
      await updateDoc(doc(db, 'orders', orderId), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      onNotify('Commande annulée.');
    } catch (error) {
      onNotify('Impossible d’annuler cette commande.');
      handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
    } finally {
      setCancellingOrderId(null);
    }
  };

  const displayedAvatar = pendingAvatar?.previewUrl || avatarUrl;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 shadow-sm dark:shadow-none dark:bg-[#122449] dark:border-white/10 rounded-3xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <StoryAvatarVisual
              name={displayName || 'Utilisateur'}
              avatarUrl={displayedAvatar}
              size="md"
            />
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white truncate">
                {displayName || currentUser.displayName}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-300 truncate">
                {currentUser.email} · {city}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
            <button
              type="button"
              onClick={onOpenCreateStory}
              className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
            >
              Publier une histoire
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[42px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/15 dark:text-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogOut className="w-4 h-4" />
              Déconnexion
            </button>
          </div>
        </div>

        {/* Always-visible Abonnements, Abonnés, Favoris & Vidéos summary bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-200 dark:border-white/10">
          <button
            type="button"
            onClick={() => selectSubTab('favorites')}
            className="bg-slate-50 hover:bg-slate-100 border border-slate-200 dark:bg-[#152B56] dark:hover:bg-[#1A3569] dark:border-white/10 rounded-2xl p-3 text-center transition-colors cursor-pointer"
          >
            <p className="text-lg font-extrabold text-rose-600 dark:text-rose-300 tabular-nums">
              {favorites.length}
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">Favoris</p>
          </button>
          <button
            type="button"
            onClick={() => selectSubTab('community')}
            className="bg-slate-50 hover:bg-slate-100 border border-slate-200 dark:bg-[#152B56] dark:hover:bg-[#1A3569] dark:border-white/10 rounded-2xl p-3 text-center transition-colors cursor-pointer"
          >
            <p className="text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
              {follows.length}
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">Abonnements</p>
          </button>
          <button
            type="button"
            onClick={() => selectSubTab('community')}
            className="bg-slate-50 hover:bg-slate-100 border border-slate-200 dark:bg-[#152B56] dark:hover:bg-[#1A3569] dark:border-white/10 rounded-2xl p-3 text-center transition-colors cursor-pointer"
          >
            <p className="text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
              {followers.length}
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">Abonnés</p>
          </button>
          <button
            type="button"
            onClick={() => selectSubTab('community')}
            className="bg-slate-50 hover:bg-slate-100 border border-slate-200 dark:bg-[#152B56] dark:hover:bg-[#1A3569] dark:border-white/10 rounded-2xl p-3 text-center transition-colors cursor-pointer"
          >
            <p className="text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
              {myVideos.length}
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">Vidéos publiées</p>
          </button>
        </div>

        {/* Real-Time Background Notifications Toggle */}
        {pushPermission !== 'unsupported' && (onEnablePush || onDisablePush) && (
          <div className="pt-2 border-t border-slate-200 dark:border-white/10">
            {pushPermission === 'granted' && pushSubscribed ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-400/25 px-3.5 py-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <BellRing className="w-4 h-4 text-emerald-600 dark:text-emerald-300 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                      Notifications en temps réel actives
                    </p>
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-300/90">
                      Vous recevez vos messages et demandes même lorsque l&apos;application est fermée.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {onTestPush && (
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={() => void onTestPush()}
                      className="min-h-[34px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Send className="w-3 h-3" />
                      Tester
                    </button>
                  )}
                  {onDisablePush && (
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={() => void onDisablePush()}
                      className="min-h-[34px] px-3 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 dark:bg-white/10 dark:hover:bg-white/15 dark:text-slate-200 dark:border-white/15 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <BellOff className="w-3.5 h-3.5" />
                      Désactiver
                    </button>
                  )}
                </div>
              </div>
            ) : pushPermission === 'denied' ? (
              <div className="flex items-start gap-2.5 rounded-2xl bg-amber-50 border border-amber-200 dark:bg-amber-500/10 dark:border-amber-400/25 px-3.5 py-2.5">
                <BellOff className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
                <p className="text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed">
                  Notifications bloquées par votre navigateur. Autorisez ce site dans les paramètres de votre téléphone pour recevoir les alertes même appli fermée.
                </p>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-blue-50 border border-blue-200 dark:bg-blue-500/15 dark:border-blue-400/30 px-3.5 py-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <BellRing className="w-4 h-4 text-blue-600 dark:text-blue-300 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-blue-900 dark:text-white">
                      Alertes même l&apos;application fermée
                    </p>
                    <p className="text-[11px] text-blue-700 dark:text-blue-200">
                      Soyez prévenu instantanément des nouveaux messages, demandes et commentaires.
                    </p>
                  </div>
                </div>
                {onEnablePush && (
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={() => void onEnablePush()}
                    className="min-h-[36px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {pushBusy ? 'Activation...' : 'Activer'}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => selectSubTab('favorites')}
          className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
            subTab === 'favorites'
              ? 'bg-blue-600 text-white'
              : 'bg-white text-slate-700 border border-slate-200 dark:bg-[#122449] dark:text-slate-300 dark:border-white/10'
          }`}
        >
          <Heart className={`w-3.5 h-3.5 ${subTab === 'favorites' ? 'fill-white' : 'text-rose-500'}`} />
          Favoris ({favorites.length})
        </button>
        <button
          type="button"
          onClick={() => selectSubTab('community')}
          className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
            subTab === 'community'
              ? 'bg-blue-600 text-white'
              : 'bg-white text-slate-700 border border-slate-200 dark:bg-[#122449] dark:text-slate-300 dark:border-white/10'
          }`}
        >
          Abonnés &amp; Stats vidéos ({myVideos.length})
        </button>
        <button
          type="button"
          onClick={() => selectSubTab('requests')}
          className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
            subTab === 'requests'
              ? 'bg-blue-600 text-white'
              : 'bg-white text-slate-700 border border-slate-200 dark:bg-[#122449] dark:text-slate-300 dark:border-white/10'
          }`}
        >
          Interventions ({sentRequests.length + receivedRequests.length})
        </button>
        <button
          type="button"
          onClick={() => selectSubTab('profile')}
          className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
            subTab === 'profile'
              ? 'bg-blue-600 text-white'
              : 'bg-white text-slate-700 border border-slate-200 dark:bg-[#122449] dark:text-slate-300 dark:border-white/10'
          }`}
        >
          Profil &amp; Fiche Technicien
        </button>
        <button
          type="button"
          onClick={() => selectSubTab('orders')}
          className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
            subTab === 'orders'
              ? 'bg-blue-600 text-white'
              : 'bg-white text-slate-700 border border-slate-200 dark:bg-[#122449] dark:text-slate-300 dark:border-white/10'
          }`}
        >
          Commandes &amp; Devis ({orders.length + quotes.length})
        </button>
      </div>

      {subTab === 'favorites' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Heart className="w-4 h-4 text-rose-500 fill-rose-500" />
                Mes techniciens favoris ({favorites.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
                Retrouvez rapidement vos professionnels préférés pour vos futurs dépannages.
              </p>
            </div>
          </div>

          {favorites.length === 0 ? (
            <div className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-3xl p-8 text-center space-y-2.5">
              <Heart className="w-8 h-8 text-slate-300 dark:text-slate-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-800 dark:text-white">
                Aucun technicien favori pour le moment
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-300 max-w-md mx-auto">
                Appuyez sur l&apos;icône cœur sur n&apos;importe quelle fiche technicien depuis l&apos;Accueil pour l&apos;ajouter ici.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {favorites.map((fav) => {
                const liveTech =
                  allTechnicians.find(
                    (t) => t.uid === fav.technicianUid || t.id === fav.technicianId
                  ) || {
                    id: fav.technicianId,
                    uid: fav.technicianUid,
                    name: fav.technicianName,
                    avatarUrl: fav.avatarUrl,
                    whatsappPhone: fav.whatsappPhone,
                    specialty: fav.specialty,
                    city: fav.city,
                    neighborhood: fav.neighborhood,
                    bio: `${fav.specialty} à ${fav.city}`,
                    hourlyRateFcfa: fav.hourlyRateFcfa,
                    experienceYears: 1,
                    rating: 5,
                    reviewCount: 0,
                    available: true,
                    verified: false,
                  };
                const safeAvatar = sanitizeMediaUrl(liveTech.avatarUrl);
                const waHref = buildWhatsAppUrl(
                  liveTech.whatsappPhone,
                  `Bonjour ${liveTech.name}, je vous contacte depuis mes favoris FJ Cameroun (${liveTech.specialty} à ${liveTech.city}).`
                );

                return (
                  <div
                    key={fav.id}
                    className="bg-white border border-slate-200 shadow-sm dark:shadow-none dark:bg-[#122449] dark:border-white/10 rounded-2xl p-4 flex flex-col justify-between gap-3.5"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-center gap-3 min-w-0">
                          <StoryAvatarVisual
                            name={liveTech.name}
                            avatarUrl={safeAvatar}
                            specialty={liveTech.specialty}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1">
                              <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                {liveTech.name}
                              </p>
                              {liveTech.verified && (
                                <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                              )}
                            </div>
                            <p className="text-xs font-medium text-blue-600 dark:text-blue-300 truncate">
                              {liveTech.specialty}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onToggleFavorite(liveTech)}
                          className="min-h-[36px] min-w-[36px] rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-500/20 dark:hover:bg-rose-500/30 dark:text-rose-300 flex items-center justify-center shrink-0 cursor-pointer"
                          aria-label={`Retirer ${liveTech.name} des favoris`}
                          title="Retirer des favoris"
                        >
                          <Heart className="w-4 h-4 fill-current" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                        <span className="flex items-center gap-1 truncate">
                          <MapPin className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                          {liveTech.city}
                          {liveTech.neighborhood ? ` · ${liveTech.neighborhood}` : ''}
                        </span>
                        <span className="font-bold text-slate-900 dark:text-white tabular-nums shrink-0 ml-2">
                          {formatFcfa(liveTech.hourlyRateFcfa)}
                        </span>
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-slate-100 dark:border-white/10 space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[38px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          WhatsApp
                        </a>
                        <button
                          type="button"
                          onClick={() =>
                            onOpenChat({
                              recipientUid: liveTech.uid,
                              recipientName: liveTech.name,
                              recipientAvatarUrl: safeAvatar,
                              whatsappPhone: liveTech.whatsappPhone,
                              contextTitle: `${liveTech.specialty} · ${liveTech.city}`,
                            })
                          }
                          className="min-h-[38px] px-3 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 dark:bg-[#1D3B72] dark:hover:bg-[#254A8D] dark:border-blue-400/30 dark:text-blue-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          Sur FJ
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onViewTechnician(liveTech)}
                          className="min-h-[38px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/15 dark:text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          Profil
                        </button>
                        <button
                          type="button"
                          onClick={() => onBookTechnician(liveTech)}
                          className="flex-1 min-h-[38px] px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          Demander intervention
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subTab === 'community' && (
        <div className="space-y-6">
          {/* Global Video Engagement Totals */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-4 space-y-1 shadow-sm dark:shadow-none">
              <div className="flex items-center gap-2 text-xs text-sky-600 dark:text-sky-300 font-medium">
                <Eye className="w-4 h-4" />
                Vues totales
              </div>
              <p className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {videoStatsTotals.views}
              </p>
            </div>
            <div className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-4 space-y-1 shadow-sm dark:shadow-none">
              <div className="flex items-center gap-2 text-xs text-rose-600 dark:text-rose-300 font-medium">
                <Heart className="w-4 h-4" />
                J&apos;aime reçus
              </div>
              <p className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {videoStatsTotals.likes}
              </p>
            </div>
            <div className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-4 space-y-1 shadow-sm dark:shadow-none">
              <div className="flex items-center gap-2 text-xs text-blue-600 dark:text-blue-300 font-medium">
                <MessageSquare className="w-4 h-4" />
                Commentaires
              </div>
              <p className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {videoStatsTotals.comments}
              </p>
            </div>
            <div className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-4 space-y-1 shadow-sm dark:shadow-none">
              <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-300 font-medium">
                <Share2 className="w-4 h-4" />
                Partages
              </div>
              <p className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {videoStatsTotals.shares}
              </p>
            </div>
          </div>

          {/* Per-video analytics */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Video className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Statistiques par publication ({myVideos.length})
              </h3>
              <button
                type="button"
                onClick={onOpenVideosTab}
                className="min-h-[36px] px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
              >
                Publier / Fil d&apos;actualité
              </button>
            </div>

            {myVideos.length === 0 ? (
              <div className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-6 text-sm text-slate-600 dark:text-slate-300">
                Vous n&apos;avez pas encore publié dans le fil. Appuyez sur le bouton + pour publier un texte, des photos ou une vidéo et suivre vos statistiques ici.
              </div>
            ) : (
              <div className="space-y-3">
                {myVideos.map((vid) => {
                  const vidLikes = likesCountByVideoId[vid.id] || 0;
                  const vidComments = commentsByVideoId[vid.id] || [];
                  const vidViews = vid.viewsCount || 0;
                  const vidShares = vid.sharesCount || 0;
                  const safeThumb = sanitizeMediaUrl(vid.thumbnailUrl);
                  return (
                    <div
                      key={vid.id}
                      className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-4 space-y-3 shadow-sm dark:shadow-none"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center gap-3.5">
                        <div
                          className="relative w-full sm:w-36 h-24 rounded-xl overflow-hidden bg-slate-900 shrink-0 border border-slate-200 dark:border-white/10 flex items-center justify-center"
                          style={
                            !safeThumb
                              ? {
                                  background: `linear-gradient(135deg, ${
                                    vid.accentColor === 'plain' ? '#2563EB' : vid.accentColor
                                  } 0%, #0F172A 120%)`,
                                }
                              : undefined
                          }
                        >
                          {safeThumb ? (
                            <img
                              src={safeThumb}
                              alt={vid.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <FileText className="w-7 h-7 text-white/90" />
                          )}
                          <span className="absolute bottom-1.5 right-1.5 bg-black/75 text-[10px] font-semibold px-1.5 py-0.5 rounded text-white tabular-nums">
                            {vid.duration}
                          </span>
                        </div>

                        <div className="min-w-0 flex-1 space-y-2">
                          <div>
                            <p className="text-sm font-bold text-slate-900 dark:text-white leading-snug line-clamp-2">
                              {vid.mediaType === 'text' && /^Publication\s+/i.test(vid.title) && vid.summary
                                ? vid.summary
                                : vid.title}
                            </p>
                            <p className="text-xs text-blue-600 dark:text-blue-300 mt-0.5">
                              {vid.category} · {vid.city}
                            </p>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            <div className="bg-slate-50 border border-slate-200 dark:bg-[#152B56] dark:border-transparent rounded-xl px-3 py-2 flex items-center justify-between text-xs">
                              <span className="text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                                <Eye className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" />
                                Vues
                              </span>
                              <span className="font-bold text-slate-900 dark:text-white tabular-nums">{vidViews}</span>
                            </div>
                            <div className="bg-slate-50 border border-slate-200 dark:bg-[#152B56] dark:border-transparent rounded-xl px-3 py-2 flex items-center justify-between text-xs">
                              <span className="text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                                <Heart className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400" />
                                J&apos;aime
                              </span>
                              <span className="font-bold text-slate-900 dark:text-white tabular-nums">{vidLikes}</span>
                            </div>
                            <div className="bg-slate-50 border border-slate-200 dark:bg-[#152B56] dark:border-transparent rounded-xl px-3 py-2 flex items-center justify-between text-xs">
                              <span className="text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                                <MessageSquare className="w-3.5 h-3.5 text-blue-600 dark:text-blue-300" />
                                Avis
                              </span>
                              <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                                {vidComments.length}
                              </span>
                            </div>
                            <div className="bg-slate-50 border border-slate-200 dark:bg-[#152B56] dark:border-transparent rounded-xl px-3 py-2 flex items-center justify-between text-xs">
                              <span className="text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                                <Share2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-300" />
                                Partages
                              </span>
                              <span className="font-bold text-slate-900 dark:text-white tabular-nums">{vidShares}</span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {vidComments.length > 0 && (
                        <div className="pt-2 border-t border-slate-200 dark:border-white/10 space-y-1.5">
                          <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            Derniers commentaires ({vidComments.length})
                          </p>
                          {vidComments.slice(0, 2).map((c) => (
                            <p key={c.id} className="text-xs text-slate-700 dark:text-slate-200 truncate">
                              <span className="font-semibold text-blue-600 dark:text-blue-300">{c.authorName} :</span>{' '}
                              {c.text}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Abonnements & Abonnés lists */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Mes abonnements ({follows.length})
              </h3>
              {follows.length === 0 ? (
                <div className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-6 text-sm text-slate-600 dark:text-slate-300">
                  Vous ne suivez encore personne. Appuyez sur « Suivre » sur une vidéo ou un profil technicien.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {follows.map((f) => (
                    <div
                      key={f.id}
                      className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-3.5 flex items-center justify-between gap-3 shadow-sm dark:shadow-none"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <StoryAvatarVisual
                          name={f.targetName}
                          avatarUrl={f.targetAvatarUrl}
                          size="sm"
                        />
                        <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{f.targetName}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenChat({
                              recipientUid: f.targetTechId,
                              recipientName: f.targetName,
                              recipientAvatarUrl: f.targetAvatarUrl,
                            })
                          }
                          className="min-h-[36px] px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
                        >
                          Discuter
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleFollow(f.targetTechId, f.targetName, f.targetAvatarUrl)}
                          className="min-h-[36px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/15 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                        >
                          Abonné
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Mes abonnés ({followers.length})
              </h3>
              {followers.length === 0 ? (
                <div className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-6 text-sm text-slate-600 dark:text-slate-300">
                  Aucun abonné pour le moment. Publiez des vidéos et histoires pour développer votre audience !
                </div>
              ) : (
                <div className="space-y-2.5">
                  {followers.map((f) => {
                    const subscriberName = f.followerName || 'Membre FJ';
                    return (
                      <div
                        key={f.id}
                        className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-3.5 flex items-center justify-between gap-3 shadow-sm dark:shadow-none"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <StoryAvatarVisual
                            name={subscriberName}
                            avatarUrl={f.followerAvatarUrl}
                            size="sm"
                          />
                          <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{subscriberName}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onOpenChat({
                              recipientUid: f.followerUid,
                              recipientName: subscriberName,
                              recipientAvatarUrl: f.followerAvatarUrl,
                            })
                          }
                          className="min-h-[36px] px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shrink-0 cursor-pointer"
                        >
                          Discuter
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'requests' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Mes demandes envoyées ({sentRequests.length})
            </h3>
            {sentRequests.length === 0 ? (
              <div className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-6 text-sm text-slate-600 dark:text-slate-300">
                Vous n&apos;avez pas encore sollicité de technicien. Utilisez la recherche sur l&apos;Accueil pour demander une intervention.
              </div>
            ) : (
              sentRequests.map((req) => {
                const st = STATUS_LABELS[req.status];
                return (
                  <div
                    key={req.id}
                    className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-4 space-y-2.5 shadow-sm dark:shadow-none"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white">{req.technicianName}</p>
                        <p className="text-xs text-blue-600 dark:text-blue-300">
                          {req.category} · {req.city} ({req.neighborhood})
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold px-2.5 py-1 rounded-lg border ${st.style}`}
                      >
                        {st.label}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{req.description}</p>
                    {req.responseNote && (
                      <div className="bg-blue-50 border border-blue-200 text-blue-900 dark:bg-[#152B56] dark:border-blue-400/25 dark:text-blue-100 rounded-xl px-3 py-2 text-xs">
                        <span className="font-semibold text-blue-700 dark:text-blue-300">Réponse du technicien : </span>
                        {req.responseNote}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 pt-1">
                      <span className="tabular-nums">
                        Budget : {formatFcfa(req.estimatedBudgetFcfa)} · {req.preferredDate}
                      </span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenChat({
                              recipientUid: req.technicianUid,
                              recipientName: req.technicianName,
                              contextTitle: `Demande · ${req.category} (${req.city})`,
                            })
                          }
                          className="text-blue-600 hover:text-blue-700 dark:text-blue-300 dark:hover:text-blue-200 font-semibold cursor-pointer"
                        >
                          Discuter
                        </button>
                        {req.status === 'pending' && (
                          <button
                            type="button"
                            disabled={updatingReqId === req.id}
                            onClick={() => handleUpdateRequestStatus(req, 'cancelled')}
                            className="text-red-600 hover:text-red-700 dark:text-red-300 dark:hover:text-red-200 font-semibold cursor-pointer"
                          >
                            Annuler
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="space-y-3">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Wrench className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Missions reçues (Espace Technicien · {receivedRequests.length})
            </h3>
            {receivedRequests.length === 0 ? (
              <div className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-6 text-sm text-slate-600 dark:text-slate-300">
                Aucune demande reçue pour le moment. Activez votre Fiche Technicien dans l&apos;onglet Profil pour recevoir des clients.
              </div>
            ) : (
              receivedRequests.map((req) => {
                const st = STATUS_LABELS[req.status];
                const isActiveReq = req.status !== 'completed' && req.status !== 'cancelled';
                const draftVal = responseDrafts[req.id] || '';
                return (
                  <div
                    key={req.id}
                    className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-4 space-y-2.5 shadow-sm dark:shadow-none"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white">{req.clientName}</p>
                        <p className="text-xs text-blue-600 dark:text-blue-300 flex items-center gap-1.5 mt-0.5">
                          <Phone className="w-3 h-3" />
                          {req.clientPhone}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold px-2.5 py-1 rounded-lg border ${st.style}`}
                      >
                        {st.label}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <MapPin className="w-3 h-3" />
                      {req.city} · {req.neighborhood} · {req.preferredDate}
                    </p>
                    <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">{req.description}</p>
                    {req.responseNote && (
                      <div className="bg-blue-50 border border-blue-200 text-blue-900 dark:bg-[#152B56] dark:border-blue-400/25 dark:text-blue-100 rounded-xl px-3 py-2 text-xs">
                        <span className="font-semibold text-blue-700 dark:text-blue-300">Votre réponse : </span>
                        {req.responseNote}
                      </div>
                    )}
                    {isActiveReq && (
                      <div className="flex gap-2 pt-1">
                        <input
                          type="text"
                          value={draftVal}
                          onChange={(e) =>
                            setResponseDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))
                          }
                          maxLength={400}
                          placeholder="Écrire une réponse au client (heure, tarif...)"
                          className="flex-1 bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                        />
                        <button
                          type="button"
                          disabled={updatingReqId === req.id || !draftVal.trim()}
                          onClick={() => handleSendRequestResponse(req)}
                          className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold shrink-0 cursor-pointer"
                        >
                          Répondre
                        </button>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {req.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            disabled={updatingReqId === req.id}
                            onClick={() => handleUpdateRequestStatus(req, 'accepted', draftVal)}
                            className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
                          >
                            Accepter
                          </button>
                          <button
                            type="button"
                            disabled={updatingReqId === req.id}
                            onClick={() => handleUpdateRequestStatus(req, 'cancelled', draftVal)}
                            className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-slate-300 text-xs font-semibold cursor-pointer"
                          >
                            Décliner
                          </button>
                        </>
                      )}
                      {req.status === 'accepted' && (
                        <button
                          type="button"
                          disabled={updatingReqId === req.id}
                          onClick={() => handleUpdateRequestStatus(req, 'in_progress', draftVal)}
                          className="px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer"
                        >
                          Démarrer l&apos;intervention
                        </button>
                      )}
                      {(req.status === 'accepted' || req.status === 'in_progress') && (
                        <button
                          type="button"
                          disabled={updatingReqId === req.id}
                          onClick={() => handleUpdateRequestStatus(req, 'completed', draftVal)}
                          className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                        >
                          Marquer terminée
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onOpenChat({
                            recipientUid: req.clientUid,
                            recipientName: req.clientName,
                            contextTitle: `Demande · ${req.category} (${req.city})`,
                          })
                        }
                        className="px-3 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 dark:bg-white/10 dark:hover:bg-white/15 dark:text-blue-200 text-xs font-semibold cursor-pointer"
                      >
                        Discuter
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Direct FJ Messages Threads */}
          <div className="lg:col-span-2 space-y-3 pt-2">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Discussions directes sur FJ ({fjMessages.length})
            </h3>
            {fjMessages.length === 0 ? (
              <div className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-6 text-sm text-slate-600 dark:text-slate-300">
                Aucune discussion sur FJ pour le moment. Utilisez le bouton « Sur FJ » sur un profil ou une vidéo pour démarrer un échange.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {Array.from(
                  fjMessages
                    .reduce((map, m) => {
                      const partnerUid = m.senderUid === currentUser.uid ? m.recipientUid : m.senderUid;
                      const partnerName = m.senderUid === currentUser.uid ? m.recipientName : m.senderName;
                      const lookupAvatar =
                        follows.find((f) => f.targetTechId === partnerUid)?.targetAvatarUrl ||
                        followers.find((f) => f.followerUid === partnerUid)?.followerAvatarUrl ||
                        '';
                      const partnerAvatar =
                        m.senderUid === currentUser.uid ? lookupAvatar : m.senderAvatarUrl;
                      map.set(partnerUid, {
                        partnerUid,
                        partnerName,
                        partnerAvatar: partnerAvatar || map.get(partnerUid)?.partnerAvatar || '',
                        lastMessage: m,
                      });
                      return map;
                    }, new Map<string, { partnerUid: string; partnerName: string; partnerAvatar: string; lastMessage: FjMessage }>())
                    .values()
                ).map((thread) => (
                  <div
                    key={thread.partnerUid}
                    className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-4 flex items-center justify-between gap-3 shadow-sm dark:shadow-none"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <StoryAvatarVisual
                        name={thread.partnerName}
                        avatarUrl={thread.partnerAvatar}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{thread.partnerName}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 truncate">{thread.lastMessage.text}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenChat({
                          recipientUid: thread.partnerUid,
                          recipientName: thread.partnerName,
                          recipientAvatarUrl: thread.partnerAvatar,
                          contextTitle: thread.lastMessage.contextTitle,
                        })
                      }
                      className="min-h-[38px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shrink-0 cursor-pointer"
                    >
                      Répondre
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleSaveUserAccount}
            noValidate
            className="relative bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-3xl p-5 space-y-4 shadow-sm dark:shadow-none"
          >
            <HoneypotField value={userHoneypot} onChange={setUserHoneypot} fieldName="user_profile_site" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <UserIcon className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Informations personnelles & Avatar
            </h3>
            {userFormError && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-300 dark:bg-red-500/15 dark:border-red-400/30 rounded-xl px-3 py-2">
                {userFormError}
              </p>
            )}

            {/* Profile Avatar Upload (Gallery / Drive) */}
            <div className="flex items-center gap-4 bg-slate-50 border border-slate-200 dark:bg-[#152B56] dark:border-white/15 rounded-2xl p-3.5">
              <StoryAvatarVisual
                name={displayName || 'Utilisateur'}
                avatarUrl={displayedAvatar}
                size="lg"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-xs font-semibold text-slate-900 dark:text-white">Photo de profil (Avatar)</p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Visible sur vos histoires, vidéos, fiches et boutiques.
                </p>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer">
                  <Camera className="w-3.5 h-3.5" />
                  Importer une photo
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarFileSelect}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            {avatarUploadPct !== null && (
              <div className="space-y-1">
                <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-blue-500 transition-all"
                    style={{ width: `${avatarUploadPct}%` }}
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">Nom complet</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={VALIDATION_LIMITS.NAME_MAX}
                className="w-full bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">Téléphone / WhatsApp</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  maxLength={VALIDATION_LIMITS.PHONE_MAX}
                  placeholder="+237 6XX XX XX XX"
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">Ville principale</label>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                >
                  {CAMEROON_CITIES.filter((c) => c !== 'Toutes les villes').map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1.5">Type de compte</label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setAccountType('client')}
                  className={`min-h-[42px] rounded-xl text-xs font-semibold cursor-pointer border ${
                    accountType === 'client'
                      ? 'bg-blue-600 text-white border-blue-500'
                      : 'bg-slate-50 text-slate-700 border-slate-200 dark:bg-[#152B56] dark:text-slate-300 dark:border-white/10'
                  }`}
                >
                  Client
                </button>
                <button
                  type="button"
                  onClick={() => setAccountType('technician')}
                  className={`min-h-[42px] rounded-xl text-xs font-semibold cursor-pointer border ${
                    accountType === 'technician'
                      ? 'bg-blue-600 text-white border-blue-500'
                      : 'bg-slate-50 text-slate-700 border-slate-200 dark:bg-[#152B56] dark:text-slate-300 dark:border-white/10'
                  }`}
                >
                  Technicien / Artisan
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingUser}
              className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
            >
              {savingUser ? 'Enregistrement...' : 'Enregistrer mon profil'}
            </button>
          </form>

          <form
            onSubmit={handleSaveTechnician}
            noValidate
            className="relative bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-3xl p-5 space-y-4 shadow-sm dark:shadow-none"
          >
            <HoneypotField value={techHoneypot} onChange={setTechHoneypot} fieldName="tech_profile_site" />
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <HardHat className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Ma Fiche Technicien Publique
              </h3>
              {myTechnicianProfile?.verified && (
                <span className="text-xs text-blue-600 dark:text-blue-300 flex items-center gap-1">
                  <ShieldCheck className="w-4 h-4" />
                  Vérifié
                </span>
              )}
            </div>
            {techFormError && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-300 dark:bg-red-500/15 dark:border-red-400/30 rounded-xl px-3 py-2">
                {techFormError}
              </p>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">Spécialité</label>
                <select
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                >
                  {SERVICE_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">Ville d&apos;exercice</label>
                <select
                  value={techCity}
                  onChange={(e) => setTechCity(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                >
                  {CAMEROON_CITIES.filter((c) => c !== 'Toutes les villes').map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">Quartier(s) couverts</label>
                <input
                  type="text"
                  value={neighborhood}
                  onChange={(e) => setNeighborhood(e.target.value)}
                  maxLength={VALIDATION_LIMITS.NEIGHBORHOOD_MAX}
                  placeholder="Ex: Mokolo, Centre-ville..."
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">Numéro WhatsApp Pro</label>
                <input
                  type="tel"
                  value={whatsappPhone}
                  onChange={(e) => setWhatsappPhone(e.target.value)}
                  maxLength={30}
                  placeholder="+237 6XX XX XX XX"
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">Tarif de base (FCFA)</label>
                <input
                  type="number"
                  min={0}
                  max={5000000}
                  step={500}
                  value={hourlyRate}
                  onChange={(e) => setHourlyRate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm tabular-nums focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">Années d&apos;expérience</label>
                <input
                  type="number"
                  min={0}
                  max={70}
                  value={experienceYears}
                  onChange={(e) => setExperienceYears(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm tabular-nums focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">Présentation & Savoir-faire</label>
              <textarea
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                maxLength={VALIDATION_LIMITS.BIO_MAX}
                placeholder="Décrivez vos certifications, équipements et types de dépannages..."
                className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                required
              />
            </div>

            {/* Technician Showcase Media: max 3 photos */}
            <div className="bg-slate-50 border border-slate-200 dark:bg-[#152B56] dark:border-white/15 rounded-2xl p-3.5 space-y-2.5">
              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                Photos de réalisations sur votre profil (3 photos maximum)
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    clearNewTechMedia();
                    setExistingMediaUrls([]);
                    setTechMediaMode('none');
                  }}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                    techMediaMode === 'none'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-200 text-slate-700 dark:bg-[#0F2145] dark:text-slate-300'
                  }`}
                >
                  Aucun
                </button>
                <label
                  className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    techMediaMode === 'photos'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-200 text-slate-700 dark:bg-[#0F2145] dark:text-slate-300'
                  }`}
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  Photos (3)
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleTechPhotosSelect}
                    className="sr-only"
                  />
                </label>
              </div>

              {techMediaMode === 'photos' &&
                (existingMediaUrls.length > 0 || newPhotos.length > 0) && (
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    {existingMediaUrls.map((url, idx) => {
                      const safeExisting = sanitizeMediaUrl(url);
                      if (!safeExisting) return null;
                      return (
                      <div key={`${safeExisting}-${idx}`} className="relative aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 dark:border-white/15">
                        <img src={safeExisting} alt={`Réalisation existante ${idx + 1}`} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => {
                            const next = existingMediaUrls.filter((_, i) => i !== idx);
                            setExistingMediaUrls(next);
                            if (next.length === 0 && newPhotos.length === 0) setTechMediaMode('none');
                          }}
                          className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/75 text-white flex items-center justify-center cursor-pointer"
                          aria-label={`Supprimer réalisation existante ${idx + 1}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      );
                    })}
                    {newPhotos.map((p, idx) => (
                      <div key={p.previewUrl} className="relative aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 dark:border-white/15">
                        <img src={p.previewUrl} alt={`Nouvelle photo de réalisation ${idx + 1}`} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => {
                            URL.revokeObjectURL(p.previewUrl);
                            const next = newPhotos.filter((_, i) => i !== idx);
                            setNewPhotos(next);
                            if (next.length === 0 && existingMediaUrls.length === 0) {
                              setTechMediaMode('none');
                            }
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

            {techUploadPct !== null && (
              <div className="space-y-1.5">
                <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-blue-500 transition-all"
                    style={{ width: `${techUploadPct}%` }}
                  />
                </div>
                <p className="text-[11px] text-blue-600 dark:text-blue-200 tabular-nums">
                  Envoi des photos : {techUploadPct}%
                </p>
              </div>
            )}

            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={available}
                onChange={(e) => setAvailable(e.target.checked)}
                className="w-4 h-4 accent-blue-600 rounded"
              />
              Disponible immédiatement pour de nouvelles interventions
            </label>

            <button
              type="submit"
              disabled={savingTech}
              className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              {savingTech
                ? 'Publication...'
                : myTechnicianProfile
                  ? 'Mettre à jour ma fiche technicien'
                  : 'Publier ma fiche technicien'}
            </button>
          </form>
        </div>
      )}

      {subTab === 'orders' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Package className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Commandes Boutique ({orders.length})
            </h3>
            {orders.length === 0 ? (
              <div className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-6 text-sm text-slate-600 dark:text-slate-300">
                Aucune commande passée dans la Boutique.
              </div>
            ) : (
              orders.map((ord) => {
                const ordSt = ORDER_STATUS_LABELS[ord.status] || ORDER_STATUS_LABELS.pending;
                return (
                <div
                  key={ord.id}
                  className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-4 space-y-2 shadow-sm dark:shadow-none"
                >
                  <div className="flex items-center justify-between text-sm font-bold text-slate-900 dark:text-white gap-2">
                    <span className="tabular-nums">{formatFcfa(ord.totalFcfa)}</span>
                    <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-lg border ${ordSt.style}`}>
                      {ordSt.label}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-200">{ord.itemTitles.join(' · ')}</p>
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Livraison : {ord.city} — {ord.deliveryAddress}
                    </p>
                    {ord.status === 'pending' && (
                      <button
                        type="button"
                        disabled={cancellingOrderId === ord.id}
                        onClick={() => handleCancelOrder(ord.id)}
                        className="text-xs text-red-600 hover:text-red-700 dark:text-red-300 dark:hover:text-red-200 disabled:opacity-50 font-semibold shrink-0 cursor-pointer"
                      >
                        {cancellingOrderId === ord.id ? 'Annulation...' : 'Annuler'}
                      </button>
                    )}
                  </div>
                </div>
              );
              })
            )}
          </div>

          <div className="space-y-3">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Demandes de devis Entreprises ({quotes.length})
            </h3>
            {quotes.length === 0 ? (
              <div className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-6 text-sm text-slate-600 dark:text-slate-300">
                Aucune demande de devis envoyée.
              </div>
            ) : (
              quotes.map((q) => {
                const quoteSt = QUOTE_STATUS_LABELS[q.status] || QUOTE_STATUS_LABELS.pending;
                return (
                <div
                  key={q.id}
                  className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-4 space-y-2 shadow-sm dark:shadow-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{q.companyName}</p>
                    <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-lg border ${quoteSt.style}`}>
                      {quoteSt.label}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {q.projectType} · {q.city}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{q.details}</p>
                </div>
              );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
