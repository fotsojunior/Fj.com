import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AppUser as User } from '../lib/supabase';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Film,
  Heart,
  ImagePlus,
  MapPin,
  Maximize2,
  MessageCircle,
  MessageSquare,
  MessageSquarePlus,
  Phone,
  Send,
  ShieldCheck,
  Star,
  UserCheck,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import {
  CAMEROON_CITIES,
  SERVICE_CATEGORIES,
  VALIDATION_LIMITS,
  formatFcfa,
} from '../data/cameroonData';
import { getTimestampMillis, isValidFirestoreId } from '../lib/notifications';
import { dispatchBackgroundPushNotification } from '../lib/pushNotifications';
import {
  compressImageFile,
  formatFileSize,
  inspectAndPrepareVideo,
  isSupportedImageFile,
  isSupportedVideoFile,
  MAX_VIDEO_DURATION_SECONDS,
  startPreparedVideoPreupload,
  type CompressedImageResult,
  type PreparedVideoResult,
  type VideoPreuploadController,
} from '../lib/mediaCompression';
import type { BackgroundStoryPublishPayload } from '../lib/publishQueue';
import {
  createSupabaseReview,
  createSupabaseServiceRequest,
  fetchSupabaseReviews,
  sendSupabaseUrgentDispatchMessages,
  type UrgentDispatchRecipient,
} from '../lib/supabaseDb';
import { trackAnalyticsEvent } from '../lib/consentAnalytics';
import { buildProfileShareUrl } from '../lib/share';
import { sanitizeMediaUrl } from '../lib/url';
import {
  checkFormAntiSpam,
  HoneypotField,
  stampFormAntiSpam,
  validateCameroonPhone,
  validatePositiveFcfa,
  validateTextRange,
} from '../lib/validation';
import { buildWhatsAppUrl } from '../lib/whatsapp';
import type { ChatTarget, ReviewItem, StoryItem, TechnicianProfile, UserAccount } from '../types';
import type { LightboxPhoto } from './PhotoLightboxModal';
import { SocialShareBar } from './SocialShareBar';
import { StoryAvatarVisual } from './StoryAvatarVisual';

interface CreateStoryModalProps {
  isOpen: boolean;
  currentUser: User | null;
  userAccount: UserAccount | null;
  onRequestAuth: () => void;
  onClose: () => void;
  onStartBackgroundPublish: (payload: BackgroundStoryPublishPayload) => void;
}

export const CreateStoryModal: React.FC<CreateStoryModalProps> = ({
  isOpen,
  currentUser,
  userAccount,
  onRequestAuth,
  onClose,
  onStartBackgroundPublish,
}) => {
  const [storyMode, setStoryMode] = useState<'media' | 'text'>('media');
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [city, setCity] = useState(userAccount?.city || 'Bertoua');
  const [category, setCategory] = useState<string>('Électricité');
  const [whatsappPhone, setWhatsappPhone] = useState(userAccount?.phone || '');
  const [accentColor, setAccentColor] = useState('#2563EB');
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const [preparedImage, setPreparedImage] = useState<CompressedImageResult | null>(null);
  const [preparedVideo, setPreparedVideo] = useState<PreparedVideoResult | null>(null);
  const [preparingMedia, setPreparingMedia] = useState(false);
  const [mediaStatus, setMediaStatus] = useState('');
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [honeypot, setHoneypot] = useState('');

  const preparedImageRef = useRef<CompressedImageResult | null>(null);
  const preparedVideoRef = useRef<PreparedVideoResult | null>(null);
  const videoPreuploadRef = useRef<VideoPreuploadController | null>(null);
  const mediaSelectionTokenRef = useRef(0);
  preparedImageRef.current = preparedImage;
  preparedVideoRef.current = preparedVideo;

  useEffect(() => {
    if (userAccount?.city) {
      setCity(userAccount.city);
    }
  }, [userAccount?.city]);

  useEffect(() => {
    if (userAccount?.phone) {
      setWhatsappPhone((prev) => prev || userAccount.phone || '');
    }
  }, [userAccount?.phone, isOpen]);

  useEffect(() => {
    return () => {
      mediaSelectionTokenRef.current += 1;
      videoPreuploadRef.current?.abort();
      if (preparedImageRef.current) URL.revokeObjectURL(preparedImageRef.current.previewUrl);
      if (preparedVideoRef.current) {
        URL.revokeObjectURL(preparedVideoRef.current.previewUrl);
        URL.revokeObjectURL(preparedVideoRef.current.thumbnailPreviewUrl);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const displayName = (userAccount?.displayName || currentUser?.displayName || 'Membre FJ').trim();
  const avatarUrl = sanitizeMediaUrl(userAccount?.avatarUrl || currentUser?.photoURL || '');

  const clearMedia = (notifyCancel = false) => {
    mediaSelectionTokenRef.current += 1;
    videoPreuploadRef.current?.abort();
    videoPreuploadRef.current = null;
    if (preparedImage) URL.revokeObjectURL(preparedImage.previewUrl);
    if (preparedVideo) {
      URL.revokeObjectURL(preparedVideo.previewUrl);
      URL.revokeObjectURL(preparedVideo.thumbnailPreviewUrl);
    }
    setPreparingMedia(false);
    setPreparedImage(null);
    setPreparedVideo(null);
    setMediaStatus('');
    setUploadPercent(null);
    if (notifyCancel) {
      setErrorMsg('Envoi de la vidéo annulé.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    clearMedia();
    setStoryMode('media');
    const token = ++mediaSelectionTokenRef.current;
    setPreparingMedia(true);

    try {
      if (isSupportedImageFile(file)) {
        setMediaStatus('Optimisation de la photo...');
        const compressed = await compressImageFile(file, { maxDimension: 1080, quality: 0.78 });
        if (mediaSelectionTokenRef.current !== token) {
          URL.revokeObjectURL(compressed.previewUrl);
          return;
        }
        setPreparingMedia(false);
        setPreparedImage(compressed);
        setUploadPercent(100);
        setMediaStatus(`Photo prête (${formatFileSize(compressed.blob.size)})`);
      } else if (isSupportedVideoFile(file)) {
        setMediaStatus('Vérification de la durée (max 30 s)...');
        const videoData = await inspectAndPrepareVideo(
          file,
          MAX_VIDEO_DURATION_SECONDS,
          (status) => {
            if (mediaSelectionTokenRef.current === token) setMediaStatus(status);
          }
        );
        if (mediaSelectionTokenRef.current !== token) {
          URL.revokeObjectURL(videoData.previewUrl);
          URL.revokeObjectURL(videoData.thumbnailPreviewUrl);
          return;
        }
        setPreparingMedia(false);
        setPreparedVideo(videoData);
        if (currentUser) {
          setUploadPercent(0);
          setMediaStatus(
            `Compression 720p & envoi · ${videoData.durationLabel} (${formatFileSize(videoData.videoBlob.size)})`
          );
          const controller = startPreparedVideoPreupload(
            videoData,
            (pct) => {
              if (mediaSelectionTokenRef.current === token) setUploadPercent(pct);
            },
            (status) => {
              if (mediaSelectionTokenRef.current === token) setMediaStatus(status);
            },
            'statuts'
          );
          videoPreuploadRef.current = controller;
          controller.promise
            .then((uploaded) => {
              if (mediaSelectionTokenRef.current === token && videoPreuploadRef.current === controller) {
                setUploadPercent(100);
                const sizeLabel =
                  uploaded.wasCompressed && uploaded.finalSizeBytes < videoData.originalSizeBytes
                    ? `${formatFileSize(videoData.originalSizeBytes)} → ${formatFileSize(uploaded.finalSizeBytes)}`
                    : formatFileSize(uploaded.finalSizeBytes);
                setMediaStatus(`Vidéo prête · ${videoData.durationLabel} (${sizeLabel})`);
              }
            })
            .catch((err) => {
              if (
                mediaSelectionTokenRef.current === token &&
                videoPreuploadRef.current === controller &&
                !controller.isAborted()
              ) {
                const msg = err instanceof Error ? err.message : '';
                if (
                  msg.includes('trop volumineuse') ||
                  msg.includes('trop longue') ||
                  msg.includes('dépasse la limite') ||
                  msg.includes('compresser') ||
                  msg.includes('pèse') ||
                  msg.includes('autorisé')
                ) {
                  setErrorMsg(msg);
                  setMediaStatus('');
                } else {
                  setMediaStatus(
                    `Vidéo sélectionnée · ${formatFileSize(videoData.videoBlob.size)}`
                  );
                }
                setUploadPercent(null);
              }
            });
        } else {
          setMediaStatus(
            `Vidéo prête · ${videoData.durationLabel} (${formatFileSize(videoData.videoBlob.size)})`
          );
        }
      } else {
        setPreparingMedia(false);
        setErrorMsg('Choisissez une photo ou une vidéo valide (max 30 s).');
      }
    } catch (err) {
      if (mediaSelectionTokenRef.current === token) {
        setPreparingMedia(false);
        setPreparedVideo(null);
        setUploadPercent(null);
        setErrorMsg(err instanceof Error ? err.message : 'Erreur de préparation du fichier.');
        setMediaStatus('');
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequestAuth();
      return;
    }

    const spamErr = checkFormAntiSpam('create_story', honeypot, 2000, false);
    if (spamErr) {
      setErrorMsg(spamErr);
      return;
    }

    const hasMedia = Boolean(preparedImage || preparedVideo);
    if (storyMode === 'media' && !hasMedia) {
      setErrorMsg('Ajoutez une photo ou une vidéo, ou sélectionnez « Statut texte ».');
      return;
    }

    const safeCity =
      city && city.trim().length >= 2 && city !== 'Toutes les villes' ? city.trim().slice(0, 50) : 'Bertoua';
    const safeCategory =
      category && category.trim().length >= 2 ? category.trim().slice(0, 50) : 'Électricité';

    const rawTitle = title.trim();
    if (rawTitle.length > 0) {
      const titleErr = validateTextRange(
        rawTitle,
        'Le titre du statut',
        VALIDATION_LIMITS.STORY_TITLE_MIN,
        VALIDATION_LIMITS.STORY_TITLE_MAX
      );
      if (titleErr) {
        setErrorMsg(titleErr);
        return;
      }
    }
    const cleanTitle = rawTitle.slice(0, VALIDATION_LIMITS.STORY_TITLE_MAX);

    const rawCaption = caption.trim();
    if (storyMode === 'text' || rawCaption.length > 0) {
      const captionErr = validateTextRange(
        rawCaption,
        'Votre message',
        VALIDATION_LIMITS.STORY_CAPTION_MIN,
        VALIDATION_LIMITS.STORY_CAPTION_MAX
      );
      if (captionErr) {
        setErrorMsg(captionErr);
        return;
      }
    }
    const cleanCaption = rawCaption.slice(0, VALIDATION_LIMITS.STORY_CAPTION_MAX);

    const phoneErr = validateCameroonPhone(whatsappPhone, true);
    if (phoneErr) {
      setErrorMsg(phoneErr);
      return;
    }
    const cleanWhatsappPhone = whatsappPhone.trim().slice(0, VALIDATION_LIMITS.PHONE_MAX);

    const rawAuthorName = displayName.slice(0, 80);
    const authorName = rawAuthorName.length >= 2 ? rawAuthorName : 'Membre FJ';
    const authorAvatarUrl = avatarUrl.slice(0, 1000);

    stampFormAntiSpam('create_story');
    trackAnalyticsEvent('profile_publish', { kind: 'story', city: safeCity });

    const handedOffImage = storyMode === 'media' ? preparedImage : null;
    const handedOffVideo = storyMode === 'media' ? preparedVideo : null;
    const handedOffPreupload = storyMode === 'media' ? videoPreuploadRef.current : null;

    if (storyMode === 'text') {
      clearMedia();
    } else {
      // Detach ownership BEFORE resetting local UI state so unmount does NOT abort active upload
      videoPreuploadRef.current = null;
      preparedImageRef.current = null;
      preparedVideoRef.current = null;
      if (handedOffImage) {
        URL.revokeObjectURL(handedOffImage.previewUrl);
      }
      if (handedOffVideo) {
        URL.revokeObjectURL(handedOffVideo.previewUrl);
        URL.revokeObjectURL(handedOffVideo.thumbnailPreviewUrl);
      }
    }

    setTitle('');
    setCaption('');
    setPreparedImage(null);
    setPreparedVideo(null);
    setMediaStatus('');
    setUploadPercent(null);
    setErrorMsg('');
    setAdvancedOpen(false);
    onClose();

    onStartBackgroundPublish({
      title: cleanTitle,
      caption: cleanCaption,
      city: safeCity,
      category: safeCategory,
      whatsappPhone: cleanWhatsappPhone,
      accentColor,
      authorUid: currentUser.uid,
      authorName,
      authorAvatarUrl,
      preparedImage: handedOffImage,
      preparedVideo: handedOffVideo,
      preuploadController: handedOffPreupload,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Créer une story"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg bg-white border border-slate-200 text-slate-900 dark:bg-[#0F2145] dark:border-white/15 dark:text-white rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl max-h-[92vh] overflow-y-auto space-y-4"
      >
        <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-white/10">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              Créer une story (24 h)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
              Photo, vidéo (max 30 s · compression auto) ou statut texte
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white cursor-pointer"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Format Switcher: Photo / Vidéo vs Statut texte */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-[#152B56]">
          <button
            type="button"
            onClick={() => {
              setErrorMsg('');
              setStoryMode('media');
            }}
            className={`min-h-[40px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              storyMode === 'media'
                ? 'bg-white text-[#2563EB] shadow-xs dark:bg-[#2563EB] dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <Camera className="w-4 h-4" />
            Photo / Vidéo
          </button>
          <button
            type="button"
            onClick={() => {
              setErrorMsg('');
              setStoryMode('text');
            }}
            className={`min-h-[40px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              storyMode === 'text'
                ? 'bg-white text-[#2563EB] shadow-xs dark:bg-[#2563EB] dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <FileText className="w-4 h-4" />
            Statut texte
          </button>
        </div>

        {!currentUser ? (
          <div className="text-center py-6 space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Connectez-vous avec Google pour publier des photos et vidéos sur votre statut FJ Cameroun.
            </p>
            <button
              type="button"
              onClick={onRequestAuth}
              className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm cursor-pointer"
            >
              Continuer avec Google
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
            <HoneypotField value={honeypot} onChange={setHoneypot} fieldName="story_hp" />

            {/* Facebook-style Author + City/Category Header */}
            <div className="flex items-center gap-3">
              <StoryAvatarVisual name={displayName} avatarUrl={avatarUrl} size="sm" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{displayName}</p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    aria-label="Ville"
                    className="bg-slate-100 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-700 dark:bg-[#152B56] dark:border-white/15 dark:text-slate-200 focus:outline-none"
                  >
                    {CAMEROON_CITIES.filter((c) => c !== 'Toutes les villes').map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    aria-label="Catégorie"
                    className="bg-slate-100 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-700 dark:bg-[#152B56] dark:border-white/15 dark:text-slate-200 focus:outline-none"
                  >
                    {SERVICE_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {errorMsg && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-300 dark:bg-red-500/15 dark:border-red-400/30 rounded-xl px-3 py-2">
                {errorMsg}
              </p>
            )}

            <textarea
              rows={storyMode === 'text' ? 4 : 2}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={VALIDATION_LIMITS.STORY_CAPTION_MAX}
              placeholder={
                storyMode === 'text'
                  ? 'Partagez votre disponibilité du jour, un dépannage ou une annonce (24 h)...'
                  : 'Dites quelque chose à propos de votre statut (optionnel)...'
              }
              className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-2xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 leading-relaxed"
              required={storyMode === 'text'}
            />

            {storyMode === 'media' && (
              <div className="bg-slate-50 border border-slate-200 dark:bg-[#152B56] dark:border-white/15 rounded-2xl p-3 space-y-2.5">

                {preparingMedia ? (
                  <div className="w-full min-h-[120px] px-4 py-5 rounded-xl bg-white dark:bg-[#102145] border border-blue-200 dark:border-blue-400/30 flex flex-col items-center justify-center gap-2.5 text-center">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {mediaStatus || 'Vérification vidéo (max 30 s)...'}
                    </span>
                    <div className="w-full max-w-xs h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                      <div className="h-full w-1/2 bg-[#2563EB] dark:bg-blue-400 animate-pulse rounded-full" />
                    </div>
                  </div>
                ) : !preparedImage && !preparedVideo ? (
                  <label className="w-full min-h-[120px] px-4 py-5 rounded-xl bg-white hover:bg-blue-50/70 border-2 border-dashed border-slate-300 hover:border-blue-400 dark:bg-[#102145] dark:hover:bg-[#193368] dark:border-white/20 flex flex-col items-center justify-center gap-2 text-center cursor-pointer transition-colors">
                    <span className="w-11 h-11 rounded-full bg-blue-100 text-[#2563EB] dark:bg-blue-500/20 dark:text-blue-300 flex items-center justify-center">
                      <Film className="w-5 h-5" />
                    </span>
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      Ajouter une photo ou une vidéo
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-300">
                      Galerie, caméra ou fichiers · Max 30 s (compression MP4 720p auto)
                    </span>
                    <input
                      type="file"
                      accept="image/*,video/*,.jpg,.jpeg,.png,.webp,.heic,.heif,.mp4,.mov,.webm,.mkv,.3gp"
                      onChange={handleFileChange}
                      className="sr-only"
                    />
                  </label>
                ) : (
                  <div className="space-y-2.5">
                    {preparedImage && (
                      <div className="relative rounded-xl overflow-hidden bg-black/10 dark:bg-black/40 border border-slate-200 dark:border-white/15">
                        <img
                          src={preparedImage.previewUrl}
                          alt="Aperçu du statut"
                          className="w-full max-h-56 object-contain bg-black"
                        />
                        <button
                          type="button"
                          onClick={() => clearMedia(false)}
                          className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/75 hover:bg-black text-white flex items-center justify-center cursor-pointer shadow-md"
                          aria-label="Retirer la photo"
                          title="Retirer la photo"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}

                    {preparedVideo && (
                      <div className="relative rounded-xl overflow-hidden bg-black">
                        {preparedVideo.previewPlayable === false ? (
                          <div className="w-full h-44 flex flex-col items-center justify-center gap-2 px-4 text-center bg-slate-900 text-white">
                            <Film className="w-8 h-8 text-blue-400" />
                            <p className="text-xs font-semibold">
                              Vidéo prête ({formatFileSize(preparedVideo.videoBlob.size)})
                            </p>
                            <p className="text-[11px] text-slate-300">
                              Conversion universelle automatique à la publication
                            </p>
                          </div>
                        ) : (
                          <video
                            src={preparedVideo.previewUrl}
                            poster={preparedVideo.thumbnailPreviewUrl}
                            controls
                            playsInline
                            {...({ 'webkit-playsinline': 'true' } as Record<string, string>)}
                            preload="metadata"
                            onTimeUpdate={(ev) => {
                              if (ev.currentTarget.currentTime >= MAX_VIDEO_DURATION_SECONDS) {
                                ev.currentTarget.pause();
                                ev.currentTarget.currentTime = 0;
                              }
                            }}
                            className="w-full max-h-56 rounded-xl bg-black"
                          />
                        )}
                        {preparedVideo.wasCompressed && (
                          <span className="absolute top-2 left-2 px-2.5 py-1 rounded-full bg-black/75 text-white text-[10px] font-semibold pointer-events-none">
                            Optimisation 720p · {preparedVideo.durationLabel}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => clearMedia(false)}
                          className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/75 hover:bg-black text-white flex items-center justify-center cursor-pointer shadow-md"
                          aria-label="Retirer la vidéo"
                          title="Retirer la vidéo"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-600 dark:text-slate-200 font-medium flex items-center gap-1.5 min-w-0 truncate">
                          {uploadPercent === 100 ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                          )}
                          <span className="truncate">
                            {preparedVideo
                              ? uploadPercent === 100
                                ? mediaStatus || `Vidéo prête · ${preparedVideo.durationLabel}`
                                : mediaStatus || `Vidéo sélectionnée · ${formatFileSize(preparedVideo.videoBlob.size)}`
                              : mediaStatus || 'Photo prête'}
                          </span>
                        </span>

                        <div className="flex items-center gap-2.5 shrink-0">
                          {preparedVideo && uploadPercent !== null && uploadPercent < 100 && (
                            <>
                              <span className="text-[11px] font-extrabold tabular-nums text-[#2563EB] dark:text-blue-300">
                                {uploadPercent}%
                              </span>
                              <button
                                type="button"
                                onClick={() => clearMedia(true)}
                                className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-500/20 dark:hover:bg-rose-500/30 dark:text-rose-200 dark:border-rose-400/30 text-[11px] font-semibold cursor-pointer transition-colors"
                              >
                                Annuler
                              </button>
                            </>
                          )}
                          <label className="text-xs font-semibold text-[#2563EB] dark:text-blue-300 hover:underline cursor-pointer">
                            Changer
                            <input
                              type="file"
                              accept="image/*,video/*,.jpg,.jpeg,.png,.webp,.heic,.heif,.mp4,.mov,.webm,.mkv,.3gp"
                              onChange={handleFileChange}
                              className="sr-only"
                            />
                          </label>
                        </div>
                      </div>

                      {preparedVideo && uploadPercent !== null && uploadPercent < 100 && (
                        <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full bg-[#2563EB] dark:bg-blue-400 transition-all duration-200"
                            style={{ width: `${Math.max(2, uploadPercent)}%` }}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Collapsible Advanced Options (kept tucked away like Facebook) */}
            <div className="border border-slate-200 dark:border-white/10 rounded-2xl overflow-hidden">
              <button
                type="button"
                onClick={() => setAdvancedOpen((prev) => !prev)}
                className="w-full min-h-[42px] px-3.5 py-2 bg-slate-50 hover:bg-slate-100 dark:bg-[#152B56] dark:hover:bg-[#1A3569] flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
              >
                <span>Options avancées (titre, couleur)</span>
                {advancedOpen ? (
                  <ChevronUp className="w-4 h-4 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 shrink-0" />
                )}
              </button>

              {advancedOpen && (
                <div className="p-3.5 space-y-3 bg-white dark:bg-[#0F2145] border-t border-slate-200 dark:border-white/10">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Titre du statut <span className="text-slate-400 font-normal">(optionnel)</span>
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      maxLength={VALIDATION_LIMITS.STORY_TITLE_MAX}
                      placeholder="Ex: Dépannage électrique disponible à Bertoua"
                      className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                    />
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-xs text-slate-700 dark:text-slate-300">Couleur :</span>
                    {['#2563EB', '#EA580C', '#0D9488', '#D97706', '#7C3AED'].map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setAccentColor(color)}
                        className={`w-7 h-7 rounded-full cursor-pointer transition-transform ${
                          accentColor === color
                            ? 'ring-2 ring-blue-600 dark:ring-white scale-110'
                            : 'opacity-70 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: color }}
                        aria-label={`Choisir la couleur ${color}`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="story-whatsapp-phone"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
              >
                Numéro WhatsApp <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-emerald-600 dark:text-emerald-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="story-whatsapp-phone"
                  type="tel"
                  value={whatsappPhone}
                  onChange={(e) => setWhatsappPhone(e.target.value)}
                  maxLength={VALIDATION_LIMITS.PHONE_MAX}
                  placeholder="+237 6XX XX XX XX"
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl pl-10 pr-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  required
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-300 mt-1">
                Obligatoire : pour recevoir des messages directement sur votre WhatsApp.
              </p>
            </div>

            <button
              type="submit"
              disabled={storyMode === 'media' && !preparedImage && !preparedVideo}
              className="w-full min-h-[46px] rounded-xl bg-[#2563EB] hover:bg-blue-500 disabled:opacity-50 text-white font-semibold text-sm transition-colors cursor-pointer"
            >
              Publier le statut
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

interface TechnicianDetailModalProps {
  technician: TechnicianProfile | null;
  reviews: ReviewItem[];
  currentUser: User | null;
  userAccount: UserAccount | null;
  isFollowed: boolean;
  isFavorite?: boolean;
  onToggleFollow: (techId: string, techName: string) => Promise<void>;
  onToggleFavorite?: (tech: TechnicianProfile) => Promise<void>;
  onRequestAuth: () => void;
  onBook: (tech: TechnicianProfile) => void;
  onOpenPhotos: (photos: LightboxPhoto[], initialIndex: number) => void;
  onOpenChat: (target: ChatTarget) => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export const TechnicianDetailModal: React.FC<TechnicianDetailModalProps> = ({
  technician,
  reviews,
  currentUser,
  userAccount,
  isFollowed,
  isFavorite = false,
  onToggleFollow,
  onToggleFavorite,
  onRequestAuth,
  onBook,
  onOpenPhotos,
  onOpenChat,
  onClose,
  onNotify,
}) => {
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [reviewHoneypot, setReviewHoneypot] = useState('');
  const [scopedReviews, setScopedReviews] = useState<ReviewItem[]>([]);

  useEffect(() => {
    setReviewError('');
    setComment('');
    setScopedReviews([]);
  }, [technician?.id]);

  useEffect(() => {
    if (!technician?.uid) return;
    let cancelled = false;
    void fetchSupabaseReviews(technician.uid, 50).then((items) => {
      if (cancelled) return;
      items.sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
      setScopedReviews(items);
    });
    return () => {
      cancelled = true;
    };
  }, [technician?.uid]);

  useEffect(() => {
    if (!technician) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [technician, onClose]);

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

  if (!technician) return null;

  const isOwnProfile = Boolean(currentUser && currentUser.uid === technician.uid);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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
      aria-label={`Profil de ${technician.name}`}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl bg-white border border-slate-200 text-slate-900 dark:bg-[#0F2145] dark:border-white/15 dark:text-white rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            {technician.avatarUrl ? (
              <button
                type="button"
                onClick={() =>
                  onOpenPhotos(
                    [{ url: technician.avatarUrl!, caption: `${technician.name} — ${technician.specialty}` }],
                    0
                  )
                }
                className="relative group cursor-pointer shrink-0 rounded-full"
                title="Afficher la photo en plein écran"
              >
                <StoryAvatarVisual
                  name={technician.name}
                  avatarUrl={technician.avatarUrl}
                  variant={technician.avatarVariant}
                  specialty={technician.specialty}
                  size="lg"
                />
                <span className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center border border-white dark:border-[#0F2145]">
                  <Maximize2 className="w-3 h-3" />
                </span>
              </button>
            ) : (
              <StoryAvatarVisual
                name={technician.name}
                avatarUrl={technician.avatarUrl}
                variant={technician.avatarVariant}
                specialty={technician.specialty}
                size="lg"
              />
            )}
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xl font-bold text-slate-900 dark:text-white">{technician.name}</h3>
                {technician.verified && (
                  <ShieldCheck
                    className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0"
                    aria-label="Profil vérifié"
                  />
                )}
              </div>
              <p className="text-sm text-blue-600 dark:text-blue-300 font-medium">{technician.specialty}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1 mt-1">
                <MapPin className="w-3.5 h-3.5 text-slate-400" />
                {technician.city} · {technician.neighborhood}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!isOwnProfile && onToggleFavorite && (
              <button
                type="button"
                onClick={() => onToggleFavorite(technician)}
                className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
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
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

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

        <div>
          <h4 className="text-sm font-semibold text-slate-900 dark:text-white mb-1.5">Présentation & Compétences</h4>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{technician.bio}</p>
        </div>

        {/* Portfolio Media (large clickable photos for fullscreen) */}
        {technician.mediaType === 'photos' &&
          technician.mediaUrls &&
          technician.mediaUrls.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Réalisations en photos ({technician.mediaUrls.length})
                </h4>
                <span className="text-[11px] text-blue-600 dark:text-blue-300">Touchez pour agrandir</span>
              </div>
              <div
                className={`grid gap-2.5 ${
                  technician.mediaUrls.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
                }`}
              >
                {technician.mediaUrls.map((url, idx) => {
                  const safePhotoUrl = sanitizeMediaUrl(url);
                  if (!safePhotoUrl) return null;
                  return (
                    <button
                      key={`${safePhotoUrl}-${idx}`}
                      type="button"
                      onClick={() =>
                        onOpenPhotos(
                          (technician.mediaUrls || [])
                            .map((u, i) => ({
                              url: sanitizeMediaUrl(u),
                              caption: `${technician.name} — Réalisation ${i + 1}`,
                            }))
                            .filter((p) => Boolean(p.url)),
                          idx
                        )
                      }
                      className={`relative group rounded-2xl overflow-hidden border border-slate-200 dark:border-white/15 bg-black/10 dark:bg-black/40 cursor-pointer ${
                        technician.mediaUrls && technician.mediaUrls.length === 1
                          ? 'h-60'
                          : idx === 0 && technician.mediaUrls && technician.mediaUrls.length === 3
                            ? 'sm:col-span-2 h-56'
                            : 'h-48'
                      }`}
                    >
                      <img
                        src={safePhotoUrl}
                        alt={`Réalisation ${idx + 1} de ${technician.name}`}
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <a
            href={buildWhatsAppUrl(
              technician.whatsappPhone,
              `Bonjour ${technician.name}, je souhaite vous contacter via FJ Cameroun (${technician.specialty} à ${technician.city}).`
            )}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() =>
              trackAnalyticsEvent('whatsapp_click', {
                target: 'technician_modal',
                city: technician.city,
              })
            }
            className="min-h-[46px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
            WhatsApp
          </a>
          {!isOwnProfile && (
            <button
              type="button"
              onClick={() =>
                onOpenChat({
                  recipientUid: technician.uid,
                  recipientName: technician.name,
                  recipientAvatarUrl: technician.avatarUrl,
                  whatsappPhone: technician.whatsappPhone,
                  contextTitle: `${technician.specialty} · ${technician.city}`,
                })
              }
              className="min-h-[46px] px-4 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 dark:bg-[#152B56] dark:hover:bg-[#1D3970] dark:border-blue-400/40 dark:text-blue-200 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Discuter sur FJ
            </button>
          )}
        </div>

        {!isOwnProfile && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onToggleFollow(technician.uid, technician.name)}
              className={`min-h-[46px] px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                isFollowed
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-400/40'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-white/10 dark:hover:bg-white/15 dark:text-white'
              }`}
            >
              {isFollowed ? <UserCheck className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
              {isFollowed ? 'Abonné' : "S'abonner"}
            </button>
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
          </div>
        )}

        <SocialShareBar
          title="Partager ce profil technicien"
          shareUrl={buildProfileShareUrl('technician', technician.id)}
          shareText={`Découvrez ${technician.name} (${technician.specialty} à ${technician.city}) sur FJ Cameroun :`}
          onNotify={onNotify}
        />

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
                    <span className="font-semibold text-slate-900 dark:text-white">{rev.authorName}</span>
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
              <HoneypotField value={reviewHoneypot} onChange={setReviewHoneypot} fieldName="review_hp" />
              {reviewError && (
                <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-300 dark:bg-red-500/15 dark:border-red-400/30 rounded-xl px-3 py-2">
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
                      className="p-1 cursor-pointer"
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
      </div>
    </div>
  );
};

interface ServiceRequestModalProps {
  isOpen: boolean;
  target: {
    technicianUid: string;
    technicianName: string;
    category: string;
    city: string;
    suggestedRate?: number;
  } | null;
  currentUser: User | null;
  userAccount: UserAccount | null;
  onRequestAuth: () => void;
  onClose: () => void;
  onCreated: (message: string) => void;
}

export const ServiceRequestModal: React.FC<ServiceRequestModalProps> = ({
  isOpen,
  target,
  currentUser,
  userAccount,
  onRequestAuth,
  onClose,
  onCreated,
}) => {
  const [clientName, setClientName] = useState(
    userAccount?.displayName || currentUser?.displayName || ''
  );
  const [clientPhone, setClientPhone] = useState(userAccount?.phone || '');
  const [city, setCity] = useState(target?.city || userAccount?.city || 'Bertoua');
  const [neighborhood, setNeighborhood] = useState('');
  const [category, setCategory] = useState(target?.category || 'Électricité');
  const [preferredDate, setPreferredDate] = useState("Urgent (aujourd'hui)");
  const [budget, setBudget] = useState(String(target?.suggestedRate || 10000));
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [honeypot, setHoneypot] = useState('');

  React.useEffect(() => {
    if (target) {
      setCity(
        target.city && target.city !== 'Toutes les villes'
          ? target.city
          : userAccount?.city || 'Bertoua'
      );
      setCategory(target.category || 'Électricité');
      if (target.suggestedRate) {
        setBudget(String(target.suggestedRate));
      }
    }
    if (userAccount) {
      setClientName((prev) => prev || userAccount.displayName);
      setClientPhone((prev) => prev || userAccount.phone);
    } else if (currentUser?.displayName) {
      setClientName((prev) => prev || currentUser.displayName || '');
    }
  }, [target, userAccount, currentUser]);

  useEffect(() => {
    if (!isOpen || !target) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, target, onClose]);

  if (!isOpen || !target) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequestAuth();
      return;
    }
    if (target.technicianUid === currentUser.uid) {
      setErrorMsg("Vous ne pouvez pas vous envoyer une demande d'intervention.");
      return;
    }

    const cleanName = clientName.trim();
    const cleanPhone = clientPhone.trim();
    const cleanNeighborhood = neighborhood.trim();
    const cleanDesc = description.trim();
    const parsedBudget = Math.min(50000000, Math.max(0, Number(budget) || 0));

    const spamErr = checkFormAntiSpam('service_request', honeypot, 6000);
    if (spamErr) {
      setErrorMsg(spamErr);
      return;
    }
    const nameErr = validateTextRange(
      cleanName,
      'Votre nom complet',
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
    const hoodErr = validateTextRange(
      cleanNeighborhood,
      'Le quartier',
      VALIDATION_LIMITS.NEIGHBORHOOD_MIN,
      VALIDATION_LIMITS.NEIGHBORHOOD_MAX
    );
    if (hoodErr) {
      setErrorMsg(hoodErr);
      return;
    }
    const budgetErr = validatePositiveFcfa(budget, 'Le budget estimé', 0, 50_000_000);
    if (budgetErr) {
      setErrorMsg(budgetErr);
      return;
    }
    const descErr = validateTextRange(
      cleanDesc,
      'La description du besoin',
      VALIDATION_LIMITS.REQUEST_DESC_MIN,
      VALIDATION_LIMITS.REQUEST_DESC_MAX
    );
    if (descErr) {
      setErrorMsg(descErr);
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      const safeClientName = cleanName.slice(0, VALIDATION_LIMITS.NAME_MAX);
      const senderAvatarUrl = (userAccount?.avatarUrl || currentUser.photoURL || '').slice(0, 1000);
      const created = await createSupabaseServiceRequest({
        clientUid: currentUser.uid,
        clientName: safeClientName,
        clientPhone: cleanPhone.slice(0, VALIDATION_LIMITS.PHONE_MAX),
        senderAvatarUrl,
        technicianUid: target.technicianUid,
        technicianName: target.technicianName.slice(0, VALIDATION_LIMITS.NAME_MAX),
        category,
        city,
        neighborhood: cleanNeighborhood.slice(0, VALIDATION_LIMITS.NEIGHBORHOOD_MAX),
        description: cleanDesc.slice(0, VALIDATION_LIMITS.REQUEST_DESC_MAX),
        preferredDate: preferredDate.trim().slice(0, 40) || "Aujourd'hui",
        estimatedBudgetFcfa: parsedBudget,
      });

      if (isValidFirestoreId(target.technicianUid)) {
        dispatchBackgroundPushNotification(currentUser, {
          recipientUid: target.technicianUid,
          type: 'service_request',
          title: `Nouvelle demande de ${safeClientName}`,
          body: cleanDesc.slice(0, 220),
          relatedId: created.id,
          senderName: safeClientName,
          url: '/?tab=compte&subtab=requests',
        });
      }
      trackAnalyticsEvent('service_request_submit', { city, category });
      setDescription('');
      onCreated(`Demande envoyée à ${target.technicianName}. Suivez son statut dans Compte.`);
      onClose();
    } catch (error) {
      setErrorMsg(
        error instanceof Error
          ? error.message
          : "Impossible d'envoyer votre demande pour le moment."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Contacter ${target.technicianName}`}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg bg-white border border-slate-200 text-slate-900 dark:bg-[#0F2145] dark:border-white/15 dark:text-white rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-4">
          <div>
            <p className="text-xs text-blue-600 dark:text-blue-300 font-medium">Mise en relation directe</p>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Contacter {target.technicianName}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!currentUser ? (
          <div className="text-center py-6 space-y-4">
            <CheckCircle2 className="w-10 h-10 text-blue-600 dark:text-blue-400 mx-auto" />
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Connectez-vous avec Google pour envoyer votre demande d&apos;intervention et suivre la réponse du technicien en direct.
            </p>
            <button
              type="button"
              onClick={onRequestAuth}
              className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm cursor-pointer"
            >
              Continuer avec Google
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
            <HoneypotField value={honeypot} onChange={setHoneypot} fieldName="request_hp" />
            {errorMsg && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-300 dark:bg-red-500/15 dark:border-red-400/30 rounded-xl px-3 py-2">
                {errorMsg}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Votre nom</label>
                <input
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  maxLength={VALIDATION_LIMITS.NAME_MAX}
                  placeholder="Nom complet"
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Téléphone / WhatsApp
                </label>
                <input
                  type="tel"
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                  maxLength={VALIDATION_LIMITS.PHONE_MAX}
                  placeholder="+237 6XX XX XX XX"
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Ville</label>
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
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Quartier</label>
                <input
                  type="text"
                  value={neighborhood}
                  onChange={(e) => setNeighborhood(e.target.value)}
                  maxLength={VALIDATION_LIMITS.NEIGHBORHOOD_MAX}
                  placeholder="Ex: Mokolo, Akwa..."
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Service</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                >
                  {SERVICE_CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Budget estimé (FCFA)
                </label>
                <input
                  type="number"
                  min={0}
                  max={50000000}
                  step={500}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm tabular-nums focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Disponibilité souhaitée
              </label>
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                <select
                  value={preferredDate}
                  onChange={(e) => setPreferredDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                >
                  <option value="Urgent (aujourd'hui)">Urgent (aujourd&apos;hui)</option>
                  <option value="Demain matin">Demain matin</option>
                  <option value="Cette semaine">Cette semaine</option>
                  <option value="Sur rendez-vous">Sur rendez-vous</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Description du problème ou des travaux
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={VALIDATION_LIMITS.REQUEST_DESC_MAX}
                placeholder="Expliquez brièvement la panne, le type d'installation ou les travaux souhaités..."
                className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                required
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-semibold text-sm transition-colors cursor-pointer"
            >
              {submitting ? 'Envoi en cours...' : 'Envoyer la demande'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

interface UrgentDispatchModalProps {
  isOpen: boolean;
  initialCategory: string;
  initialCity: string;
  allTechnicians: TechnicianProfile[];
  currentUser: User | null;
  userAccount: UserAccount | null;
  onRequestAuth: () => void;
  onOpenChat: (target: ChatTarget) => void;
  onClose: () => void;
  onDispatched: (count: number, category: string, city: string) => void;
}

export const UrgentDispatchModal: React.FC<UrgentDispatchModalProps> = ({
  isOpen,
  initialCategory,
  initialCity,
  allTechnicians,
  currentUser,
  userAccount,
  onRequestAuth,
  onOpenChat,
  onClose,
  onDispatched,
}) => {
  const availableCities = useMemo(
    () => CAMEROON_CITIES.filter((c) => c !== 'Toutes les villes'),
    []
  );
  const [category, setCategory] = useState(SERVICE_CATEGORIES[0]?.id || 'Électricité');
  const [city, setCity] = useState('Bertoua');
  const [details, setDetails] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [sentSummary, setSentSummary] = useState<{
    category: string;
    city: string;
    recipients: UrgentDispatchRecipient[];
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const validCat = SERVICE_CATEGORIES.some((c) => c.id === initialCategory)
      ? initialCategory
      : SERVICE_CATEGORIES[0]?.id || 'Électricité';
    const validCity = availableCities.includes(initialCity)
      ? initialCity
      : availableCities.includes(userAccount?.city || '')
        ? (userAccount?.city as string)
        : 'Bertoua';
    setCategory(validCat);
    setCity(validCity);
    setDetails('');
    setHoneypot('');
    setErrorMsg('');
    setSentSummary(null);
    stampFormAntiSpam('urgent_dispatch');
  }, [isOpen, initialCategory, initialCity, availableCities, userAccount?.city]);

  const matchingTechnicians = useMemo(() => {
    const normCategory = category.trim().toLowerCase();
    const normCity = city.trim().toLowerCase();
    const seen = new Set<string>();
    const matches: TechnicianProfile[] = [];

    for (const tech of allTechnicians) {
      if (!tech.uid || tech.uid === currentUser?.uid) continue;
      if (seen.has(tech.uid)) continue;
      const techCat = String(tech.specialty || '').trim().toLowerCase();
      const techCity = String(tech.city || '').trim().toLowerCase();
      if (techCat === normCategory && techCity === normCity) {
        seen.add(tech.uid);
        matches.push(tech);
      }
    }

    return matches.sort((a, b) => {
      if (a.verified !== b.verified) return a.verified ? -1 : 1;
      return (b.rating || 0) - (a.rating || 0);
    });
  }, [allTechnicians, category, city, currentUser?.uid]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!currentUser) {
      onRequestAuth();
      return;
    }

    const spamError = checkFormAntiSpam('urgent_dispatch', honeypot, 4000);
    if (spamError) {
      setErrorMsg(spamError);
      return;
    }

    if (matchingTechnicians.length === 0) {
      setErrorMsg(
        `Aucun technicien inscrit en ${category} à ${city} pour le moment. Essayez une autre ville ou un autre domaine.`
      );
      return;
    }

    const cleanDetails = details.trim();
    if (cleanDetails) {
      const textErr = validateTextRange(cleanDetails, 'Message', 2, 500);
      if (textErr) {
        setErrorMsg(textErr);
        return;
      }
    }

    setSubmitting(true);
    try {
      const senderName = (
        userAccount?.displayName ||
        currentUser.displayName ||
        'Client FJ'
      )
        .trim()
        .slice(0, VALIDATION_LIMITS.NAME_MAX);
      const senderAvatarUrl = (userAccount?.avatarUrl || currentUser.photoURL || '').slice(
        0,
        1000
      );

      const result = await sendSupabaseUrgentDispatchMessages({
        senderUid: currentUser.uid,
        senderName,
        senderAvatarUrl,
        category,
        city,
        details: cleanDetails,
        recipients: matchingTechnicians.map((tech) => ({
          uid: tech.uid,
          name: tech.name,
          avatarUrl: tech.avatarUrl,
          whatsappPhone: tech.whatsappPhone,
        })),
      });

      if (result.sentCount === 0) {
        setErrorMsg(
          "Impossible d'envoyer le message d'urgence pour le moment. Réessayez dans un instant."
        );
        return;
      }

      for (const tech of result.sentRecipients) {
        if (isValidFirestoreId(tech.uid)) {
          dispatchBackgroundPushNotification(currentUser, {
            recipientUid: tech.uid,
            type: 'message',
            title: `Dépannage urgent · ${category} (${city})`,
            body: result.messageText.slice(0, 220),
            senderName,
            url: `/?tab=compte&subtab=requests&chatUid=${encodeURIComponent(currentUser.uid)}&chatName=${encodeURIComponent(senderName)}`,
          });
        }
      }

      trackAnalyticsEvent('service_request_submit', { city, category, urgentBroadcast: 1 });
      setSentSummary({
        category,
        city,
        recipients: result.sentRecipients,
      });
      onDispatched(result.sentCount, category, city);
    } catch (error) {
      setErrorMsg(
        error instanceof Error
          ? error.message
          : "Impossible d'envoyer l'alerte de dépannage urgent."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Dépannage urgent — Alerte aux techniciens"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg bg-white border border-slate-200 text-slate-900 dark:bg-[#0F2145] dark:border-white/15 dark:text-white rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-4">
          <div>
            <p className="text-xs font-semibold text-amber-600 dark:text-amber-300 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              Alerte rapide · Messagerie FJ
            </p>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Dépannage urgent
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white cursor-pointer"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!currentUser ? (
          <div className="text-center py-6 space-y-4">
            <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Connectez-vous avec Google pour envoyer automatiquement un message &laquo; Dépannage urgent &raquo; à tous les techniciens du domaine et de la ville choisis et discuter avec eux en direct.
            </p>
            <button
              type="button"
              onClick={onRequestAuth}
              className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm cursor-pointer"
            >
              Continuer avec Google
            </button>
          </div>
        ) : sentSummary ? (
          <div className="space-y-4">
            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 dark:bg-emerald-500/15 dark:border-emerald-400/30 p-4 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-300 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                  Message &laquo; Dépannage urgent &raquo; envoyé !
                </p>
                <p className="text-xs text-emerald-800 dark:text-emerald-100/90">
                  {sentSummary.recipients.length} technicien
                  {sentSummary.recipients.length > 1 ? 's' : ''} en{' '}
                  <strong>{sentSummary.category}</strong> à{' '}
                  <strong>{sentSummary.city}</strong>{' '}
                  {sentSummary.recipients.length > 1 ? 'ont' : 'a'} reçu votre alerte dans la messagerie FJ.
                </p>
              </div>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-300">
                Discuter directement sur FJ :
              </p>
              {sentSummary.recipients.map((tech) => (
                <div
                  key={tech.uid}
                  className="p-3 rounded-2xl bg-slate-50 border border-slate-200 dark:bg-[#152B56] dark:border-white/10 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <StoryAvatarVisual name={tech.name} avatarUrl={tech.avatarUrl} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {tech.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-300 truncate">
                        {sentSummary.category} · {sentSummary.city}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenChat({
                        recipientUid: tech.uid,
                        recipientName: tech.name,
                        recipientAvatarUrl: tech.avatarUrl,
                        contextTitle: `Dépannage urgent · ${sentSummary.category} (${sentSummary.city})`,
                      })
                    }
                    className="min-h-[38px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Discuter
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-white/10 dark:hover:bg-white/15 dark:text-white text-sm font-semibold cursor-pointer"
            >
              Fermer
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <HoneypotField value={honeypot} onChange={setHoneypot} fieldName="urgent_dispatch_hp" />

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Tous les techniciens du domaine et de la ville choisis recevront automatiquement un message{' '}
              <strong className="text-slate-900 dark:text-white">Dépannage urgent</strong> dans leur messagerie FJ et pourront discuter directement avec vous.
            </p>

            {errorMsg && (
              <p
                role="alert"
                className="text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-300 dark:bg-red-500/15 dark:border-red-400/30 rounded-xl px-3 py-2"
              >
                {errorMsg}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Domaine d&apos;intervention
                </label>
                <div className="relative">
                  <Wrench className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  >
                    {SERVICE_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Ville
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  >
                    {availableCities.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div
              className={`rounded-2xl p-3 border text-xs flex items-center justify-between gap-2 ${
                matchingTechnicians.length > 0
                  ? 'bg-blue-50 border-blue-200 text-blue-800 dark:bg-blue-500/15 dark:border-blue-400/30 dark:text-blue-200'
                  : 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-500/15 dark:border-amber-400/30 dark:text-amber-200'
              }`}
            >
              <span>
                {matchingTechnicians.length > 0
                  ? `${matchingTechnicians.length} technicien${matchingTechnicians.length > 1 ? 's' : ''} en ${category} trouvé${matchingTechnicians.length > 1 ? 's' : ''} à ${city}`
                  : `Aucun technicien inscrit en ${category} à ${city} pour l'instant`}
              </span>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Précisions (optionnel)
              </label>
              <textarea
                rows={2}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                maxLength={500}
                placeholder="Ex: Coupure de courant au quartier Mokolo, besoin d'intervention rapide..."
                className="w-full bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#152B56] dark:border-white/15 dark:text-white rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || matchingTechnicians.length === 0}
              className="w-full min-h-[48px] rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-55 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4" />
              {submitting
                ? 'Envoi aux techniciens...'
                : `Envoyer « Dépannage urgent » (${matchingTechnicians.length})`}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

