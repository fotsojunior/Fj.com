import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Loader2,
  MessageCircle,
  Pause,
  Play,
  Send,
  Trash2,
  UserCheck,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { trackAnalyticsEvent } from '../lib/consentAnalytics';
import { fastDownloadMedia } from '../lib/mediaCompression';
import { isValidFirestoreId } from '../lib/notifications';
import { dispatchBackgroundPushNotification } from '../lib/pushNotifications';
import { formatStoryRemainingTime, getStoryCreatedMillis } from '../lib/storyUtils';
import { deleteSupabaseStatut, supabase, type AppUser as User } from '../lib/supabase';
import {
  SUPABASE_SYNC_EVENT,
  fetchSupabaseStatutInteractions,
  recordSupabaseStatutReaction,
  recordSupabaseStatutView,
  sendSupabaseFjMessage,
} from '../lib/supabaseDb';
import { sanitizeMediaUrl } from '../lib/url';
import { checkFormAntiSpam, HoneypotField } from '../lib/validation';
import { warmMediaImage, warmUpcomingVideos, type VideoWarmItem } from '../lib/videoPreloader';
import { buildWhatsAppUrl } from '../lib/whatsapp';
import type { ProfileViewTarget, StoryInteraction, StoryItem, UserAccount } from '../types';
import { OptimizedVideo } from './OptimizedVideo';
import { StoryAvatarVisual } from './StoryAvatarVisual';

export interface StoryGroup {
  authorUid: string;
  authorName: string;
  authorAvatarUrl?: string;
  whatsappPhone?: string;
  stories: StoryItem[];
}

interface StoryViewerModalProps {
  groups: StoryGroup[];
  initialAuthorUid: string | null;
  seenStoryIds: Set<string>;
  onMarkSeen: (storyId: string) => void;
  currentUser: User | null;
  userAccount: UserAccount | null;
  followedIds: Set<string>;
  onToggleFollow: (techId: string, techName: string) => Promise<void>;
  onRequestAuth: () => void;
  onBookAuthor: (authorUid: string, authorName: string, category: string, city: string) => void;
  onOpenProfile?: (target: ProfileViewTarget) => void;
  onNotify: (msg: string) => void;
  onStoryDeleted?: (storyId: string) => void;
  onClose: () => void;
}

const IMAGE_STORY_DURATION_MS = 5500;
const QUICK_REACTIONS = ['👍', '❤️', '🔥', '👏'];

function formatRelativeTime(createdAt: unknown): string {
  const millis = getStoryCreatedMillis(createdAt);
  if (!millis) return "Aujourd'hui";
  const diffSec = Math.max(0, Math.floor((Date.now() - millis) / 1000));
  if (diffSec < 60) return "À l'instant";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Il y a ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Il y a ${diffHours} h`;
  const diffDays = Math.floor(diffHours / 24);
  return `Il y a ${diffDays} j`;
}

export const StoryViewerModal: React.FC<StoryViewerModalProps> = ({
  groups,
  initialAuthorUid,
  seenStoryIds,
  onMarkSeen,
  currentUser,
  userAccount,
  followedIds,
  onToggleFollow,
  onRequestAuth,
  onBookAuthor,
  onOpenProfile,
  onNotify,
  onStoryDeleted,
  onClose,
}) => {
  const [groupIdx, setGroupIdx] = useState(0);
  const [storyIdx, setStoryIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [isHoldPaused, setIsHoldPaused] = useState(false);
  const [isManualPaused, setIsManualPaused] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyHoneypot, setReplyHoneypot] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [downloadPct, setDownloadPct] = useState<number | null>(null);
  const [readyStoryIds, setReadyStoryIds] = useState<Set<string>>(() => new Set());
  const [storyPreloadReadyTick, setStoryPreloadReadyTick] = useState(0);
  const [interactions, setInteractions] = useState<StoryInteraction[]>([]);
  const [isViewersOpen, setIsViewersOpen] = useState(false);
  const [viewersFilter, setViewersFilter] = useState<'all' | 'reactions'>('all');
  const [isVideoBuffering, setIsVideoBuffering] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pointerDownTimeRef = useRef<number>(0);
  const touchStartXRef = useRef<number | null>(null);
  const elapsedMsRef = useRef<number>(0);
  const lastFrameTimeRef = useRef<number>(0);
  const recordedViewsRef = useRef<Set<string>>(new Set());

  // Open on the selected author's first unseen story (WhatsApp / Facebook behavior)
  useEffect(() => {
    if (!initialAuthorUid || groups.length === 0) return;
    const foundGroupIdx = groups.findIndex((g) => g.authorUid === initialAuthorUid);
    const safeGroupIdx = foundGroupIdx >= 0 ? foundGroupIdx : 0;
    const targetGroup = groups[safeGroupIdx];
    const firstUnseenIdx = targetGroup.stories.findIndex((s) => !seenStoryIds.has(s.id));
    setGroupIdx(safeGroupIdx);
    setStoryIdx(firstUnseenIdx >= 0 ? firstUnseenIdx : 0);
    setProgress(0);
    elapsedMsRef.current = 0;
    setIsHoldPaused(false);
    setIsManualPaused(false);
    setMuted(false);
    setReplyText('');
    setIsViewersOpen(false);
    setViewersFilter('all');
  }, [initialAuthorUid]); // intentionally keyed on open trigger only

  const activeGroup = groups[groupIdx] || null;
  const activeStory = activeGroup?.stories[storyIdx] || null;
  const isPaused =
    isHoldPaused || isManualPaused || isInputFocused || isViewersOpen || deleting || sendingReply;

  // Mark story seen immediately when shown + record persistent view count
  useEffect(() => {
    if (!activeStory) return;
    onMarkSeen(activeStory.id);
  }, [activeStory?.id, onMarkSeen]);

  useEffect(() => {
    if (!initialAuthorUid || !activeStory) return;
    const storyId = activeStory.id;
    const isStoryAuthor = Boolean(currentUser && currentUser.uid === activeStory.authorUid);
    let cancelled = false;
    setIsViewersOpen(false);
    setViewersFilter('all');
    setInteractions([]);

    if (!currentUser) {
      return;
    }

    const loadInteractions = async () => {
      const list = await fetchSupabaseStatutInteractions(storyId, currentUser.uid, isStoryAuthor);
      if (!cancelled) {
        setInteractions(list);
      }
    };

    void loadInteractions();

    const handleSync = (event: Event) => {
      const custom = event as CustomEvent<{ scope?: string }>;
      if (custom.detail?.scope === 'statut_interactions') {
        void loadInteractions();
      }
    };
    window.addEventListener(SUPABASE_SYNC_EVENT, handleSync);

    if (!isStoryAuthor) {
      return () => {
        cancelled = true;
        window.removeEventListener(SUPABASE_SYNC_EVENT, handleSync);
      };
    }

    const channel = supabase
      .channel(`story_interactions_${storyId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'statut_interactions',
          filter: `statut_id=eq.${storyId}`,
        },
        () => {
          void loadInteractions();
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      window.removeEventListener(SUPABASE_SYNC_EVENT, handleSync);
      void supabase.removeChannel(channel);
    };
  }, [initialAuthorUid, activeStory?.id, activeStory?.authorUid, currentUser?.uid]);

  useEffect(() => {
    if (!initialAuthorUid || !activeStory || !currentUser) return;
    if (currentUser.uid === activeStory.authorUid) return;
    const key = `${activeStory.id}_${currentUser.uid}`;
    if (recordedViewsRef.current.has(key)) return;
    recordedViewsRef.current.add(key);

    const viewerName = (userAccount?.displayName || currentUser.displayName || 'Membre FJ')
      .trim()
      .slice(0, 80);
    const viewerAvatarUrl = (userAccount?.avatarUrl || currentUser.photoURL || '').slice(0, 1000);
    const nowIso = new Date().toISOString();

    setInteractions((prev) => {
      if (prev.some((item) => item.viewerUid === currentUser.uid)) return prev;
      return [
        {
          id: key,
          statutId: activeStory.id,
          viewerUid: currentUser.uid,
          viewerName,
          viewerAvatarUrl,
          viewedAt: nowIso,
        },
        ...prev,
      ];
    });

    void recordSupabaseStatutView({
      statutId: activeStory.id,
      viewerUid: currentUser.uid,
      viewerName,
      viewerAvatarUrl,
    });
  }, [
    initialAuthorUid,
    activeStory?.id,
    activeStory?.authorUid,
    currentUser,
    userAccount?.displayName,
    userAccount?.avatarUrl,
  ]);

  const markStoryReady = useCallback((storyId: string) => {
    setReadyStoryIds((prev) => {
      if (prev.has(storyId)) return prev;
      const next = new Set(prev);
      next.add(storyId);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!initialAuthorUid || !activeStory) return;
    setStoryPreloadReadyTick(0);
    const t = window.setTimeout(() => setStoryPreloadReadyTick(1), 1100);
    return () => window.clearTimeout(t);
  }, [initialAuthorUid, activeStory?.id]);

  // Sequentially preload only the immediate next story once the active story is buffered
  useEffect(() => {
    if (!initialAuthorUid || !activeGroup || !activeStory) return;
    const isActiveVideo = activeStory.mediaType === 'video' && Boolean(sanitizeMediaUrl(activeStory.mediaUrl));
    const currentReady =
      !isActiveVideo || readyStoryIds.has(activeStory.id) || storyPreloadReadyTick > 0;
    if (!currentReady) return;

    const upcomingStories: StoryItem[] = [];
    const nextInGroup = activeGroup.stories[storyIdx + 1];
    if (nextInGroup) {
      upcomingStories.push(nextInGroup);
    } else if (groupIdx < groups.length - 1) {
      const nextGroup = groups[groupIdx + 1];
      const nextUnseen =
        nextGroup.stories.find((s) => !seenStoryIds.has(s.id)) || nextGroup.stories[0];
      if (nextUnseen) upcomingStories.push(nextUnseen);
    }

    const videoQueue: VideoWarmItem[] = [];
    for (const s of upcomingStories) {
      const media = sanitizeMediaUrl(s.mediaUrl);
      const thumb = sanitizeMediaUrl(s.thumbnailUrl);
      if (s.mediaType === 'image' && media) {
        warmMediaImage(media);
      } else if (s.mediaType === 'video' && media) {
        videoQueue.push({ videoUrl: media, posterUrl: thumb });
      }
    }
    if (videoQueue.length > 0) {
      warmUpcomingVideos(videoQueue);
    }
  }, [
    initialAuthorUid,
    activeGroup,
    activeStory,
    storyIdx,
    groupIdx,
    groups,
    seenStoryIds,
    readyStoryIds,
    storyPreloadReadyTick,
  ]);

  const goNext = useCallback(() => {
    if (!activeGroup) {
      onClose();
      return;
    }
    if (storyIdx < activeGroup.stories.length - 1) {
      setStoryIdx((prev) => prev + 1);
      setProgress(0);
      elapsedMsRef.current = 0;
      return;
    }
    if (groupIdx < groups.length - 1) {
      const nextGroup = groups[groupIdx + 1];
      const nextUnseen = nextGroup.stories.findIndex((s) => !seenStoryIds.has(s.id));
      setGroupIdx((prev) => prev + 1);
      setStoryIdx(nextUnseen >= 0 ? nextUnseen : 0);
      setProgress(0);
      elapsedMsRef.current = 0;
      return;
    }
    onClose();
  }, [activeGroup, storyIdx, groupIdx, groups, seenStoryIds, onClose]);

  const goPrev = useCallback(() => {
    if (storyIdx > 0) {
      setStoryIdx((prev) => prev - 1);
      setProgress(0);
      elapsedMsRef.current = 0;
      return;
    }
    if (groupIdx > 0) {
      const prevGroup = groups[groupIdx - 1];
      setGroupIdx((prev) => prev - 1);
      setStoryIdx(Math.max(0, prevGroup.stories.length - 1));
      setProgress(0);
      elapsedMsRef.current = 0;
      return;
    }
    // Restart first story from 0
    elapsedMsRef.current = 0;
    setProgress(0);
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
    }
  }, [storyIdx, groupIdx, groups]);

  // Reset elapsed timer & buffering indicator on story change
  useEffect(() => {
    elapsedMsRef.current = 0;
    setProgress(0);
    setIsVideoBuffering(
      Boolean(activeStory && activeStory.mediaType === 'video' && sanitizeMediaUrl(activeStory.mediaUrl))
    );
  }, [activeStory?.id, activeStory?.mediaType, activeStory?.mediaUrl]);

  // Progress timer for image / text stories
  useEffect(() => {
    if (!initialAuthorUid || !activeStory) return;
    if (activeStory.mediaType === 'video' && activeStory.mediaUrl) return;
    if (isPaused) return;

    let rafId = 0;
    lastFrameTimeRef.current = performance.now();

    const tick = (now: number) => {
      const delta = now - lastFrameTimeRef.current;
      lastFrameTimeRef.current = now;
      elapsedMsRef.current += delta;
      const pct = Math.min(100, (elapsedMsRef.current / IMAGE_STORY_DURATION_MS) * 100);
      setProgress(pct);
      if (elapsedMsRef.current >= IMAGE_STORY_DURATION_MS) {
        goNext();
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [initialAuthorUid, activeStory?.id, activeStory?.mediaType, activeStory?.mediaUrl, isPaused, goNext]);

  // Playback & mute state is handled cleanly inside OptimizedVideo without competing play/pause calls

  // Keyboard navigation
  useEffect(() => {
    if (!initialAuthorUid) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isInputFocused) return;
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') goNext();
      if (e.key === 'ArrowLeft') goPrev();
      if (e.key === ' ') {
        e.preventDefault();
        setIsManualPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [initialAuthorUid, isInputFocused, onClose, goNext, goPrev]);

  const activeMediaCount = activeGroup?.stories.length || 0;
  const waHref = useMemo(() => {
    if (!activeGroup || !activeStory) return 'https://wa.me/';
    const targetPhone = activeStory.whatsappPhone || activeGroup.whatsappPhone;
    return buildWhatsAppUrl(
      targetPhone,
      `Bonjour ${activeGroup.authorName}, je réagis à votre statut « ${activeStory.title} » sur FJ Cameroun.`
    );
  }, [activeGroup, activeStory]);

  if (!initialAuthorUid || !activeGroup || !activeStory) return null;

  const isAuthor = Boolean(currentUser && currentUser.uid === activeStory.authorUid);
  const isFollowed = followedIds.has(activeStory.authorUid);
  const safeMediaUrl = sanitizeMediaUrl(activeStory.mediaUrl);
  const safeThumbUrl = sanitizeMediaUrl(activeStory.thumbnailUrl);
  const isVideo = activeStory.mediaType === 'video' && Boolean(safeMediaUrl);

  const handleToggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    const vid = videoRef.current;
    if (vid) {
      vid.muted = nextMuted;
      vid.volume = 1;
      if (!nextMuted && vid.paused && !isPaused) {
        vid.play().catch(() => {});
      }
    }
  };

  const handleDelete = async () => {
    if (!currentUser || !isAuthor) return;
    setDeleting(true);
    try {
      await deleteSupabaseStatut(activeStory.id);
      onStoryDeleted?.(activeStory.id);
      onNotify('Statut supprimé.');
      if (activeMediaCount <= 1) {
        onClose();
      } else {
        setStoryIdx((prev) => Math.max(0, prev - 1));
      }
    } catch (error) {
      console.error('Story delete error:', error);
      onNotify('Impossible de supprimer ce statut.');
    } finally {
      setDeleting(false);
    }
  };

  const sendQuickReply = async (messageText: string) => {
    const clean = messageText.trim();
    if (!clean) return;
    const spamError = checkFormAntiSpam('story-reply', replyHoneypot, 2000);
    if (spamError) {
      onNotify(spamError);
      return;
    }
    if (!currentUser) {
      onRequestAuth();
      return;
    }

    const senderName = (userAccount?.displayName || currentUser.displayName || 'Membre FJ')
      .trim()
      .slice(0, 80);
    const senderAvatarUrl = (userAccount?.avatarUrl || currentUser.photoURL || '').slice(0, 1000);

    setSendingReply(true);
    try {
      const contextTitle = `Statut : ${activeStory.title}`.slice(0, 120);
      const created = await sendSupabaseFjMessage({
        senderUid: currentUser.uid,
        senderName,
        senderAvatarUrl,
        recipientUid: activeStory.authorUid,
        recipientName: activeStory.authorName.slice(0, 80),
        contextTitle,
        text: clean.slice(0, 800),
        notificationTitle: `Réponse à votre statut de ${senderName}`,
      });

      if (
        activeStory.authorUid !== currentUser.uid &&
        isValidFirestoreId(activeStory.authorUid)
      ) {
        dispatchBackgroundPushNotification(currentUser, {
          recipientUid: activeStory.authorUid,
          type: 'message',
          title: `Réponse à votre statut de ${senderName}`,
          body: clean.slice(0, 220),
          relatedId: created.id,
          senderName,
          url: `/?tab=compte&subtab=requests&chatUid=${encodeURIComponent(currentUser.uid)}&chatName=${encodeURIComponent(senderName)}`,
        });
      }
      setReplyText('');
      setIsInputFocused(false);
      onNotify(`Réponse envoyée à ${activeStory.authorName} !`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Impossible d'envoyer la réponse.");
    } finally {
      setSendingReply(false);
    }
  };

  const handleQuickReaction = async (emoji: string) => {
    if (!currentUser) {
      onRequestAuth();
      return;
    }

    const viewerName = (userAccount?.displayName || currentUser.displayName || 'Membre FJ')
      .trim()
      .slice(0, 80);
    const viewerAvatarUrl = (userAccount?.avatarUrl || currentUser.photoURL || '').slice(0, 1000);
    const nowIso = new Date().toISOString();
    const interactionId = `${activeStory.id}_${currentUser.uid}`;

    setInteractions((prev) => {
      const existing = prev.find((item) => item.viewerUid === currentUser.uid);
      const nextItem: StoryInteraction = {
        id: interactionId,
        statutId: activeStory.id,
        viewerUid: currentUser.uid,
        viewerName,
        viewerAvatarUrl,
        reaction: emoji,
        viewedAt: existing?.viewedAt || nowIso,
        reactedAt: nowIso,
      };
      return [nextItem, ...prev.filter((item) => item.viewerUid !== currentUser.uid)];
    });

    await recordSupabaseStatutReaction({
      statutId: activeStory.id,
      viewerUid: currentUser.uid,
      viewerName,
      viewerAvatarUrl,
      reaction: emoji,
    });

    await sendQuickReply(`${emoji} (réaction à votre statut « ${activeStory.title} »)`);
  };

  const viewCount = interactions.length;
  const reactionsList = interactions.filter((item) => Boolean(item.reaction));
  const uniqueReactionEmojis = Array.from(
    new Set(reactionsList.map((item) => item.reaction).filter((r): r is string => Boolean(r)))
  ).slice(0, 4);
  const myReaction = currentUser
    ? interactions.find((item) => item.viewerUid === currentUser.uid)?.reaction
    : undefined;
  const displayedInteractions = viewersFilter === 'reactions' ? reactionsList : interactions;

  const handleStagePointerDown = () => {
    pointerDownTimeRef.current = performance.now();
    setIsHoldPaused(true);
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const heldMs = performance.now() - pointerDownTimeRef.current;
    setIsHoldPaused(false);
    if (heldMs > 240) {
      return; // Long press was a hold-to-pause
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    if (relX < rect.width * 0.3) {
      goPrev();
    } else {
      goNext();
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartXRef.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const dx = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(dx) > 65) {
      setIsHoldPaused(false);
      elapsedMsRef.current = 0;
      setProgress(0);
      if (dx < 0) {
        if (groupIdx < groups.length - 1) {
          const nextGroup = groups[groupIdx + 1];
          const nextUnseen = nextGroup.stories.findIndex((s) => !seenStoryIds.has(s.id));
          setGroupIdx(groupIdx + 1);
          setStoryIdx(nextUnseen >= 0 ? nextUnseen : 0);
        } else {
          onClose();
        }
      } else if (groupIdx > 0) {
        setGroupIdx(groupIdx - 1);
        setStoryIdx(0);
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Statut de ${activeStory.authorName}`}
      className="fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex items-center justify-center sm:p-4"
    >
      {/* Desktop Previous Author Arrow */}
      {groupIdx > 0 && (
        <button
          type="button"
          onClick={goPrev}
          className="hidden sm:flex w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white items-center justify-center mr-4 cursor-pointer shrink-0"
          aria-label="Statut précédent"
        >
          <ChevronLeft className="w-6 h-6" />
        </button>
      )}

      {/* WhatsApp / Facebook Fullscreen Story Stage */}
      <div
        className="relative w-full h-[100dvh] sm:h-[90vh] sm:max-w-[430px] sm:rounded-3xl overflow-hidden bg-[#09152B] border border-white/10 shadow-2xl flex flex-col select-none"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* Top Segmented Progress Bars + Header Overlay */}
        <div
          className={`absolute top-0 inset-x-0 z-30 pt-3 px-3 pb-6 bg-gradient-to-b from-black/85 via-black/45 to-transparent transition-opacity ${
            isHoldPaused ? 'opacity-20' : 'opacity-100'
          }`}
        >
          {/* Multi-segment progress track (1 segment per story in group) */}
          <div className="flex items-center gap-1.5 mb-3">
            {activeGroup.stories.map((st, idx) => {
              const fillPct =
                idx < storyIdx ? 100 : idx === storyIdx ? progress : 0;
              const isBufferingActiveBar = idx === storyIdx && isVideo && isVideoBuffering && !isPaused;
              return (
                <div
                  key={st.id}
                  className="h-1 flex-1 rounded-full bg-white/30 overflow-hidden"
                >
                  <div
                    className={`h-full bg-white rounded-full transition-none ${
                      isBufferingActiveBar ? 'animate-pulse opacity-80' : ''
                    }`}
                    style={{ width: `${fillPct}%` }}
                  />
                </div>
              );
            })}
          </div>

          {/* Author Row + Controls */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                if (!onOpenProfile) return;
                onClose();
                onOpenProfile({
                  uid: activeStory.authorUid,
                  name: activeStory.authorName,
                  avatarUrl: activeStory.authorAvatarUrl,
                  whatsappPhone: activeGroup.whatsappPhone,
                  city: activeStory.city,
                  specialty: activeStory.category,
                });
              }}
              className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
              aria-label={`Voir le profil de ${activeStory.authorName}`}
            >
              <StoryAvatarVisual
                name={activeStory.authorName}
                avatarUrl={activeStory.authorAvatarUrl}
                variant={activeStory.variant}
                size="sm"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-bold text-white group-hover:underline truncate">
                    {activeStory.authorName}
                  </p>
                  <span className="text-[11px] text-slate-300 shrink-0">
                    {formatRelativeTime(activeStory.createdAt)} · {formatStoryRemainingTime(activeStory.createdAt)}
                  </span>
                </div>
                <p className="text-[11px] text-blue-200 truncate">
                  {activeStory.city} · {activeStory.category}
                </p>
              </div>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsManualPaused((p) => !p)}
                className="w-9 h-9 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center cursor-pointer"
                aria-label={isPaused ? 'Reprendre' : 'Mettre en pause'}
              >
                {isPaused ? <Play className="w-4 h-4 fill-white" /> : <Pause className="w-4 h-4" />}
              </button>

              {isVideo && (
                <button
                  type="button"
                  onClick={handleToggleMute}
                  className="w-9 h-9 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center cursor-pointer"
                  aria-label={muted ? 'Activer le son' : 'Couper le son'}
                >
                  {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              )}

              {safeMediaUrl && (
                <button
                  type="button"
                  disabled={downloadPct !== null}
                  onClick={async () => {
                    if (!safeMediaUrl) return;
                    setDownloadPct(1);
                    try {
                      await fastDownloadMedia(
                        safeMediaUrl,
                        activeStory.title || activeStory.authorName,
                        (pct) => setDownloadPct(pct),
                        { mediaKind: isVideo ? 'video' : 'image' }
                      );
                      onNotify('Statut enregistré !');
                    } catch (err) {
                      onNotify(
                        err instanceof Error && err.message
                          ? err.message
                          : 'Erreur lors du téléchargement du statut.'
                      );
                    } finally {
                      setDownloadPct(null);
                    }
                  }}
                  className="w-9 h-9 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center cursor-pointer text-[10px] font-bold"
                  title="Télécharger"
                  aria-label="Télécharger le statut"
                >
                  {downloadPct !== null ? `${downloadPct}%` : <Download className="w-4 h-4" />}
                </button>
              )}

              {isAuthor && (
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDelete}
                  className="w-9 h-9 rounded-full bg-red-500/25 hover:bg-red-500/45 text-red-200 flex items-center justify-center cursor-pointer"
                  aria-label="Supprimer ce statut"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>

        {/* Interactive Tap / Hold-to-Pause Media Canvas */}
        <div
          className="relative flex-1 w-full flex items-center justify-center overflow-hidden cursor-pointer"
          style={{
            background: `linear-gradient(160deg, ${activeStory.accentColor}55 0%, #0A1833 55%, #050B18 100%)`,
          }}
          onPointerDown={handleStagePointerDown}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={() => setIsHoldPaused(false)}
        >
          {activeStory.mediaType === 'image' && safeMediaUrl && (
            <img
              src={safeMediaUrl}
              alt={activeStory.title}
              className="w-full h-full object-contain bg-black"
            />
          )}

          {isVideo && (
            <OptimizedVideo
              videoRef={videoRef}
              src={safeMediaUrl}
              poster={safeThumbUrl}
              controls={false}
              muted={muted}
              playsInline
              autoPlayWhenVisible
              forceAttachSrc
              preloadMode="auto"
              paused={isPaused}
              threshold={0.2}
              skeletonLabel="Chargement du statut..."
              ariaLabel={activeStory.title}
              onPlaybackReady={() => {
                setIsVideoBuffering(false);
                markStoryReady(activeStory.id);
              }}
              onWaiting={() => setIsVideoBuffering(true)}
              onPlaying={() => setIsVideoBuffering(false)}
              onAutoMute={() => setMuted(true)}
              containerClassName="relative w-full h-full flex items-center justify-center bg-black"
              className="w-full h-full object-contain bg-black"
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                setIsVideoBuffering(false);
                if (v.duration > 0) {
                  setProgress(Math.min(100, (v.currentTime / v.duration) * 100));
                }
              }}
              onEnded={goNext}
            />
          )}

          {isVideo && isVideoBuffering && !isPaused && (
            <div
              role="status"
              aria-live="polite"
              className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 pointer-events-none px-3 py-1 rounded-full bg-black/70 border border-white/15 text-[11px] font-medium text-slate-100 inline-flex items-center gap-1.5 backdrop-blur-sm"
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
              <span>Mise en mémoire tampon...</span>
            </div>
          )}

          {(!activeStory.mediaType || activeStory.mediaType === 'text' || !safeMediaUrl) && (
            <div className="px-7 py-16 text-center space-y-4 max-w-sm">
              <p className="text-xs font-semibold text-blue-200 uppercase tracking-wider">
                {activeStory.category} · {activeStory.city}
              </p>
              {activeStory.caption ? (
                <>
                  {activeStory.title &&
                    !activeStory.title.startsWith('Statut de ') &&
                    activeStory.title !== activeStory.caption &&
                    !activeStory.caption.startsWith(activeStory.title) && (
                      <h3 className="text-base font-bold text-blue-100 leading-snug">
                        {activeStory.title}
                      </h3>
                    )}
                  <p className="text-xl sm:text-2xl font-extrabold text-white leading-snug whitespace-pre-wrap break-words">
                    {activeStory.caption}
                  </p>
                </>
              ) : (
                <h3 className="text-xl sm:text-2xl font-extrabold text-white leading-snug whitespace-pre-wrap break-words">
                  {activeStory.title}
                </h3>
              )}
            </div>
          )}

          {/* Unmute CTA when browser blocked unmuted autoplay */}
          {isVideo && muted && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={handleToggleMute}
              className="absolute top-24 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-full bg-black/75 border border-white/25 text-white text-xs font-semibold inline-flex items-center gap-2 shadow-lg cursor-pointer"
            >
              <VolumeX className="w-4 h-4 text-amber-300" />
              Son coupé · Appuyez pour activer l&apos;audio
            </button>
          )}
        </div>

        {/* Bottom Caption + WhatsApp/Facebook Reply & Reactions */}
        <div
          className={`relative z-30 px-3.5 pt-8 pb-4 bg-gradient-to-t from-black via-black/90 to-transparent space-y-3 transition-opacity ${
            isHoldPaused ? 'opacity-20' : 'opacity-100'
          }`}
        >
          {(activeStory.mediaType === 'image' || activeStory.mediaType === 'video') &&
            (activeStory.caption ||
              (activeStory.title && !activeStory.title.startsWith('Statut de '))) && (
              <div className="space-y-0.5 px-1">
                {activeStory.title &&
                  !activeStory.title.startsWith('Statut de ') &&
                  activeStory.title !== activeStory.caption &&
                  !activeStory.caption.startsWith(activeStory.title) && (
                    <p className="text-sm font-bold text-white leading-snug">{activeStory.title}</p>
                  )}
                {activeStory.caption && (
                  <p className="text-xs sm:text-sm text-slate-100 line-clamp-3 whitespace-pre-wrap break-words">
                    {activeStory.caption}
                  </p>
                )}
              </div>
            )}

          {/* Story Views & Reactions Summary Bar (author only) */}
          {isAuthor && (
            <div className="flex items-center justify-between gap-2 px-1">
              <button
                type="button"
                onClick={() => setIsViewersOpen(true)}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white cursor-pointer transition-colors"
              >
                <Eye className="w-3.5 h-3.5 text-blue-300 shrink-0" />
                <span className="tabular-nums">
                  {viewCount} vue{viewCount > 1 ? 's' : ''}
                </span>
                {reactionsList.length > 0 && (
                  <>
                    <span className="text-white/40">·</span>
                    <span className="inline-flex items-center gap-0.5">
                      {uniqueReactionEmojis.map((em) => (
                        <span key={em} className="text-xs leading-none">
                          {em}
                        </span>
                      ))}
                    </span>
                    <span className="text-blue-200 tabular-nums">
                      {reactionsList.length} réaction{reactionsList.length > 1 ? 's' : ''}
                    </span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setIsViewersOpen(true)}
                className="text-[11px] font-semibold text-blue-200 hover:text-white underline cursor-pointer"
              >
                Voir qui a vu
              </button>
            </div>
          )}

          {/* Quick Follow / Contact / WhatsApp + Reply (hidden on user's own story) */}
          {isAuthor ? (
            <p className="text-xs text-slate-300 text-center py-0.5">
              Votre statut publié · Appuyez sur les vues ci-dessus pour voir la liste
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {QUICK_REACTIONS.map((emoji) => {
                    const isSelected = myReaction === emoji;
                    return (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => void handleQuickReaction(emoji)}
                        className={`w-9 h-9 rounded-full text-base flex items-center justify-center transition-transform active:scale-125 cursor-pointer ${
                          isSelected
                            ? 'bg-blue-500/40 ring-2 ring-blue-400 scale-105'
                            : 'bg-white/10 hover:bg-white/20'
                        }`}
                        aria-label={`Réagir avec ${emoji}`}
                      >
                        {emoji}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onToggleFollow(activeStory.authorUid, activeStory.authorName)}
                    className={`min-h-[40px] px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                      isFollowed
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                        : 'bg-white/10 hover:bg-white/20 text-white'
                    }`}
                  >
                    {isFollowed ? <UserCheck className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                    {isFollowed ? 'Abonné' : 'Suivre'}
                  </button>
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      trackAnalyticsEvent('whatsapp_click', {
                        context: 'story_viewer',
                        city: activeStory.city,
                      })
                    }
                    className="min-h-[40px] px-3 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onBookAuthor(
                        activeStory.authorUid,
                        activeStory.authorName,
                        activeStory.category,
                        activeStory.city
                      );
                    }}
                    className="min-h-[40px] px-3 rounded-full bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Devis
                  </button>
                </div>
              </div>

              {/* Reply bar like WhatsApp Status / Facebook Story */}
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendQuickReply(replyText);
                }}
                className="flex items-center gap-2"
              >
                <HoneypotField
                  value={replyHoneypot}
                  onChange={setReplyHoneypot}
                  fieldName="story_reply_hp"
                />
                <input
                  type="text"
                  value={replyText}
                  onFocus={() => setIsInputFocused(true)}
                  onBlur={() => setIsInputFocused(false)}
                  onChange={(e) => setReplyText(e.target.value)}
                  maxLength={400}
                  placeholder={`Répondre à ${activeStory.authorName}...`}
                  className="flex-1 min-h-[44px] bg-white/10 border border-white/20 rounded-full px-4 text-sm text-white placeholder:text-slate-300 focus:outline-none focus:border-blue-400"
                />
                <button
                  type="submit"
                  disabled={sendingReply || !replyText.trim()}
                  className="w-11 h-11 rounded-full bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white flex items-center justify-center shrink-0 cursor-pointer"
                  aria-label="Envoyer la réponse"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </>
          )}
        </div>

        {/* Viewers & Reactions Drawer Sheet (author only) */}
        {isAuthor && isViewersOpen && (
          <div
            className="absolute inset-0 z-40 bg-black/70 backdrop-blur-sm flex flex-col justify-end"
            onClick={() => setIsViewersOpen(false)}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
          >
            <div
              className="w-full max-h-[70%] bg-[#0D1E40] border-t border-white/15 rounded-t-3xl flex flex-col overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Eye className="w-4 h-4 text-blue-400" />
                    Vues et réactions ({viewCount})
                  </h3>
                  <p className="text-[11px] text-slate-300">
                    {reactionsList.length} réaction{reactionsList.length > 1 ? 's' : ''} enregistrée
                    {reactionsList.length > 1 ? 's' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsViewersOpen(false)}
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
                  aria-label="Fermer la liste des vues"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-4 pt-3 pb-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewersFilter('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                    viewersFilter === 'all'
                      ? 'bg-blue-600 text-white'
                      : 'bg-white/10 text-slate-200 hover:bg-white/15'
                  }`}
                >
                  Toutes les vues ({viewCount})
                </button>
                <button
                  type="button"
                  onClick={() => setViewersFilter('reactions')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                    viewersFilter === 'reactions'
                      ? 'bg-blue-600 text-white'
                      : 'bg-white/10 text-slate-200 hover:bg-white/15'
                  }`}
                >
                  Réactions ({reactionsList.length})
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-4 pb-5 space-y-2">
                {displayedInteractions.length === 0 ? (
                  <p className="text-xs text-slate-300 text-center py-8">
                    {viewersFilter === 'reactions'
                      ? 'Aucune réaction pour le moment.'
                      : 'Aucune vue enregistrée pour ce statut pour le moment.'}
                  </p>
                ) : (
                  displayedInteractions.map((item) => (
                    <button
                      key={item.viewerUid}
                      type="button"
                      onClick={() => {
                        if (!onOpenProfile) return;
                        setIsViewersOpen(false);
                        onClose();
                        onOpenProfile({
                          uid: item.viewerUid,
                          name: item.viewerName,
                          avatarUrl: item.viewerAvatarUrl,
                        });
                      }}
                      className="w-full p-2.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-between gap-3 text-left cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <StoryAvatarVisual
                          name={item.viewerName}
                          avatarUrl={item.viewerAvatarUrl}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">
                            {item.viewerName}
                          </p>
                          <p className="text-[11px] text-slate-300">
                            {item.reaction ? 'A réagi · ' : 'A vu · '}
                            {formatRelativeTime(item.reactedAt || item.viewedAt)}
                          </p>
                        </div>
                      </div>
                      {item.reaction && (
                        <span
                          className="w-9 h-9 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-lg shrink-0"
                          aria-label={`Réaction ${item.reaction}`}
                        >
                          {item.reaction}
                        </span>
                      )}
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Desktop Next Author Arrow */}
      {groupIdx < groups.length - 1 && (
        <button
          type="button"
          onClick={goNext}
          className="hidden sm:flex w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white items-center justify-center ml-4 cursor-pointer shrink-0"
          aria-label="Statut suivant"
        >
          <ChevronRight className="w-6 h-6" />
        </button>
      )}
    </div>
  );
};
