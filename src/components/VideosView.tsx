import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { supabase, type AppUser as User } from '../lib/supabase';
import {
  AlertCircle,
  Building2,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Eye,
  FileText,
  Film,
  HardHat,
  Heart,
  Home,
  ImagePlus,
  Loader2,
  MapPin,
  Maximize2,
  MessageCircle,
  MessageSquare,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Store,
  ThumbsUp,
  UserCheck,
  UserPlus,
  Users,
  Video,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { CAMEROON_CITIES, SERVICE_CATEGORIES } from '../data/cameroonData';
import { isAuthorizedAdminUser } from '../lib/admin';
import { useBackHandler } from '../lib/backNavigation';
import {
  createSupabaseVideoComment,
  fetchSupabaseVideoComments,
} from '../lib/supabaseDb';
import { formatRelativeTimeFr, getTimestampMillis } from '../lib/notifications';
import { dispatchBackgroundPushNotification } from '../lib/pushNotifications';
import {
  compressImageFile,
  fastDownloadMedia,
  formatFileSize,
  inspectAndPrepareVideo,
  MAX_VIDEO_DURATION_SECONDS,
  startPreparedVideoPreupload,
  type CompressedImageResult,
  type PreparedVideoResult,
  type VideoPreuploadController,
} from '../lib/mediaCompression';
import {
  warmMediaImage,
  warmMediaOrigins,
  warmUpcomingVideos,
} from '../lib/videoPreloader';
import type { BackgroundPublishTask, BackgroundVideoPublishPayload } from '../lib/publishQueue';
import { copyTextToClipboard } from '../lib/share';
import { trackAnalyticsEvent } from '../lib/consentAnalytics';
import { sanitizeMediaUrl } from '../lib/url';
import {
  HoneypotField,
  checkFormAntiSpam,
  stampFormAntiSpam,
  validateCameroonPhone,
  validateTextRange,
} from '../lib/validation';
import { buildWhatsAppUrl } from '../lib/whatsapp';
import type {
  ChatTarget,
  ProfileViewTarget,
  TabId,
  TechnicianProfile,
  UserAccount,
  VideoComment,
  VideoLike,
  VideoPost,
} from '../types';
import { AdBanner } from './AdBanner';
import { OptimizedVideo } from './OptimizedVideo';
import type { LightboxPhoto } from './PhotoLightboxModal';
import { StoryAvatarVisual } from './StoryAvatarVisual';
import type { StoryGroup } from './StoryViewerModal';

const MAX_POST_PHOTOS = 5;

interface AuthorModalTarget {
  uid: string;
  name: string;
  avatarUrl?: string;
  whatsappPhone?: string;
  city: string;
  category: string;
}

interface VideosViewProps {
  remoteVideos: VideoPost[];
  videoLikes: VideoLike[];
  videoComments: VideoComment[];
  myLikedVideoIds?: Set<string>;
  followedIds: Set<string>;
  currentUser: User | null;
  userAccount: UserAccount | null;
  hasMoreVideos?: boolean;
  loadingMoreVideos?: boolean;
  onLoadMoreVideos?: () => void;
  onToggleFollow: (techId: string, techName: string, targetAvatarUrl?: string) => Promise<void>;
  onToggleLike: (videoId: string) => Promise<void>;
  onRecordView: (videoId: string) => Promise<void>;
  onRecordShare: (videoId: string) => Promise<void>;
  onRequestAuth: () => void;
  onNotify: (msg: string) => void;
  onStartBackgroundPublish: (payload: BackgroundVideoPublishPayload) => void;
  onOpenChat: (target: ChatTarget) => void;
  onContactTechnician: (techUid: string, techName: string, category: string, city: string) => void;
  requestedVideoId?: string | null;
  onRequestedVideoHandled?: () => void;
  storyGroups?: StoryGroup[];
  seenStoryIds?: Set<string>;
  onOpenStory?: (authorUid: string) => void;
  onOpenCreateStory?: () => void;
  allTechnicians?: TechnicianProfile[];
  onViewTechnician?: (tech: TechnicianProfile) => void;
  onOpenProfile?: (target: ProfileViewTarget) => void;
  onNavigateTab?: (tab: TabId) => void;
  onOpenPhotos?: (photos: LightboxPhoto[], initialIndex: number) => void;
  createTriggerCount?: number;
  pendingPublishTasks?: BackgroundPublishTask[];
}

export const VideosView: React.FC<VideosViewProps> = ({
  remoteVideos,
  videoLikes,
  videoComments,
  myLikedVideoIds: propMyLikedVideoIds,
  followedIds,
  currentUser,
  userAccount,
  hasMoreVideos = false,
  loadingMoreVideos = false,
  onLoadMoreVideos,
  onToggleFollow,
  onToggleLike,
  onRecordView,
  onRecordShare,
  onRequestAuth,
  onNotify,
  onStartBackgroundPublish,
  onOpenChat,
  onContactTechnician,
  requestedVideoId,
  onRequestedVideoHandled,
  storyGroups = [],
  seenStoryIds = new Set<string>(),
  onOpenStory,
  onOpenCreateStory,
  allTechnicians = [],
  onViewTechnician,
  onOpenProfile,
  onNavigateTab,
  onOpenPhotos,
  createTriggerCount = 0,
  pendingPublishTasks = [],
}) => {
  const [selectedCategory, setSelectedCategory] = useState('Toutes');
  const [feedMode, setFeedMode] = useState<'all' | 'following'>('all');
  const [feedSearch, setFeedSearch] = useState('');
  const [playerOpenIndex, setPlayerOpenIndex] = useState<number | null>(null);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [muted, setMuted] = useState(false);
  const [pausedByTap, setPausedByTap] = useState<Record<string, boolean>>({});
  const [inlineUnmutedId, setInlineUnmutedId] = useState<string | null>(null);
  const [inlinePausedById, setInlinePausedById] = useState<Record<string, boolean>>({});
  const [activeFeedVideoId, setActiveFeedVideoId] = useState<string | null>(null);
  const [readyVideoIds, setReadyVideoIds] = useState<Set<string>>(() => new Set());
  const [preloadUnlocked, setPreloadUnlocked] = useState(false);
  const [expandedSummaryById, setExpandedSummaryById] = useState<Record<string, boolean>>({});
  const [expandedCommentsById, setExpandedCommentsById] = useState<Record<string, boolean>>({});
  const [scopedInlineVideoId, setScopedInlineVideoId] = useState<string | null>(null);
  const [inlineCommentDraftById, setInlineCommentDraftById] = useState<Record<string, string>>({});
  const [postingInlineId, setPostingInlineId] = useState<string | null>(null);
  const [commentsVideoId, setCommentsVideoId] = useState<string | null>(null);
  const [authorModal, setAuthorModal] = useState<AuthorModalTarget | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentErrorMsg, setCommentErrorMsg] = useState('');
  const [commentHoneypot, setCommentHoneypot] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishMode, setPublishMode] = useState<'text' | 'video' | 'photos'>('video');
  const [photoPostKind, setPhotoPostKind] = useState<'chantier' | 'materiel'>('chantier');
  const [textBackground, setTextBackground] = useState<string>('plain');
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [downloadPctById, setDownloadPctById] = useState<Record<string, number>>({});

  const feedContainerRef = useRef<HTMLDivElement | null>(null);
  const storiesStripRef = useRef<HTMLDivElement | null>(null);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const viewedSessionRef = useRef<Set<string>>(new Set());
  const ignoreVisibilityUntilRef = useRef<number>(0);
  const lastCreateTriggerRef = useRef<number>(createTriggerCount);

  // Publish form state (text, video, OR up to 5 photos)
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>('Électricité');
  const [city, setCity] = useState(userAccount?.city || 'Bertoua');
  const [whatsappPhone, setWhatsappPhone] = useState(userAccount?.phone || '');
  const [duration, setDuration] = useState('02:30');
  const [summary, setSummary] = useState('');
  const [stepsText, setStepsText] = useState('');
  const [accentColor, setAccentColor] = useState('#2563EB');

  const [preparedVideo, setPreparedVideo] = useState<PreparedVideoResult | null>(null);
  const [preparingVideo, setPreparingVideo] = useState(false);
  const [preparedPhotos, setPreparedPhotos] = useState<CompressedImageResult[]>([]);
  const [preparingPhotos, setPreparingPhotos] = useState(false);
  const [mediaStatus, setMediaStatus] = useState('');
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [advancedOptionsOpen, setAdvancedOptionsOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [publishHoneypot, setPublishHoneypot] = useState('');

  const preparedVideoRef = useRef<PreparedVideoResult | null>(null);
  const preparedPhotosRef = useRef<CompressedImageResult[]>([]);
  const videoPreuploadRef = useRef<VideoPreuploadController | null>(null);
  const videoSelectionTokenRef = useRef(0);
  preparedVideoRef.current = preparedVideo;
  preparedPhotosRef.current = preparedPhotos;

  const { myStoryGroup, otherStoryGroups } = useMemo(() => {
    const myUidLower = (currentUser?.uid || '').trim().toLowerCase();
    if (!myUidLower) {
      return { myStoryGroup: null as StoryGroup | null, otherStoryGroups: storyGroups };
    }
    let mine: StoryGroup | null = null;
    const others: StoryGroup[] = [];
    for (const g of storyGroups) {
      if (!mine && g.authorUid.trim().toLowerCase() === myUidLower) {
        mine = g;
      } else {
        others.push(g);
      }
    }
    return { myStoryGroup: mine, otherStoryGroups: others };
  }, [storyGroups, currentUser?.uid]);

  const myStoryCount = myStoryGroup?.stories.length || 0;
  useEffect(() => {
    if (myStoryCount > 0 && storiesStripRef.current) {
      storiesStripRef.current.scrollTo({ left: 0, behavior: 'smooth' });
    }
  }, [myStoryCount]);

  useEffect(() => {
    return () => {
      videoSelectionTokenRef.current += 1;
      videoPreuploadRef.current?.abort();
      if (preparedVideoRef.current) {
        URL.revokeObjectURL(preparedVideoRef.current.previewUrl);
        URL.revokeObjectURL(preparedVideoRef.current.thumbnailPreviewUrl);
      }
      preparedPhotosRef.current.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    };
  }, []);

  useBackHandler(playerOpenIndex !== null, () => setPlayerOpenIndex(null));
  useBackHandler(publishOpen, () => setPublishOpen(false));
  useBackHandler(quickCreateOpen, () => setQuickCreateOpen(false));
  useBackHandler(authorModal !== null, () => setAuthorModal(null));
  useBackHandler(commentsVideoId !== null, () => setCommentsVideoId(null));

  useEffect(() => {
    if (createTriggerCount > lastCreateTriggerRef.current) {
      lastCreateTriggerRef.current = createTriggerCount;
      setQuickCreateOpen(true);
    }
  }, [createTriggerCount]);

  useEffect(() => {
    if (playerOpenIndex === null && !commentsVideoId && !authorModal && !publishOpen && !quickCreateOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (commentsVideoId) setCommentsVideoId(null);
      else if (authorModal) setAuthorModal(null);
      else if (publishOpen) setPublishOpen(false);
      else if (quickCreateOpen) setQuickCreateOpen(false);
      else if (playerOpenIndex !== null) setPlayerOpenIndex(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playerOpenIndex, commentsVideoId, authorModal, publishOpen, quickCreateOpen]);

  useEffect(() => {
    if (userAccount) {
      setCity(userAccount.city || 'Bertoua');
      setWhatsappPhone((prev) => prev || userAccount.phone || '');
    }
  }, [userAccount]);

  const [scopedComments, setScopedComments] = useState<VideoComment[]>([]);
  const [serverCountsByVideoId, setServerCountsByVideoId] = useState<
    Record<string, { likes: number; comments: number }>
  >({});
  const fetchedCountsAtRef = useRef<Record<string, number>>({});

  const allVideos = useMemo(() => remoteVideos, [remoteVideos]);

  // Open shared ?video=<id> deep links immediately for everyone (logged in or guest)
  useEffect(() => {
    if (!requestedVideoId || allVideos.length === 0) return;
    const matchIndex = allVideos.findIndex((v) => v.id === requestedVideoId);
    if (matchIndex >= 0) {
      const targetPost = allVideos[matchIndex];
      const safePhotos = (targetPost.photoUrls || []).map(sanitizeMediaUrl).filter(Boolean);
      setSelectedCategory('Toutes');
      setFeedMode('all');
      setFeedSearch('');
      if (!sanitizeMediaUrl(targetPost.videoUrl) && safePhotos.length > 0 && onOpenPhotos) {
        onOpenPhotos(
          safePhotos.map((url) => ({
            url,
            caption: `${targetPost.title} — ${targetPost.authorName} (${targetPost.city})`,
          })),
          0
        );
      } else {
        setMuted(false);
        setPlayerOpenIndex(matchIndex);
      }
      onRequestedVideoHandled?.();
    }
  }, [requestedVideoId, allVideos, onRequestedVideoHandled, onOpenPhotos]);

  // Scoped Firestore comments listener when opening any video's comments drawer or inline comments
  const activeCommentsTargetId = commentsVideoId || scopedInlineVideoId;
  useEffect(() => {
    if (!activeCommentsTargetId) {
      setScopedComments([]);
      return;
    }
    let cancelled = false;
    void fetchSupabaseVideoComments(activeCommentsTargetId, 100).then((items) => {
      if (cancelled) return;
      items.sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
      setScopedComments(items);
      setServerCountsByVideoId((prev) => ({
        ...prev,
        [activeCommentsTargetId]: {
          likes: prev[activeCommentsTargetId]?.likes ?? 0,
          comments: Math.max(prev[activeCommentsTargetId]?.comments ?? 0, items.length),
        },
      }));
    });
    return () => {
      cancelled = true;
    };
  }, [activeCommentsTargetId]);

  useEffect(() => {
    if (allVideos.length === 0) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const now = Date.now();
    const staleVideos = allVideos.filter((v) => {
      const last = fetchedCountsAtRef.current[v.id] || 0;
      return now - last > 30_000;
    });
    if (staleVideos.length === 0) return;

    let cancelled = false;
    void (async () => {
      for (let i = 0; i < staleVideos.length; i += 6) {
        if (cancelled) break;
        const chunk = staleVideos.slice(i, i + 6);
        await Promise.all(
          chunk.map(async (v) => {
            fetchedCountsAtRef.current[v.id] = Date.now();
            try {
              const [likesRes, commentsRes] = await Promise.all([
                supabase
                  .from('video_likes')
                  .select('*', { count: 'exact', head: true })
                  .eq('video_id', v.id),
                supabase
                  .from('video_comments')
                  .select('*', { count: 'exact', head: true })
                  .eq('video_id', v.id),
              ]);
              if (cancelled || likesRes.error || commentsRes.error) return;
              const likes = likesRes.count ?? 0;
              const comments = commentsRes.count ?? 0;
              setServerCountsByVideoId((prev) => ({
                ...prev,
                [v.id]: { likes, comments },
              }));
            } catch {
              // Fall back cleanly to locally loaded counts
            }
          })
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [allVideos]);

  const categories = useMemo(
    () => ['Toutes', ...Array.from(new Set(allVideos.map((v) => v.category)))],
    [allVideos]
  );

  const filteredVideos = useMemo(() => {
    const q = feedSearch.trim().toLowerCase();
    return allVideos.filter((v) => {
      const catOk = selectedCategory === 'Toutes' || v.category === selectedCategory;
      if (!catOk) return false;
      const authorUid = v.authorUid || v.technicianId;
      if (feedMode === 'following') {
        const isMine = Boolean(currentUser && authorUid === currentUser.uid);
        if (!followedIds.has(authorUid) && !isMine) return false;
      }
      if (!q) return true;
      return (
        v.title.toLowerCase().includes(q) ||
        v.authorName.toLowerCase().includes(q) ||
        v.city.toLowerCase().includes(q) ||
        v.category.toLowerCase().includes(q) ||
        v.summary.toLowerCase().includes(q)
      );
    });
  }, [allVideos, selectedCategory, feedMode, feedSearch, followedIds, currentUser]);

  const filteredVideoItems = useMemo(
    () => filteredVideos.filter((v) => Boolean(sanitizeMediaUrl(v.videoUrl))),
    [filteredVideos]
  );

  const videoIndexById = useMemo(() => {
    const map = new Map<string, number>();
    filteredVideoItems.forEach((v, idx) => map.set(v.id, idx));
    return map;
  }, [filteredVideoItems]);

  const activeFeedAnchorPos = useMemo(() => {
    if (filteredVideoItems.length === 0) return 0;
    if (activeFeedVideoId && videoIndexById.has(activeFeedVideoId)) {
      return videoIndexById.get(activeFeedVideoId) ?? 0;
    }
    return 0;
  }, [activeFeedVideoId, filteredVideoItems.length, videoIndexById]);

  const markVideoReady = useCallback((videoId: string) => {
    setReadyVideoIds((prev) => {
      if (prev.has(videoId)) return prev;
      const next = new Set(prev);
      next.add(videoId);
      return next;
    });
  }, []);

  // Preconnect video CDN origins immediately so first frame request skips DNS/TLS handshake
  useEffect(() => {
    if (filteredVideoItems.length === 0) return;
    warmMediaOrigins(
      filteredVideoItems.slice(0, 8).flatMap((v) => [v.videoUrl, v.thumbnailUrl])
    );
  }, [filteredVideoItems]);

  // Fast fallback timer so upcoming video prewarming unlocks quickly after playback starts
  useEffect(() => {
    setPreloadUnlocked(false);
    const t = window.setTimeout(() => setPreloadUnlocked(true), 1400);
    return () => {
      window.clearTimeout(t);
    };
  }, [activeFeedAnchorPos, activeSlideIndex, playerOpenIndex]);

  // Warm upcoming feed video heads + poster thumbnails sequentially once active video is playing smoothly
  useEffect(() => {
    if (playerOpenIndex !== null || filteredVideoItems.length === 0) return;
    const activeFeedVideo = filteredVideoItems[activeFeedAnchorPos];
    const anchorReady =
      !activeFeedVideo ||
      readyVideoIds.has(activeFeedVideo.id) ||
      preloadUnlocked;
    if (!anchorReady) return;

    const upcoming = filteredVideoItems.slice(activeFeedAnchorPos + 1, activeFeedAnchorPos + 3);
    if (upcoming.length > 0) {
      warmUpcomingVideos(
        upcoming.map((v) => ({ videoUrl: v.videoUrl, posterUrl: v.thumbnailUrl }))
      );
    }
  }, [playerOpenIndex, filteredVideoItems, activeFeedAnchorPos, readyVideoIds, preloadUnlocked]);

  const commentsByVideoId = useMemo(() => {
    const map: Record<string, VideoComment[]> = {};
    const seenIdsByVideo: Record<string, Set<string>> = {};

    const pushComment = (c: VideoComment) => {
      if (!map[c.videoId]) {
        map[c.videoId] = [];
        seenIdsByVideo[c.videoId] = new Set();
      }
      if (!seenIdsByVideo[c.videoId].has(c.id)) {
        seenIdsByVideo[c.videoId].add(c.id);
        map[c.videoId].push(c);
      }
    };

    for (const c of scopedComments) pushComment(c);
    for (const c of videoComments) pushComment(c);
    return map;
  }, [scopedComments, videoComments]);

  const likesCountByVideoId = useMemo(() => {
    const map: Record<string, number> = {};
    for (const l of videoLikes) {
      map[l.videoId] = (map[l.videoId] || 0) + 1;
    }
    for (const [vid, counts] of Object.entries(serverCountsByVideoId)) {
      map[vid] = Math.max(counts.likes, map[vid] || 0);
    }
    return map;
  }, [videoLikes, serverCountsByVideoId]);

  const commentsCountByVideoId = useMemo(() => {
    const map: Record<string, number> = {};
    for (const [vid, list] of Object.entries(commentsByVideoId)) {
      map[vid] = list.length;
    }
    for (const [vid, counts] of Object.entries(serverCountsByVideoId)) {
      map[vid] = Math.max(counts.comments, map[vid] || 0);
    }
    return map;
  }, [commentsByVideoId, serverCountsByVideoId]);

  const myLikedVideoIds = useMemo(() => {
    if (propMyLikedVideoIds) return propMyLikedVideoIds;
    const set = new Set<string>();
    if (!currentUser) return set;
    for (const l of videoLikes) {
      if (l.userUid === currentUser.uid) set.add(l.videoId);
    }
    return set;
  }, [propMyLikedVideoIds, videoLikes, currentUser]);

  const authorPublishedVideos = useMemo(() => {
    if (!authorModal) return [];
    return allVideos.filter((v) => (v.authorUid || v.technicianId) === authorModal.uid);
  }, [allVideos, authorModal]);

  // Scroll fullscreen feed directly to clicked video before first paint/observer tick
  useLayoutEffect(() => {
    if (playerOpenIndex === null) return;
    ignoreVisibilityUntilRef.current = Date.now() + 260;
    setActiveSlideIndex(playerOpenIndex);
    setPausedByTap({});
    const container = feedContainerRef.current;
    if (container) {
      container.scrollTop = playerOpenIndex * container.clientHeight;
    }
  }, [playerOpenIndex]);

  const handleToggleAudio = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    const activeVideo = filteredVideos[activeSlideIndex];
    const el = activeVideo ? videoRefs.current[activeVideo.id] : null;
    if (el) {
      el.muted = nextMuted;
      el.volume = 1;
      if (!nextMuted && el.paused && !pausedByTap[activeVideo.id]) {
        el.play().catch(() => {});
      }
    }
  };

  const openVideoAt = (idx: number) => {
    setMuted(false);
    setPlayerOpenIndex(idx);
  };

  // Record unique view per video per session & prefetch upcoming slides sequentially
  useEffect(() => {
    if (playerOpenIndex === null) return;
    const currentVid = filteredVideos[activeSlideIndex];
    if (!currentVid) return;
    if (!viewedSessionRef.current.has(currentVid.id)) {
      viewedSessionRef.current.add(currentVid.id);
      void onRecordView(currentVid.id);
    }

    const currentHasVideo = Boolean(sanitizeMediaUrl(currentVid.videoUrl));
    const currentReady =
      !currentHasVideo ||
      readyVideoIds.has(currentVid.id) ||
      preloadUnlocked;
    if (!currentReady) return;

    const upcoming = filteredVideos.slice(activeSlideIndex + 1, activeSlideIndex + 3);
    if (upcoming.length > 0) {
      warmUpcomingVideos(
        upcoming.map((v) => ({ videoUrl: v.videoUrl, posterUrl: v.thumbnailUrl }))
      );
    }
  }, [playerOpenIndex, activeSlideIndex, filteredVideos, onRecordView, readyVideoIds, preloadUnlocked]);

  const handleFastDownload = async (video: VideoPost) => {
    if (downloadPctById[video.id] !== undefined) return;
    const safeVideoUrl = sanitizeMediaUrl(video.videoUrl);
    const safePhotoUrls = (video.photoUrls || []).map((u) => sanitizeMediaUrl(u)).filter(Boolean);

    if (safeVideoUrl) {
      setDownloadPctById((prev) => ({ ...prev, [video.id]: 1 }));
      try {
        await fastDownloadMedia(
          safeVideoUrl,
          video.title,
          (pct) => {
            setDownloadPctById((prev) => ({ ...prev, [video.id]: pct }));
          },
          { mediaKind: 'video' }
        );
        onNotify('Vidéo enregistrée dans vos téléchargements !');
      } catch (err) {
        onNotify(
          err instanceof Error && err.message
            ? err.message
            : 'Erreur lors du téléchargement de la vidéo.'
        );
      } finally {
        setDownloadPctById((prev) => {
          const next = { ...prev };
          delete next[video.id];
          return next;
        });
      }
      return;
    }

    if (safePhotoUrls.length > 0) {
      setDownloadPctById((prev) => ({ ...prev, [video.id]: 1 }));
      try {
        for (let i = 0; i < safePhotoUrls.length; i += 1) {
          const photoUrl = safePhotoUrls[i];
          const photoName =
            safePhotoUrls.length > 1 ? `${video.title}-photo-${i + 1}` : video.title;
          await fastDownloadMedia(
            photoUrl,
            photoName,
            (pct) => {
              const overall = Math.round(((i + pct / 100) / safePhotoUrls.length) * 100);
              setDownloadPctById((prev) => ({ ...prev, [video.id]: Math.max(1, overall) }));
            },
            { mediaKind: 'image' }
          );
        }
        onNotify(
          safePhotoUrls.length > 1
            ? `${safePhotoUrls.length} photos enregistrées dans vos téléchargements !`
            : 'Photo enregistrée dans vos téléchargements !'
        );
      } catch (err) {
        onNotify(
          err instanceof Error && err.message
            ? err.message
            : 'Erreur lors du téléchargement de la photo.'
        );
      } finally {
        setDownloadPctById((prev) => {
          const next = { ...prev };
          delete next[video.id];
          return next;
        });
      }
    }
  };

  const handleFeedScroll = () => {
    const container = feedContainerRef.current;
    if (!container || container.clientHeight === 0) return;
    const nextIdx = Math.round(container.scrollTop / container.clientHeight);
    const distFromSnap = Math.abs(container.scrollTop - nextIdx * container.clientHeight);
    if (
      distFromSnap < container.clientHeight * 0.25 &&
      nextIdx !== activeSlideIndex &&
      nextIdx >= 0 &&
      nextIdx < filteredVideos.length
    ) {
      setActiveSlideIndex(nextIdx);
    }
  };

  const scrollToSlide = (targetIdx: number) => {
    const container = feedContainerRef.current;
    if (!container) return;
    const clamped = Math.max(0, Math.min(filteredVideos.length - 1, targetIdx));
    container.scrollTo({
      top: clamped * container.clientHeight,
      behavior: 'smooth',
    });
    setActiveSlideIndex(clamped);
  };

  const openAuthorProfile = (video: VideoPost) => {
    const uid = video.authorUid || video.technicianId;
    if (onOpenProfile) {
      onOpenProfile({
        uid,
        name: video.authorName,
        avatarUrl: video.authorAvatarUrl,
        whatsappPhone: video.whatsappPhone,
        city: video.city,
        specialty: video.category,
      });
      return;
    }
    setAuthorModal({
      uid,
      name: video.authorName,
      avatarUrl: video.authorAvatarUrl,
      whatsappPhone: video.whatsappPhone,
      city: video.city,
      category: video.category,
    });
  };

  const openSpecificVideoFromAuthor = (video: VideoPost) => {
    setAuthorModal(null);
    let targetIdx = filteredVideos.findIndex((v) => v.id === video.id);
    if (targetIdx === -1) {
      setSelectedCategory('Toutes');
      targetIdx = allVideos.findIndex((v) => v.id === video.id);
    }
    if (targetIdx >= 0) {
      openVideoAt(targetIdx);
    }
  };

  const handleShareVideo = async (video: VideoPost) => {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin.replace(/^http:\/\//i, (match) =>
            window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
              ? match
              : 'https://'
          )
        : 'https://ais-pre-l5omwnwee45oxoiog7cmlh-1019905571467.europe-west2.run.app';
    const shareUrl = `${origin}/?tab=videos&video=${encodeURIComponent(video.id)}`;
    const shareText = `${video.title} — par ${video.authorName} sur FJ Cameroun (${video.city})`;
    if (navigator.share) {
      try {
        await navigator.share({ title: video.title, text: shareText, url: shareUrl });
        void onRecordShare(video.id);
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    const copied = await copyTextToClipboard(`${shareText} ${shareUrl}`);
    if (copied) {
      void onRecordShare(video.id);
      onNotify('Lien de la publication copié pour partage !');
    } else {
      onNotify('Utilisez WhatsApp pour partager cette publication.');
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentsVideoId) return;
    if (!currentUser) {
      onRequestAuth();
      return;
    }
    const spamErr = checkFormAntiSpam('video-comment', commentHoneypot, 3000, false);
    if (spamErr) {
      setCommentErrorMsg(spamErr);
      return;
    }
    const clean = commentDraft.trim();
    const textErr = validateTextRange(clean, 'Votre commentaire', 2, 400);
    if (textErr) {
      setCommentErrorMsg(textErr);
      return;
    }
    stampFormAntiSpam('video-comment');
    setCommentErrorMsg('');

    const rawAuthor = (userAccount?.displayName || currentUser.displayName || 'Membre FJ')
      .trim()
      .slice(0, 80);
    const authorName = rawAuthor.length >= 2 ? rawAuthor : 'Membre FJ';
    const authorAvatarUrl = sanitizeMediaUrl(
      userAccount?.avatarUrl || currentUser.photoURL || ''
    ).slice(0, 1000);

    setPostingComment(true);
    try {
      const targetVideo = remoteVideos.find((v) => v.id === commentsVideoId);
      const created = await createSupabaseVideoComment({
        videoId: commentsVideoId,
        authorUid: currentUser.uid,
        authorName,
        authorAvatarUrl,
        text: clean.slice(0, 400),
        videoAuthorUid: targetVideo?.authorUid,
        videoTitle: targetVideo?.title,
      });
      setScopedComments((prev) => [created, ...prev]);
      if (targetVideo?.authorUid && targetVideo.authorUid !== currentUser.uid) {
        dispatchBackgroundPushNotification(currentUser, {
          recipientUid: targetVideo.authorUid,
          type: 'video_comment',
          title: `${authorName} a commenté votre publication`,
          body: clean.slice(0, 220),
          relatedId: commentsVideoId,
          senderName: authorName,
          url: `/?tab=videos&video=${encodeURIComponent(commentsVideoId)}`,
        });
      }
      setServerCountsByVideoId((prev) => ({
        ...prev,
        [commentsVideoId]: {
          likes: prev[commentsVideoId]?.likes ?? 0,
          comments: (prev[commentsVideoId]?.comments ?? 0) + 1,
        },
      }));
      setCommentDraft('');
      onNotify('Commentaire publié !');
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Impossible de publier le commentaire pour le moment.'
      );
    } finally {
      setPostingComment(false);
    }
  };

  const handleToggleInlineComments = (videoId: string) => {
    setExpandedCommentsById((prev) => {
      const nextOpen = !prev[videoId];
      if (nextOpen) {
        setScopedInlineVideoId(videoId);
      }
      return { ...prev, [videoId]: nextOpen };
    });
  };

  const handlePostInlineComment = async (e: React.FormEvent, videoId: string) => {
    e.preventDefault();
    if (!currentUser) {
      onRequestAuth();
      return;
    }
    const spamErr = checkFormAntiSpam('video-comment', '', 1500, false);
    if (spamErr) {
      onNotify(spamErr);
      return;
    }
    const clean = (inlineCommentDraftById[videoId] || '').trim();
    const textErr = validateTextRange(clean, 'Votre commentaire', 1, 400);
    if (textErr) {
      onNotify(textErr);
      return;
    }
    stampFormAntiSpam('video-comment');

    const rawAuthor = (userAccount?.displayName || currentUser.displayName || 'Membre FJ')
      .trim()
      .slice(0, 80);
    const authorName = rawAuthor.length >= 2 ? rawAuthor : 'Membre FJ';
    const authorAvatarUrl = sanitizeMediaUrl(
      userAccount?.avatarUrl || currentUser.photoURL || ''
    ).slice(0, 1000);

    setPostingInlineId(videoId);
    try {
      const targetVideo = remoteVideos.find((v) => v.id === videoId);
      const created = await createSupabaseVideoComment({
        videoId,
        authorUid: currentUser.uid,
        authorName,
        authorAvatarUrl,
        text: clean.slice(0, 400),
        videoAuthorUid: targetVideo?.authorUid,
        videoTitle: targetVideo?.title,
      });
      if (scopedInlineVideoId === videoId) {
        setScopedComments((prev) => [created, ...prev]);
      }
      if (targetVideo?.authorUid && targetVideo.authorUid !== currentUser.uid) {
        dispatchBackgroundPushNotification(currentUser, {
          recipientUid: targetVideo.authorUid,
          type: 'video_comment',
          title: `${authorName} a commenté votre publication`,
          body: clean.slice(0, 220),
          relatedId: videoId,
          senderName: authorName,
          url: `/?tab=videos&video=${encodeURIComponent(videoId)}`,
        });
      }
      setServerCountsByVideoId((prev) => ({
        ...prev,
        [videoId]: {
          likes: prev[videoId]?.likes ?? 0,
          comments: (prev[videoId]?.comments ?? 0) + 1,
        },
      }));
      setInlineCommentDraftById((prev) => ({ ...prev, [videoId]: '' }));
      setExpandedCommentsById((prev) => ({ ...prev, [videoId]: true }));
      setScopedInlineVideoId(videoId);
      onNotify('Commentaire publié !');
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Impossible de publier le commentaire pour le moment.'
      );
    } finally {
      setPostingInlineId(null);
    }
  };

  const clearVideoSelection = (notifyCancel = false) => {
    videoSelectionTokenRef.current += 1;
    videoPreuploadRef.current?.abort();
    videoPreuploadRef.current = null;
    if (preparedVideo) {
      URL.revokeObjectURL(preparedVideo.previewUrl);
      URL.revokeObjectURL(preparedVideo.thumbnailPreviewUrl);
    }
    setPreparingVideo(false);
    setPreparedVideo(null);
    setMediaStatus('');
    setUploadPercent(null);
    if (notifyCancel) {
      onNotify("Envoi de la vidéo annulé.");
    }
  };

  const clearPhotosSelection = () => {
    preparedPhotos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    setPreparedPhotos([]);
  };

  const removePreparedPhoto = (idx: number) => {
    setPreparedPhotos((prev) => {
      const target = prev[idx];
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const handlePhotoFilesChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;

    setErrorMsg('');
    const remainingSlots = MAX_POST_PHOTOS - preparedPhotos.length;
    if (remainingSlots <= 0) {
      setErrorMsg(`Maximum ${MAX_POST_PHOTOS} photos par publication.`);
      onNotify(`Maximum ${MAX_POST_PHOTOS} photos par publication.`);
      return;
    }

    const acceptedFiles = files.slice(0, remainingSlots);
    if (files.length > remainingSlots) {
      onNotify(
        `Maximum ${MAX_POST_PHOTOS} photos par publication : ${remainingSlots} photo${remainingSlots > 1 ? 's' : ''} ajoutée${remainingSlots > 1 ? 's' : ''}.`
      );
    }

    setPreparingPhotos(true);
    try {
      const compressedList = await Promise.all(
        acceptedFiles.map((file) =>
          compressImageFile(file, { maxDimension: 1440, quality: 0.82 })
        )
      );
      setPreparedPhotos((prev) => {
        const merged = [...prev, ...compressedList];
        if (merged.length > MAX_POST_PHOTOS) {
          merged.slice(MAX_POST_PHOTOS).forEach((extra) => URL.revokeObjectURL(extra.previewUrl));
        }
        return merged.slice(0, MAX_POST_PHOTOS);
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Impossible de préparer une ou plusieurs photos.'
      );
    } finally {
      setPreparingPhotos(false);
    }
  };

  const handleVideoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    clearVideoSelection(false);
    const token = ++videoSelectionTokenRef.current;
    setPreparingVideo(true);
    setMediaStatus('Vérification de la durée (max 30 s)...');

    try {
      const result = await inspectAndPrepareVideo(
        file,
        MAX_VIDEO_DURATION_SECONDS,
        (status) => {
          if (videoSelectionTokenRef.current === token) setMediaStatus(status);
        }
      );
      if (videoSelectionTokenRef.current !== token) {
        URL.revokeObjectURL(result.previewUrl);
        URL.revokeObjectURL(result.thumbnailPreviewUrl);
        return;
      }
      setPreparingVideo(false);
      setPreparedVideo(result);
      setDuration(result.durationLabel);

      if (currentUser) {
        setUploadPercent(0);
        setMediaStatus(
          `Compression 720p & envoi · ${result.durationLabel} (${formatFileSize(result.videoBlob.size)})`
        );
        const controller = startPreparedVideoPreupload(
          result,
          (pct) => {
            if (videoSelectionTokenRef.current === token) setUploadPercent(pct);
          },
          (status) => {
            if (videoSelectionTokenRef.current === token) setMediaStatus(status);
          },
          'posts'
        );
        videoPreuploadRef.current = controller;
        controller.promise
          .then((uploaded) => {
            if (videoSelectionTokenRef.current === token && videoPreuploadRef.current === controller) {
              setUploadPercent(100);
              const sizeLabel =
                uploaded.wasCompressed && uploaded.finalSizeBytes < result.originalSizeBytes
                  ? `${formatFileSize(result.originalSizeBytes)} → ${formatFileSize(uploaded.finalSizeBytes)}`
                  : formatFileSize(uploaded.finalSizeBytes);
              setMediaStatus(`Vidéo prête · ${result.durationLabel} (${sizeLabel})`);
            }
          })
          .catch((err) => {
            if (
              videoSelectionTokenRef.current === token &&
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
                  `Vidéo prête à envoyer · ${result.durationLabel} (${formatFileSize(result.videoBlob.size)})`
                );
              }
              setUploadPercent(null);
            }
          });
      } else {
        setMediaStatus(
          `Vidéo prête · ${result.durationLabel} (${formatFileSize(result.videoBlob.size)})`
        );
      }
    } catch (err) {
      if (videoSelectionTokenRef.current === token) {
        const msg = err instanceof Error ? err.message : 'Erreur lors de la préparation vidéo.';
        setPreparingVideo(false);
        setPreparedVideo(null);
        setUploadPercent(null);
        setErrorMsg(msg);
        setMediaStatus('');
        onNotify(msg);
      }
    }
  };

  const handlePublishVideo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequestAuth();
      return;
    }

    const spamErr = checkFormAntiSpam('publish-video', publishHoneypot, 2000, false);
    if (spamErr) {
      setErrorMsg(spamErr);
      return;
    }

    if (publishMode === 'text') {
      const textErr = validateTextRange(summary.trim(), 'Votre message', 2, 1500);
      if (textErr) {
        setErrorMsg(textErr);
        return;
      }
    } else if (publishMode === 'photos') {
      if (preparingPhotos) {
        setErrorMsg('Compression des photos en cours, patientez une seconde...');
        return;
      }
      if (preparedPhotos.length === 0) {
        setErrorMsg('Ajoutez au moins 1 photo de réalisation chantier ou matériel (max 5).');
        return;
      }
      if (preparedPhotos.length > MAX_POST_PHOTOS) {
        setErrorMsg(`Maximum ${MAX_POST_PHOTOS} photos par publication.`);
        return;
      }
    } else if (!preparedVideo) {
      setErrorMsg('Veuillez sélectionner une vidéo valide (max 30 s) avant de publier.');
      return;
    }

    const safeCity =
      city && city.trim().length >= 2 && city !== 'Toutes les villes' ? city.trim().slice(0, 50) : 'Bertoua';
    const safeCategory =
      category && category.trim().length >= 2 ? category.trim().slice(0, 50) : 'Électricité';

    const rawTitle = title.trim();
    if (rawTitle.length > 0) {
      const titleErr = validateTextRange(rawTitle, 'Le titre', 2, 120);
      if (titleErr) {
        setErrorMsg(titleErr);
        return;
      }
    }
    const defaultTitle =
      publishMode === 'text'
        ? `Publication ${safeCategory} · ${safeCity}`
        : publishMode === 'photos'
          ? `${photoPostKind === 'materiel' ? 'Matériel & outillage' : 'Réalisation chantier'} · ${safeCategory}`
          : `Démonstration ${safeCategory} · ${safeCity}`;
    const cleanTitle = (rawTitle || defaultTitle).slice(0, 120);

    const cleanWhatsapp = whatsappPhone.trim();
    const phoneErr = validateCameroonPhone(cleanWhatsapp, false);
    if (phoneErr) {
      setErrorMsg(phoneErr);
      return;
    }

    const cleanSummary = summary.trim().slice(0, 1500);
    const parsedSteps = stepsText
      .split('\n')
      .map((s) => s.trim().slice(0, 160))
      .filter(Boolean)
      .slice(0, 6);

    const rawAuthorName = (userAccount?.displayName || currentUser.displayName || 'Technicien FJ')
      .trim()
      .slice(0, 80);
    const authorName = rawAuthorName.length >= 2 ? rawAuthorName : 'Technicien FJ';
    const authorAvatarUrl = sanitizeMediaUrl(
      userAccount?.avatarUrl || currentUser.photoURL || ''
    ).slice(0, 1000);

    stampFormAntiSpam('publish-video');

    if (publishMode === 'text') {
      const chosenBg = textBackground || 'plain';
      setTitle('');
      setSummary('');
      setStepsText('');
      setTextBackground('plain');
      setErrorMsg('');
      setSelectedCategory('Toutes');
      setPublishOpen(false);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }

      trackAnalyticsEvent('profile_publish', {
        kind: 'text',
        city: safeCity,
        category: safeCategory,
      });
      onStartBackgroundPublish({
        title: cleanTitle,
        category: safeCategory,
        city: safeCity,
        whatsappPhone: cleanWhatsapp.slice(0, 30),
        duration: 'Texte',
        summary: cleanSummary,
        steps: parsedSteps,
        accentColor: chosenBg,
        authorUid: currentUser.uid,
        authorName,
        authorAvatarUrl,
        mediaType: 'text',
        postKind: 'text',
        preparedPhotos: [],
        preparedVideo: null,
        preuploadController: null,
      });
      return;
    }

    if (publishMode === 'photos') {
      const handedOffPhotos = preparedPhotos.slice(0, MAX_POST_PHOTOS);
      preparedPhotosRef.current = [];
      handedOffPhotos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      setPreparedPhotos([]);
      setTitle('');
      setSummary('');
      setStepsText('');
      setErrorMsg('');
      setSelectedCategory('Toutes');
      setPublishOpen(false);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }

      trackAnalyticsEvent('profile_publish', {
        kind: photoPostKind,
        city: safeCity,
        category: safeCategory,
      });
      onStartBackgroundPublish({
        title: cleanTitle,
        category: safeCategory,
        city: safeCity,
        whatsappPhone: cleanWhatsapp.slice(0, 30),
        duration: `${handedOffPhotos.length} photo${handedOffPhotos.length > 1 ? 's' : ''}`,
        summary: cleanSummary,
        steps: parsedSteps,
        accentColor,
        authorUid: currentUser.uid,
        authorName,
        authorAvatarUrl,
        mediaType: 'photos',
        postKind: photoPostKind,
        preparedPhotos: handedOffPhotos,
        preparedVideo: null,
        preuploadController: null,
      });
      return;
    }

    const handedOffPrepared = preparedVideo!;
    const handedOffPreupload = videoPreuploadRef.current;

    // Detach ownership BEFORE resetting local UI state so unmount does NOT abort the active upload
    videoPreuploadRef.current = null;
    preparedVideoRef.current = null;

    if (handedOffPrepared) {
      URL.revokeObjectURL(handedOffPrepared.previewUrl);
      URL.revokeObjectURL(handedOffPrepared.thumbnailPreviewUrl);
    }

    setPreparedVideo(null);
    setMediaStatus('');
    setUploadPercent(null);
    setTitle('');
    setSummary('');
    setStepsText('');
    setErrorMsg('');
    setSelectedCategory('Toutes');
    setPublishOpen(false);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    trackAnalyticsEvent('profile_publish', { kind: 'video', city: safeCity, category: safeCategory });
    onStartBackgroundPublish({
      title: cleanTitle,
      category: safeCategory,
      city: safeCity,
      whatsappPhone: cleanWhatsapp.slice(0, 30),
      duration: (handedOffPrepared.durationLabel || duration.trim() || '00:30').slice(0, 15),
      summary: cleanSummary,
      steps: parsedSteps,
      accentColor,
      authorUid: currentUser.uid,
      authorName,
      authorAvatarUrl,
      mediaType: 'video',
      postKind: 'video',
      preparedVideo: handedOffPrepared,
      preuploadController: handedOffPreupload,
    });
  };

  const currentUserDisplayName = (
    userAccount?.displayName ||
    currentUser?.displayName ||
    'Technicien FJ'
  ).trim();
  const currentUserFirstName = currentUserDisplayName.split(/\s+/)[0] || 'Technicien';
  const currentUserAvatarUrl = sanitizeMediaUrl(
    userAccount?.avatarUrl || currentUser?.photoURL || ''
  );

  const suggestedTechnicians = useMemo(() => {
    return allTechnicians
      .filter((t) => !currentUser || t.uid !== currentUser.uid)
      .slice(0, 8);
  }, [allTechnicians, currentUser]);

  const handleOpenPublishText = () => {
    setQuickCreateOpen(false);
    setErrorMsg('');
    setAdvancedOptionsOpen(false);
    setPublishMode('text');
    setPublishOpen(true);
  };

  const handleOpenPublishVideo = () => {
    setQuickCreateOpen(false);
    setErrorMsg('');
    setAdvancedOptionsOpen(false);
    setPublishMode('video');
    setPublishOpen(true);
  };

  const handleOpenPublishPhotos = (kind: 'chantier' | 'materiel' = 'chantier') => {
    setQuickCreateOpen(false);
    setErrorMsg('');
    setAdvancedOptionsOpen(false);
    setPublishMode('photos');
    setPhotoPostKind(kind);
    setPublishOpen(true);
  };

  const handleOpenCreateStoryAction = () => {
    setQuickCreateOpen(false);
    if (onOpenCreateStory) {
      onOpenCreateStory();
    } else {
      setPublishOpen(true);
    }
  };

  const openPostLightbox = (video: VideoPost, initialIndex = 0) => {
    const safeUrls = (video.photoUrls || []).map(sanitizeMediaUrl).filter(Boolean).slice(0, MAX_POST_PHOTOS);
    if (safeUrls.length === 0) return;
    if (!viewedSessionRef.current.has(video.id)) {
      viewedSessionRef.current.add(video.id);
      void onRecordView(video.id);
    }
    if (onOpenPhotos) {
      onOpenPhotos(
        safeUrls.map((url) => ({
          url,
          caption: `${video.title} — ${video.authorName} (${video.city})`,
        })),
        initialIndex
      );
    }
  };

  const renderPostCard = (video: VideoPost, idx: number) => {
    const authorUid = video.authorUid || video.technicianId;
    const isOwnVideo = Boolean(currentUser && authorUid === currentUser.uid);
    const isFollowed = followedIds.has(authorUid);
    const isLiked = myLikedVideoIds.has(video.id);
    const likesCount = likesCountByVideoId[video.id] || 0;
    const postComments = commentsByVideoId[video.id] || [];
    const commentCount = Math.max(commentsCountByVideoId[video.id] || 0, postComments.length);
    const sharesCount = video.sharesCount || 0;
    const hasVideoMedia = Boolean(sanitizeMediaUrl(video.videoUrl));
    const safePhotoUrls = (video.photoUrls || [])
      .map((u) => sanitizeMediaUrl(u))
      .filter(Boolean)
      .slice(0, MAX_POST_PHOTOS);
    const hasPhotoMedia = !hasVideoMedia && safePhotoUrls.length > 0;
    const isTextOnlyPost = !hasVideoMedia && !hasPhotoMedia;
    const postKindLabel =
      video.postKind === 'materiel'
        ? 'Matériel'
        : video.postKind === 'chantier' || hasPhotoMedia
          ? 'Réalisation chantier'
          : null;
    const isAutoTextTitle =
      isTextOnlyPost &&
      /^Publication\s+/i.test(video.title) &&
      Boolean(video.summary.trim());
    const isAutoVideoTitle =
      hasVideoMedia &&
      /^Démonstration\s+.+\s+·\s+/i.test(video.title) &&
      Boolean(video.summary.trim());
    const isColoredTextCard =
      isTextOnlyPost &&
      video.mediaType === 'text' &&
      video.accentColor !== 'plain' &&
      video.accentColor !== '#FFFFFF' &&
      video.summary.trim().length > 0 &&
      video.summary.trim().length <= 280 &&
      video.steps.length === 0 &&
      isAutoTextTitle;
    const isInlineUnmuted = inlineUnmutedId === video.id;
    const isInlinePaused = Boolean(inlinePausedById[video.id]);
    const isSummaryExpanded = Boolean(expandedSummaryById[video.id]);
    const isCommentsExpanded = Boolean(expandedCommentsById[video.id]);
    const visibleComments = isCommentsExpanded ? postComments : postComments.slice(0, 2);
    const waHref = buildWhatsAppUrl(
      video.whatsappPhone,
      `Bonjour ${video.authorName}, j'ai vu votre publication « ${video.title} » sur FJ Cameroun.`
    );

    return (
      <article
        key={video.id}
        className="bg-white border border-slate-200 shadow-xs dark:shadow-none dark:bg-[#122449] dark:border-white/10 rounded-2xl overflow-hidden"
      >
        {/* Facebook-style Post Header */}
        <div className="px-4 pt-3.5 pb-2.5 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => openAuthorProfile(video)}
              className="shrink-0 cursor-pointer rounded-full hover:opacity-90 transition-opacity"
              aria-label={`Voir le profil et les publications de ${video.authorName}`}
            >
              <StoryAvatarVisual
                name={video.authorName}
                avatarUrl={video.authorAvatarUrl}
                size="sm"
              />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => openAuthorProfile(video)}
                  className="text-[15px] font-bold text-slate-900 dark:text-white hover:underline truncate cursor-pointer text-left"
                >
                  {video.authorName}
                </button>
                {!isOwnVideo && (
                  <>
                    <span aria-hidden="true" className="text-slate-400 text-xs">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onToggleFollow(authorUid, video.authorName, video.authorAvatarUrl)
                      }
                      className={`text-xs font-bold cursor-pointer transition-colors ${
                        isFollowed
                          ? 'text-emerald-600 dark:text-emerald-300'
                          : 'text-[#2563EB] hover:text-blue-700 dark:text-[#60A5FA]'
                      }`}
                    >
                      {isFollowed ? 'Abonné' : 'Suivre'}
                    </button>
                  </>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-300 truncate">
                {formatRelativeTimeFr(video.createdAt)} · {video.city} · {video.category}
                {postKindLabel ? ` · ${postKindLabel}` : ''}
              </p>
            </div>
          </div>

          {(hasVideoMedia || hasPhotoMedia) && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={downloadPctById[video.id] !== undefined}
                onClick={() => handleFastDownload(video)}
                className="min-h-[36px] min-w-[36px] px-2 rounded-full hover:bg-slate-100 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-70"
                title={
                  hasPhotoMedia
                    ? safePhotoUrls.length > 1
                      ? 'Télécharger les photos'
                      : 'Télécharger cette photo'
                    : 'Télécharger cette vidéo'
                }
                aria-label={hasPhotoMedia ? 'Télécharger la photo' : 'Télécharger cette vidéo'}
              >
                <Download className="w-4 h-4" />
                {downloadPctById[video.id] !== undefined && (
                  <span className="tabular-nums text-[11px]">{downloadPctById[video.id]}%</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (hasPhotoMedia) openPostLightbox(video, 0);
                  else openVideoAt(idx);
                }}
                className="min-h-[36px] min-w-[36px] rounded-full hover:bg-slate-100 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
                title={hasPhotoMedia ? 'Agrandir les photos' : 'Lire en mode Reels plein écran'}
                aria-label="Ouvrir en plein écran"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Post Text Content (skipped above colored status card to avoid duplication) */}
        {!isColoredTextCard && (
          <div className={`px-4 ${isTextOnlyPost ? 'pb-4' : 'pb-3'} space-y-1.5`}>
            {!isAutoTextTitle && !isAutoVideoTitle && (
              <h3 className="text-[15px] font-bold text-slate-900 dark:text-white leading-snug">
                {video.title}
              </h3>
            )}
            {video.summary && (
              <div>
                <p
                  className={`${
                    isTextOnlyPost
                      ? video.summary.length <= 140 && isAutoTextTitle
                        ? 'text-[17px] sm:text-[18px] text-slate-900 dark:text-white leading-relaxed whitespace-pre-line'
                        : 'text-[15px] text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-line'
                      : 'text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line'
                  } ${
                    isSummaryExpanded
                      ? ''
                      : isTextOnlyPost
                        ? 'line-clamp-6'
                        : 'line-clamp-3'
                  }`}
                >
                  {video.summary}
                </p>
                {video.summary.length > (isTextOnlyPost ? 320 : 130) && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedSummaryById((prev) => ({ ...prev, [video.id]: !prev[video.id] }))
                    }
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-300 dark:hover:text-white mt-0.5 cursor-pointer"
                  >
                    {isSummaryExpanded ? 'Voir moins' : 'Voir plus'}
                  </button>
                )}
              </div>
            )}
            {video.steps.length > 0 && (
              <ul className="pt-1 space-y-0.5 text-xs text-slate-600 dark:text-slate-300 list-disc list-inside">
                {video.steps.slice(0, isSummaryExpanded ? 6 : 3).map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Full-bleed Facebook Feed Media (Video OR 1-5 Photo Collage) */}
        {hasVideoMedia ? (
          <div
            className="relative w-full bg-black overflow-hidden cursor-pointer select-none"
            onClick={() => {
              if (!isInlineUnmuted) {
                setInlineUnmutedId(video.id);
                setInlinePausedById((prev) => ({ ...prev, [video.id]: false }));
              } else {
                setInlinePausedById((prev) => ({ ...prev, [video.id]: !prev[video.id] }));
              }
            }}
          >
            <OptimizedVideo
              src={video.videoUrl}
              poster={video.thumbnailUrl}
              controls={false}
              muted={!isInlineUnmuted}
              loop
              playsInline
              autoPlayWhenVisible
              forceAttachSrc={false}
              preloadMode={
                activeFeedVideoId === video.id && playerOpenIndex === null && !isInlinePaused
                  ? 'auto'
                  : 'metadata'
              }
              paused={playerOpenIndex !== null || isInlinePaused}
              threshold={0.65}
              rootMargin="450px 0px"
              releaseMargin="1100px 0px"
              skeletonLabel="Mise en tampon..."
              ariaLabel={`Vidéo : ${video.title}`}
              onVisibilityChange={(visible) => {
                if (visible) {
                  setActiveFeedVideoId(video.id);
                } else {
                  setActiveFeedVideoId((curr) => (curr === video.id ? null : curr));
                }
              }}
              onPlaybackReady={() => markVideoReady(video.id)}
              onAutoMute={() => {
                setInlineUnmutedId((curr) => (curr === video.id ? null : curr));
              }}
              containerClassName="relative w-full h-[320px] sm:h-[420px] bg-black"
              className="w-full h-full object-contain bg-black"
            />

            {isInlinePaused && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/25 pointer-events-none">
                <span className="w-14 h-14 rounded-full bg-black/70 border border-white/25 flex items-center justify-center text-white">
                  <Play className="w-6 h-6 fill-white ml-0.5" />
                </span>
              </div>
            )}

            <div className="absolute bottom-3 right-3 z-20 flex items-center gap-2 pointer-events-none">
              <span className="px-2 py-1 rounded-lg bg-black/70 text-white text-[11px] font-semibold tabular-nums">
                {video.duration}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (isInlineUnmuted) {
                    setInlineUnmutedId(null);
                  } else {
                    setInlineUnmutedId(video.id);
                    setInlinePausedById((prev) => ({ ...prev, [video.id]: false }));
                  }
                }}
                className="pointer-events-auto touch-manipulation w-10 h-10 rounded-full bg-black/75 hover:bg-black/90 border border-white/25 text-white flex items-center justify-center cursor-pointer shadow-md"
                aria-label={isInlineUnmuted ? 'Couper le son' : 'Activer le son'}
                title={isInlineUnmuted ? 'Couper le son' : 'Activer le son'}
              >
                {isInlineUnmuted ? (
                  <Volume2 className="w-4 h-4" />
                ) : (
                  <VolumeX className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openVideoAt(idx);
                }}
                className="pointer-events-auto touch-manipulation h-10 px-3 rounded-full bg-black/75 hover:bg-black/90 border border-white/25 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shadow-md"
                aria-label="Ouvrir en mode Reels"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Reels</span>
              </button>
            </div>
          </div>
        ) : hasPhotoMedia ? (
          <div className="w-full bg-slate-100 dark:bg-[#09152B] overflow-hidden">
            {safePhotoUrls.length === 1 && (
              <button
                type="button"
                onClick={() => openPostLightbox(video, 0)}
                className="w-full block overflow-hidden cursor-pointer group"
                aria-label={`Agrandir la photo de ${video.title}`}
              >
                <img
                  src={safePhotoUrls[0]}
                  alt={video.title}
                  loading="lazy"
                  decoding="async"
                  className="w-full max-h-[480px] object-cover group-hover:scale-[1.01] transition-transform duration-300"
                />
              </button>
            )}

            {safePhotoUrls.length === 2 && (
              <div className="grid grid-cols-2 gap-1">
                {safePhotoUrls.map((url, pIdx) => (
                  <button
                    key={`${url}-${pIdx}`}
                    type="button"
                    onClick={() => openPostLightbox(video, pIdx)}
                    className="h-[260px] sm:h-[320px] overflow-hidden cursor-pointer group"
                    aria-label={`Photo ${pIdx + 1} de ${video.title}`}
                  >
                    <img
                      src={url}
                      alt={`${video.title} (${pIdx + 1})`}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                    />
                  </button>
                ))}
              </div>
            )}

            {safePhotoUrls.length === 3 && (
              <div className="grid grid-cols-2 grid-rows-2 gap-1 h-[310px] sm:h-[380px]">
                <button
                  type="button"
                  onClick={() => openPostLightbox(video, 0)}
                  className="row-span-2 h-full overflow-hidden cursor-pointer group"
                  aria-label={`Photo 1 de ${video.title}`}
                >
                  <img
                    src={safePhotoUrls[0]}
                    alt={`${video.title} (1)`}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                  />
                </button>
                {safePhotoUrls.slice(1, 3).map((url, offset) => (
                  <button
                    key={`${url}-${offset + 1}`}
                    type="button"
                    onClick={() => openPostLightbox(video, offset + 1)}
                    className="h-full overflow-hidden cursor-pointer group"
                    aria-label={`Photo ${offset + 2} de ${video.title}`}
                  >
                    <img
                      src={url}
                      alt={`${video.title} (${offset + 2})`}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                    />
                  </button>
                ))}
              </div>
            )}

            {safePhotoUrls.length === 4 && (
              <div className="grid grid-cols-2 gap-1">
                {safePhotoUrls.map((url, pIdx) => (
                  <button
                    key={`${url}-${pIdx}`}
                    type="button"
                    onClick={() => openPostLightbox(video, pIdx)}
                    className="h-[180px] sm:h-[220px] overflow-hidden cursor-pointer group"
                    aria-label={`Photo ${pIdx + 1} de ${video.title}`}
                  >
                    <img
                      src={url}
                      alt={`${video.title} (${pIdx + 1})`}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                    />
                  </button>
                ))}
              </div>
            )}

            {safePhotoUrls.length >= 5 && (
              <div className="space-y-1">
                <div className="grid grid-cols-2 gap-1">
                  {safePhotoUrls.slice(0, 2).map((url, pIdx) => (
                    <button
                      key={`${url}-${pIdx}`}
                      type="button"
                      onClick={() => openPostLightbox(video, pIdx)}
                      className="h-[185px] sm:h-[225px] overflow-hidden cursor-pointer group"
                      aria-label={`Photo ${pIdx + 1} de ${video.title}`}
                    >
                      <img
                        src={url}
                        alt={`${video.title} (${pIdx + 1})`}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                      />
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {safePhotoUrls.slice(2, 5).map((url, offset) => (
                    <button
                      key={`${url}-${offset + 2}`}
                      type="button"
                      onClick={() => openPostLightbox(video, offset + 2)}
                      className="h-[135px] sm:h-[165px] overflow-hidden cursor-pointer group"
                      aria-label={`Photo ${offset + 3} de ${video.title}`}
                    >
                      <img
                        src={url}
                        alt={`${video.title} (${offset + 3})`}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : isColoredTextCard ? (
          <div
            className="w-full px-6 py-10 min-h-[220px] flex items-center justify-center text-center"
            style={{
              background: `linear-gradient(135deg, ${video.accentColor} 0%, #0F172A 135%)`,
            }}
          >
            <p className="text-xl sm:text-2xl font-extrabold text-white leading-snug whitespace-pre-line max-w-lg">
              {video.summary}
            </p>
          </div>
        ) : null}

        {/* Facebook Reactions & Counters Summary Line */}
        <div className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-300 border-b border-slate-100 dark:border-white/10">
          <div className="flex items-center gap-1.5 tabular-nums">
            <span className="w-5 h-5 rounded-full bg-[#2563EB] text-white inline-flex items-center justify-center">
              <ThumbsUp className="w-3 h-3 fill-white" />
            </span>
            <span className="font-medium text-slate-700 dark:text-slate-200">
              {likesCount > 0 ? `${likesCount} J'aime` : "Soyez le premier à aimer"}
            </span>
          </div>
          <div className="flex items-center gap-2.5 tabular-nums">
            <button
              type="button"
              onClick={() => handleToggleInlineComments(video.id)}
              className="hover:underline cursor-pointer"
            >
              {commentCount} commentaire{commentCount > 1 ? 's' : ''}
            </button>
            <span aria-hidden="true">·</span>
            <span>
              {sharesCount} partage{sharesCount > 1 ? 's' : ''}
            </span>
            <span aria-hidden="true">·</span>
            <span>{video.viewsLabel}</span>
          </div>
        </div>

        {/* Facebook 4-Action Bar */}
        <div className="grid grid-cols-4 px-1.5 py-1 border-b border-slate-100 dark:border-white/10">
          <button
            type="button"
            onClick={() => {
              if (currentUser) {
                const delta = isLiked ? -1 : 1;
                setServerCountsByVideoId((prev) => ({
                  ...prev,
                  [video.id]: {
                    likes: Math.max(0, (prev[video.id]?.likes ?? likesCount) + delta),
                    comments: prev[video.id]?.comments ?? commentCount,
                  },
                }));
              }
              void onToggleLike(video.id);
            }}
            className={`min-h-[42px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              isLiked
                ? 'text-[#2563EB] bg-blue-50/70 dark:bg-blue-500/15 dark:text-[#60A5FA]'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/10'
            }`}
          >
            <ThumbsUp className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
            <span>J&apos;aime</span>
          </button>

          <button
            type="button"
            onClick={() => handleToggleInlineComments(video.id)}
            className="min-h-[42px] rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/10 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <MessageSquare className="w-4 h-4" />
            <span>Commenter</span>
          </button>

          <button
            type="button"
            onClick={() => handleShareVideo(video)}
            className="min-h-[42px] rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/10 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
            <span>Partager</span>
          </button>

          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() =>
              trackAnalyticsEvent('whatsapp_click', {
                context: 'video_card',
                city: video.city,
              })
            }
            className="min-h-[42px] rounded-xl text-xs font-semibold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-500/15 flex items-center justify-center gap-1.5 transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
            <span>WhatsApp</span>
          </a>
        </div>

        {/* Direct FJ Chat & Intervention strip for technician posts */}
        {!isOwnVideo && (
          <div className="px-4 py-2 bg-slate-50/80 dark:bg-[#0F1F3E] flex items-center justify-between gap-2 text-xs border-b border-slate-100 dark:border-white/10">
            <button
              type="button"
              onClick={() =>
                onOpenChat({
                  recipientUid: authorUid,
                  recipientName: video.authorName,
                  recipientAvatarUrl: video.authorAvatarUrl,
                  whatsappPhone: video.whatsappPhone,
                  contextTitle: video.title,
                })
              }
              className="font-semibold text-blue-700 hover:text-blue-800 dark:text-blue-300 dark:hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              Discuter sur FJ
            </button>
            <button
              type="button"
              onClick={() =>
                onContactTechnician(
                  video.technicianId,
                  video.authorName,
                  video.category,
                  video.city
                )
              }
              className="font-semibold text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white cursor-pointer"
            >
              Demander intervention →
            </button>
          </div>
        )}

        {/* Facebook Inline Comments Preview + Quick Comment Box */}
        <div className="px-4 py-3 space-y-2.5 bg-white dark:bg-[#122449]">
          {postComments.length > 2 && !isCommentsExpanded && (
            <button
              type="button"
              onClick={() => handleToggleInlineComments(video.id)}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white cursor-pointer"
            >
              Afficher les {commentCount} commentaires
            </button>
          )}

          {visibleComments.length > 0 && (
            <div className="space-y-2">
              {visibleComments.map((c) => (
                <div key={c.id} className="flex items-start gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenProfile?.({
                        uid: c.authorUid,
                        name: c.authorName,
                        avatarUrl: c.authorAvatarUrl,
                      })
                    }
                    className="shrink-0 cursor-pointer rounded-full hover:opacity-90"
                    aria-label={`Voir le profil de ${c.authorName}`}
                  >
                    <StoryAvatarVisual
                      name={c.authorName}
                      avatarUrl={c.authorAvatarUrl}
                      size="xs"
                    />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="inline-block max-w-full rounded-2xl bg-slate-100 dark:bg-[#18305E] px-3 py-2">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenProfile?.({
                            uid: c.authorUid,
                            name: c.authorName,
                            avatarUrl: c.authorAvatarUrl,
                          })
                        }
                        className="text-xs font-bold text-slate-900 dark:text-white hover:underline cursor-pointer text-left"
                      >
                        {c.authorName}
                      </button>
                      <p className="text-xs text-slate-800 dark:text-slate-100 leading-relaxed break-words">
                        {c.text}
                      </p>
                    </div>
                    <p className="text-[11px] text-slate-400 dark:text-slate-400 px-2 mt-0.5">
                      {formatRelativeTimeFr(c.createdAt)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}

          <form
            onSubmit={(e) => void handlePostInlineComment(e, video.id)}
            className="flex items-center gap-2 pt-0.5"
          >
            <StoryAvatarVisual
              name={currentUserDisplayName}
              avatarUrl={currentUserAvatarUrl}
              size="xs"
            />
            <div className="flex-1 flex items-center gap-1.5 rounded-full bg-slate-100 border border-slate-200 dark:bg-[#18305E] dark:border-white/10 px-3 py-1.5">
              <input
                type="text"
                value={inlineCommentDraftById[video.id] || ''}
                onFocus={() => {
                  if (!currentUser) onRequestAuth();
                }}
                onChange={(e) =>
                  setInlineCommentDraftById((prev) => ({ ...prev, [video.id]: e.target.value }))
                }
                maxLength={400}
                placeholder="Écrire un commentaire..."
                className="flex-1 bg-transparent text-xs sm:text-sm text-slate-900 placeholder:text-slate-500 dark:text-white dark:placeholder:text-slate-400 focus:outline-none min-w-0"
              />
              <button
                type="submit"
                disabled={
                  postingInlineId === video.id ||
                  !(inlineCommentDraftById[video.id] || '').trim()
                }
                className="min-h-[30px] min-w-[30px] rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                aria-label="Envoyer le commentaire"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        </div>
      </article>
    );
  };

  return (
    <div className="-mx-4 sm:-mx-6 px-3 sm:px-6 py-4 bg-[#F0F2F5] dark:bg-transparent rounded-2xl">
      <div className="max-w-7xl mx-auto lg:grid lg:grid-cols-[240px_minmax(0,640px)_260px] xl:grid-cols-[260px_minmax(0,660px)_280px] lg:justify-between lg:gap-6">
        {/* Left Sidebar (Facebook Home Shortcuts on Desktop) */}
        <aside className="hidden lg:flex flex-col gap-1.5 sticky top-20 self-start">
          <button
            type="button"
            onClick={() => {
              if (!currentUser) {
                onRequestAuth();
              } else {
                onNavigateTab?.('compte');
              }
            }}
            className="w-full min-h-[48px] px-3 py-2 rounded-xl hover:bg-slate-200/70 dark:hover:bg-white/10 flex items-center gap-3 text-left transition-colors cursor-pointer"
          >
            <StoryAvatarVisual
              name={currentUserDisplayName}
              avatarUrl={currentUserAvatarUrl}
              size="sm"
            />
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {currentUser ? currentUserDisplayName : 'Se connecter'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-300 truncate">
                {userAccount?.city || 'FJ Cameroun'}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setFeedMode('all')}
            className={`w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors cursor-pointer ${
              feedMode === 'all'
                ? 'bg-blue-100/80 text-[#2563EB] dark:bg-[#1B3A75] dark:text-white'
                : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-white/10'
            }`}
          >
            <Home className="w-5 h-5 shrink-0" />
            Fil d&apos;actualité
          </button>

          <button
            type="button"
            onClick={() => setFeedMode('following')}
            className={`w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors cursor-pointer ${
              feedMode === 'following'
                ? 'bg-blue-100/80 text-[#2563EB] dark:bg-[#1B3A75] dark:text-white'
                : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-white/10'
            }`}
          >
            <Users className="w-5 h-5 shrink-0" />
            Abonnements
          </button>

          {filteredVideos.length > 0 && (
            <button
              type="button"
              onClick={() => openVideoAt(0)}
              className="w-full min-h-[44px] px-3 rounded-xl text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-white/10 flex items-center gap-3 text-sm font-semibold transition-colors cursor-pointer"
            >
              <Play className="w-5 h-5 text-rose-500 shrink-0" />
              Reels plein écran
            </button>
          )}

          <div className="my-2 border-t border-slate-200 dark:border-white/10" />

          <button
            type="button"
            onClick={handleOpenPublishText}
            className="w-full min-h-[44px] px-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white flex items-center gap-3 text-sm font-semibold transition-colors cursor-pointer shadow-sm"
          >
            <FileText className="w-5 h-5 shrink-0" />
            Publier un texte
          </button>

          <button
            type="button"
            onClick={handleOpenPublishVideo}
            className="w-full min-h-[44px] px-3 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 dark:bg-[#122449] dark:hover:bg-[#193368] dark:border-white/10 dark:text-white flex items-center gap-3 text-sm font-semibold transition-colors cursor-pointer"
          >
            <Video className="w-5 h-5 text-rose-500 shrink-0" />
            Publier une vidéo
          </button>

          <button
            type="button"
            onClick={() => handleOpenPublishPhotos('chantier')}
            className="w-full min-h-[44px] px-3 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 dark:bg-[#122449] dark:hover:bg-[#193368] dark:border-white/10 dark:text-white flex items-center gap-3 text-sm font-semibold transition-colors cursor-pointer"
          >
            <Camera className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
            Photos chantier / matériel
          </button>

          <button
            type="button"
            onClick={handleOpenCreateStoryAction}
            className="w-full min-h-[44px] px-3 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 dark:bg-[#122449] dark:hover:bg-[#193368] dark:border-white/10 dark:text-white flex items-center gap-3 text-sm font-semibold transition-colors cursor-pointer"
          >
            <ImagePlus className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            Créer une story
          </button>

          {onNavigateTab && (
            <>
              <div className="my-2 border-t border-slate-200 dark:border-white/10" />
              <button
                type="button"
                onClick={() => onNavigateTab('accueil')}
                className="w-full min-h-[42px] px-3 rounded-xl text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-white/10 flex items-center gap-3 text-sm font-medium cursor-pointer"
              >
                <HardHat className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                Annuaire Techniciens
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('boutique')}
                className="w-full min-h-[42px] px-3 rounded-xl text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-white/10 flex items-center gap-3 text-sm font-medium cursor-pointer"
              >
                <Store className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                Boutique FCFA
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('entreprises')}
                className="w-full min-h-[42px] px-3 rounded-xl text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-white/10 flex items-center gap-3 text-sm font-medium cursor-pointer"
              >
                <Building2 className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                Entreprises BTP
              </button>
            </>
          )}
        </aside>

        {/* Center Facebook Home Feed Column */}
        <div className="w-full max-w-[640px] mx-auto space-y-3.5">
          {/* 1. Facebook "Quoi de neuf ?" Composer Box */}
          <section
            aria-label="Créer une publication"
            className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-3.5 sm:p-4 shadow-xs dark:shadow-none space-y-3"
          >
            <div className="flex items-center gap-2.5">
              <StoryAvatarVisual
                name={currentUserDisplayName}
                avatarUrl={currentUserAvatarUrl}
                size="sm"
              />
              <button
                type="button"
                onClick={handleOpenPublishText}
                className="flex-1 min-h-[44px] px-4 rounded-full bg-slate-100 hover:bg-slate-200/80 dark:bg-[#18305E] dark:hover:bg-[#1E3A70] text-left text-sm text-slate-600 dark:text-slate-200 transition-colors cursor-pointer truncate"
              >
                {currentUser
                  ? `Quoi de neuf, ${currentUserFirstName} ? Exprimez-vous...`
                  : 'Quoi de neuf ? Publiez un texte, une vidéo ou des photos...'}
              </button>
            </div>

            <div
              data-tour="publish-media"
              className="grid grid-cols-4 gap-1 pt-2.5 border-t border-slate-100 dark:border-white/10"
            >
              <button
                type="button"
                onClick={handleOpenPublishText}
                className="min-h-[40px] rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-[11px] sm:text-sm font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>Texte</span>
              </button>
              <button
                type="button"
                onClick={handleOpenPublishVideo}
                className="min-h-[40px] rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-[11px] sm:text-sm font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Video className="w-4 h-4 text-rose-500 shrink-0" />
                <span>Vidéo</span>
              </button>
              <button
                type="button"
                onClick={() => handleOpenPublishPhotos('chantier')}
                className="min-h-[40px] rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-[11px] sm:text-sm font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Camera className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Photos (5)</span>
              </button>
              <button
                type="button"
                onClick={handleOpenCreateStoryAction}
                className="min-h-[40px] rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-[11px] sm:text-sm font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ImagePlus className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
                <span>Story</span>
              </button>
            </div>
          </section>

          {/* 2. Facebook-Style Stories Horizontal Carousel */}
          <section
            aria-label="Stories"
            className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-3 shadow-xs dark:shadow-none"
          >
            <div
              ref={storiesStripRef}
              className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-0.5"
            >
              {/* User's own published story ALWAYS first on their phone when present */}
              {myStoryGroup && (() => {
                const group = myStoryGroup;
                const latestStory = group.stories[group.stories.length - 1];
                const hasUnseen = group.stories.some((s) => !seenStoryIds.has(s.id));
                const hasVisualMedia =
                  latestStory?.mediaType !== 'text' &&
                  Boolean(latestStory?.thumbnailUrl || latestStory?.mediaUrl);
                const previewImg = hasVisualMedia
                  ? sanitizeMediaUrl(
                      latestStory?.thumbnailUrl ||
                        (latestStory?.mediaType === 'image' ? latestStory.mediaUrl : '')
                    )
                  : '';
                const textCardPreview =
                  (latestStory?.caption || '').trim() ||
                  (latestStory?.title || '').trim() ||
                  'Statut 24 h';
                const bgAccent = latestStory?.accentColor || '#2563EB';
                return (
                  <button
                    key={group.authorUid}
                    type="button"
                    onClick={() => onOpenStory?.(group.authorUid)}
                    className="relative w-[106px] h-[182px] rounded-2xl overflow-hidden shrink-0 border-2 border-[#2563EB] dark:border-blue-400 bg-slate-900 cursor-pointer group shadow-xs text-left"
                    style={{
                      background: `linear-gradient(160deg, ${bgAccent} 0%, #09152B 100%)`,
                    }}
                  >
                    {previewImg ? (
                      <img
                        src={previewImg}
                        alt={group.authorName}
                        loading="lazy"
                        decoding="async"
                        className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="absolute inset-x-2.5 top-12 bottom-9 flex items-center justify-center text-center">
                        <p className="text-[11px] font-bold text-white leading-snug line-clamp-5 break-words">
                          {textCardPreview}
                        </p>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-black/25 pointer-events-none" />

                    <div
                      className={`absolute top-2.5 left-2.5 rounded-full p-0.5 ${
                        hasUnseen ? 'bg-[#2563EB]' : 'bg-blue-400'
                      }`}
                    >
                      <StoryAvatarVisual
                        name={group.authorName}
                        avatarUrl={group.authorAvatarUrl}
                        variant={latestStory?.variant}
                        size="xs"
                      />
                    </div>

                    {group.stories.length > 1 && (
                      <span className="absolute top-2.5 right-2.5 px-1.5 py-0.5 rounded bg-black/60 text-white text-[10px] font-bold tabular-nums">
                        {group.stories.length}
                      </span>
                    )}

                    <span className="absolute bottom-2 inset-x-2 text-[11px] font-semibold text-white leading-tight line-clamp-2">
                      Votre story
                    </span>
                  </button>
                );
              })()}

              {/* Create Story Card */}
              <button
                type="button"
                data-tour="publish-story"
                onClick={handleOpenCreateStoryAction}
                className="w-[106px] h-[182px] rounded-2xl overflow-hidden shrink-0 border border-slate-200 dark:border-white/15 bg-white dark:bg-[#152B56] flex flex-col cursor-pointer group shadow-xs"
              >
                <div className="relative flex-1 w-full bg-gradient-to-br from-blue-600 to-indigo-800 overflow-hidden flex items-center justify-center">
                  {currentUserAvatarUrl ? (
                    <img
                      src={currentUserAvatarUrl}
                      alt={currentUserDisplayName}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <span className="text-2xl font-extrabold text-white/90">
                      {currentUserFirstName.charAt(0).toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="relative px-2 pt-5 pb-2.5 text-center bg-white dark:bg-[#152B56]">
                  <span className="absolute -top-4 left-1/2 -translate-x-1/2 w-8 h-8 rounded-full bg-[#2563EB] text-white border-[3px] border-white dark:border-[#152B56] flex items-center justify-center shadow-sm">
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                  </span>
                  <span className="text-[11px] font-bold text-slate-900 dark:text-white leading-tight block">
                    Créer une story
                  </span>
                </div>
              </button>

              {otherStoryGroups.map((group) => {
                const latestStory = group.stories[group.stories.length - 1];
                const hasUnseen = group.stories.some((s) => !seenStoryIds.has(s.id));
                const hasVisualMedia =
                  latestStory?.mediaType !== 'text' &&
                  Boolean(latestStory?.thumbnailUrl || latestStory?.mediaUrl);
                const previewImg = hasVisualMedia
                  ? sanitizeMediaUrl(
                      latestStory?.thumbnailUrl ||
                        (latestStory?.mediaType === 'image' ? latestStory.mediaUrl : '')
                    )
                  : '';
                const textCardPreview =
                  (latestStory?.caption || '').trim() ||
                  (latestStory?.title || '').trim() ||
                  'Statut 24 h';
                const bgAccent = latestStory?.accentColor || '#2563EB';
                return (
                  <button
                    key={group.authorUid}
                    type="button"
                    onClick={() => onOpenStory?.(group.authorUid)}
                    className="relative w-[106px] h-[182px] rounded-2xl overflow-hidden shrink-0 border border-slate-200 dark:border-white/15 bg-slate-900 cursor-pointer group shadow-xs text-left"
                    style={{
                      background: `linear-gradient(160deg, ${bgAccent} 0%, #09152B 100%)`,
                    }}
                  >
                    {previewImg ? (
                      <img
                        src={previewImg}
                        alt={group.authorName}
                        loading="lazy"
                        decoding="async"
                        className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="absolute inset-x-2.5 top-12 bottom-9 flex items-center justify-center text-center">
                        <p className="text-[11px] font-bold text-white leading-snug line-clamp-5 break-words">
                          {textCardPreview}
                        </p>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-black/25 pointer-events-none" />

                    <div
                      className={`absolute top-2.5 left-2.5 rounded-full p-0.5 ${
                        hasUnseen ? 'bg-[#2563EB]' : 'bg-slate-400/80'
                      }`}
                    >
                      <StoryAvatarVisual
                        name={group.authorName}
                        avatarUrl={group.authorAvatarUrl}
                        variant={latestStory?.variant}
                        size="xs"
                      />
                    </div>

                    {group.stories.length > 1 && (
                      <span className="absolute top-2.5 right-2.5 px-1.5 py-0.5 rounded bg-black/60 text-white text-[10px] font-bold tabular-nums">
                        {group.stories.length}
                      </span>
                    )}

                    <span className="absolute bottom-2 inset-x-2 text-[11px] font-semibold text-white leading-tight line-clamp-2">
                      {group.authorName}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3. Feed Tabs (Pour vous | Abonnements) + Search + Category Filter */}
          <section className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-3 space-y-2.5 shadow-xs dark:shadow-none">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-[#0E1D3B] shrink-0">
                <button
                  type="button"
                  onClick={() => setFeedMode('all')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    feedMode === 'all'
                      ? 'bg-white text-[#2563EB] shadow-xs dark:bg-[#2563EB] dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  Pour vous
                </button>
                <button
                  type="button"
                  onClick={() => setFeedMode('following')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    feedMode === 'following'
                      ? 'bg-white text-[#2563EB] shadow-xs dark:bg-[#2563EB] dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  Abonnements
                </button>
              </div>

              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={feedSearch}
                  onChange={(e) => setFeedSearch(e.target.value)}
                  placeholder="Rechercher dans le fil (métier, ville, auteur)..."
                  className="w-full min-h-[38px] pl-9 pr-8 rounded-xl bg-slate-100 dark:bg-[#0E1D3B] text-xs sm:text-sm text-slate-900 placeholder:text-slate-500 dark:text-white dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
                {feedSearch && (
                  <button
                    type="button"
                    onClick={() => setFeedSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label="Effacer la recherche"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    selectedCategory === cat
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#0E1D3B] dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </section>

          {/* 4. Optimistic Pending Publications (Facebook-style live upload cards at top of feed) */}
          {pendingPublishTasks.length > 0 && (
            <div className="space-y-3" aria-live="polite" aria-label="Publications en cours">
              {pendingPublishTasks.map((task) => {
                const isError = task.state === 'error';
                const isDone = task.state === 'done';
                return (
                  <article
                    key={task.id}
                    className="bg-white border border-blue-200 dark:bg-[#122449] dark:border-blue-400/35 rounded-2xl overflow-hidden shadow-xs"
                  >
                    <div className="px-4 pt-3.5 pb-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <StoryAvatarVisual
                          name={task.authorName || currentUserDisplayName}
                          avatarUrl={task.authorAvatarUrl || currentUserAvatarUrl}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {task.authorName || currentUserDisplayName}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-300 truncate">
                            {isDone
                              ? 'Publié à l’instant'
                              : isError
                                ? 'Échec de publication'
                                : 'Publication en cours...'}
                            {task.city ? ` · ${task.city}` : ''}
                            {task.category ? ` · ${task.category}` : ''}
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-extrabold tabular-nums text-blue-600 dark:text-blue-300 shrink-0">
                        {isDone ? (
                          <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                        ) : isError ? (
                          <AlertCircle className="w-5 h-5 text-rose-500" />
                        ) : (
                          `${task.percent}%`
                        )}
                      </span>
                    </div>

                    {task.summaryPreview && (
                      <p className="px-4 pb-2.5 text-sm text-slate-800 dark:text-slate-100 line-clamp-2">
                        {task.summaryPreview}
                      </p>
                    )}

                    {task.thumbnailPreviewUrl && (
                      <div className="relative w-full h-[210px] bg-black overflow-hidden">
                        <img
                          src={task.thumbnailPreviewUrl}
                          alt={task.title}
                          className="w-full h-full object-cover opacity-75"
                        />
                        <div className="absolute inset-0 bg-black/35 flex flex-col items-center justify-center gap-2 px-4 text-center">
                          {!isDone && !isError && (
                            <Loader2 className="w-8 h-8 text-white animate-spin" />
                          )}
                          <p className="text-xs font-semibold text-white">
                            {isError ? task.errorMessage || task.statusText : task.statusText}
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="px-4 py-3 space-y-2.5">
                      {!task.thumbnailPreviewUrl && (
                        <p
                          className={`text-xs font-medium ${
                            isError
                              ? 'text-rose-600 dark:text-rose-300'
                              : isDone
                                ? 'text-emerald-600 dark:text-emerald-300'
                                : 'text-slate-700 dark:text-blue-200'
                          }`}
                        >
                          {isError ? task.errorMessage || task.statusText : task.statusText}
                        </p>
                      )}
                      <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-200 ${
                            isError
                              ? 'bg-rose-500'
                              : isDone
                                ? 'bg-emerald-500'
                                : 'bg-[#2563EB] dark:bg-blue-400'
                          }`}
                          style={{ width: `${task.percent}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        {!isDone && !isError && task.cancelFn && (
                          <button
                            type="button"
                            onClick={task.cancelFn}
                            className="min-h-[38px] px-3.5 rounded-xl bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-700 dark:bg-white/10 dark:hover:bg-rose-500/20 dark:text-slate-200 text-xs font-semibold cursor-pointer transition-colors"
                          >
                            Annuler
                          </button>
                        )}
                        {isError && task.retryFn && (
                          <button
                            type="button"
                            onClick={task.retryFn}
                            className="min-h-[38px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Réessayer
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* 5. Facebook-Style Vertical Feed */}
          {filteredVideos.length === 0 ? (
            <div className="bg-white border border-slate-200 shadow-xs dark:shadow-none dark:bg-[#122449] dark:border-white/10 rounded-2xl p-8 text-center space-y-4">
              <Video className="w-10 h-10 text-slate-400 mx-auto" />
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {feedMode === 'following'
                  ? 'Aucune publication de vos abonnements pour le moment. Passez sur « Pour vous » ou suivez des techniciens !'
                  : 'Aucune publication pour le moment. Soyez le premier à publier une vidéo !'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {feedMode === 'following' && (
                  <button
                    type="button"
                    onClick={() => setFeedMode('all')}
                    className="min-h-[42px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-white/10 dark:text-white text-xs font-semibold cursor-pointer"
                  >
                    Voir tout le fil
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleOpenPublishText}
                  className="min-h-[42px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="w-4 h-4" />
                  Publier un texte
                </button>
                <button
                  type="button"
                  onClick={handleOpenPublishVideo}
                  className="min-h-[42px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Video className="w-4 h-4" />
                  Publier une vidéo
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenPublishPhotos('chantier')}
                  className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  Publier des photos
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredVideos.map((video, idx) => (
                <React.Fragment key={video.id}>
                  {renderPostCard(video, idx)}
                  {idx === 1 && suggestedTechnicians.length > 0 && (
                    <section
                      aria-label="Techniciens recommandés"
                      className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-4 space-y-3 shadow-xs dark:shadow-none"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                          Techniciens à découvrir près de chez vous
                        </h3>
                        {onNavigateTab && (
                          <button
                            type="button"
                            onClick={() => onNavigateTab('accueil')}
                            className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
                          >
                            Tout voir
                          </button>
                        )}
                      </div>
                      <div className="flex items-stretch gap-3 overflow-x-auto no-scrollbar pb-1">
                        {suggestedTechnicians.map((tech) => {
                          const isTechFollowed = followedIds.has(tech.uid);
                          return (
                            <div
                              key={tech.id}
                              className="w-[170px] shrink-0 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0F1F3E] p-3 flex flex-col justify-between gap-2.5"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenProfile
                                    ? onOpenProfile({ uid: tech.uid, technician: tech })
                                    : onViewTechnician?.(tech)
                                }
                                className="flex flex-col items-center text-center gap-1.5 cursor-pointer"
                              >
                                <StoryAvatarVisual
                                  name={tech.name}
                                  avatarUrl={tech.avatarUrl}
                                  variant={tech.avatarVariant}
                                  specialty={tech.specialty}
                                  size="md"
                                />
                                <p className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1">
                                  {tech.name}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-300 line-clamp-1">
                                  {tech.specialty} · {tech.city}
                                </p>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onToggleFollow(tech.uid, tech.name, tech.avatarUrl)
                                }
                                className={`w-full min-h-[34px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                                  isTechFollowed
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-400/40'
                                    : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white'
                                }`}
                              >
                                {isTechFollowed ? (
                                  <>
                                    <UserCheck className="w-3.5 h-3.5" />
                                    Abonné
                                  </>
                                ) : (
                                  <>
                                    <UserPlus className="w-3.5 h-3.5" />
                                    Suivre
                                  </>
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}
                  {(idx + 1) % 5 === 0 && (
                    <AdBanner
                      slotId={import.meta.env.VITE_ADSENSE_FEED_SLOT}
                      variant="feed"
                    />
                  )}
                </React.Fragment>
              ))}
            </div>
          )}

          {hasMoreVideos && onLoadMoreVideos && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loadingMoreVideos}
                onClick={onLoadMoreVideos}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 dark:bg-[#122449] dark:hover:bg-[#193368] dark:border-white/15 dark:text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
              >
                {loadingMoreVideos ? 'Chargement...' : 'Voir plus de publications'}
              </button>
            </div>
          )}
        </div>

        {/* Right Sidebar (Facebook Suggested Contacts & Quick Publish on Desktop) */}
        <aside className="hidden xl:flex flex-col gap-4 sticky top-20 self-start">
          <div className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-4 space-y-3 shadow-xs dark:shadow-none">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Techniciens vérifiés
              </h3>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('accueil')}
                  className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
                >
                  Annuaire
                </button>
              )}
            </div>

            {suggestedTechnicians.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-300">
                Aucun technicien disponible pour le moment.
              </p>
            ) : (
              <div className="space-y-2.5">
                {suggestedTechnicians.slice(0, 5).map((tech) => {
                  const isTechFollowed = followedIds.has(tech.uid);
                  return (
                    <div key={tech.id} className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenProfile
                            ? onOpenProfile({ uid: tech.uid, technician: tech })
                            : onViewTechnician?.(tech)
                        }
                        className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
                      >
                        <StoryAvatarVisual
                          name={tech.name}
                          avatarUrl={tech.avatarUrl}
                          variant={tech.avatarVariant}
                          specialty={tech.specialty}
                          size="xs"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-white group-hover:underline truncate">
                            {tech.name}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-300 truncate">
                            {tech.specialty} · {tech.city}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleFollow(tech.uid, tech.name, tech.avatarUrl)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer transition-colors ${
                          isTechFollowed
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                            : 'bg-blue-50 text-[#2563EB] hover:bg-blue-100 dark:bg-blue-500/20 dark:text-blue-200'
                        }`}
                      >
                        {isTechFollowed ? 'Abonné' : 'Suivre'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-4 space-y-2.5 shadow-xs dark:shadow-none">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
              <ShieldCheck className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />
              Publier sur FJ Cameroun
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Publiez un texte ou une annonce, partagez vos interventions en vidéo (coupée automatiquement à 30 s · 15 Mo max), jusqu&apos;à 5 photos de chantier ou matériel, ou une story 24 h visible partout au Cameroun.
            </p>
          </div>
        </aside>
      </div>

      {/* Quick-Create Chooser Sheet (triggered by tapping the big round + button while on this feed) */}
      {quickCreateOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Créer une publication"
          onClick={() => setQuickCreateOpen(false)}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white border border-slate-200 dark:bg-[#0F2145] dark:border-white/15 rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-3"
          >
            <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-600 rounded-full mx-auto sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Créer une publication
              </h3>
              <button
                type="button"
                onClick={() => setQuickCreateOpen(false)}
                className="min-h-[38px] min-w-[38px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-white flex items-center justify-center cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleOpenPublishText}
              className="w-full min-h-[60px] p-3.5 rounded-2xl bg-slate-50 hover:bg-indigo-50 border border-slate-200 dark:bg-[#152B56] dark:hover:bg-[#1C3870] dark:border-white/10 flex items-center gap-3.5 text-left cursor-pointer transition-colors"
            >
              <span className="w-11 h-11 rounded-full bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Publier un texte
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-300">
                  Message, annonce, conseil technique ou disponibilité chantier
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={handleOpenPublishVideo}
              className="w-full min-h-[60px] p-3.5 rounded-2xl bg-slate-50 hover:bg-blue-50 border border-slate-200 dark:bg-[#152B56] dark:hover:bg-[#1C3870] dark:border-white/10 flex items-center gap-3.5 text-left cursor-pointer transition-colors"
            >
              <span className="w-11 h-11 rounded-full bg-[#2563EB] text-white flex items-center justify-center shrink-0">
                <Video className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Publier une vidéo
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-300">
                  Démonstration ou chantier (max 30 s · compression auto)
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleOpenPublishPhotos('chantier')}
              className="w-full min-h-[60px] p-3.5 rounded-2xl bg-slate-50 hover:bg-amber-50 border border-slate-200 dark:bg-[#152B56] dark:hover:bg-[#1C3870] dark:border-white/10 flex items-center gap-3.5 text-left cursor-pointer transition-colors"
            >
              <span className="w-11 h-11 rounded-full bg-amber-600 text-white flex items-center justify-center shrink-0">
                <Camera className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Publier des photos (max 5)
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-300">
                  Réalisations chantier ou matériel · jusqu&apos;à 5 photos par publication
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={handleOpenCreateStoryAction}
              className="w-full min-h-[60px] p-3.5 rounded-2xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 dark:bg-[#152B56] dark:hover:bg-[#1C3870] dark:border-white/10 flex items-center gap-3.5 text-left cursor-pointer transition-colors"
            >
              <span className="w-11 h-11 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <ImagePlus className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Créer une story
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-300">
                  Photo, vidéo ou annonce rapide visible 24 h en haut du fil
                </p>
              </div>
            </button>
          </div>
        </div>
      )}

      {/* Fullscreen Vertical Swipeable TikTok/Reels Video Feed */}
      {playerOpenIndex !== null && filteredVideos.length > 0 && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black text-white flex flex-col">
          {/* Top overlay bar */}
          <div className="absolute top-0 inset-x-0 z-30 flex items-center justify-between px-4 py-3 bg-gradient-to-b from-black/80 to-transparent pointer-events-none">
            <div className="flex items-center gap-2 pointer-events-auto">
              {isAuthorizedAdminUser(currentUser) && (
                <span className="text-xs font-semibold bg-black/50 px-3 py-1.5 rounded-full border border-white/15 tabular-nums">
                  {activeSlideIndex + 1} / {filteredVideos.length}
                </span>
              )}
              <button
                type="button"
                onClick={handleToggleAudio}
                className={`h-10 px-3 rounded-full border flex items-center gap-1.5 cursor-pointer text-xs font-semibold ${
                  muted
                    ? 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                    : 'bg-black/50 hover:bg-black/75 border-white/15 text-white'
                }`}
                aria-label={muted ? 'Activer le son' : 'Couper le son'}
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                <span>{muted ? 'Son coupé · Activer' : 'Son activé'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setPlayerOpenIndex(null);
                setCommentsVideoId(null);
              }}
              className="w-10 h-10 rounded-full bg-black/60 hover:bg-black/85 border border-white/20 flex items-center justify-center cursor-pointer pointer-events-auto"
              aria-label="Fermer le lecteur plein écran"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Vertical Scroll Snap Feed */}
          <div
            ref={feedContainerRef}
            onScroll={handleFeedScroll}
            className="h-[100dvh] w-full overflow-y-scroll snap-y snap-mandatory no-scrollbar"
          >
            {filteredVideos.map((video, idx) => {
              const authorUid = video.authorUid || video.technicianId;
              const isOwnVideo = Boolean(currentUser && authorUid === currentUser.uid);
              const isFollowed = followedIds.has(authorUid);
              const isLiked = myLikedVideoIds.has(video.id);
              const likesCount = likesCountByVideoId[video.id] || 0;
              const sharesCount = video.sharesCount || 0;
              const slideComments = commentsByVideoId[video.id] || [];
              const isPaused = Boolean(pausedByTap[video.id]);
              const waHref = buildWhatsAppUrl(
                video.whatsappPhone,
                `Bonjour ${video.authorName}, je vous écris suite à votre vidéo « ${video.title} » sur FJ Cameroun.`
              );

              const activeSlideVideo = filteredVideos[activeSlideIndex];
              const currentSlideReady = Boolean(
                activeSlideVideo &&
                  (readyVideoIds.has(activeSlideVideo.id) ||
                    preloadUnlocked ||
                    !sanitizeMediaUrl(activeSlideVideo.videoUrl))
              );
              const isNextReadyToBuffer = idx === activeSlideIndex + 1 && currentSlideReady;

              return (
                <section
                  key={video.id}
                  className="relative h-[100dvh] w-full snap-start snap-always flex items-center justify-center bg-black overflow-hidden"
                >
                  {/* Video Media or Rich Demo Showcase */}
                  {sanitizeMediaUrl(video.videoUrl) ? (
                    <div
                      className="relative w-full h-full flex items-center justify-center cursor-pointer"
                      onClick={() => {
                        if (muted) {
                          handleToggleAudio();
                          setPausedByTap((prev) => ({
                            ...prev,
                            [video.id]: false,
                          }));
                          return;
                        }
                        setPausedByTap((prev) => ({
                          ...prev,
                          [video.id]: !prev[video.id],
                        }));
                      }}
                    >
                        <OptimizedVideo
                          videoRef={(el) => {
                            videoRefs.current[video.id] = el;
                          }}
                          src={video.videoUrl}
                          poster={video.thumbnailUrl}
                          controls={false}
                          loop
                          playsInline
                          muted={muted}
                          paused={idx !== activeSlideIndex || isPaused}
                          autoPlayWhenVisible={idx === activeSlideIndex && !isPaused}
                          forceAttachSrc={idx === activeSlideIndex || isNextReadyToBuffer}
                          preloadMode={
                            idx === activeSlideIndex || isNextReadyToBuffer ? 'auto' : 'metadata'
                          }
                          threshold={0.65}
                          rootMargin="900px 0px"
                          releaseMargin="1600px 0px"
                          skeletonLabel="Mise en tampon..."
                          ariaLabel={video.title}
                          onPlaybackReady={() => markVideoReady(video.id)}
                          onAutoMute={() => setMuted(true)}
                          onVisibilityChange={(visible) => {
                            if (Date.now() < ignoreVisibilityUntilRef.current) return;
                            if (visible && idx !== activeSlideIndex) {
                              setActiveSlideIndex(idx);
                            }
                          }}
                          containerClassName="relative w-full h-full flex items-center justify-center bg-black"
                          className="w-full h-full object-contain bg-black"
                        />
                      {muted && idx === activeSlideIndex && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleAudio();
                          }}
                          className="absolute top-20 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-full bg-black/75 border border-white/25 text-white text-xs font-semibold inline-flex items-center gap-2 shadow-lg cursor-pointer"
                        >
                          <VolumeX className="w-4 h-4 text-amber-300" />
                          Appuyez pour activer le son
                        </button>
                      )}
                      {isPaused && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/25 pointer-events-none">
                          <span className="w-16 h-16 rounded-full bg-black/65 border border-white/25 flex items-center justify-center">
                            <Pause className="w-7 h-7 text-white" />
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (video.photoUrls || []).map(sanitizeMediaUrl).filter(Boolean).length > 0 ? (
                    (() => {
                      const slidePhotos = (video.photoUrls || [])
                        .map(sanitizeMediaUrl)
                        .filter(Boolean)
                        .slice(0, MAX_POST_PHOTOS);
                      return (
                        <div className="w-full h-full flex flex-col items-center justify-center px-4 py-20 bg-[#050C1B]">
                          <button
                            type="button"
                            onClick={() => openPostLightbox(video, 0)}
                            className="relative max-w-2xl w-full max-h-[66vh] rounded-2xl overflow-hidden border border-white/15 cursor-pointer group"
                          >
                            <img
                              src={slidePhotos[0]}
                              alt={video.title}
                              className="w-full h-full max-h-[66vh] object-contain bg-black"
                            />
                            {slidePhotos.length > 1 && (
                              <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-black/75 border border-white/20 text-xs font-semibold text-white">
                                1 / {slidePhotos.length} photos · Voir tout
                              </span>
                            )}
                          </button>
                        </div>
                      );
                    })()
                  ) : (
                    <div
                      className="w-full h-full flex items-center justify-center px-6 py-20"
                      style={{
                        background: `radial-gradient(circle at 30% 20%, ${
                          video.accentColor === 'plain' ? '#2563EB' : video.accentColor
                        }66 0%, #09152B 70%, #030712 100%)`,
                      }}
                    >
                      <div className="max-w-md w-full bg-[#0F2145]/90 border border-white/15 rounded-3xl p-6 space-y-4 shadow-2xl mr-12 sm:mr-0">
                        <div className="flex items-center justify-between text-xs text-blue-300">
                          <span>
                            {video.category} · {video.city}
                          </span>
                          <span className="tabular-nums font-semibold">{video.duration}</span>
                        </div>
                        {!(video.mediaType === 'text' && /^Publication\s+/i.test(video.title) && video.summary) && (
                          <h3 className="text-xl font-extrabold text-white leading-snug">
                            {video.title}
                          </h3>
                        )}
                        <p className="text-sm sm:text-base text-slate-100 leading-relaxed whitespace-pre-line">
                          {video.summary}
                        </p>
                        {video.steps.length > 0 && (
                          <div className="bg-[#132955] rounded-2xl p-4 space-y-2 border border-white/10">
                            <p className="text-xs font-semibold text-blue-300">Points clés</p>
                            <ol className="space-y-1.5 text-xs sm:text-sm text-slate-200 list-decimal list-inside">
                              {video.steps.map((step) => (
                                <li key={step}>{step}</li>
                              ))}
                            </ol>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Bottom gradient for legibility */}
                  <div className="absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/90 via-black/45 to-transparent pointer-events-none" />

                  {/* Right Floating Action Bar (Avatar -> creator videos, Suivre, J'aime, Commenter, Partager, WhatsApp, FJ) */}
                  <div className="absolute right-3 bottom-24 sm:bottom-16 z-20 flex flex-col items-center gap-3">
                    <div className="relative flex flex-col items-center">
                      <button
                        type="button"
                        onClick={() => openAuthorProfile(video)}
                        className="p-0.5 rounded-full border-2 border-blue-400 bg-black cursor-pointer hover:scale-105 transition-transform"
                        aria-label={`Voir les vidéos publiées par ${video.authorName}`}
                        title={`Voir les vidéos de ${video.authorName}`}
                      >
                        <StoryAvatarVisual
                          name={video.authorName}
                          avatarUrl={video.authorAvatarUrl}
                          size="sm"
                        />
                      </button>
                      {!isOwnVideo && (
                        <button
                          type="button"
                          onClick={() => onToggleFollow(authorUid, video.authorName, video.authorAvatarUrl)}
                          className={`-mt-2.5 px-2 py-0.5 rounded-full text-[10px] font-bold shadow-md border cursor-pointer transition-colors ${
                            isFollowed
                              ? 'bg-emerald-600 border-emerald-400 text-white'
                              : 'bg-blue-600 hover:bg-blue-500 border-white/30 text-white'
                          }`}
                        >
                          {isFollowed ? 'Abonné' : '+ Suivre'}
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleLike(video.id)}
                      className="flex flex-col items-center gap-1 cursor-pointer group"
                    >
                      <span
                        className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors ${
                          isLiked
                            ? 'bg-rose-500 text-white'
                            : 'bg-black/55 hover:bg-black/80 border border-white/15 text-white'
                        }`}
                      >
                        <Heart className={`w-5 h-5 ${isLiked ? 'fill-white' : ''}`} />
                      </span>
                      <span className="text-[11px] font-semibold tabular-nums">
                        {likesCount > 0 ? likesCount : "J'aime"}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setCommentsVideoId(video.id)}
                      className="flex flex-col items-center gap-1 cursor-pointer"
                    >
                      <span className="w-11 h-11 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 text-white flex items-center justify-center">
                        <MessageSquare className="w-5 h-5" />
                      </span>
                      <span className="text-[11px] font-semibold tabular-nums">
                        {slideComments.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleShareVideo(video)}
                      className="flex flex-col items-center gap-1 cursor-pointer"
                    >
                      <span className="w-11 h-11 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 text-white flex items-center justify-center">
                        <Share2 className="w-5 h-5" />
                      </span>
                      <span className="text-[11px] font-semibold tabular-nums">
                        {sharesCount > 0 ? sharesCount : 'Partager'}
                      </span>
                    </button>

                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex flex-col items-center gap-1"
                    >
                      <span className="w-11 h-11 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shadow-lg">
                        <MessageCircle className="w-5 h-5" />
                      </span>
                      <span className="text-[11px] font-semibold">WhatsApp</span>
                    </a>

                    {!isOwnVideo && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenChat({
                            recipientUid: authorUid,
                            recipientName: video.authorName,
                            recipientAvatarUrl: video.authorAvatarUrl,
                            whatsappPhone: video.whatsappPhone,
                            contextTitle: video.title,
                          })
                        }
                        className="flex flex-col items-center gap-1 cursor-pointer"
                      >
                        <span className="w-11 h-11 rounded-full bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center shadow-lg">
                          <Send className="w-5 h-5" />
                        </span>
                        <span className="text-[11px] font-semibold">Sur FJ</span>
                      </button>
                    )}

                    {sanitizeMediaUrl(video.videoUrl) && (
                      <button
                        type="button"
                        disabled={downloadPctById[video.id] !== undefined}
                        onClick={() => handleFastDownload(video)}
                        className="flex flex-col items-center gap-1 cursor-pointer disabled:opacity-75"
                        title="Télécharger cette vidéo"
                        aria-label="Télécharger cette vidéo"
                      >
                        <span className="w-11 h-11 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 text-white flex items-center justify-center text-[10px] font-bold">
                          {downloadPctById[video.id] !== undefined ? (
                            `${downloadPctById[video.id]}%`
                          ) : (
                            <Download className="w-5 h-5" />
                          )}
                        </span>
                        <span className="text-[11px] font-semibold">
                          {downloadPctById[video.id] !== undefined
                            ? `${downloadPctById[video.id]}%`
                            : 'Téléch.'}
                        </span>
                      </button>
                    )}
                  </div>

                  {/* Up / Down quick navigation buttons (helpful on desktop & one-hand use) */}
                  <div className="hidden sm:flex flex-col gap-2 absolute left-4 top-1/2 -translate-y-1/2 z-20">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => scrollToSlide(idx - 1)}
                      className="w-10 h-10 rounded-full bg-black/60 hover:bg-black/85 disabled:opacity-30 border border-white/20 flex items-center justify-center cursor-pointer"
                      aria-label="Vidéo précédente"
                    >
                      <ChevronUp className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === filteredVideos.length - 1}
                      onClick={() => scrollToSlide(idx + 1)}
                      className="w-10 h-10 rounded-full bg-black/60 hover:bg-black/85 disabled:opacity-30 border border-white/20 flex items-center justify-center cursor-pointer"
                      aria-label="Vidéo suivante"
                    >
                      <ChevronDown className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Bottom-Left Metadata & Quick Actions */}
                  <div className="absolute left-4 right-20 bottom-6 z-20 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openAuthorProfile(video)}
                        className="text-sm font-bold text-white hover:text-blue-300 cursor-pointer"
                      >
                        @{video.authorName}
                      </button>
                      {!isOwnVideo && (
                        <button
                          type="button"
                          onClick={() => onToggleFollow(authorUid, video.authorName, video.authorAvatarUrl)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                            isFollowed
                              ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                              : 'bg-blue-600 hover:bg-blue-500 text-white'
                          }`}
                        >
                          {isFollowed ? 'Abonné' : 'Suivre'}
                        </button>
                      )}
                      <span className="text-xs text-blue-300 flex items-center gap-1">
                        <MapPin className="w-3 h-3" />
                        {video.city} · {video.category}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-white leading-snug line-clamp-2">
                      {video.title}
                    </p>
                    {video.summary && (
                      <p className="text-xs text-slate-200 line-clamp-2">{video.summary}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setPlayerOpenIndex(null);
                          onContactTechnician(
                            video.technicianId,
                            video.authorName,
                            video.category,
                            video.city
                          );
                        }}
                        className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-sm text-xs font-semibold text-white cursor-pointer"
                      >
                        Demander une intervention
                      </button>
                      {idx < filteredVideos.length - 1 && (
                        <button
                          type="button"
                          onClick={() => scrollToSlide(idx + 1)}
                          className="sm:hidden px-3 py-2 rounded-xl bg-black/50 border border-white/20 text-xs text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ChevronDown className="w-3.5 h-3.5" />
                          Suivante
                        </button>
                      )}
                    </div>
                  </div>
                </section>
              );
            })}
          </div>

          {/* Slide-up Comments Drawer inside Fullscreen Player */}
          {commentsVideoId && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-40 bg-black/60 flex items-end justify-center"
              onClick={() => setCommentsVideoId(null)}
            >
              <div
                className="w-full max-w-lg bg-white border-t sm:border border-slate-200 dark:bg-[#0F2145] dark:border-white/15 rounded-t-3xl sm:rounded-3xl sm:mb-4 p-5 max-h-[75vh] flex flex-col space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between">
                  <h4 className="text-base font-bold text-slate-900 dark:text-white">
                    Commentaires ({Math.max(commentsCountByVideoId[commentsVideoId] || 0, (commentsByVideoId[commentsVideoId] || []).length)})
                  </h4>
                  <button
                    type="button"
                    onClick={() => setCommentsVideoId(null)}
                    className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto space-y-3 pr-1 min-h-[160px]">
                  {(commentsByVideoId[commentsVideoId] || []).length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-8">
                      Soyez le premier à commenter cette vidéo !
                    </p>
                  ) : (
                    (commentsByVideoId[commentsVideoId] || []).map((c) => (
                      <div
                        key={c.id}
                        className="flex items-start gap-2.5 bg-slate-50 rounded-2xl p-3 border border-slate-200 dark:bg-[#152B56] dark:border-white/10"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setCommentsVideoId(null);
                            onOpenProfile?.({
                              uid: c.authorUid,
                              name: c.authorName,
                              avatarUrl: c.authorAvatarUrl,
                            });
                          }}
                          className="shrink-0 cursor-pointer rounded-full hover:opacity-90"
                          aria-label={`Voir le profil de ${c.authorName}`}
                        >
                          <StoryAvatarVisual
                            name={c.authorName}
                            avatarUrl={c.authorAvatarUrl}
                            size="xs"
                          />
                        </button>
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => {
                              setCommentsVideoId(null);
                              onOpenProfile?.({
                                uid: c.authorUid,
                                name: c.authorName,
                                avatarUrl: c.authorAvatarUrl,
                              });
                            }}
                            className="text-xs font-bold text-blue-700 dark:text-blue-300 hover:underline cursor-pointer text-left"
                          >
                            {c.authorName}
                          </button>
                          <p className="text-xs text-slate-800 dark:text-slate-100 mt-0.5 leading-relaxed">{c.text}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {!currentUser ? (
                  <button
                    type="button"
                    onClick={onRequestAuth}
                    className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    Se connecter avec Google pour commenter
                  </button>
                ) : (
                  <form onSubmit={handlePostComment} noValidate className="relative space-y-2">
                    <HoneypotField value={commentHoneypot} onChange={setCommentHoneypot} fieldName="comment_site" />
                    {commentErrorMsg && (
                      <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-300 dark:bg-red-500/15 dark:border-red-400/30 rounded-xl px-3 py-1.5">
                        {commentErrorMsg}
                      </p>
                    )}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={commentDraft}
                        onChange={(e) => setCommentDraft(e.target.value)}
                        maxLength={400}
                        placeholder="Ajouter un commentaire..."
                        className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                      />
                      <button
                        type="submit"
                        disabled={postingComment || !commentDraft.trim()}
                        className="min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                      >
                        Publier
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Publish Modal (Facebook-style clean composer for Texte, Vidéo 60s/60Mo, or 1-5 Photos) */}
      {publishOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPublishOpen(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg bg-white border border-slate-200 dark:bg-[#0F2145] dark:border-white/15 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl max-h-[92vh] overflow-y-auto space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-white/10">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                {publishMode === 'text'
                  ? 'Créer une publication'
                  : publishMode === 'photos'
                    ? 'Publier des photos (max 5)'
                    : 'Publier une vidéo'}
              </h3>
              <button
                type="button"
                onClick={() => setPublishOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Format Switcher: Texte vs Video vs Photos (max 5) */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-[#152B56]">
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setPublishMode('text');
                }}
                className={`min-h-[40px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  publishMode === 'text'
                    ? 'bg-white text-[#2563EB] shadow-xs dark:bg-[#2563EB] dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <FileText className="w-4 h-4" />
                Texte
              </button>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setPublishMode('video');
                }}
                className={`min-h-[40px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  publishMode === 'video'
                    ? 'bg-white text-[#2563EB] shadow-xs dark:bg-[#2563EB] dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <Video className="w-4 h-4" />
                Vidéo
              </button>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setPublishMode('photos');
                }}
                className={`min-h-[40px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  publishMode === 'photos'
                    ? 'bg-white text-[#2563EB] shadow-xs dark:bg-[#2563EB] dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <Camera className="w-4 h-4" />
                Photos (5)
              </button>
            </div>

            {!currentUser ? (
              <div className="text-center py-6 space-y-4">
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Connectez-vous avec Google pour publier vos vidéos, photos et messages sur le fil FJ Cameroun.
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
              <form onSubmit={handlePublishVideo} noValidate className="relative space-y-3.5">
                <HoneypotField value={publishHoneypot} onChange={setPublishHoneypot} fieldName="video_site" />

                {/* Facebook Author + City/Category Header */}
                <div className="flex items-center gap-3">
                  <StoryAvatarVisual
                    name={currentUserDisplayName}
                    avatarUrl={currentUserAvatarUrl}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {currentUserDisplayName}
                    </p>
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
                        {SERVICE_CATEGORIES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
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

                {publishMode === 'text' ? (
                  <div className="space-y-3">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                          Votre message *
                        </label>
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {summary.length} / 1500
                        </span>
                      </div>
                      <textarea
                        rows={5}
                        required
                        value={summary}
                        onChange={(e) => setSummary(e.target.value)}
                        maxLength={1500}
                        placeholder="Exprimez-vous : disponibilité pour un chantier, conseil technique, recherche de matériel..."
                        className="w-full bg-slate-50 border border-slate-300 rounded-2xl px-3.5 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400 leading-relaxed"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-300 mr-1">
                        Fond :
                      </span>
                      <button
                        type="button"
                        onClick={() => setTextBackground('plain')}
                        className={`px-3 h-7 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors ${
                          textBackground === 'plain'
                            ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white'
                            : 'bg-white text-slate-700 border-slate-300 dark:bg-[#152B56] dark:text-slate-200 dark:border-white/20'
                        }`}
                      >
                        Standard
                      </button>
                      {['#2563EB', '#0F172A', '#059669', '#D97706', '#7C3AED'].map((color) => (
                        <button
                          key={color}
                          type="button"
                          onClick={() => setTextBackground(color)}
                          className={`w-7 h-7 rounded-full cursor-pointer transition-transform ${
                            textBackground === color
                              ? 'ring-2 ring-slate-900 dark:ring-white scale-110'
                              : 'opacity-75 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: color }}
                          aria-label={`Fond coloré ${color}`}
                          title="Carte colorée (pour textes courts)"
                        />
                      ))}
                    </div>
                  </div>
                ) : publishMode === 'photos' ? (
                  <div className="space-y-3">
                    <textarea
                      rows={3}
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      maxLength={1500}
                      placeholder="Dites quelque chose à propos de vos photos (chantier, matériel, disponibilité)..."
                      className="w-full bg-slate-50 border border-slate-300 rounded-2xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400 leading-relaxed"
                    />

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setPhotoPostKind('chantier')}
                        className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                          photoPostKind === 'chantier'
                            ? 'bg-blue-50 border-blue-500 text-blue-700 dark:bg-blue-500/20 dark:border-blue-400 dark:text-white'
                            : 'bg-slate-50 border-slate-200 text-slate-700 dark:bg-[#152B56] dark:border-white/15 dark:text-slate-300'
                        }`}
                      >
                        <HardHat className="w-4 h-4" />
                        Réalisation chantier
                      </button>
                      <button
                        type="button"
                        onClick={() => setPhotoPostKind('materiel')}
                        className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                          photoPostKind === 'materiel'
                            ? 'bg-amber-50 border-amber-500 text-amber-800 dark:bg-amber-500/20 dark:border-amber-400 dark:text-white'
                            : 'bg-slate-50 border-slate-200 text-slate-700 dark:bg-[#152B56] dark:border-white/15 dark:text-slate-300'
                        }`}
                      >
                        <Wrench className="w-4 h-4" />
                        Matériel / Outillage
                      </button>
                    </div>

                    <div className="bg-slate-50 border border-slate-200 dark:bg-[#152B56] dark:border-white/15 rounded-2xl p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Camera className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                          Photos ({preparedPhotos.length} / {MAX_POST_PHOTOS} max)
                        </span>
                        {preparedPhotos.length > 0 && (
                          <button
                            type="button"
                            onClick={clearPhotosSelection}
                            className="text-xs text-red-600 hover:text-red-700 dark:text-red-300 dark:hover:text-red-200 font-semibold cursor-pointer"
                          >
                            Tout retirer
                          </button>
                        )}
                      </div>

                      {preparedPhotos.length > 0 && (
                        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                          {preparedPhotos.map((img, idx) => (
                            <div
                              key={img.previewUrl}
                              className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-white/15 bg-black/10"
                            >
                              <img
                                src={img.previewUrl}
                                alt={`Aperçu ${idx + 1}`}
                                className="w-full h-full object-cover"
                              />
                              <button
                                type="button"
                                onClick={() => removePreparedPhoto(idx)}
                                className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/75 hover:bg-black text-white flex items-center justify-center cursor-pointer"
                                aria-label={`Retirer la photo ${idx + 1}`}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {preparedPhotos.length < MAX_POST_PHOTOS && (
                        <label className="w-full min-h-[48px] px-3 rounded-xl bg-white hover:bg-blue-50 border border-dashed border-blue-400 text-xs font-semibold text-blue-700 dark:bg-[#102145] dark:hover:bg-[#193368] dark:border-blue-400/50 dark:text-blue-200 flex items-center justify-center gap-2 cursor-pointer">
                          <ImagePlus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                          {preparingPhotos
                            ? 'Optimisation des photos...'
                            : preparedPhotos.length === 0
                              ? 'Sélectionner jusqu’à 5 photos'
                              : `Ajouter des photos (${MAX_POST_PHOTOS - preparedPhotos.length} restante${MAX_POST_PHOTOS - preparedPhotos.length > 1 ? 's' : ''})`}
                          <input
                            type="file"
                            accept="image/*,.jpg,.jpeg,.png,.webp,.heic,.heif"
                            multiple
                            disabled={preparingPhotos}
                            onChange={handlePhotoFilesChange}
                            className="sr-only"
                          />
                        </label>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* Facebook-style Caption above Video Picker */}
                    <textarea
                      rows={3}
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      maxLength={1500}
                      placeholder="Dites quelque chose à propos de cette vidéo..."
                      className="w-full bg-slate-50 border border-slate-300 rounded-2xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400 leading-relaxed"
                    />

                    {/* Facebook-style Video Dropzone / Preview Card */}
                    <div className="bg-slate-50 border border-slate-200 dark:bg-[#152B56] dark:border-white/15 rounded-2xl p-3 space-y-2.5">
                      {preparingVideo ? (
                        <div className="w-full min-h-[120px] px-4 py-5 rounded-xl bg-white dark:bg-[#102145] border border-blue-200 dark:border-blue-400/30 flex flex-col items-center justify-center gap-2.5 text-center">
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                            {mediaStatus || 'Vérification vidéo (max 30 s)...'}
                          </span>
                          <div className="w-full max-w-xs h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                            <div className="h-full w-1/2 bg-[#2563EB] dark:bg-blue-400 animate-pulse rounded-full" />
                          </div>
                        </div>
                      ) : !preparedVideo ? (
                        <label className="w-full min-h-[120px] px-4 py-5 rounded-xl bg-white hover:bg-blue-50/70 border-2 border-dashed border-slate-300 hover:border-blue-400 dark:bg-[#102145] dark:hover:bg-[#193368] dark:border-white/20 flex flex-col items-center justify-center gap-2 text-center cursor-pointer transition-colors">
                          <span className="w-11 h-11 rounded-full bg-blue-100 text-[#2563EB] dark:bg-blue-500/20 dark:text-blue-300 flex items-center justify-center">
                            <Film className="w-5 h-5" />
                          </span>
                          <span className="text-sm font-bold text-slate-900 dark:text-white">
                            Ajouter une vidéo
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-300">
                            Galerie, caméra ou fichiers · Max 30 s (compression MP4 720p auto)
                          </span>
                          <input
                            type="file"
                            accept="video/*,.mp4,.mov,.webm,.mkv,.3gp,.m4v,.avi"
                            onChange={handleVideoFileChange}
                            className="sr-only"
                          />
                        </label>
                      ) : (
                        <div className="space-y-2">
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
                              onClick={() => clearVideoSelection(false)}
                              className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/75 hover:bg-black text-white flex items-center justify-center cursor-pointer shadow-md"
                              aria-label="Retirer la vidéo"
                              title="Retirer la vidéo"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="text-slate-600 dark:text-slate-200 font-medium flex items-center gap-1.5 min-w-0 truncate">
                                {uploadPercent === 100 ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                                ) : (
                                  <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                                )}
                                <span className="truncate">
                                  {uploadPercent === 100
                                    ? mediaStatus || `Vidéo prête · ${preparedVideo.durationLabel}`
                                    : mediaStatus || `Vidéo sélectionnée · ${formatFileSize(preparedVideo.videoBlob.size)}`}
                                </span>
                              </span>

                              <div className="flex items-center gap-2.5 shrink-0">
                                {uploadPercent !== null && uploadPercent < 100 && (
                                  <>
                                    <span className="text-[11px] font-extrabold tabular-nums text-[#2563EB] dark:text-blue-300">
                                      {uploadPercent}%
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => clearVideoSelection(true)}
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
                                    accept="video/*,.mp4,.mov,.webm,.mkv,.3gp,.m4v,.avi"
                                    onChange={handleVideoFileChange}
                                    className="sr-only"
                                  />
                                </label>
                              </div>
                            </div>

                            {uploadPercent !== null && uploadPercent < 100 && (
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
                  </div>
                )}

                {/* Collapsible Advanced Options (kept tucked away like Facebook) */}
                <div className="border border-slate-200 dark:border-white/10 rounded-2xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setAdvancedOptionsOpen((prev) => !prev)}
                    className="w-full min-h-[42px] px-3.5 py-2 bg-slate-50 hover:bg-slate-100 dark:bg-[#152B56] dark:hover:bg-[#1A3569] flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                  >
                    <span>Options avancées (titre, WhatsApp, points clés)</span>
                    {advancedOptionsOpen ? (
                      <ChevronUp className="w-4 h-4 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 shrink-0" />
                    )}
                  </button>

                  {advancedOptionsOpen && (
                    <div className="p-3.5 space-y-3 bg-white dark:bg-[#0F2145] border-t border-slate-200 dark:border-white/10">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          {publishMode === 'text'
                            ? 'Objet / titre'
                            : publishMode === 'photos'
                              ? 'Titre de la publication'
                              : 'Titre de la vidéo'}{' '}
                          <span className="text-slate-400 font-normal">(optionnel)</span>
                        </label>
                        <input
                          type="text"
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          maxLength={120}
                          placeholder={
                            publishMode === 'text'
                              ? 'Ex: Disponible cette semaine sur Douala pour vos dépannages'
                              : publishMode === 'photos'
                                ? photoPostKind === 'materiel'
                                  ? 'Ex: Kit onduleur solaire hybride 5 kVA + câbles'
                                  : 'Ex: Pose complète tableau triphasé à Bonapriso'
                                : "Ex: Câblage d'un inverseur automatique 63A"
                          }
                          className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                        />
                      </div>

                      <div className={`grid gap-3 ${publishMode === 'video' ? 'grid-cols-2' : 'grid-cols-1'}`}>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                            Numéro WhatsApp
                          </label>
                          <input
                            type="tel"
                            value={whatsappPhone}
                            onChange={(e) => setWhatsappPhone(e.target.value)}
                            maxLength={30}
                            placeholder="+237 6XX XX XX XX"
                            className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                          />
                        </div>
                        {publishMode === 'video' && (
                          <div>
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Durée</label>
                            <input
                              type="text"
                              value={duration}
                              onChange={(e) => setDuration(e.target.value)}
                              maxLength={15}
                              placeholder="00:30"
                              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 tabular-nums focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                            />
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          {publishMode === 'photos' ? 'Points clés / équipements' : 'Points clés'}{' '}
                          <span className="text-slate-400 font-normal">(optionnels, un par ligne)</span>
                        </label>
                        <textarea
                          rows={2}
                          value={stepsText}
                          onChange={(e) => setStepsText(e.target.value)}
                          placeholder={
                            publishMode === 'text'
                              ? 'Intervention rapide 7j/7\nDevis gratuit sur place'
                              : publishMode === 'photos'
                                ? 'Garantie installation 12 mois\nMatériel neuf sous carton'
                                : 'Couper le disjoncteur principal\nTester la tension au multimètre'
                          }
                          className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 dark:bg-[#152B56] dark:border-white/15 dark:text-white dark:focus:border-blue-400"
                        />
                      </div>

                      {publishMode !== 'text' && (
                        <div className="flex items-center gap-3">
                          <span className="text-xs text-slate-700 dark:text-slate-300">Thème :</span>
                          {['#2563EB', '#0284C7', '#D97706', '#0D9488', '#7C3AED'].map((color) => (
                            <button
                              key={color}
                              type="button"
                              onClick={() => setAccentColor(color)}
                              className={`w-7 h-7 rounded-full cursor-pointer ${
                                accentColor === color ? 'ring-2 ring-slate-900 dark:ring-white scale-110' : 'opacity-70'
                              }`}
                              style={{ backgroundColor: color }}
                              aria-label={`Couleur ${color}`}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={
                    (publishMode === 'photos' && preparingPhotos) ||
                    (publishMode === 'video' && !preparedVideo)
                  }
                  className="w-full min-h-[48px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-sm"
                >
                  <Plus className="w-4 h-4" />
                  {publishMode === 'text'
                    ? 'Publier'
                    : publishMode === 'photos'
                      ? `Publier ${preparedPhotos.length > 0 ? `(${preparedPhotos.length})` : ''}`
                      : 'Publier la vidéo'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Author Published Videos & Profile Modal (triggered by clicking profile photo on any video) */}
      {authorModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setAuthorModal(null)}
        >
          <div
            className="w-full sm:max-w-xl bg-white border border-slate-200 dark:bg-[#0F2145] dark:border-white/15 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl max-h-[88vh] flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <StoryAvatarVisual
                  name={authorModal.name}
                  avatarUrl={authorModal.avatarUrl}
                  size="lg"
                />
                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white truncate">{authorModal.name}</h3>
                  <p className="text-xs text-blue-600 dark:text-blue-300 truncate">
                    {authorModal.city} · {authorModal.category}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 tabular-nums">
                    {authorPublishedVideos.length} publication
                    {authorPublishedVideos.length > 1 ? 's' : ''} ·{' '}
                    {authorPublishedVideos.reduce((sum, v) => sum + (v.viewsCount || 0), 0)} vues ·{' '}
                    {authorPublishedVideos.reduce(
                      (sum, v) => sum + (likesCountByVideoId[v.id] || 0),
                      0
                    )}{' '}
                    j&apos;aime
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAuthorModal(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white cursor-pointer shrink-0"
                aria-label="Fermer le profil créateur"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(!currentUser || authorModal.uid !== currentUser.uid) && (
                <button
                  type="button"
                  onClick={() =>
                    onToggleFollow(authorModal.uid, authorModal.name, authorModal.avatarUrl)
                  }
                  className={`flex-1 min-h-[42px] px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    followedIds.has(authorModal.uid)
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-400/40'
                      : 'bg-blue-600 hover:bg-blue-500 text-white'
                  }`}
                >
                  {followedIds.has(authorModal.uid) ? (
                    <>
                      <UserCheck className="w-4 h-4" />
                      Abonné
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-4 h-4" />
                      Suivre
                    </>
                  )}
                </button>
              )}

              <a
                href={buildWhatsAppUrl(
                  authorModal.whatsappPhone,
                  `Bonjour ${authorModal.name}, j'ai découvert vos publications sur FJ Cameroun.`
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-4 h-4" />
                WhatsApp
              </a>

              {(!currentUser || authorModal.uid !== currentUser.uid) && (
                <button
                  type="button"
                  onClick={() => {
                    const target = authorModal;
                    setAuthorModal(null);
                    onOpenChat({
                      recipientUid: target.uid,
                      recipientName: target.name,
                      recipientAvatarUrl: target.avatarUrl,
                      whatsappPhone: target.whatsappPhone,
                      contextTitle: `Publications de ${target.name}`,
                    });
                  }}
                  className="min-h-[42px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  Sur FJ
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                Publications ({authorPublishedVideos.length})
              </p>
              {authorPublishedVideos.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                  Aucune publication disponible pour cet utilisateur.
                </p>
              ) : (
                authorPublishedVideos.map((vid) => {
                  const vLikes = likesCountByVideoId[vid.id] || 0;
                  const vComments = (commentsByVideoId[vid.id] || []).length;
                  const vShares = vid.sharesCount || 0;
                  const vidPhotos = (vid.photoUrls || []).map(sanitizeMediaUrl).filter(Boolean);
                  const hasVid = Boolean(sanitizeMediaUrl(vid.videoUrl));
                  const safeThumb = sanitizeMediaUrl(vid.thumbnailUrl) || vidPhotos[0] || '';
                  return (
                    <button
                      key={vid.id}
                      type="button"
                      onClick={() => {
                        if (!hasVid && vidPhotos.length > 0) {
                          setAuthorModal(null);
                          openPostLightbox(vid, 0);
                        } else {
                          openSpecificVideoFromAuthor(vid);
                        }
                      }}
                      className="w-full text-left bg-slate-50 hover:bg-slate-100 border border-slate-200 dark:bg-[#152B56] dark:hover:bg-[#1A3569] dark:border-white/10 rounded-2xl p-3 flex items-center gap-3 transition-colors cursor-pointer group"
                    >
                      <div
                        className="relative w-28 h-20 rounded-xl overflow-hidden shrink-0 bg-black flex items-center justify-center"
                        style={{
                          background: `linear-gradient(145deg, ${
                            vid.accentColor === 'plain' ? '#2563EB' : vid.accentColor
                          }55, #09152B)`,
                        }}
                      >
                        {safeThumb && (
                          <img
                            src={safeThumb}
                            alt={vid.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                        )}
                        <span className="absolute inset-0 bg-black/30 flex items-center justify-center">
                          {hasVid ? (
                            <Play className="w-5 h-5 text-white fill-white" />
                          ) : vidPhotos.length > 0 ? (
                            <Camera className="w-5 h-5 text-white" />
                          ) : (
                            <FileText className="w-5 h-5 text-white" />
                          )}
                        </span>
                        <span className="absolute bottom-1 right-1 bg-black/75 text-[10px] font-semibold px-1.5 py-0.5 rounded text-white tabular-nums">
                          {hasVid
                            ? vid.duration
                            : vidPhotos.length > 0
                              ? `${vidPhotos.length} photo${vidPhotos.length > 1 ? 's' : ''}`
                              : 'Texte'}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-sm font-bold text-slate-900 dark:text-white line-clamp-1">
                          {!hasVid && vidPhotos.length === 0 && /^Publication\s+/i.test(vid.title) && vid.summary
                            ? vid.summary
                            : vid.title}
                        </p>
                        <p className="text-[11px] text-blue-600 dark:text-blue-300">
                          {vid.category} · {vid.city}
                        </p>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums pt-0.5">
                          <span className="inline-flex items-center gap-1">
                            <Eye className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" />
                            {vid.viewsCount ? `${vid.viewsCount}` : vid.viewsLabel}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Heart className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400" />
                            {vLikes}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MessageSquare className="w-3.5 h-3.5 text-blue-600 dark:text-blue-300" />
                            {vComments}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Share2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-300" />
                            {vShares}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
