import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertCircle,
  Bell,
  BellRing,
  Building2,
  CheckCircle2,
  ChevronDown,
  Cookie,
  FileText,
  HardHat,
  Heart,
  Home,
  LayoutGrid,
  List,
  LogIn,
  MapPin,
  Maximize2,
  Menu,
  MessageCircle,
  MessageSquare,
  Moon,
  Navigation,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Star,
  Store,
  Sun,
  User as UserIcon,
  UserCheck,
  UserPlus,
  WifiOff,
  X,
} from 'lucide-react';
import { CookieConsentBanner } from './components/CookieConsentBanner';
import { FjChatModal } from './components/FjChatModal';
import {
  CreateStoryModal,
  ServiceRequestModal,
  TechnicianDetailModal,
} from './components/Modals';
import {
  IncomingNotificationBanner,
  NotificationsPanel,
} from './components/NotificationsPanel';
import firebaseConfig from '../firebase-applet-config.json';
import { PhotoLightboxModal, type LightboxPhoto } from './components/PhotoLightboxModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { CategoryIcon, SegmentedStoryRing, StoryAvatarVisual } from './components/StoryAvatarVisual';
import { StoryViewerModal, type StoryGroup } from './components/StoryViewerModal';
import {
  CAMEROON_CITIES,
  SERVICE_CATEGORIES,
  VALIDATION_LIMITS,
  formatFcfa,
} from './data/cameroonData';
import {
  reopenCookieConsentBanner,
  trackAnalyticsEvent,
} from './lib/consentAnalytics';
import {
  auth,
  db,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
  signInWithGoogle,
  signOutUser,
  testConnection,
} from './lib/firebase';
import {
  consumeTopBackHandler,
  getBackStackCount,
  subscribeBackStack,
  useBackHandler,
} from './lib/backNavigation';
import {
  deleteBgPublishJob,
  generateFirestoreDocId,
  getBgPublishJob,
  listBgPublishJobs,
  saveBgPublishJob,
  withBgJobLock,
  type BgPublishJobRecord,
} from './lib/backgroundPublishDb';
import {
  formatDurationLabel,
  isUploadAbortError,
  MAX_VIDEO_DURATION_SECONDS,
  mergeAndUploadStoryMedia,
  uploadCompressedMedia,
  uploadPreparedVideoMedia,
  type VideoPreuploadController,
} from './lib/mediaCompression';
import { getTimestampMillis, playNotificationChime } from './lib/notifications';
import {
  disableWebPushSubscription,
  ensureWebPushSubscribed,
  getWebPushPermission,
  isBrowserPushSubscribed,
  isWebPushSupported,
  sendTestPushNotification,
  type WebPushPermission,
} from './lib/pushNotifications';
import type {
  BackgroundPublishTask,
  BackgroundStoryPublishPayload,
  BackgroundVideoPublishPayload,
} from './lib/publishQueue';
import {
  applyDynamicSeo,
  resolveRouteFromLocation,
  type AppRouteView,
} from './lib/seo';
import {
  notifyServiceWorkerCancelJob,
  subscribeBgSyncUpdates,
  triggerBackgroundPublishSync,
} from './lib/serviceWorker';
import { isStoryExpired } from './lib/storyUtils';
import { isAuthorizedAdminUser } from './lib/admin';
import { lazyWithRetry } from './lib/lazyWithRetry';
import { sanitizeMediaUrl } from './lib/url';
import { useUserUsageTracker } from './lib/usageTracker';
import { buildWhatsAppUrl } from './lib/whatsapp';

const AccountView = lazyWithRetry(() =>
  import('./components/AccountView').then((m) => ({ default: m.AccountView }))
);
const AdminDashboardView = lazyWithRetry(() =>
  import('./components/AdminDashboardView').then((m) => ({ default: m.AdminDashboardView }))
);
const BoutiqueView = lazyWithRetry(() =>
  import('./components/BoutiqueView').then((m) => ({ default: m.BoutiqueView }))
);
const EntreprisesView = lazyWithRetry(() =>
  import('./components/EntreprisesView').then((m) => ({ default: m.EntreprisesView }))
);
const VideosView = lazyWithRetry(() =>
  import('./components/VideosView').then((m) => ({ default: m.VideosView }))
);
const LegalPages = lazyWithRetry(() =>
  import('./components/LegalPages').then((m) => ({ default: m.LegalPages }))
);
const NotFoundPage = lazyWithRetry(() =>
  import('./components/NotFoundPage').then((m) => ({ default: m.NotFoundPage }))
);
import type {
  AccountSubTab,
  AppNotification,
  BoutiqueOrder,
  BoutiqueProduct,
  ChatTarget,
  CompanyListing,
  CompanyQuote,
  FavoriteItem,
  FjMessage,
  FollowItem,
  ReviewItem,
  ServiceRequest,
  ShopStorefront,
  StoryItem,
  TabId,
  TechnicianProfile,
  UserAccount,
  VideoComment,
  VideoLike,
  VideoPost,
} from './types';

const CACHED_TECHNICIANS_KEY = 'fj_cached_technicians_v1';
const USER_NEIGHBORHOOD_KEY = 'fj_user_neighborhood_v1';
const THEME_STORAGE_KEY = 'fj_theme_v1';
const TECH_VIEW_MODE_KEY = 'fj_tech_view_mode_v1';
const PUSH_PROMPT_DISMISSED_KEY = 'fj_push_prompt_dismissed_v1';

function sanitizeChatUidParam(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return /^[a-zA-Z0-9_-]{1,128}$/.test(trimmed) ? trimmed : null;
}

function normalizeGeoText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function getTechnicianProximity(
  tech: TechnicianProfile,
  selectedCity: string,
  userCity: string,
  userNeighborhood: string
): { score: number; label: string | null } {
  const normUserHood = normalizeGeoText(userNeighborhood);
  const normTechHood = normalizeGeoText(tech.neighborhood || '');
  const normTechCity = normalizeGeoText(tech.city || '');
  const referenceCity =
    selectedCity !== 'Toutes les villes' ? selectedCity : userCity;
  const normRefCity = normalizeGeoText(referenceCity);

  const cityMatches =
    Boolean(normRefCity) &&
    (normTechCity === normRefCity ||
      normTechCity.startsWith(`${normRefCity} `) ||
      normRefCity.startsWith(`${normTechCity} `));

  let hoodScore = 0;
  let label: string | null = null;

  if (normUserHood && normTechHood) {
    if (normTechHood === normUserHood) {
      hoodScore = 100;
      label = `Même quartier · ${tech.neighborhood}`;
    } else if (
      normUserHood.length >= 3 &&
      (normTechHood.includes(normUserHood) || normUserHood.includes(normTechHood))
    ) {
      hoodScore = 80;
      label = `À proximité · ${tech.neighborhood}`;
    } else {
      const userTokens = normUserHood.split(/[\s,/-]+/).filter((t) => t.length >= 3);
      const techTokens = normTechHood.split(/[\s,/-]+/).filter((t) => t.length >= 3);
      const overlap = userTokens.some((ut) =>
        techTokens.some((tt) => tt.includes(ut) || ut.includes(tt))
      );
      if (overlap) {
        hoodScore = 60;
        label = `Secteur proche · ${tech.neighborhood}`;
      }
    }
  }

  const cityScore = cityMatches ? 30 : 0;
  if (!label && cityMatches && selectedCity === 'Toutes les villes') {
    label = `Même ville · ${tech.city}`;
  }

  return {
    score: hoodScore + cityScore,
    label,
  };
}

function buildUrlForRoute(route: AppRouteView): string {
  if (route.kind === 'privacy') return '/confidentialite';
  if (route.kind === 'terms') return '/conditions-generales';
  if (route.kind === 'not-found') {
    return typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search}`
      : '/404';
  }
  if (route.tab === 'accueil') return '/';
  if (route.tab === 'admin') return '/admin';
  return `/?tab=${route.tab}`;
}

function getRouteKey(route: AppRouteView): string {
  return route.kind === 'tab' ? `tab:${route.tab}` : route.kind;
}

function mapTechnicianDoc(id: string, data: Record<string, unknown>): TechnicianProfile {
  return {
    id,
    uid: String(data.uid || id),
    name: String(data.name || ''),
    avatarUrl: String(data.avatarUrl || ''),
    whatsappPhone: String(data.whatsappPhone || ''),
    specialty: String(data.specialty || ''),
    city: String(data.city || ''),
    neighborhood: String(data.neighborhood || ''),
    bio: String(data.bio || ''),
    hourlyRateFcfa: Number(data.hourlyRateFcfa || 5000),
    experienceYears: Number(data.experienceYears || 1),
    rating: Number(data.rating || 5),
    reviewCount: Number(data.reviewCount || 0),
    available: Boolean(data.available),
    verified: Boolean(data.verified),
    mediaType: data.mediaType === 'photos' ? 'photos' : 'none',
    mediaUrls:
      data.mediaType === 'photos' && Array.isArray(data.mediaUrls)
        ? data.mediaUrls.map(String)
        : [],
  };
}

async function commitUpdatesInChunks(
  items: Array<{ id: string }>,
  collectionName: string,
  payload: Record<string, unknown>
): Promise<void> {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = items.slice(i, i + CHUNK_SIZE);
    for (const item of slice) {
      batch.update(doc(db, collectionName, item.id), payload);
    }
    await batch.commit();
  }
}

export default function App() {
  const [routeView, setRouteView] = useState<AppRouteView>(resolveRouteFromLocation);
  const activeTab: TabId = routeView.kind === 'tab' ? routeView.tab : 'accueil';
  const [accountSubTab, setAccountSubTab] = useState<AccountSubTab>(() => {
    if (typeof window === 'undefined') return 'requests';
    const sub = new URLSearchParams(window.location.search).get('subtab');
    if (
      sub === 'requests' ||
      sub === 'favorites' ||
      sub === 'community' ||
      sub === 'profile' ||
      sub === 'orders'
    ) {
      return sub;
    }
    return 'requests';
  });
  const [drawerOpen, setDrawerOpen] = useState(false);

  const setActiveTab = useCallback((tab: TabId) => {
    setRouteView({ kind: 'tab', tab });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openLegalPage = useCallback((mode: 'privacy' | 'terms') => {
    setRouteView({ kind: mode });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Theme state (Dark by default, persisted in localStorage)
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Network & Offline cache state
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [serverReachable, setServerReachable] = useState(true);

  // Auth & User state
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const isAdminAccount = isAuthorizedAdminUser(currentUser);
  const trackedViewName = routeView.kind === 'tab' ? routeView.tab : routeView.kind;
  useUserUsageTracker(currentUser, userAccount, trackedViewName);
  const bootstrappedUserDocUidRef = useRef<string | null>(null);

  // Search & Filters on Accueil
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCity, setSelectedCity] = useState<string>('Toutes les villes');
  const [userNeighborhood, setUserNeighborhood] = useState<string>(() => {
    try {
      return localStorage.getItem(USER_NEIGHBORHOOD_KEY) || '';
    } catch {
      return '';
    }
  });
  const [sortByProximity, setSortByProximity] = useState(true);
  const [techViewMode, setTechViewMode] = useState<'grid' | 'list'>(() => {
    try {
      return localStorage.getItem(TECH_VIEW_MODE_KEY) === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const [selectedCategory, setSelectedCategory] = useState<string>('Toutes');
  const [categoryGroup, setCategoryGroup] = useState<'Tous' | 'Technique' | 'Artisanat'>('Tous');
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [storyFilter, setStoryFilter] = useState<'tous' | 'abonnements'>('tous');

  useEffect(() => {
    try {
      localStorage.setItem(TECH_VIEW_MODE_KEY, techViewMode);
    } catch {
      // ignore storage errors
    }
  }, [techViewMode]);

  useEffect(() => {
    try {
      localStorage.setItem(USER_NEIGHBORHOOD_KEY, userNeighborhood);
    } catch {
      // ignore storage errors
    }
  }, [userNeighborhood]);

  // Firestore collections state (seed technicians from local backup for instant offline display)
  const [remoteTechnicians, setRemoteTechnicians] = useState<TechnicianProfile[]>(() => {
    try {
      const raw = localStorage.getItem(CACHED_TECHNICIANS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          return parsed as TechnicianProfile[];
        }
      }
    } catch {
      // ignore cache errors
    }
    return [];
  });
  const [techniciansLoading, setTechniciansLoading] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(CACHED_TECHNICIANS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        return !(Array.isArray(parsed) && parsed.length > 0);
      }
    } catch {
      // ignore
    }
    return true;
  });
  const [ownTechnicianProfile, setOwnTechnicianProfile] = useState<TechnicianProfile | null>(null);
  const [techniciansLimit, setTechniciansLimit] = useState<number>(24);
  const [hasMoreTechnicians, setHasMoreTechnicians] = useState<boolean>(false);
  const [loadingMoreTechnicians, setLoadingMoreTechnicians] = useState<boolean>(false);
  const [remoteStories, setRemoteStories] = useState<StoryItem[]>([]);
  const [storyNowMs, setStoryNowMs] = useState<number>(() => Date.now());
  const cleanedExpiredStoryIdsRef = useRef<Set<string>>(new Set());
  const [remoteShops, setRemoteShops] = useState<ShopStorefront[]>([]);
  const [remoteProducts, setRemoteProducts] = useState<BoutiqueProduct[]>([]);
  const [boutiqueLimit, setBoutiqueLimit] = useState<number>(24);
  const [hasMoreProducts, setHasMoreProducts] = useState<boolean>(false);
  const [loadingMoreProducts, setLoadingMoreProducts] = useState<boolean>(false);
  const [remoteVideos, setRemoteVideos] = useState<VideoPost[]>([]);
  const knownVideoIdsRef = useRef<Set<string>>(new Set());
  const [videosLimit, setVideosLimit] = useState<number>(12);
  const [hasMoreVideos, setHasMoreVideos] = useState<boolean>(false);
  const [loadingMoreVideos, setLoadingMoreVideos] = useState<boolean>(false);
  const [feedCreateTrigger, setFeedCreateTrigger] = useState<number>(0);
  const [videoLikes, setVideoLikes] = useState<VideoLike[]>([]);
  const [myVideoLikes, setMyVideoLikes] = useState<VideoLike[]>([]);
  const [videoComments, setVideoComments] = useState<VideoComment[]>([]);
  const [remoteCompanies, setRemoteCompanies] = useState<CompanyListing[]>([]);
  const [companiesLimit, setCompaniesLimit] = useState<number>(16);
  const [hasMoreCompanies, setHasMoreCompanies] = useState<boolean>(false);
  const [loadingMoreCompanies, setLoadingMoreCompanies] = useState<boolean>(false);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [follows, setFollows] = useState<FollowItem[]>([]);
  const [followers, setFollowers] = useState<FollowItem[]>([]);
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [sentRequests, setSentRequests] = useState<ServiceRequest[]>([]);
  const [receivedRequests, setReceivedRequests] = useState<ServiceRequest[]>([]);
  const [orders, setOrders] = useState<BoutiqueOrder[]>([]);
  const [quotes, setQuotes] = useState<CompanyQuote[]>([]);
  const [fjMessages, setFjMessages] = useState<FjMessage[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [liveAlertNotification, setLiveAlertNotification] = useState<AppNotification | null>(null);
  const [pushPermission, setPushPermission] = useState<WebPushPermission>(getWebPushPermission);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushBannerDismissed, setPushBannerDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PUSH_PROMPT_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const pendingDeepLinkChatRef = useRef<{ uid: string; name: string } | null>(
    typeof window !== 'undefined'
      ? (() => {
          const params = new URLSearchParams(window.location.search);
          const chatUid = sanitizeChatUidParam(params.get('chatUid'));
          if (!chatUid) return null;
          const rawName = (params.get('chatName') || 'Membre FJ').trim().slice(0, 80);
          return { uid: chatUid, name: rawName || 'Membre FJ' };
        })()
      : null
  );

  // Modals & Toast
  const [activeStoryAuthorUid, setActiveStoryAuthorUid] = useState<string | null>(null);
  const [seenStoryIds, setSeenStoryIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('fj_seen_stories_v1');
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      if (Array.isArray(parsed)) {
        return new Set(parsed.filter((item): item is string => typeof item === 'string'));
      }
    } catch {
      // ignore storage errors
    }
    return new Set<string>();
  });

  const markStorySeen = useCallback((storyId: string) => {
    setSeenStoryIds((prev) => {
      if (prev.has(storyId)) return prev;
      const next = new Set(prev);
      next.add(storyId);
      try {
        localStorage.setItem('fj_seen_stories_v1', JSON.stringify(Array.from(next).slice(-200)));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);
  const [createStoryOpen, setCreateStoryOpen] = useState(false);
  const [detailTech, setDetailTech] = useState<TechnicianProfile | null>(null);
  const [requestedTechId, setRequestedTechId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('tech');
  });
  const [requestedShopId, setRequestedShopId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('shop');
  });
  const [requestedProductId, setRequestedProductId] = useState<string | null>(null);
  const [requestedCompanyId, setRequestedCompanyId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('company');
  });
  const [requestedVideoId, setRequestedVideoId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('video');
  });
  const [sharedExtraVideo, setSharedExtraVideo] = useState<VideoPost | null>(null);
  const [lightboxState, setLightboxState] = useState<{
    photos: LightboxPhoto[];
    initialIndex: number;
  } | null>(null);
  const [chatTarget, setChatTarget] = useState<ChatTarget | null>(null);
  const [bookingTarget, setBookingTarget] = useState<{
    technicianUid: string;
    technicianName: string;
    category: string;
    city: string;
    suggestedRate?: number;
  } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [publishTasks, setPublishTasks] = useState<BackgroundPublishTask[]>([]);

  const resultsSectionRef = useRef<HTMLDivElement | null>(null);
  const liveAlertTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const publishTimersRef = useRef<Record<string, number>>({});
  const publishAbortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const publishPreuploadsRef = useRef<Map<string, VideoPreuploadController>>(new Map());
  const publishThumbObjectUrlsRef = useRef<Map<string, string>>(new Map());
  const canceledPublishIdsRef = useRef<Set<string>>(new Set());

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
      toastTimerRef.current = null;
    }, 4200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      for (const timerId of Object.values(publishTimersRef.current)) {
        window.clearTimeout(timerId);
      }
      for (const pre of publishPreuploadsRef.current.values()) {
        pre.abort();
      }
      for (const ctrl of publishAbortControllersRef.current.values()) {
        ctrl.abort();
      }
      for (const url of publishThumbObjectUrlsRef.current.values()) {
        URL.revokeObjectURL(url);
      }
      publishThumbObjectUrlsRef.current.clear();
    };
  }, []);

  const revokePublishThumbUrl = useCallback((taskId: string) => {
    const thumbUrl = publishThumbObjectUrlsRef.current.get(taskId);
    if (thumbUrl) {
      URL.revokeObjectURL(thumbUrl);
      publishThumbObjectUrlsRef.current.delete(taskId);
    }
  }, []);

  const dismissPublishTask = useCallback(
    (taskId: string) => {
      if (publishTimersRef.current[taskId]) {
        window.clearTimeout(publishTimersRef.current[taskId]);
        delete publishTimersRef.current[taskId];
      }
      revokePublishThumbUrl(taskId);
      setPublishTasks((prev) => prev.filter((item) => item.id !== taskId));
    },
    [revokePublishThumbUrl]
  );

  const cancelBackgroundPublish = useCallback(
    (taskId: string, kind: 'video' | 'story' = 'video') => {
      canceledPublishIdsRef.current.add(taskId);
      const preupload = publishPreuploadsRef.current.get(taskId);
      if (preupload) {
        preupload.abort();
        publishPreuploadsRef.current.delete(taskId);
      }
      const ctrl = publishAbortControllersRef.current.get(taskId);
      if (ctrl) {
        ctrl.abort();
        publishAbortControllersRef.current.delete(taskId);
      }
      dismissPublishTask(taskId);
      void deleteBgPublishJob(taskId);
      void notifyServiceWorkerCancelJob(taskId);
      showToast(kind === 'video' ? "Envoi de la vidéo annulé." : "Envoi du statut annulé.");
    },
    [dismissPublishTask, showToast]
  );

  const updatePublishTask = useCallback(
    (taskId: string, updater: (prev: BackgroundPublishTask) => BackgroundPublishTask) => {
      setPublishTasks((prev) => prev.map((item) => (item.id === taskId ? updater(item) : item)));
    },
    []
  );

  const schedulePublishTaskDismiss = useCallback(
    (taskId: string, delayMs = 4500) => {
      if (publishTimersRef.current[taskId]) {
        window.clearTimeout(publishTimersRef.current[taskId]);
      }
      publishTimersRef.current[taskId] = window.setTimeout(() => {
        delete publishTimersRef.current[taskId];
        revokePublishThumbUrl(taskId);
        setPublishTasks((prev) => prev.filter((item) => item.id !== taskId));
      }, delayMs);
    },
    [revokePublishThumbUrl]
  );

  const isTransientNetworkPublishError = useCallback((error: unknown): boolean => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
    const code = (error as { code?: string } | null)?.code;
    if (code === 'unavailable' || code === 'deadline-exceeded') return true;
    const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
    return (
      msg.includes('réseau') ||
      msg.includes('network') ||
      msg.includes('connexion') ||
      msg.includes('failed to fetch') ||
      msg.includes('offline') ||
      msg.includes('délai') ||
      msg.includes('segment bloqué')
    );
  }, []);

  const publishTasksRef = useRef<BackgroundPublishTask[]>(publishTasks);
  publishTasksRef.current = publishTasks;

  // Listen for Service Worker Background Sync progress / completion and restore queued jobs on reopen
  useEffect(() => {
    const unsubscribe = subscribeBgSyncUpdates((ev) => {
      if (canceledPublishIdsRef.current.has(ev.jobId)) {
        return;
      }
      setPublishTasks((prev) => {
        const exists = prev.some((t) => t.id === ev.jobId);
        const mappedState: BackgroundPublishTask['state'] =
          ev.status === 'done' ? 'done' : ev.status === 'error' ? 'error' : 'running';

        const updatedItem: BackgroundPublishTask = {
          id: ev.jobId,
          kind: ev.kind,
          title: ev.title || (ev.kind === 'video' ? 'Vidéo' : 'Statut 24 h'),
          percent: Math.max(0, Math.min(100, ev.percent)),
          statusText: ev.statusText,
          state: mappedState,
          errorMessage: ev.errorMessage,
          cancelFn:
            mappedState === 'running'
              ? () => cancelBackgroundPublish(ev.jobId, ev.kind)
              : undefined,
          retryFn:
            mappedState === 'error'
              ? () => {
                  void (async () => {
                    const existingJob = await getBgPublishJob(ev.jobId);
                    if (existingJob) {
                      await saveBgPublishJob({
                        ...existingJob,
                        status: 'queued',
                        statusText: 'Nouvelle tentative en arrière-plan...',
                        errorMessage: undefined,
                      });
                    }
                    updatePublishTask(ev.jobId, (t) => ({
                      ...t,
                      state: 'running',
                      statusText: 'Nouvelle tentative en arrière-plan...',
                      errorMessage: undefined,
                      cancelFn: () => cancelBackgroundPublish(ev.jobId, ev.kind),
                    }));
                    void triggerBackgroundPublishSync();
                  })();
                }
              : undefined,
        };

        if (!exists) {
          return [...prev, updatedItem];
        }
        return prev.map((t) =>
          t.id === ev.jobId
            ? {
                ...t,
                ...updatedItem,
                percent:
                  mappedState === 'running' ? Math.max(t.percent, updatedItem.percent) : updatedItem.percent,
              }
            : t
        );
      });

      if (ev.type === 'JOB_DONE') {
        showToast(
          ev.kind === 'video'
            ? 'Votre vidéo a été publiée en arrière-plan !'
            : 'Votre statut a été publié en arrière-plan (24 h) !'
        );
        schedulePublishTaskDismiss(ev.jobId, 4500);
        void deleteBgPublishJob(ev.jobId);
      }
    });

    // Restore unfinished or recently completed jobs from IndexedDB on load
    void (async () => {
      const jobs = await listBgPublishJobs();
      if (jobs.length === 0) return;

      let hasPending = false;
      for (const job of jobs) {
        if (canceledPublishIdsRef.current.has(job.id)) {
          await deleteBgPublishJob(job.id);
          continue;
        }
        if (job.status === 'done') {
          showToast(
            job.kind === 'video'
              ? `Votre vidéo « ${String(job.payload?.title || '')} » a été publiée en arrière-plan !`
              : `Votre statut « ${String(job.payload?.title || '')} » a été publié en arrière-plan !`
          );
          await deleteBgPublishJob(job.id);
          continue;
        }

        if (job.status === 'queued' || job.status === 'uploading' || job.status === 'error') {
          if (job.status !== 'error') {
            hasPending = true;
          }
          const title = String(job.payload?.title || (job.kind === 'video' ? 'Vidéo' : 'Statut 24 h'));
          setPublishTasks((prev) => {
            if (prev.some((t) => t.id === job.id)) return prev;
            return [
              ...prev,
              {
                id: job.id,
                kind: job.kind,
                title,
                percent: job.percent || 0,
                statusText:
                  job.status === 'queued'
                    ? 'En attente de connexion (reprise auto)...'
                    : job.statusText || 'Reprise en arrière-plan...',
                state: job.status === 'error' ? 'error' : 'running',
                errorMessage: job.errorMessage,
                cancelFn:
                  job.status !== 'error'
                    ? () => cancelBackgroundPublish(job.id, job.kind)
                    : undefined,
                retryFn:
                  job.status === 'error'
                    ? () => {
                        void (async () => {
                          await saveBgPublishJob({
                            ...job,
                            status: 'queued',
                            statusText: 'Nouvelle tentative en arrière-plan...',
                            errorMessage: undefined,
                          });
                          updatePublishTask(job.id, (t) => ({
                            ...t,
                            state: 'running',
                            statusText: 'Nouvelle tentative en arrière-plan...',
                            errorMessage: undefined,
                            cancelFn: () => cancelBackgroundPublish(job.id, job.kind),
                          }));
                          void triggerBackgroundPublishSync();
                        })();
                      }
                    : undefined,
              },
            ];
          });
        }
      }

      if (hasPending) {
        void triggerBackgroundPublishSync();
      }
    })();

    const handleVisibilityOrPageHide = () => {
      const hasRunning = publishTasksRef.current.some((t) => t.state === 'running');
      if (!hasRunning) return;
      if (document.visibilityState === 'hidden') {
        void triggerBackgroundPublishSync();
      }
    };

    const handlePageHide = () => {
      const hasRunning = publishTasksRef.current.some((t) => t.state === 'running');
      if (hasRunning) {
        void triggerBackgroundPublishSync();
      }
    };

    const handleOnlineResume = () => {
      const hasRunning = publishTasksRef.current.some((t) => t.state === 'running');
      if (hasRunning) {
        void triggerBackgroundPublishSync();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrPageHide);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('online', handleOnlineResume);

    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibilityOrPageHide);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('online', handleOnlineResume);
    };
  }, [cancelBackgroundPublish, schedulePublishTaskDismiss, showToast, updatePublishTask]);

  const startBackgroundVideoPublish = useCallback(
    (payload: BackgroundVideoPublishPayload) => {
      const taskId = `pub_video_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const docId = generateFirestoreDocId('vid');
      const abortController = new AbortController();
      publishAbortControllersRef.current.set(taskId, abortController);
      if (payload.preuploadController) {
        publishPreuploadsRef.current.set(taskId, payload.preuploadController);
      }

      const isTextPost = payload.mediaType === 'text';
      const isPhotoPost =
        !isTextPost &&
        payload.mediaType === 'photos' &&
        Array.isArray(payload.preparedPhotos) &&
        payload.preparedPhotos.length > 0;
      const preparedPhotos = isPhotoPost ? payload.preparedPhotos!.slice(0, 5) : [];

      const durationSeconds =
        !isTextPost && !isPhotoPost && payload.preparedVideo
          ? Math.min(MAX_VIDEO_DURATION_SECONDS, Math.max(1, Math.round(payload.preparedVideo.durationSeconds)))
          : 0;

      const initialSnap =
        !isTextPost && !isPhotoPost && payload.preuploadController && !payload.preuploadController.isAborted()
          ? payload.preuploadController.getSnapshot()
          : {
              percent: isTextPost ? 40 : isPhotoPost ? 5 : 0,
              status: isTextPost
                ? 'Publication du texte...'
                : isPhotoPost
                  ? `Envoi de ${preparedPhotos.length} photo${preparedPhotos.length > 1 ? 's' : ''}...`
                  : payload.preparedVideo
                    ? typeof navigator !== 'undefined' && !navigator.onLine
                      ? 'Hors ligne — synchronisation auto dès le retour du réseau...'
                      : 'Envoi de la vidéo...'
                    : 'Publication en cours...',
            };

      let thumbnailPreviewUrl = '';
      if (!isTextPost && !isPhotoPost && payload.preparedVideo?.thumbnailBlob) {
        thumbnailPreviewUrl = URL.createObjectURL(payload.preparedVideo.thumbnailBlob);
        publishThumbObjectUrlsRef.current.set(taskId, thumbnailPreviewUrl);
      } else if (isPhotoPost && preparedPhotos[0]?.blob) {
        thumbnailPreviewUrl = URL.createObjectURL(preparedPhotos[0].blob);
        publishThumbObjectUrlsRef.current.set(taskId, thumbnailPreviewUrl);
      }

      setPublishTasks((prev) => [
        ...prev,
        {
          id: taskId,
          kind: 'video',
          title: payload.title,
          percent: isTextPost ? 40 : isPhotoPost ? 5 : payload.preparedVideo ? initialSnap.percent : 40,
          statusText: initialSnap.status || 'Publication en cours...',
          state: 'running',
          authorName: payload.authorName,
          authorAvatarUrl: payload.authorAvatarUrl,
          city: payload.city,
          category: payload.category,
          summaryPreview: payload.summary.trim().slice(0, 220),
          mediaType: isTextPost ? 'text' : isPhotoPost ? 'photos' : 'video',
          thumbnailPreviewUrl: thumbnailPreviewUrl || undefined,
          cancelFn: () => cancelBackgroundPublish(taskId, 'video'),
        },
      ]);

      const onProgress = (pct: number) => {
        if (canceledPublishIdsRef.current.has(taskId) || abortController.signal.aborted) return;
        updatePublishTask(taskId, (t) => ({
          ...t,
          percent: Math.max(t.percent, Math.min(99, pct)),
        }));
      };
      const onStatus = (status: string) => {
        if (!status || canceledPublishIdsRef.current.has(taskId) || abortController.signal.aborted) return;
        updatePublishTask(taskId, (t) => ({ ...t, statusText: status }));
      };

      if (isTextPost) {
        void (async () => {
          try {
            if (typeof navigator !== 'undefined' && !navigator.onLine) {
              throw new Error('Connexion Internet requise pour publier votre texte.');
            }
            const safeSummary = payload.summary.trim().slice(0, 1500);
            if (safeSummary.length < 2) {
              throw new Error('Veuillez saisir un message d’au moins 2 caractères.');
            }
            onProgress(75);
            onStatus('Publication sur FJ Cameroun...');

            const safeAuthorName =
              payload.authorName.trim().length >= 2 ? payload.authorName.trim().slice(0, 80) : 'Membre FJ';
            const safeAuthorAvatarUrl = sanitizeMediaUrl(payload.authorAvatarUrl).slice(0, 1000);
            const safeCity =
              payload.city.trim().length >= 2 ? payload.city.trim().slice(0, 50) : 'Bertoua';
            const safeCategory =
              payload.category.trim().length >= 2 ? payload.category.trim().slice(0, 50) : 'Électricité';
            const safeTitle =
              payload.title.trim().length >= 2
                ? payload.title.trim().slice(0, 120)
                : `Publication ${safeCategory} · ${safeCity}`;
            const safeSteps = Array.isArray(payload.steps)
              ? payload.steps.map((s) => String(s || '').trim().slice(0, 160)).filter(Boolean).slice(0, 6)
              : [];

            await setDoc(doc(db, 'videos', docId), {
              authorUid: payload.authorUid,
              authorName: safeAuthorName,
              authorAvatarUrl: safeAuthorAvatarUrl,
              whatsappPhone: payload.whatsappPhone.slice(0, 30),
              title: safeTitle,
              city: safeCity,
              category: safeCategory,
              duration: 'Texte',
              durationSeconds: 0,
              summary: safeSummary,
              steps: safeSteps,
              mediaType: 'text',
              postKind: 'text',
              photoUrls: [],
              videoUrl: '',
              thumbnailUrl: '',
              accentColor: (payload.accentColor || 'plain').slice(0, 20),
              viewsCount: 0,
              sharesCount: 0,
              createdAt: serverTimestamp(),
            });

            updatePublishTask(taskId, (t) => ({
              ...t,
              percent: 100,
              state: 'done',
              statusText: 'Texte publié !',
              cancelFn: undefined,
            }));
            showToast('Publication texte publiée dans le fil !');
            schedulePublishTaskDismiss(taskId, 4000);
          } catch (error) {
            if (
              canceledPublishIdsRef.current.has(taskId) ||
              abortController.signal.aborted ||
              isUploadAbortError(error)
            ) {
              dismissPublishTask(taskId);
              return;
            }
            const isAppError =
              error instanceof Error && !error.message.startsWith('{') && !('code' in error);
            const errorMessage = isAppError
              ? error.message
              : 'Impossible de publier ce texte pour le moment.';
            if (!isAppError) {
              console.error('Erreur publication texte:', error);
            }
            updatePublishTask(taskId, (t) => ({
              ...t,
              state: 'error',
              statusText: 'Échec de publication',
              errorMessage,
              cancelFn: undefined,
              retryFn: () => {
                dismissPublishTask(taskId);
                startBackgroundVideoPublish({
                  ...payload,
                  preuploadController: null,
                });
              },
            }));
            showToast(errorMessage);
          } finally {
            publishAbortControllersRef.current.delete(taskId);
          }
        })();
        return;
      }

      if (isPhotoPost) {
        void (async () => {
          try {
            if (typeof navigator !== 'undefined' && !navigator.onLine) {
              throw new Error('Connexion Internet requise pour publier vos photos.');
            }
            const progressByPhoto = new Array<number>(preparedPhotos.length).fill(0);
            const photoUrls = await Promise.all(
              preparedPhotos.map((img, idx) =>
                uploadCompressedMedia(
                  img.blob,
                  img.mimeType || 'image/webp',
                  (pct) => {
                    progressByPhoto[idx] = pct;
                    const avg =
                      progressByPhoto.reduce((sum, val) => sum + val, 0) / preparedPhotos.length;
                    onProgress(Math.min(95, Math.round(5 + avg * 0.9)));
                  },
                  undefined,
                  abortController.signal
                )
              )
            );

            if (canceledPublishIdsRef.current.has(taskId) || abortController.signal.aborted) {
              dismissPublishTask(taskId);
              return;
            }

            const safePhotoUrls = photoUrls
              .map((u) => sanitizeMediaUrl(u).slice(0, 1000))
              .filter(Boolean)
              .slice(0, 5);
            if (safePhotoUrls.length === 0) {
              throw new Error("Impossible d'enregistrer les photos sélectionnées.");
            }

            onProgress(98);
            onStatus('Publication sur FJ Cameroun...');

            const safeAuthorName =
              payload.authorName.trim().length >= 2 ? payload.authorName.trim().slice(0, 80) : 'Technicien FJ';
            const safeAuthorAvatarUrl = sanitizeMediaUrl(payload.authorAvatarUrl).slice(0, 1000);
            const safeCity =
              payload.city.trim().length >= 2 ? payload.city.trim().slice(0, 50) : 'Bertoua';
            const safeCategory =
              payload.category.trim().length >= 2 ? payload.category.trim().slice(0, 50) : 'Électricité';
            const postKind: 'chantier' | 'materiel' =
              payload.postKind === 'materiel' ? 'materiel' : 'chantier';
            const defaultLabel =
              postKind === 'materiel' ? 'Matériel & outillage' : 'Réalisation chantier';
            const safeTitle =
              payload.title.trim().length >= 2
                ? payload.title.trim().slice(0, 120)
                : `${defaultLabel} · ${safeCategory}`;
            const safeSteps = Array.isArray(payload.steps)
              ? payload.steps.map((s) => String(s || '').trim().slice(0, 160)).filter(Boolean).slice(0, 6)
              : [];

            await setDoc(doc(db, 'videos', docId), {
              authorUid: payload.authorUid,
              authorName: safeAuthorName,
              authorAvatarUrl: safeAuthorAvatarUrl,
              whatsappPhone: payload.whatsappPhone.slice(0, 30),
              title: safeTitle,
              city: safeCity,
              category: safeCategory,
              duration: `${safePhotoUrls.length} photo${safePhotoUrls.length > 1 ? 's' : ''}`.slice(0, 15),
              durationSeconds: 0,
              summary: payload.summary.trim().slice(0, 1500),
              steps: safeSteps,
              mediaType: 'photos',
              postKind,
              photoUrls: safePhotoUrls,
              videoUrl: '',
              thumbnailUrl: safePhotoUrls[0],
              accentColor: (payload.accentColor || '#2563EB').slice(0, 20),
              viewsCount: 0,
              sharesCount: 0,
              createdAt: serverTimestamp(),
            });

            updatePublishTask(taskId, (t) => ({
              ...t,
              percent: 100,
              state: 'done',
              statusText: 'Photos publiées !',
              cancelFn: undefined,
            }));
            showToast(
              `${safePhotoUrls.length} photo${safePhotoUrls.length > 1 ? 's' : ''} publiée${safePhotoUrls.length > 1 ? 's' : ''} dans le fil !`
            );
            schedulePublishTaskDismiss(taskId, 4500);
          } catch (error) {
            if (
              canceledPublishIdsRef.current.has(taskId) ||
              abortController.signal.aborted ||
              isUploadAbortError(error)
            ) {
              dismissPublishTask(taskId);
              return;
            }
            const isAppError =
              error instanceof Error && !error.message.startsWith('{') && !('code' in error);
            const errorMessage = isAppError
              ? error.message
              : 'Impossible de publier les photos pour le moment.';
            if (!isAppError) {
              console.error('Erreur publication photos:', error);
            }
            updatePublishTask(taskId, (t) => ({
              ...t,
              state: 'error',
              statusText: 'Échec de publication',
              errorMessage,
              cancelFn: undefined,
              retryFn: () => {
                dismissPublishTask(taskId);
                startBackgroundVideoPublish({
                  ...payload,
                  preuploadController: null,
                });
              },
            }));
            showToast(errorMessage);
          } finally {
            publishAbortControllersRef.current.delete(taskId);
          }
        })();
        return;
      }

      const preupload = payload.preuploadController;
      const preuploadResult =
        preupload && !preupload.isAborted() ? preupload.getResult() : null;
      const immediateUnsubscribe =
        preupload && !preupload.isAborted() ? preupload.subscribe(onProgress, onStatus) : null;

      void (async () => {
        try {
          const freshToken = (await auth.currentUser?.getIdToken().catch(() => '')) || '';
          if (canceledPublishIdsRef.current.has(taskId) || abortController.signal.aborted) {
            return;
          }

          const initialDurationSec =
            preuploadResult?.durationSeconds && preuploadResult.durationSeconds > 0
              ? Math.min(MAX_VIDEO_DURATION_SECONDS, Math.max(1, Math.round(preuploadResult.durationSeconds)))
              : durationSeconds;

          const jobRecord: BgPublishJobRecord = {
            id: taskId,
            docId,
            kind: 'video',
            status: typeof navigator !== 'undefined' && !navigator.onLine ? 'queued' : 'uploading',
            percent: payload.preparedVideo ? initialSnap.percent : 40,
            statusText: initialSnap.status || 'Publication en cours...',
            createdAtMs: Date.now(),
            updatedAtMs: Date.now(),
            firebaseConfig: {
              projectId: firebaseConfig.projectId,
              apiKey: firebaseConfig.apiKey,
              firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
              storageBucket: firebaseConfig.storageBucket,
            },
            idToken: freshToken,
            videoBlob: preuploadResult ? null : payload.preparedVideo?.videoBlob || null,
            videoMimeType: payload.preparedVideo?.videoMimeType || 'video/mp4',
            thumbnailBlob: preuploadResult ? null : payload.preparedVideo?.thumbnailBlob || null,
            thumbnailMimeType: payload.preparedVideo?.thumbnailMimeType || 'image/webp',
            imageBlob: null,
            imageMimeType: '',
            uploadedVideoUrl: preuploadResult ? preuploadResult.videoUrl : '',
            uploadedThumbnailUrl: preuploadResult ? preuploadResult.thumbnailUrl : '',
            uploadedImageUrl: '',
            durationSeconds: initialDurationSec,
            payload: {
              authorUid: payload.authorUid,
              authorName: payload.authorName,
              authorAvatarUrl: payload.authorAvatarUrl,
              whatsappPhone: payload.whatsappPhone,
              title: payload.title,
              city: payload.city,
              category: payload.category,
              duration:
                preuploadResult?.durationSeconds && preuploadResult.durationSeconds > 0
                  ? formatDurationLabel(initialDurationSec)
                  : payload.duration,
              summary: payload.summary,
              steps: payload.steps,
              accentColor: payload.accentColor,
            },
          };

          await saveBgPublishJob(jobRecord);
          if (canceledPublishIdsRef.current.has(taskId) || abortController.signal.aborted) {
            await deleteBgPublishJob(taskId);
            return;
          }

          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            updatePublishTask(taskId, (t) => ({
              ...t,
              statusText: 'Hors ligne — synchronisation auto dès reconnexion...',
            }));
            showToast('Vidéo enregistrée : elle sera publiée automatiquement dès le retour du réseau.');
            await triggerBackgroundPublishSync();
            return;
          }

          await withBgJobLock(taskId, async () => {
            if (canceledPublishIdsRef.current.has(taskId) || abortController.signal.aborted) {
              await deleteBgPublishJob(taskId);
              return;
            }
            const latest = await getBgPublishJob(taskId);
            if (latest?.status === 'done') {
              updatePublishTask(taskId, (t) => ({
                ...t,
                percent: 100,
                state: 'done',
                statusText: 'Vidéo publiée !',
                cancelFn: undefined,
              }));
              schedulePublishTaskDismiss(taskId, 4500);
              await deleteBgPublishJob(taskId);
              return;
            }

            try {
              let videoUrl = latest?.uploadedVideoUrl || '';
              let thumbnailUrl = latest?.uploadedThumbnailUrl || '';
              let resolvedDurationSeconds =
                latest?.durationSeconds && latest.durationSeconds > 0
                  ? latest.durationSeconds
                  : durationSeconds;

              if (payload.preparedVideo && !videoUrl) {
                if (preupload && !preupload.isAborted()) {
                  try {
                    const uploaded = await preupload.promise;
                    thumbnailUrl = uploaded.thumbnailUrl;
                    videoUrl = uploaded.videoUrl;
                    if (uploaded.durationSeconds && uploaded.durationSeconds > 0) {
                      resolvedDurationSeconds = uploaded.durationSeconds;
                    }
                  } catch (preErr) {
                    if (
                      canceledPublishIdsRef.current.has(taskId) ||
                      abortController.signal.aborted ||
                      preupload.isAborted()
                    ) {
                      throw preErr;
                    }
                    const uploaded = await uploadPreparedVideoMedia(
                      payload.preparedVideo,
                      onProgress,
                      onStatus,
                      abortController.signal
                    );
                    thumbnailUrl = uploaded.thumbnailUrl;
                    videoUrl = uploaded.videoUrl;
                    if (uploaded.durationSeconds && uploaded.durationSeconds > 0) {
                      resolvedDurationSeconds = uploaded.durationSeconds;
                    }
                  }
                } else {
                  const uploaded = await uploadPreparedVideoMedia(
                    payload.preparedVideo,
                    onProgress,
                    onStatus,
                    abortController.signal
                  );
                  thumbnailUrl = uploaded.thumbnailUrl;
                  videoUrl = uploaded.videoUrl;
                  if (uploaded.durationSeconds && uploaded.durationSeconds > 0) {
                    resolvedDurationSeconds = uploaded.durationSeconds;
                  }
                }
              }

              if (canceledPublishIdsRef.current.has(taskId) || abortController.signal.aborted) {
                await deleteBgPublishJob(taskId);
                return;
              }

              const safeDurationSeconds = Math.min(
                MAX_VIDEO_DURATION_SECONDS,
                Math.max(0, Math.round(resolvedDurationSeconds))
              );
              const safeDurationLabel =
                safeDurationSeconds > 0 &&
                (!payload.duration || payload.duration === '00:00' || durationSeconds === 0)
                  ? formatDurationLabel(safeDurationSeconds)
                  : (payload.duration || (safeDurationSeconds > 0 ? formatDurationLabel(safeDurationSeconds) : '00:30')).slice(0, 15);

              jobRecord.uploadedVideoUrl = videoUrl.slice(0, 1000);
              jobRecord.uploadedThumbnailUrl = thumbnailUrl.slice(0, 1000);
              jobRecord.durationSeconds = safeDurationSeconds;
              jobRecord.videoBlob = null;
              jobRecord.thumbnailBlob = null;
              jobRecord.percent = 99;
              jobRecord.statusText = 'Enregistrement sur FJ Cameroun...';
              await saveBgPublishJob(jobRecord);

              updatePublishTask(taskId, (t) => ({
                ...t,
                percent: Math.max(t.percent, 99),
                statusText: 'Enregistrement sur FJ Cameroun...',
              }));

              if (canceledPublishIdsRef.current.has(taskId) || abortController.signal.aborted) {
                await deleteBgPublishJob(taskId);
                return;
              }

              if (!videoUrl) {
                throw new Error('La vidéo est requise pour finaliser la publication.');
              }

              const safeAuthorName =
                payload.authorName.trim().length >= 2 ? payload.authorName.trim().slice(0, 80) : 'Technicien FJ';
              const safeAuthorAvatarUrl = sanitizeMediaUrl(payload.authorAvatarUrl).slice(0, 1000);
              const safeCity =
                payload.city.trim().length >= 2 ? payload.city.trim().slice(0, 50) : 'Bertoua';
              const safeCategory =
                payload.category.trim().length >= 2 ? payload.category.trim().slice(0, 50) : 'Électricité';
              const safeTitle =
                payload.title.trim().length >= 2
                  ? payload.title.trim().slice(0, 120)
                  : `Démonstration ${safeCategory} · ${safeCity}`;
              const safeSteps = Array.isArray(payload.steps)
                ? payload.steps.map((s) => String(s || '').trim().slice(0, 160)).filter(Boolean).slice(0, 6)
                : [];

              await setDoc(doc(db, 'videos', docId), {
                authorUid: payload.authorUid,
                authorName: safeAuthorName,
                authorAvatarUrl: safeAuthorAvatarUrl,
                whatsappPhone: payload.whatsappPhone.slice(0, 30),
                title: safeTitle,
                city: safeCity,
                category: safeCategory,
                duration: safeDurationLabel,
                durationSeconds: safeDurationSeconds,
                summary: payload.summary.trim().slice(0, 1500),
                steps: safeSteps,
                mediaType: 'video',
                postKind: 'video',
                videoUrl: sanitizeMediaUrl(videoUrl).slice(0, 1000),
                thumbnailUrl: sanitizeMediaUrl(thumbnailUrl).slice(0, 1000),
                accentColor: (payload.accentColor || '#2563EB').slice(0, 20),
                viewsCount: 0,
                sharesCount: 0,
                createdAt: serverTimestamp(),
              });

              await deleteBgPublishJob(taskId);

              updatePublishTask(taskId, (t) => ({
                ...t,
                percent: 100,
                state: 'done',
                statusText: 'Vidéo publiée !',
                cancelFn: undefined,
              }));
              showToast('Votre vidéo de démonstration a été publiée !');
              schedulePublishTaskDismiss(taskId, 4500);
            } catch (error) {
              if (
                canceledPublishIdsRef.current.has(taskId) ||
                abortController.signal.aborted ||
                (Boolean(preupload?.isAborted()) && isUploadAbortError(error))
              ) {
                await deleteBgPublishJob(taskId);
                dismissPublishTask(taskId);
                return;
              }

              if (isTransientNetworkPublishError(error)) {
                jobRecord.status = 'queued';
                jobRecord.statusText = 'Connexion perdue — reprise auto dès le retour du réseau...';
                await saveBgPublishJob(jobRecord);
                updatePublishTask(taskId, (t) => ({
                  ...t,
                  state: 'running',
                  statusText: 'En attente de connexion (reprise auto)...',
                  cancelFn: () => cancelBackgroundPublish(taskId, 'video'),
                }));
                void triggerBackgroundPublishSync();
                return;
              }

              const isAppError =
                error instanceof Error && !error.message.startsWith('{') && !('code' in error);
              const errorMessage = isAppError
                ? error.message
                : 'Impossible de publier la vidéo pour le moment.';
              if (!isAppError) {
                console.error('Erreur publication vidéo en arrière-plan:', error);
              }
              jobRecord.status = 'error';
              jobRecord.errorMessage = errorMessage;
              await saveBgPublishJob(jobRecord);

              updatePublishTask(taskId, (t) => ({
                ...t,
                state: 'error',
                statusText: 'Échec de publication',
                errorMessage,
                cancelFn: undefined,
                retryFn: () => {
                  dismissPublishTask(taskId);
                  void deleteBgPublishJob(taskId);
                  startBackgroundVideoPublish({
                    ...payload,
                    preuploadController: null,
                  });
                },
              }));
              showToast(errorMessage);
            }
          });
        } finally {
          immediateUnsubscribe?.();
          publishAbortControllersRef.current.delete(taskId);
          publishPreuploadsRef.current.delete(taskId);
        }
      })();
    },
    [
      cancelBackgroundPublish,
      dismissPublishTask,
      isTransientNetworkPublishError,
      schedulePublishTaskDismiss,
      showToast,
      updatePublishTask,
    ]
  );

  const startBackgroundStoryPublish = useCallback(
    (payload: BackgroundStoryPublishPayload) => {
      const taskId = `pub_story_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const docId = generateFirestoreDocId('sto');
      const abortController = new AbortController();
      publishAbortControllersRef.current.set(taskId, abortController);
      if (payload.preuploadController) {
        publishPreuploadsRef.current.set(taskId, payload.preuploadController);
      }

      const rawAuthorName = (payload.authorName || '').trim().slice(0, 80);
      const safeAuthorName = rawAuthorName.length >= 2 ? rawAuthorName : 'Membre FJ';
      const safeAuthorAvatarUrl = sanitizeMediaUrl(payload.authorAvatarUrl).slice(0, 1000);
      const rawCity = (payload.city || '').trim().slice(0, 50);
      const safeCity = rawCity.length >= 2 ? rawCity : 'Bertoua';
      const rawCategory = (payload.category || '').trim().slice(0, 50);
      const safeCategory = rawCategory.length >= 2 ? rawCategory : 'Électricité';
      const rawTitle = (payload.title || '').trim().slice(0, VALIDATION_LIMITS.STORY_TITLE_MAX);
      const safeTitle = rawTitle.length >= 2 ? rawTitle : `Statut ${safeCategory}`;
      const rawCaption = (payload.caption || '').trim().slice(0, VALIDATION_LIMITS.STORY_CAPTION_MAX);
      const safeCaption =
        rawCaption.length >= 4 ? rawCaption : `${safeTitle} (${safeCity})`.slice(0, VALIDATION_LIMITS.STORY_CAPTION_MAX);
      const safeAccentColor = (payload.accentColor || '#2563EB').trim().slice(0, 20) || '#2563EB';

      const durationSeconds = payload.preparedVideo
        ? Math.min(MAX_VIDEO_DURATION_SECONDS, Math.max(1, Math.round(payload.preparedVideo.durationSeconds)))
        : payload.preparedAudio
          ? Math.min(
              MAX_VIDEO_DURATION_SECONDS,
              Math.max(
                1,
                Math.round(
                  payload.photoStoryDurationSeconds && payload.photoStoryDurationSeconds > 0
                    ? payload.photoStoryDurationSeconds
                    : payload.preparedAudio.durationSeconds || 30
                )
              )
            )
          : 0;

      const initialSnap =
        payload.preuploadController && !payload.preuploadController.isAborted()
          ? payload.preuploadController.getSnapshot()
          : {
              percent: 0,
              status: payload.preparedAudio
                ? payload.preparedVideo
                  ? 'Préparation vidéo + musique...'
                  : 'Préparation photo + musique...'
                : payload.preparedVideo
                  ? 'Envoi de la vidéo du statut...'
                  : payload.preparedImage
                    ? 'Envoi de la photo du statut...'
                    : 'Publication du statut...',
            };

      setPublishTasks((prev) => [
        ...prev,
        {
          id: taskId,
          kind: 'story',
          title: safeTitle,
          percent: payload.preparedVideo || payload.preparedImage ? initialSnap.percent : 45,
          statusText: initialSnap.status || 'Publication en cours...',
          state: 'running',
          cancelFn: () => cancelBackgroundPublish(taskId, 'story'),
        },
      ]);

      const onProgress = (pct: number) => {
        if (canceledPublishIdsRef.current.has(taskId) || abortController.signal.aborted) return;
        updatePublishTask(taskId, (t) => ({
          ...t,
          percent: Math.max(t.percent, Math.min(99, pct)),
        }));
      };
      const onStatus = (status: string) => {
        if (!status || canceledPublishIdsRef.current.has(taskId) || abortController.signal.aborted) return;
        updatePublishTask(taskId, (t) => ({ ...t, statusText: status }));
      };

      const preupload = payload.preparedAudio ? null : payload.preuploadController;
      const preuploadResult =
        preupload && !preupload.isAborted() ? preupload.getResult() : null;
      const immediateUnsubscribe =
        preupload && !preupload.isAborted() ? preupload.subscribe(onProgress, onStatus) : null;

      void (async () => {
        try {
          const freshToken = (await auth.currentUser?.getIdToken().catch(() => '')) || '';
          if (canceledPublishIdsRef.current.has(taskId) || abortController.signal.aborted) {
            return;
          }

          let resolvedDurationSeconds =
            preuploadResult?.durationSeconds && preuploadResult.durationSeconds > 0
              ? Math.min(MAX_VIDEO_DURATION_SECONDS, Math.max(1, Math.round(preuploadResult.durationSeconds)))
              : durationSeconds;

          const jobRecord: BgPublishJobRecord = {
            id: taskId,
            docId,
            kind: 'story',
            status: typeof navigator !== 'undefined' && !navigator.onLine ? 'queued' : 'uploading',
            percent: payload.preparedVideo || payload.preparedImage ? initialSnap.percent : 45,
            statusText: initialSnap.status || 'Publication en cours...',
            createdAtMs: Date.now(),
            updatedAtMs: Date.now(),
            firebaseConfig: {
              projectId: firebaseConfig.projectId,
              apiKey: firebaseConfig.apiKey,
              firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
              storageBucket: firebaseConfig.storageBucket,
            },
            idToken: freshToken,
            videoBlob: preuploadResult ? null : payload.preparedVideo?.videoBlob || null,
            videoMimeType: payload.preparedVideo?.videoMimeType || 'video/mp4',
            thumbnailBlob: preuploadResult ? null : payload.preparedVideo?.thumbnailBlob || null,
            thumbnailMimeType: payload.preparedVideo?.thumbnailMimeType || 'image/webp',
            imageBlob: payload.preparedImage?.blob || null,
            imageMimeType: payload.preparedImage?.mimeType || 'image/webp',
            audioBlob: payload.preparedAudio?.audioBlob || null,
            audioMimeType: payload.preparedAudio?.audioMimeType || '',
            audioFileExtension: payload.preparedAudio?.fileExtension || '',
            audioStartSeconds: payload.audioStartSeconds || 0,
            audioMixMode: payload.audioMixMode || 'replace',
            photoStoryDurationSeconds: payload.photoStoryDurationSeconds || 0,
            uploadedVideoUrl: preuploadResult ? preuploadResult.videoUrl : '',
            uploadedThumbnailUrl: preuploadResult ? preuploadResult.thumbnailUrl : '',
            uploadedImageUrl: '',
            durationSeconds: resolvedDurationSeconds,
            payload: {
              authorUid: payload.authorUid,
              authorName: safeAuthorName,
              authorAvatarUrl: safeAuthorAvatarUrl,
              city: safeCity,
              category: safeCategory,
              title: safeTitle,
              caption: safeCaption,
              accentColor: safeAccentColor,
            },
          };

          await saveBgPublishJob(jobRecord);
          if (canceledPublishIdsRef.current.has(taskId) || abortController.signal.aborted) {
            await deleteBgPublishJob(taskId);
            return;
          }

          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            updatePublishTask(taskId, (t) => ({
              ...t,
              statusText: 'Hors ligne — synchronisation auto dès reconnexion...',
            }));
            showToast('Statut enregistré : il sera publié automatiquement dès le retour du réseau.');
            await triggerBackgroundPublishSync();
            return;
          }

          await withBgJobLock(taskId, async () => {
            if (canceledPublishIdsRef.current.has(taskId) || abortController.signal.aborted) {
              await deleteBgPublishJob(taskId);
              return;
            }
            const latest = await getBgPublishJob(taskId);
            if (latest?.status === 'done') {
              updatePublishTask(taskId, (t) => ({
                ...t,
                percent: 100,
                state: 'done',
                statusText: 'Statut publié (24 h) !',
                cancelFn: undefined,
              }));
              schedulePublishTaskDismiss(taskId, 4500);
              await deleteBgPublishJob(taskId);
              return;
            }

            try {
              let mediaType: 'text' | 'image' | 'video' = 'text';
              let mediaUrl = '';
              let thumbnailUrl = latest?.uploadedThumbnailUrl || '';

              if (payload.preparedAudio && (payload.preparedImage || payload.preparedVideo)) {
                mediaType = 'video';
                mediaUrl = latest?.uploadedVideoUrl || '';
                if (!mediaUrl) {
                  const merged = await mergeAndUploadStoryMedia({
                    preparedImage: payload.preparedImage,
                    preparedVideo: payload.preparedVideo,
                    preparedAudio: payload.preparedAudio,
                    audioStartSeconds: payload.audioStartSeconds || 0,
                    audioMixMode: payload.audioMixMode || 'replace',
                    photoDurationSeconds: payload.photoStoryDurationSeconds || 0,
                    onProgress,
                    onStatus,
                    signal: abortController.signal,
                  });
                  mediaUrl = merged.videoUrl;
                  thumbnailUrl = merged.thumbnailUrl;
                  if (merged.durationSeconds && merged.durationSeconds > 0) {
                    resolvedDurationSeconds = Math.min(
                      MAX_VIDEO_DURATION_SECONDS,
                      Math.max(1, Math.round(merged.durationSeconds))
                    );
                  }
                }
                jobRecord.uploadedVideoUrl = mediaUrl.slice(0, 1000);
                jobRecord.uploadedThumbnailUrl = thumbnailUrl.slice(0, 1000);
                jobRecord.durationSeconds = resolvedDurationSeconds;
                jobRecord.videoBlob = null;
                jobRecord.imageBlob = null;
                jobRecord.audioBlob = null;
                jobRecord.thumbnailBlob = null;
              } else if (payload.preparedImage) {
                mediaType = 'image';
                mediaUrl =
                  latest?.uploadedImageUrl ||
                  (await uploadCompressedMedia(
                    payload.preparedImage.blob,
                    payload.preparedImage.mimeType,
                    onProgress,
                    onStatus,
                    abortController.signal
                  ));
                jobRecord.uploadedImageUrl = mediaUrl.slice(0, 1000);
                jobRecord.imageBlob = null;
              } else if (payload.preparedVideo) {
                mediaType = 'video';
                mediaUrl = latest?.uploadedVideoUrl || '';
                if (!mediaUrl) {
                  if (preupload && !preupload.isAborted()) {
                    try {
                      const uploaded = await preupload.promise;
                      thumbnailUrl = uploaded.thumbnailUrl;
                      mediaUrl = uploaded.videoUrl;
                      if (uploaded.durationSeconds && uploaded.durationSeconds > 0) {
                        resolvedDurationSeconds = Math.min(
                          MAX_VIDEO_DURATION_SECONDS,
                          Math.max(1, Math.round(uploaded.durationSeconds))
                        );
                      }
                    } catch (preErr) {
                      if (
                        canceledPublishIdsRef.current.has(taskId) ||
                        abortController.signal.aborted ||
                        preupload.isAborted()
                      ) {
                        throw preErr;
                      }
                      const uploaded = await uploadPreparedVideoMedia(
                        payload.preparedVideo,
                        onProgress,
                        onStatus,
                        abortController.signal
                      );
                      thumbnailUrl = uploaded.thumbnailUrl;
                      mediaUrl = uploaded.videoUrl;
                      if (uploaded.durationSeconds && uploaded.durationSeconds > 0) {
                        resolvedDurationSeconds = Math.min(
                          MAX_VIDEO_DURATION_SECONDS,
                          Math.max(1, Math.round(uploaded.durationSeconds))
                        );
                      }
                    }
                  } else {
                    const uploaded = await uploadPreparedVideoMedia(
                      payload.preparedVideo,
                      onProgress,
                      onStatus,
                      abortController.signal
                    );
                    thumbnailUrl = uploaded.thumbnailUrl;
                    mediaUrl = uploaded.videoUrl;
                    if (uploaded.durationSeconds && uploaded.durationSeconds > 0) {
                      resolvedDurationSeconds = Math.min(
                        MAX_VIDEO_DURATION_SECONDS,
                        Math.max(1, Math.round(uploaded.durationSeconds))
                      );
                    }
                  }
                }
                jobRecord.uploadedVideoUrl = mediaUrl.slice(0, 1000);
                jobRecord.uploadedThumbnailUrl = thumbnailUrl.slice(0, 1000);
                jobRecord.durationSeconds = resolvedDurationSeconds;
                jobRecord.videoBlob = null;
                jobRecord.thumbnailBlob = null;
              }

              if (canceledPublishIdsRef.current.has(taskId) || abortController.signal.aborted) {
                await deleteBgPublishJob(taskId);
                return;
              }

              jobRecord.percent = 99;
              jobRecord.statusText = 'Enregistrement du statut (24 h)...';
              await saveBgPublishJob(jobRecord);

              updatePublishTask(taskId, (t) => ({
                ...t,
                percent: Math.max(t.percent, 99),
                statusText: 'Enregistrement du statut (24 h)...',
              }));

              if (canceledPublishIdsRef.current.has(taskId) || abortController.signal.aborted) {
                await deleteBgPublishJob(taskId);
                return;
              }

              await setDoc(doc(db, 'stories', docId), {
                authorUid: payload.authorUid,
                authorName: safeAuthorName,
                authorAvatarUrl: safeAuthorAvatarUrl,
                city: safeCity,
                category: safeCategory,
                title: safeTitle,
                caption: safeCaption,
                accentColor: safeAccentColor,
                mediaType,
                mediaUrl: sanitizeMediaUrl(mediaUrl).slice(0, 1000),
                thumbnailUrl: sanitizeMediaUrl(thumbnailUrl).slice(0, 1000),
                durationSeconds: resolvedDurationSeconds,
                createdAt: serverTimestamp(),
              });

              await deleteBgPublishJob(taskId);

              updatePublishTask(taskId, (t) => ({
                ...t,
                percent: 100,
                state: 'done',
                statusText: 'Statut publié (24 h) !',
                cancelFn: undefined,
              }));
              showToast('Votre statut a été publié (visible pendant 24 h).');
              schedulePublishTaskDismiss(taskId, 4500);
            } catch (error) {
              if (
                canceledPublishIdsRef.current.has(taskId) ||
                abortController.signal.aborted ||
                (Boolean(preupload?.isAborted()) && isUploadAbortError(error))
              ) {
                await deleteBgPublishJob(taskId);
                dismissPublishTask(taskId);
                return;
              }

              if (isTransientNetworkPublishError(error)) {
                jobRecord.status = 'queued';
                jobRecord.statusText = 'Connexion perdue — reprise auto dès le retour du réseau...';
                await saveBgPublishJob(jobRecord);
                updatePublishTask(taskId, (t) => ({
                  ...t,
                  state: 'running',
                  statusText: 'En attente de connexion (reprise auto)...',
                  cancelFn: () => cancelBackgroundPublish(taskId, 'story'),
                }));
                void triggerBackgroundPublishSync();
                return;
              }

              const isAppError =
                error instanceof Error && !error.message.startsWith('{') && !('code' in error);
              const errorMessage = isAppError
                ? error.message
                : "Impossible de publier l'histoire pour le moment.";
              if (!isAppError) {
                console.error('Erreur publication statut en arrière-plan:', error);
              }
              jobRecord.status = 'error';
              jobRecord.errorMessage = errorMessage;
              await saveBgPublishJob(jobRecord);

              updatePublishTask(taskId, (t) => ({
                ...t,
                state: 'error',
                statusText: 'Échec de publication',
                errorMessage,
                cancelFn: undefined,
                retryFn: () => {
                  dismissPublishTask(taskId);
                  void deleteBgPublishJob(taskId);
                  startBackgroundStoryPublish({
                    ...payload,
                    preuploadController: null,
                  });
                },
              }));
              showToast(errorMessage);
            }
          });
        } finally {
          immediateUnsubscribe?.();
          publishAbortControllersRef.current.delete(taskId);
          publishPreuploadsRef.current.delete(taskId);
        }
      })();
    },
    [
      cancelBackgroundPublish,
      dismissPublishTask,
      isTransientNetworkPublishError,
      schedulePublishTaskDismiss,
      showToast,
      updatePublishTask,
    ]
  );

  const [overlayCount, setOverlayCount] = useState<number>(() => getBackStackCount());
  const routeViewRef = useRef<AppRouteView>(routeView);
  const prevLocationRef = useRef<{ routeKey: string; subTab: AccountSubTab } | null>(null);
  const isPopNavigationRef = useRef(false);
  const ignoringOverlayBackCountRef = useRef(0);
  routeViewRef.current = routeView;

  useEffect(() => subscribeBackStack(() => setOverlayCount(getBackStackCount())), []);

  useBackHandler(drawerOpen, () => setDrawerOpen(false));
  useBackHandler(activeStoryAuthorUid !== null, () => setActiveStoryAuthorUid(null));
  useBackHandler(createStoryOpen, () => setCreateStoryOpen(false));
  useBackHandler(detailTech !== null, () => setDetailTech(null));
  useBackHandler(bookingTarget !== null, () => setBookingTarget(null));
  useBackHandler(chatTarget !== null, () => setChatTarget(null));
  useBackHandler(notificationsOpen, () => setNotificationsOpen(false));
  useBackHandler(lightboxState !== null, () => setLightboxState(null));

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const currentSubTab: AccountSubTab = activeTab === 'compte' ? accountSubTab : 'requests';
    const currentRouteKey = getRouteKey(routeView);

    if (!prevLocationRef.current) {
      prevLocationRef.current = { routeKey: currentRouteKey, subTab: currentSubTab };
      if (routeView.kind !== 'tab' || routeView.tab !== 'accueil') {
        window.history.replaceState(
          { fjApp: true, route: { kind: 'tab', tab: 'accueil' } satisfies AppRouteView, subTab: 'requests' },
          '',
          '/'
        );
        window.history.pushState(
          { fjApp: true, route: routeView, subTab: currentSubTab },
          '',
          window.location.href
        );
      } else {
        window.history.replaceState(
          { fjApp: true, route: routeView, subTab: currentSubTab },
          '',
          window.location.href
        );
      }
      return;
    }

    const prev = prevLocationRef.current;
    if (prev.routeKey === currentRouteKey && prev.subTab === currentSubTab) {
      return;
    }
    prevLocationRef.current = { routeKey: currentRouteKey, subTab: currentSubTab };

    if (isPopNavigationRef.current) {
      isPopNavigationRef.current = false;
      return;
    }

    const targetUrl = buildUrlForRoute(routeView);
    const currentState = window.history.state as { fjApp?: boolean; fjOverlay?: boolean } | null;
    if (currentState?.fjOverlay) {
      window.history.replaceState(
        { fjApp: true, route: routeView, subTab: currentSubTab },
        '',
        targetUrl
      );
    } else {
      window.history.pushState(
        { fjApp: true, route: routeView, subTab: currentSubTab },
        '',
        targetUrl
      );
    }
  }, [routeView, activeTab, accountSubTab]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const currentState = window.history.state as { fjOverlay?: boolean } | null;

    if (overlayCount > 0) {
      if (!currentState?.fjOverlay) {
        window.history.pushState(
          {
            fjApp: true,
            fjOverlay: true,
            route: routeView,
            subTab: activeTab === 'compte' ? accountSubTab : 'requests',
          },
          '',
          window.location.href
        );
      }
    } else if (currentState?.fjOverlay) {
      ignoringOverlayBackCountRef.current += 1;
      window.history.back();
    }
  }, [overlayCount, routeView, activeTab, accountSubTab]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = (event: PopStateEvent) => {
      if (ignoringOverlayBackCountRef.current > 0) {
        ignoringOverlayBackCountRef.current -= 1;
        return;
      }

      if (consumeTopBackHandler()) {
        return;
      }

      const state = event.state as {
        fjApp?: boolean;
        route?: AppRouteView;
        subTab?: AccountSubTab;
      } | null;

      if (state?.fjApp && state.route) {
        isPopNavigationRef.current = true;
        setRouteView(state.route);
        if (state.route.kind === 'tab' && state.route.tab === 'compte' && state.subTab) {
          setAccountSubTab(state.subTab);
        }
        return;
      }

      if (routeViewRef.current.kind !== 'tab' || routeViewRef.current.tab !== 'accueil') {
        isPopNavigationRef.current = true;
        setRouteView({ kind: 'tab', tab: 'accueil' });
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    applyDynamicSeo(routeView, selectedCity, selectedCategory);
  }, [routeView, selectedCity, selectedCategory]);

  useEffect(() => {
    const viewName = routeView.kind === 'tab' ? routeView.tab : routeView.kind;
    trackAnalyticsEvent('page_view', { view: viewName, city: selectedCity });
  }, [routeView, selectedCity]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  useEffect(() => {
    if (!requestedTechId || techniciansLoading) return;
    const found = remoteTechnicians.find(
      (t) => t.id === requestedTechId || t.uid === requestedTechId
    );
    if (found) {
      setDetailTech(found);
      setRequestedTechId(null);
    } else {
      setRequestedTechId(null);
      showToast('Profil technicien introuvable ou retiré.');
    }
  }, [requestedTechId, techniciansLoading, remoteTechnicians, showToast]);

  useEffect(() => {
    if (!requestedVideoId) return;
    if (remoteVideos.some((v) => v.id === requestedVideoId) || sharedExtraVideo?.id === requestedVideoId) {
      return;
    }
    let active = true;
    void (async () => {
      try {
        const snap = await getDoc(doc(db, 'videos', requestedVideoId));
        if (!active) return;
        if (!snap.exists()) {
          setRequestedVideoId(null);
          showToast('Vidéo introuvable ou retirée.');
          return;
        }
        const data = snap.data();
        const viewsCount = Number(data.viewsCount || 0);
        const sharesCount = Number(data.sharesCount || 0);
        setSharedExtraVideo({
          id: snap.id,
          authorUid: String(data.authorUid || ''),
          authorName: String(data.authorName || ''),
          authorAvatarUrl: String(data.authorAvatarUrl || ''),
          whatsappPhone: String(data.whatsappPhone || ''),
          technicianId: String(data.authorUid || ''),
          title: String(data.title || ''),
          city: String(data.city || ''),
          category: String(data.category || ''),
          duration: String(data.duration || '00:30'),
          durationSeconds: Number(data.durationSeconds || 0),
          viewsLabel: viewsCount > 0 ? `${viewsCount} vue${viewsCount > 1 ? 's' : ''}` : 'Nouveau',
          viewsCount,
          sharesCount,
          summary: String(data.summary || ''),
          steps: Array.isArray(data.steps) ? data.steps.map(String) : [],
          mediaType:
            (data.mediaType as VideoPost['mediaType']) ||
            (Array.isArray(data.photoUrls) && data.photoUrls.length > 0
              ? 'photos'
              : String(data.videoUrl || '').trim()
                ? 'video'
                : 'text'),
          postKind:
            (data.postKind as VideoPost['postKind']) ||
            (Array.isArray(data.photoUrls) && data.photoUrls.length > 0
              ? 'chantier'
              : String(data.videoUrl || '').trim()
                ? 'video'
                : 'text'),
          photoUrls: Array.isArray(data.photoUrls) ? data.photoUrls.map(String) : [],
          videoUrl: String(data.videoUrl || ''),
          thumbnailUrl: String(data.thumbnailUrl || ''),
          accentColor: String(data.accentColor || '#2563EB'),
          createdAt: data.createdAt,
        });
      } catch {
        if (active) {
          setRequestedVideoId(null);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [requestedVideoId, remoteVideos, sharedExtraVideo, showToast]);

  // Startup connection check, online/offline listeners & Auth listener
  useEffect(() => {
    let active = true;
    testConnection().then((ok) => {
      if (active) setServerReachable(ok);
    });
    const handleOnline = () => {
      setIsOnline(true);
      testConnection().then((ok) => {
        if (active) setServerReachable(ok);
      });
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const unsub = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthReady(true);
    });
    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      unsub();
    };
  }, []);

  // Public listeners (stories, reviews, shops, likes/comments preview)
  useEffect(() => {
    const storiesQuery = query(collection(db, 'stories'), orderBy('createdAt', 'desc'), limit(60));
    const unsubStories = onSnapshot(
      storiesQuery,
      (snap) => {
        const items: StoryItem[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            authorUid: String(data.authorUid || ''),
            authorName: String(data.authorName || ''),
            authorAvatarUrl: String(data.authorAvatarUrl || ''),
            city: String(data.city || ''),
            category: String(data.category || ''),
            title: String(data.title || ''),
            caption: String(data.caption || ''),
            accentColor: String(data.accentColor || '#2563EB'),
            mediaType: (data.mediaType as StoryItem['mediaType']) || 'text',
            mediaUrl: String(data.mediaUrl || ''),
            thumbnailUrl: String(data.thumbnailUrl || ''),
            durationSeconds: Number(data.durationSeconds || 0),
            variant: 'default',
            createdAt: data.createdAt,
          };
        });
        setRemoteStories(items);
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'stories');
      }
    );

    const reviewsQuery = query(collection(db, 'reviews'), orderBy('createdAt', 'desc'), limit(100));
    const unsubReviews = onSnapshot(
      reviewsQuery,
      (snap) => {
        const items: ReviewItem[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            authorUid: String(data.authorUid || ''),
            authorName: String(data.authorName || ''),
            technicianId: String(data.technicianId || ''),
            rating: Number(data.rating || 5),
            comment: String(data.comment || ''),
            createdAt: data.createdAt,
          };
        });
        setReviews(items);
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'reviews');
      }
    );

    const unsubShops = onSnapshot(
      query(collection(db, 'shops'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) => {
        setRemoteShops(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              ownerUid: String(data.ownerUid || ''),
              ownerName: String(data.ownerName || ''),
              ownerAvatarUrl: String(data.ownerAvatarUrl || ''),
              whatsappPhone: String(data.whatsappPhone || ''),
              name: String(data.name || ''),
              city: String(data.city || ''),
              category: String(data.category || ''),
              description: String(data.description || ''),
              logoUrl: String(data.logoUrl || ''),
              accentColor: String(data.accentColor || '#2563EB'),
              createdAt: data.createdAt,
              updatedAt: data.updatedAt,
            };
          })
        );
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'shops');
      }
    );

    const unsubVideoLikes = onSnapshot(
      query(collection(db, 'videoLikes'), limit(400)),
      (snap) => {
        setVideoLikes(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              videoId: String(data.videoId || ''),
              userUid: String(data.userUid || ''),
              createdAt: data.createdAt,
            };
          })
        );
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'videoLikes');
      }
    );

    const unsubVideoComments = onSnapshot(
      query(collection(db, 'videoComments'), orderBy('createdAt', 'desc'), limit(150)),
      (snap) => {
        setVideoComments(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              videoId: String(data.videoId || ''),
              authorUid: String(data.authorUid || ''),
              authorName: String(data.authorName || ''),
              authorAvatarUrl: String(data.authorAvatarUrl || ''),
              text: String(data.text || ''),
              createdAt: data.createdAt,
            };
          })
        );
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'videoComments');
      }
    );

    return () => {
      unsubStories();
      unsubReviews();
      unsubShops();
      unsubVideoLikes();
      unsubVideoComments();
    };
  }, []);

  useEffect(() => {
    setTechniciansLimit(24);
  }, [selectedCity]);

  // Paginated & city-scoped listener for technicians
  useEffect(() => {
    const isAllCities = selectedCity === 'Toutes les villes';
    const techniciansQuery = isAllCities
      ? query(collection(db, 'technicians'), limit(techniciansLimit))
      : query(
          collection(db, 'technicians'),
          where('city', '>=', selectedCity),
          where('city', '<=', `${selectedCity}\uf8ff`),
          limit(techniciansLimit)
        );

    const unsubTechs = onSnapshot(
      techniciansQuery,
      (snap) => {
        const items: TechnicianProfile[] = snap.docs.map((d) => mapTechnicianDoc(d.id, d.data()));
        if (!snap.metadata.fromCache) {
          setServerReachable(true);
        }
        if (!snap.metadata.fromCache || items.length > 0 || !isAllCities) {
          setRemoteTechnicians(items);
          if (isAllCities && items.length > 0) {
            try {
              localStorage.setItem(CACHED_TECHNICIANS_KEY, JSON.stringify(items.slice(0, 24)));
            } catch {
              // ignore storage quota errors
            }
          }
        }
        setHasMoreTechnicians(snap.docs.length >= techniciansLimit);
        setLoadingMoreTechnicians(false);
        setTechniciansLoading(false);
      },
      (err) => {
        setLoadingMoreTechnicians(false);
        setTechniciansLoading(false);
        if (isFirestoreOfflineError(err)) {
          setServerReachable(false);
          return;
        }
        handleFirestoreError(err, OperationType.LIST, 'technicians');
      }
    );

    return () => {
      unsubTechs();
    };
  }, [techniciansLimit, selectedCity]);

  // Paginated public listener for boutique articles
  useEffect(() => {
    const boutiqueQuery = query(
      collection(db, 'boutiqueItems'),
      orderBy('createdAt', 'desc'),
      limit(boutiqueLimit)
    );
    const unsubBoutique = onSnapshot(
      boutiqueQuery,
      (snap) => {
        setRemoteProducts(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              ownerUid: String(data.ownerUid || ''),
              ownerName: String(data.ownerName || ''),
              ownerAvatarUrl: String(data.ownerAvatarUrl || ''),
              whatsappPhone: String(data.whatsappPhone || ''),
              shopId: String(data.shopId || ''),
              shopName: String(data.shopName || ''),
              shopLogoUrl: String(data.shopLogoUrl || ''),
              title: String(data.title || ''),
              category: String(data.category || ''),
              brand: String(data.brand || ''),
              priceFcfa: Number(data.priceFcfa || 0),
              stockCity: String(data.stockCity || ''),
              description: String(data.description || ''),
              imageUrls: Array.isArray(data.imageUrls) ? data.imageUrls.map(String) : [],
              specs: ['Vendeur vérifié FJ', 'Paiement à la livraison'],
              accentColor: String(data.accentColor || '#2563EB'),
            };
          })
        );
        setHasMoreProducts(snap.docs.length >= boutiqueLimit);
        setLoadingMoreProducts(false);
      },
      (err) => {
        setLoadingMoreProducts(false);
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'boutiqueItems');
      }
    );

    return () => {
      unsubBoutique();
    };
  }, [boutiqueLimit]);

  // Paginated public listener for partner companies
  useEffect(() => {
    const companiesQuery = query(
      collection(db, 'companies'),
      orderBy('createdAt', 'desc'),
      limit(companiesLimit)
    );
    const unsubCompanies = onSnapshot(
      companiesQuery,
      (snap) => {
        setRemoteCompanies(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              ownerUid: String(data.ownerUid || ''),
              ownerName: String(data.ownerName || ''),
              ownerAvatarUrl: String(data.ownerAvatarUrl || ''),
              whatsappPhone: String(data.whatsappPhone || ''),
              name: String(data.name || ''),
              sector: String(data.sector || ''),
              city: String(data.city || ''),
              neighborhood: String(data.neighborhood || ''),
              teamSize: String(data.teamSize || ''),
              certifications: String(data.certifications || ''),
              description: String(data.description || ''),
              startingBudgetFcfa: Number(data.startingBudgetFcfa || 0),
              mediaType: data.mediaType === 'photos' ? 'photos' : 'none',
              mediaUrls:
                data.mediaType === 'photos' && Array.isArray(data.mediaUrls)
                  ? data.mediaUrls.map(String)
                  : [],
            };
          })
        );
        setHasMoreCompanies(snap.docs.length >= companiesLimit);
        setLoadingMoreCompanies(false);
      },
      (err) => {
        setLoadingMoreCompanies(false);
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'companies');
      }
    );

    return () => {
      unsubCompanies();
    };
  }, [companiesLimit]);

  // Paginated public listener for videos
  useEffect(() => {
    const videosQuery = query(
      collection(db, 'videos'),
      orderBy('createdAt', 'desc'),
      limit(videosLimit)
    );
    const unsubVideos = onSnapshot(
      videosQuery,
      (snap) => {
        const nextVideos = snap.docs.map((d) => {
          const data = d.data();
          const viewsCount = Number(data.viewsCount || 0);
          const sharesCount = Number(data.sharesCount || 0);
          return {
            id: d.id,
            authorUid: String(data.authorUid || ''),
            authorName: String(data.authorName || ''),
            authorAvatarUrl: String(data.authorAvatarUrl || ''),
            whatsappPhone: String(data.whatsappPhone || ''),
            technicianId: String(data.authorUid || ''),
            title: String(data.title || ''),
            city: String(data.city || ''),
            category: String(data.category || ''),
            duration: String(data.duration || '02:30'),
            durationSeconds: Number(data.durationSeconds || 0),
            viewsLabel: viewsCount > 0 ? `${viewsCount} vue${viewsCount > 1 ? 's' : ''}` : 'Nouveau',
            viewsCount,
            sharesCount,
            summary: String(data.summary || ''),
            steps: Array.isArray(data.steps) ? data.steps.map(String) : [],
            mediaType:
              (data.mediaType as VideoPost['mediaType']) ||
              (Array.isArray(data.photoUrls) && data.photoUrls.length > 0
                ? 'photos'
                : String(data.videoUrl || '').trim()
                  ? 'video'
                  : 'text'),
            postKind:
              (data.postKind as VideoPost['postKind']) ||
              (Array.isArray(data.photoUrls) && data.photoUrls.length > 0
                ? 'chantier'
                : String(data.videoUrl || '').trim()
                  ? 'video'
                  : 'text'),
            photoUrls: Array.isArray(data.photoUrls) ? data.photoUrls.map(String) : [],
            videoUrl: String(data.videoUrl || ''),
            thumbnailUrl: String(data.thumbnailUrl || ''),
            accentColor: String(data.accentColor || '#2563EB'),
            createdAt: data.createdAt,
          };
        });
        knownVideoIdsRef.current = new Set(nextVideos.map((v) => v.id));
        setRemoteVideos(nextVideos);
        setHasMoreVideos(snap.docs.length >= videosLimit);
        setLoadingMoreVideos(false);
      },
      (err) => {
        setLoadingMoreVideos(false);
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'videos');
      }
    );

    return () => {
      unsubVideos();
    };
  }, [videosLimit]);

  // Private authenticated user listeners
  useEffect(() => {
    if (!authReady || !currentUser) {
      setUserAccount(null);
      setOwnTechnicianProfile(null);
      setFollows([]);
      setFollowers([]);
      setFavorites([]);
      setMyVideoLikes([]);
      setSentRequests([]);
      setReceivedRequests([]);
      setOrders([]);
      setQuotes([]);
      setFjMessages([]);
      setNotifications([]);
      setNotificationsOpen(false);
      setLiveAlertNotification(null);
      setPushSubscribed(false);
      return;
    }

    const uid = currentUser.uid;

    const unsubUser = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          setUserAccount({
            uid: String(d.uid || uid),
            displayName: String(d.displayName || ''),
            email: String(d.email || ''),
            phone: String(d.phone || ''),
            city: String(d.city || 'Bertoua'),
            accountType: d.accountType === 'technician' ? 'technician' : 'client',
            avatarUrl: String(d.avatarUrl || ''),
          });
        } else {
          setUserAccount(null);
          if (
            !snap.metadata.fromCache &&
            currentUser.emailVerified &&
            bootstrappedUserDocUidRef.current !== uid &&
            (typeof navigator === 'undefined' || navigator.onLine)
          ) {
            bootstrappedUserDocUidRef.current = uid;
            const rawName = (
              currentUser.displayName ||
              currentUser.email?.split('@')[0] ||
              'Membre FJ'
            ).trim();
            const safeName = rawName.length >= 2 ? rawName.slice(0, 80) : 'Membre FJ';
            const rawEmail = (currentUser.email || 'user@fjcameroun.cm').trim();
            const safeEmail = rawEmail.length >= 3 ? rawEmail.slice(0, 160) : 'user@fjcameroun.cm';
            const safeAvatar = sanitizeMediaUrl(currentUser.photoURL || '').slice(0, 1000);
            void setDoc(doc(db, 'users', uid), {
              uid,
              displayName: safeName,
              email: safeEmail,
              phone: '',
              city: 'Bertoua',
              accountType: 'client',
              avatarUrl: safeAvatar,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }).catch(() => {
              bootstrappedUserDocUidRef.current = null;
            });
          }
        }
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.GET, `users/${uid}`);
      }
    );

    const unsubOwnTech = onSnapshot(
      doc(db, 'technicians', uid),
      (snap) => {
        if (snap.exists()) {
          setOwnTechnicianProfile(mapTechnicianDoc(snap.id, snap.data()));
        } else {
          setOwnTechnicianProfile(null);
        }
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.GET, `technicians/${uid}`);
      }
    );

    const unsubMyLikes = onSnapshot(
      query(collection(db, 'videoLikes'), where('userUid', '==', uid), limit(300)),
      (snap) => {
        setMyVideoLikes(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              videoId: String(data.videoId || ''),
              userUid: String(data.userUid || ''),
              createdAt: data.createdAt,
            };
          })
        );
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'videoLikes');
      }
    );

    const unsubFollows = onSnapshot(
      query(collection(db, 'follows'), where('followerUid', '==', uid), limit(300)),
      (snap) => {
        setFollows(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              followerUid: String(data.followerUid || ''),
              targetTechId: String(data.targetTechId || ''),
              targetName: String(data.targetName || ''),
              followerName: String(data.followerName || ''),
              followerAvatarUrl: String(data.followerAvatarUrl || ''),
              targetAvatarUrl: String(data.targetAvatarUrl || ''),
              createdAt: data.createdAt,
            };
          })
        );
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'follows');
      }
    );

    const unsubFollowers = onSnapshot(
      query(collection(db, 'follows'), where('targetTechId', '==', uid), limit(150)),
      (snap) => {
        setFollowers(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              followerUid: String(data.followerUid || ''),
              targetTechId: String(data.targetTechId || ''),
              targetName: String(data.targetName || ''),
              followerName: String(data.followerName || ''),
              followerAvatarUrl: String(data.followerAvatarUrl || ''),
              targetAvatarUrl: String(data.targetAvatarUrl || ''),
              createdAt: data.createdAt,
            };
          })
        );
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'follows');
      }
    );

    const mapReq = (d: { id: string; data: () => Record<string, unknown> }): ServiceRequest => {
      const data = d.data();
      return {
        id: d.id,
        clientUid: String(data.clientUid || ''),
        clientName: String(data.clientName || ''),
        clientPhone: String(data.clientPhone || ''),
        technicianUid: String(data.technicianUid || ''),
        technicianName: String(data.technicianName || ''),
        category: String(data.category || ''),
        city: String(data.city || ''),
        neighborhood: String(data.neighborhood || ''),
        description: String(data.description || ''),
        preferredDate: String(data.preferredDate || ''),
        estimatedBudgetFcfa: Number(data.estimatedBudgetFcfa || 0),
        status: (data.status as ServiceRequest['status']) || 'pending',
        responseNote: data.responseNote ? String(data.responseNote) : undefined,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
    };

    const unsubSent = onSnapshot(
      query(collection(db, 'serviceRequests'), where('clientUid', '==', uid), limit(100)),
      (snap) => {
        setSentRequests(snap.docs.map(mapReq));
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'serviceRequests');
      }
    );

    const unsubReceived = onSnapshot(
      query(collection(db, 'serviceRequests'), where('technicianUid', '==', uid), limit(100)),
      (snap) => {
        setReceivedRequests(snap.docs.map(mapReq));
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'serviceRequests');
      }
    );

    const unsubOrders = onSnapshot(
      query(collection(db, 'orders'), where('buyerUid', '==', uid), limit(100)),
      (snap) => {
        setOrders(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              buyerUid: String(data.buyerUid || ''),
              buyerName: String(data.buyerName || ''),
              buyerPhone: String(data.buyerPhone || ''),
              city: String(data.city || ''),
              deliveryAddress: String(data.deliveryAddress || ''),
              itemTitles: Array.isArray(data.itemTitles) ? data.itemTitles.map(String) : [],
              totalFcfa: Number(data.totalFcfa || 0),
              status: (data.status as BoutiqueOrder['status']) || 'pending',
              createdAt: data.createdAt,
              updatedAt: data.updatedAt,
            };
          })
        );
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'orders');
      }
    );

    const unsubQuotes = onSnapshot(
      query(collection(db, 'quotes'), where('clientUid', '==', uid), limit(100)),
      (snap) => {
        setQuotes(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              clientUid: String(data.clientUid || ''),
              clientName: String(data.clientName || ''),
              clientPhone: String(data.clientPhone || ''),
              companyId: String(data.companyId || ''),
              companyName: String(data.companyName || ''),
              city: String(data.city || ''),
              projectType: String(data.projectType || ''),
              details: String(data.details || ''),
              status: (data.status as CompanyQuote['status']) || 'pending',
              createdAt: data.createdAt,
              updatedAt: data.updatedAt,
            };
          })
        );
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'quotes');
      }
    );

    const sentMsgMap = new Map<string, FjMessage>();
    const recvMsgMap = new Map<string, FjMessage>();
    const syncMessages = () => {
      const combined = new Map<string, FjMessage>(sentMsgMap);
      for (const [id, msg] of recvMsgMap) {
        combined.set(id, msg);
      }
      const sorted = Array.from(combined.values()).sort((a, b) => {
        const ta = (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
        const tb = (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
        return ta - tb;
      });
      setFjMessages(sorted);
    };

    const mapFjMsg = (d: { id: string; data: () => Record<string, unknown> }): FjMessage => {
      const data = d.data();
      return {
        id: d.id,
        senderUid: String(data.senderUid || ''),
        senderName: String(data.senderName || ''),
        senderAvatarUrl: String(data.senderAvatarUrl || ''),
        recipientUid: String(data.recipientUid || ''),
        recipientName: String(data.recipientName || ''),
        contextTitle: String(data.contextTitle || ''),
        text: String(data.text || ''),
        createdAt: data.createdAt,
      };
    };

    const unsubSentMsgs = onSnapshot(
      query(collection(db, 'fjMessages'), where('senderUid', '==', uid), limit(150)),
      (snap) => {
        sentMsgMap.clear();
        for (const docItem of snap.docs) {
          sentMsgMap.set(docItem.id, mapFjMsg(docItem));
        }
        syncMessages();
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'fjMessages');
      }
    );

    const unsubRecvMsgs = onSnapshot(
      query(collection(db, 'fjMessages'), where('recipientUid', '==', uid), limit(150)),
      (snap) => {
        recvMsgMap.clear();
        for (const docItem of snap.docs) {
          recvMsgMap.set(docItem.id, mapFjMsg(docItem));
        }
        syncMessages();
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'fjMessages');
      }
    );

    let notificationsHydrated = false;
    const unsubNotifications = onSnapshot(
      query(collection(db, 'notifications'), where('recipientUid', '==', uid), limit(100)),
      (snap) => {
        const items: AppNotification[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            recipientUid: String(data.recipientUid || ''),
            senderUid: String(data.senderUid || ''),
            senderName: String(data.senderName || ''),
            senderAvatarUrl: String(data.senderAvatarUrl || ''),
            type: (data.type as AppNotification['type']) || 'message',
            title: String(data.title || ''),
            body: String(data.body || ''),
            contextTitle: String(data.contextTitle || ''),
            relatedId: String(data.relatedId || ''),
            read: Boolean(data.read),
            createdAt: data.createdAt,
          };
        });
        items.sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
        setNotifications(items);

        if (notificationsHydrated) {
          const newlyAdded = snap
            .docChanges()
            .filter((change) => change.type === 'added')
            .map((change) => items.find((item) => item.id === change.doc.id))
            .filter((item): item is AppNotification => Boolean(item && !item.read));

          if (newlyAdded.length > 0) {
            const latest = newlyAdded[0];
            setLiveAlertNotification(latest);
            playNotificationChime();
            if (liveAlertTimerRef.current) {
              window.clearTimeout(liveAlertTimerRef.current);
            }
            liveAlertTimerRef.current = window.setTimeout(() => {
              setLiveAlertNotification((curr) => (curr?.id === latest.id ? null : curr));
            }, 7000);
          }
        }
        notificationsHydrated = true;
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'notifications');
      }
    );

    const unsubFavorites = onSnapshot(
      query(collection(db, 'favorites'), where('userUid', '==', uid), limit(200)),
      (snap) => {
        setFavorites(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              userUid: String(data.userUid || ''),
              technicianId: String(data.technicianId || ''),
              technicianUid: String(data.technicianUid || ''),
              technicianName: String(data.technicianName || ''),
              specialty: String(data.specialty || ''),
              city: String(data.city || ''),
              neighborhood: String(data.neighborhood || ''),
              hourlyRateFcfa: Number(data.hourlyRateFcfa || 0),
              avatarUrl: String(data.avatarUrl || ''),
              whatsappPhone: String(data.whatsappPhone || ''),
              createdAt: data.createdAt,
            };
          })
        );
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        handleFirestoreError(err, OperationType.LIST, 'favorites');
      }
    );

    return () => {
      unsubUser();
      unsubOwnTech();
      unsubMyLikes();
      unsubFollows();
      unsubFollowers();
      unsubSent();
      unsubReceived();
      unsubOrders();
      unsubQuotes();
      unsubSentMsgs();
      unsubRecvMsgs();
      unsubNotifications();
      unsubFavorites();
      if (liveAlertTimerRef.current) {
        window.clearTimeout(liveAlertTimerRef.current);
      }
    };
  }, [authReady, currentUser]);

  // Real-time Firestore technicians & stories
  const allTechnicians = useMemo(() => {
    if (!ownTechnicianProfile) return remoteTechnicians;
    const idx = remoteTechnicians.findIndex(
      (t) => t.uid === ownTechnicianProfile.uid || t.id === ownTechnicianProfile.id
    );
    if (idx === -1) return remoteTechnicians;
    const next = [...remoteTechnicians];
    next[idx] = ownTechnicianProfile;
    return next;
  }, [remoteTechnicians, ownTechnicianProfile]);

  const myTechnicianProfile = useMemo(() => {
    if (!currentUser) return null;
    return (
      ownTechnicianProfile ||
      remoteTechnicians.find((t) => t.uid === currentUser.uid) ||
      null
    );
  }, [ownTechnicianProfile, remoteTechnicians, currentUser]);

  const myLikedVideoIds = useMemo(
    () => new Set(myVideoLikes.map((l) => l.videoId)),
    [myVideoLikes]
  );

  const followedIds = useMemo(() => new Set(follows.map((f) => f.targetTechId)), [follows]);
  const favoriteTechIds = useMemo(
    () => new Set(favorites.map((f) => f.technicianUid)),
    [favorites]
  );

  useEffect(() => {
    const syncNow = () => setStoryNowMs(Date.now());
    const interval = window.setInterval(syncNow, 30_000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') syncNow();
    };
    window.addEventListener('focus', syncNow);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', syncNow);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  useEffect(() => {
    if (!currentUser || !currentUser.emailVerified || !navigator.onLine) return;
    const expiredOwnStories = remoteStories.filter(
      (s) =>
        s.authorUid === currentUser.uid &&
        isStoryExpired(s.createdAt, storyNowMs) &&
        !cleanedExpiredStoryIdsRef.current.has(s.id)
    );
    if (expiredOwnStories.length === 0) return;

    for (const story of expiredOwnStories) {
      cleanedExpiredStoryIdsRef.current.add(story.id);
      void deleteDoc(doc(db, 'stories', story.id)).catch(() => {
        cleanedExpiredStoryIdsRef.current.delete(story.id);
      });
    }
  }, [remoteStories, currentUser, storyNowMs]);

  const activeStories = useMemo(
    () => remoteStories.filter((s) => !isStoryExpired(s.createdAt, storyNowMs)),
    [remoteStories, storyNowMs]
  );

  const allStories = useMemo(() => {
    if (storyFilter === 'abonnements') {
      return activeStories.filter((s) => followedIds.has(s.authorUid));
    }
    return activeStories;
  }, [activeStories, storyFilter, followedIds]);

  const storyGroups = useMemo<StoryGroup[]>(() => {
    const techMap = new Map<string, TechnicianProfile>();
    for (const t of allTechnicians) {
      techMap.set(t.uid, t);
    }
    const byAuthor = new Map<string, StoryGroup>();
    for (const story of allStories) {
      const existing = byAuthor.get(story.authorUid);
      if (existing) {
        existing.stories.push(story);
      } else {
        const matchedTech = techMap.get(story.authorUid);
        byAuthor.set(story.authorUid, {
          authorUid: story.authorUid,
          authorName: story.authorName,
          authorAvatarUrl: story.authorAvatarUrl || matchedTech?.avatarUrl,
          whatsappPhone: matchedTech?.whatsappPhone,
          stories: [story],
        });
      }
    }

    const groups = Array.from(byAuthor.values()).map((g) => ({
      ...g,
      stories: [...g.stories].reverse(),
    }));

    groups.sort((a, b) => {
      const aIsMine = Boolean(currentUser && a.authorUid === currentUser.uid);
      const bIsMine = Boolean(currentUser && b.authorUid === currentUser.uid);
      if (aIsMine !== bIsMine) return aIsMine ? -1 : 1;

      const aHasUnseen = a.stories.some((s) => !seenStoryIds.has(s.id));
      const bHasUnseen = b.stories.some((s) => !seenStoryIds.has(s.id));
      if (aHasUnseen !== bHasUnseen) return aHasUnseen ? -1 : 1;

      return 0;
    });

    return groups;
  }, [allStories, allTechnicians, currentUser, seenStoryIds]);

  const visibleCategories = useMemo(
    () =>
      SERVICE_CATEGORIES.filter(
        (cat) => categoryGroup === 'Tous' || cat.group === categoryGroup
      ),
    [categoryGroup]
  );

  const filteredTechnicians = useMemo(() => {
    const q = normalizeGeoText(searchQuery);
    const cityFilterLower = normalizeGeoText(selectedCity);
    const userCity = userAccount?.city || '';
    const filtered = allTechnicians.filter((tech) => {
      const techCityLower = normalizeGeoText(tech.city);
      const cityMatch =
        selectedCity === 'Toutes les villes' ||
        techCityLower === cityFilterLower ||
        techCityLower.startsWith(`${cityFilterLower} `);
      const catMatch =
        selectedCategory === 'Toutes' ||
        tech.specialty.toLowerCase() === selectedCategory.toLowerCase();
      const queryMatch =
        !q ||
        normalizeGeoText(tech.name).includes(q) ||
        normalizeGeoText(tech.specialty).includes(q) ||
        techCityLower.includes(q) ||
        normalizeGeoText(tech.neighborhood).includes(q) ||
        normalizeGeoText(tech.bio).includes(q);
      return cityMatch && catMatch && queryMatch;
    });

    const scored = filtered.map((tech) => {
      const prox = getTechnicianProximity(tech, selectedCity, userCity, userNeighborhood);
      return {
        tech,
        proximityScore: prox.score,
        proximityLabel: prox.label,
      };
    });

    scored.sort((a, b) => {
      if (sortByProximity && a.proximityScore !== b.proximityScore) {
        return b.proximityScore - a.proximityScore;
      }
      if (a.tech.verified !== b.tech.verified) return a.tech.verified ? -1 : 1;
      if (a.tech.available !== b.tech.available) return a.tech.available ? -1 : 1;
      if (b.tech.rating !== a.tech.rating) return b.tech.rating - a.tech.rating;
      return b.tech.reviewCount - a.tech.reviewCount;
    });

    return scored;
  }, [
    allTechnicians,
    selectedCity,
    selectedCategory,
    searchQuery,
    userNeighborhood,
    sortByProximity,
    userAccount?.city,
  ]);

  const handleAuth = async () => {
    try {
      const user = await signInWithGoogle();
      showToast(`Bienvenue, ${user.displayName || 'membre FJ Cameroun'} !`);
    } catch (error) {
      console.error('Google Sign-In error:', error);
      showToast('Connexion annulée ou impossible pour le moment.');
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    showToast('Vous êtes déconnecté.');
  };

  const handleToggleFollow = async (
    targetTechId: string,
    targetName: string,
    targetAvatarUrl?: string
  ) => {
    if (!currentUser) {
      await handleAuth();
      return;
    }
    if (targetTechId === currentUser.uid) {
      showToast('Vous ne pouvez pas vous abonner à votre propre compte.');
      return;
    }
    const followDocId = `${currentUser.uid}_${targetTechId}`;
    const existing = follows.find((f) => f.targetTechId === targetTechId || f.id === followDocId);
    const matchedTech = allTechnicians.find((t) => t.uid === targetTechId);
    const resolvedTargetAvatar = (targetAvatarUrl || matchedTech?.avatarUrl || '').slice(0, 1000);
    const followerName = (userAccount?.displayName || currentUser.displayName || 'Membre FJ')
      .trim()
      .slice(0, 80);
    const followerAvatarUrl = (userAccount?.avatarUrl || currentUser.photoURL || '').slice(0, 1000);

    try {
      if (existing) {
        await deleteDoc(doc(db, 'follows', existing.id));
        showToast(`Désabonné de ${targetName}.`);
      } else {
        await setDoc(doc(db, 'follows', followDocId), {
          followerUid: currentUser.uid,
          targetTechId,
          targetName: targetName.slice(0, 80),
          followerName,
          followerAvatarUrl,
          targetAvatarUrl: resolvedTargetAvatar,
          createdAt: serverTimestamp(),
        });
        showToast(`Vous suivez maintenant ${targetName}.`);
      }
    } catch (error) {
      showToast('Impossible de mettre à jour votre abonnement pour le moment.');
      handleFirestoreError(error, OperationType.WRITE, `follows/${followDocId}`);
    }
  };

  const handleToggleFavorite = async (tech: TechnicianProfile) => {
    if (!currentUser) {
      await handleAuth();
      return;
    }
    if (tech.uid === currentUser.uid) {
      showToast('Vous ne pouvez pas ajouter votre propre profil aux favoris.');
      return;
    }
    const favDocId = `${currentUser.uid}_${tech.uid}`;
    const existing = favorites.find(
      (f) => f.technicianUid === tech.uid || f.id === favDocId
    );
    try {
      if (existing) {
        await deleteDoc(doc(db, 'favorites', existing.id));
        showToast(`${tech.name} retiré de vos favoris.`);
      } else {
        await setDoc(doc(db, 'favorites', favDocId), {
          userUid: currentUser.uid,
          technicianId: tech.id,
          technicianUid: tech.uid,
          technicianName: tech.name.slice(0, 80),
          specialty: tech.specialty.slice(0, 50),
          city: tech.city.slice(0, 50),
          neighborhood: (tech.neighborhood || '').slice(0, 80),
          hourlyRateFcfa: Math.min(5000000, Math.max(0, Number(tech.hourlyRateFcfa) || 0)),
          avatarUrl: (tech.avatarUrl || '').slice(0, 1000),
          whatsappPhone: (tech.whatsappPhone || '').slice(0, 30),
          createdAt: serverTimestamp(),
        });
        showToast(`${tech.name} ajouté à vos favoris !`);
      }
    } catch (error) {
      showToast('Impossible de mettre à jour vos favoris pour le moment.');
      handleFirestoreError(error, OperationType.WRITE, `favorites/${favDocId}`);
    }
  };

  const handleToggleVideoLike = async (videoId: string) => {
    if (!currentUser) {
      await handleAuth();
      return;
    }
    const likeDocId = `${videoId}_${currentUser.uid}`;
    const existing =
      myVideoLikes.find((l) => l.videoId === videoId && l.userUid === currentUser.uid) ||
      videoLikes.find((l) => l.videoId === videoId && l.userUid === currentUser.uid);
    try {
      if (existing) {
        await deleteDoc(doc(db, 'videoLikes', existing.id));
      } else {
        await setDoc(doc(db, 'videoLikes', likeDocId), {
          videoId,
          userUid: currentUser.uid,
          createdAt: serverTimestamp(),
        });
      }
    } catch (error) {
      showToast("Impossible d'enregistrer votre J'aime.");
      handleFirestoreError(error, OperationType.WRITE, `videoLikes/${likeDocId}`);
    }
  };

  const handleRecordVideoView = useCallback(
    async (videoId: string) => {
      if (!currentUser) return;
      if (!knownVideoIdsRef.current.has(videoId)) return;
      try {
        await updateDoc(doc(db, 'videos', videoId), {
          viewsCount: increment(1),
        });
      } catch {
        // Ignore transient view-counter update errors
      }
    },
    [currentUser]
  );

  const handleRecordVideoShare = useCallback(
    async (videoId: string) => {
      if (!currentUser) return;
      if (!knownVideoIdsRef.current.has(videoId)) return;
      try {
        await updateDoc(doc(db, 'videos', videoId), {
          sharesCount: increment(1),
        });
      } catch {
        // Ignore transient share-counter update errors
      }
    },
    [currentUser]
  );

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const markNotificationRead = useCallback(
    async (notificationId: string) => {
      if (!currentUser) return;
      try {
        await updateDoc(doc(db, 'notifications', notificationId), { read: true });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `notifications/${notificationId}`);
      }
    },
    [currentUser]
  );

  const markAllNotificationsRead = useCallback(async () => {
    if (!currentUser) return;
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    try {
      await commitUpdatesInChunks(unread, 'notifications', { read: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'notifications');
    }
  }, [currentUser, notifications]);

  const deleteNotification = useCallback(
    async (notificationId: string) => {
      if (!currentUser) return;
      try {
        await deleteDoc(doc(db, 'notifications', notificationId));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `notifications/${notificationId}`);
      }
    },
    [currentUser]
  );

  const handleOpenNotification = useCallback(
    (notification: AppNotification) => {
      if (!notification.read) {
        void markNotificationRead(notification.id);
      }
      setNotificationsOpen(false);
      setLiveAlertNotification(null);

      if (notification.type === 'message') {
        setChatTarget({
          recipientUid: notification.senderUid,
          recipientName: notification.senderName,
          recipientAvatarUrl: notification.senderAvatarUrl,
          contextTitle: notification.contextTitle,
        });
      } else {
        setAccountSubTab('requests');
        setActiveTab('compte');
      }
    },
    [markNotificationRead]
  );

  // Auto-mark unread direct message notifications as read when opening that conversation
  useEffect(() => {
    if (!currentUser || !chatTarget) return;
    const matchingUnread = notifications.filter(
      (n) => !n.read && n.type === 'message' && n.senderUid === chatTarget.recipientUid
    );
    if (matchingUnread.length === 0) return;

    void commitUpdatesInChunks(matchingUnread, 'notifications', { read: true }).catch(() => {});
  }, [currentUser, chatTarget, notifications]);

  // Silent push subscription sync when user is authenticated and permission is already granted
  useEffect(() => {
    if (!authReady || !currentUser || !isWebPushSupported()) {
      setPushPermission(getWebPushPermission());
      return;
    }
    const perm = getWebPushPermission();
    setPushPermission(perm);

    let cancelled = false;
    if (perm === 'granted') {
      void ensureWebPushSubscribed(currentUser, false)
        .then((res) => {
          if (cancelled) return;
          setPushPermission(res.permission);
          setPushSubscribed(res.subscribed);
        })
        .catch(() => {
          if (cancelled) return;
          void isBrowserPushSubscribed().then((ok) => {
            if (!cancelled) setPushSubscribed(ok);
          });
        });
    } else {
      setPushSubscribed(false);
    }

    if (pendingDeepLinkChatRef.current) {
      const pending = pendingDeepLinkChatRef.current;
      pendingDeepLinkChatRef.current = null;
      if (pending.uid !== currentUser.uid) {
        setChatTarget({
          recipientUid: pending.uid,
          recipientName: pending.name,
        });
      }
    }

    return () => {
      cancelled = true;
    };
  }, [authReady, currentUser]);

  // Listen for Service Worker notification clicks while app is running
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        notification?: {
          type?: string;
          relatedId?: string;
          senderUid?: string;
          senderName?: string;
          url?: string;
        };
      } | null;
      if (!data || data.type !== 'OPEN_NOTIFICATION' || !data.notification) return;

      const notif = data.notification;
      setNotificationsOpen(false);
      setLiveAlertNotification(null);

      if (notif.type === 'message' && notif.senderUid) {
        setChatTarget({
          recipientUid: notif.senderUid,
          recipientName: notif.senderName || 'Membre FJ',
        });
        return;
      }
      if (notif.type === 'video_comment' && notif.relatedId) {
        setRequestedVideoId(notif.relatedId);
        setActiveTab('videos');
        return;
      }
      setAccountSubTab('requests');
      setActiveTab('compte');
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, [setActiveTab]);

  const handleEnableBackgroundPush = useCallback(async () => {
    if (!currentUser) {
      await handleAuth();
      return;
    }
    setPushBusy(true);
    try {
      const res = await ensureWebPushSubscribed(currentUser, true);
      setPushPermission(res.permission);
      setPushSubscribed(res.subscribed);
      if (res.ok) {
        try {
          localStorage.setItem(PUSH_PROMPT_DISMISSED_KEY, '1');
        } catch {
          // ignore storage errors
        }
        setPushBannerDismissed(true);
        showToast('Alertes en temps réel activées même lorsque l’application est fermée !');
      } else if (res.reason) {
        showToast(res.reason);
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : "Impossible d'activer les notifications pour le moment."
      );
    } finally {
      setPushBusy(false);
    }
  }, [currentUser, handleAuth, showToast]);

  const handleDisableBackgroundPush = useCallback(async () => {
    setPushBusy(true);
    try {
      await disableWebPushSubscription(currentUser);
      setPushSubscribed(false);
      showToast('Notifications en arrière-plan désactivées pour cet appareil.');
    } finally {
      setPushBusy(false);
    }
  }, [currentUser, showToast]);

  const handleTestBackgroundPush = useCallback(async () => {
    if (!currentUser) return;
    setPushBusy(true);
    try {
      await sendTestPushNotification(currentUser);
      showToast('Notification test envoyée à votre appareil !');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Impossible d'envoyer le test de notification."
      );
    } finally {
      setPushBusy(false);
    }
  }, [currentUser, showToast]);

  const handleDismissPushBanner = useCallback(() => {
    setPushBannerDismissed(true);
    try {
      localStorage.setItem(PUSH_PROMPT_DISMISSED_KEY, '1');
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    trackAnalyticsEvent('city_search', {
      city: selectedCity,
      hasQuery: Boolean(searchQuery.trim()),
      hasNeighborhood: Boolean(userNeighborhood.trim()),
    });
    resultsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handlePlusFeedNavClick = useCallback(() => {
    if (routeView.kind === 'tab' && activeTab === 'videos') {
      setFeedCreateTrigger((n) => n + 1);
    } else {
      setActiveTab('videos');
    }
  }, [routeView.kind, activeTab, setActiveTab]);

  const navItems: { id: TabId; label: string; icon: React.ReactNode }[] = [
    { id: 'accueil', label: 'Accueil', icon: <Home className="w-5 h-5" /> },
    { id: 'boutique', label: 'Boutique', icon: <Store className="w-5 h-5" /> },
    { id: 'videos', label: "Fil d'actualité", icon: <Plus className="w-6 h-6 stroke-[2.6]" /> },
    { id: 'entreprises', label: 'Entreprises', icon: <Building2 className="w-5 h-5" /> },
    { id: 'compte', label: 'Compte', icon: <UserIcon className="w-5 h-5" /> },
  ];

  const activeCitySubtitle =
    selectedCity === 'Toutes les villes' ? 'Bertoua' : selectedCity;

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen overflow-x-hidden bg-slate-50 text-slate-900 dark:bg-gradient-to-b dark:from-[#0B1A36] dark:via-[#0F2043] dark:to-[#09152C] dark:text-white pb-24 md:pb-12 transition-colors duration-200">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0B1A36]/95 backdrop-blur-md border-b border-slate-200 dark:border-white/10 transition-colors">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Brand */}
          <button
            type="button"
            onClick={() => setActiveTab('accueil')}
            className="flex items-center gap-3 text-left shrink-0 cursor-pointer"
          >
            <div className="w-10 h-10 rounded-xl bg-[#2563EB] flex items-center justify-center shadow-md shadow-blue-600/30">
              <HardHat className="w-5 h-5 text-white" />
            </div>
            <div>
              <p className="font-display text-base font-extrabold leading-none text-slate-900 dark:text-white">FJ</p>
              <p className="text-[11px] font-bold tracking-wider text-blue-600 dark:text-[#4F9CF9] uppercase mt-0.5">
                CAMEROUN
              </p>
            </div>
          </button>

          {/* Desktop Navigation */}
          <nav aria-label="Navigation principale" className="hidden md:flex items-center gap-6">
            {navItems.map((item) => {
              const isActive = routeView.kind === 'tab' && activeTab === item.id;
              if (item.id === 'videos') {
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={handlePlusFeedNavClick}
                    aria-label="Fil d'actualité et publication"
                    title="Fil d'actualité & Publier"
                    className={`w-10 h-10 rounded-full flex items-center justify-center text-white shadow-md transition-all cursor-pointer active:scale-95 ${
                      isActive
                        ? 'bg-[#1D4ED8] ring-4 ring-blue-200 dark:ring-blue-400/30 scale-105'
                        : 'bg-[#2563EB] hover:bg-[#1D4ED8] shadow-blue-600/25'
                    }`}
                  >
                    <Plus className="w-5 h-5 stroke-[2.75]" />
                  </button>
                );
              }
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative text-sm font-medium whitespace-nowrap shrink-0 pb-1.5 transition-colors cursor-pointer ${
                    isActive
                      ? 'text-blue-600 dark:text-white font-semibold'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <motion.span
                      layoutId="desktop-nav-indicator"
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute left-0 right-0 bottom-0 h-0.5 rounded-full bg-[#2563EB] dark:bg-[#3B82F6]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Controls: PWA Install + Theme Toggle + Notifications Bell + Desktop Action + Menu */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <div className="hidden sm:block">
              <PWAInstallButton compact />
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 dark:bg-[#152B56] dark:hover:bg-[#1B3569] dark:border-white/15 dark:text-amber-300 transition-colors cursor-pointer"
              aria-label={theme === 'dark' ? 'Passer au mode clair' : 'Passer au mode sombre'}
              title={theme === 'dark' ? 'Mode clair' : 'Mode sombre'}
            >
              {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>

            <button
              type="button"
              onClick={() => {
                if (!currentUser) {
                  void handleAuth();
                } else {
                  setNotificationsOpen((open) => !open);
                }
              }}
              className="relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 dark:bg-[#152B56] dark:hover:bg-[#1B3569] dark:border-white/15 dark:text-slate-100 transition-colors cursor-pointer"
              aria-label={
                unreadNotificationsCount > 0
                  ? `Notifications (${unreadNotificationsCount} non lues)`
                  : 'Notifications'
              }
              title="Notifications"
            >
              <Bell className="w-5 h-5" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold tabular-nums flex items-center justify-center shadow-md">
                  {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                </span>
              )}
            </button>

            {isAdminAccount && (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                  activeTab === 'admin'
                    ? 'bg-[#2563EB] text-white border-[#2563EB]'
                    : 'bg-blue-50 hover:bg-blue-100 border-blue-200 text-blue-700 dark:bg-blue-500/20 dark:hover:bg-blue-500/30 dark:border-blue-400/35 dark:text-blue-200'
                }`}
                title="Console Administrateur Temps Réel"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Admin
              </button>
            )}

            {currentUser ? (
              <button
                type="button"
                onClick={() => setActiveTab('compte')}
                className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 dark:bg-[#152B56] dark:hover:bg-[#1B3569] dark:border-white/15 dark:text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <StoryAvatarVisual
                  name={userAccount?.displayName || currentUser.displayName || 'U'}
                  avatarUrl={userAccount?.avatarUrl || currentUser.photoURL || undefined}
                  size="xs"
                />
                Mon compte
              </button>
            ) : (
              <button
                type="button"
                onClick={handleAuth}
                className="hidden sm:inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                Connexion
              </button>
            )}

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-blue-600 hover:bg-slate-100 dark:text-[#60A5FA] dark:hover:bg-white/10 transition-colors cursor-pointer"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-6 h-6" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 space-y-8">
        {(!isOnline || !serverReachable) && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 dark:bg-amber-500/15 dark:border-amber-400/30 dark:text-amber-100 text-xs sm:text-sm"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0" />
              <p className="truncate font-medium">
                Mode hors connexion · Les profils techniciens enregistrés restent consultables via le cache local.
              </p>
            </div>
            <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 shrink-0 tabular-nums">
              {allTechnicians.length} profil{allTechnicians.length > 1 ? 's' : ''}
            </span>
          </div>
        )}

        {currentUser &&
          isWebPushSupported() &&
          pushPermission === 'default' &&
          !pushBannerDismissed && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-blue-50 border border-blue-200 text-blue-950 dark:bg-[#132955] dark:border-blue-400/30 dark:text-white text-xs sm:text-sm">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                  <BellRing className="w-4 h-4" />
                </span>
                <p className="font-medium leading-snug">
                  Activez les notifications pour recevoir vos messages et demandes en temps réel même l&apos;application fermée.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={() => void handleEnableBackgroundPush()}
                  className="min-h-[36px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  {pushBusy ? 'Activation...' : 'Activer'}
                </button>
                <button
                  type="button"
                  onClick={handleDismissPushBanner}
                  className="min-h-[36px] px-2.5 rounded-xl text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-white/10 text-xs font-medium cursor-pointer"
                >
                  Plus tard
                </button>
              </div>
            </div>
          )}

        <AnimatePresence mode="wait" initial={false}>
        {(routeView.kind === 'privacy' || routeView.kind === 'terms') && (
          <motion.div
            key={`legal-${routeView.kind}`}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <Suspense
              fallback={
                <div className="py-16 flex justify-center">
                  <div
                    className="w-8 h-8 rounded-full border-2 border-blue-500 border-t-transparent animate-spin"
                    aria-label="Chargement..."
                  />
                </div>
              }
            >
              <LegalPages
                mode={routeView.kind}
                onGoHome={() => setActiveTab('accueil')}
                onSwitchMode={(next) => openLegalPage(next)}
                onOpenCookiePrefs={reopenCookieConsentBanner}
              />
            </Suspense>
          </motion.div>
        )}

        {routeView.kind === 'not-found' && (
          <motion.div
            key="route-not-found"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <Suspense
              fallback={
                <div className="py-16 flex justify-center">
                  <div
                    className="w-8 h-8 rounded-full border-2 border-blue-500 border-t-transparent animate-spin"
                    aria-label="Chargement..."
                  />
                </div>
              }
            >
              <NotFoundPage
                onGoHome={() => setActiveTab('accueil')}
                onFindTechnician={() => {
                  setActiveTab('accueil');
                  window.setTimeout(() => {
                    resultsSectionRef.current?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'start',
                    });
                  }, 150);
                }}
                onOpenBoutique={() => setActiveTab('boutique')}
              />
            </Suspense>
          </motion.div>
        )}

        {routeView.kind === 'tab' && activeTab === 'accueil' && (
          <motion.div
            key="tab-accueil"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-8"
          >
            {/* Histoires Section */}
            <section aria-label="Histoires" className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white leading-tight">
                    Histoires
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8FA3C7] truncate mt-0.5">
                    Visibles 24 h à {activeCitySubtitle} et par vos abonnements
                  </p>
                </div>

                {/* Tous | Abonnements segmented toggle */}
                <div className="flex items-center p-1 rounded-xl bg-white border border-slate-200 shadow-xs dark:bg-[#14274E] dark:border-white/10 shrink-0">
                  <button
                    type="button"
                    onClick={() => setStoryFilter('tous')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      storyFilter === 'tous'
                        ? 'bg-[#2563EB] text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    Tous
                  </button>
                  <button
                    type="button"
                    onClick={() => setStoryFilter('abonnements')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      storyFilter === 'abonnements'
                        ? 'bg-[#2563EB] text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    Abonnements
                  </button>
                </div>
              </div>

              <div className="flex items-start gap-4 overflow-x-auto no-scrollbar pb-1">
                {/* Mon histoire */}
                <button
                  type="button"
                  onClick={() => setCreateStoryOpen(true)}
                  className="flex flex-col items-center shrink-0 group cursor-pointer"
                >
                  <div
                    className={`w-[62px] h-[62px] rounded-full border-2 border-dashed border-[#2563EB] bg-blue-50 group-hover:bg-blue-100 dark:bg-[#112244] dark:group-hover:bg-[#173061] flex items-center justify-center transition-colors ${
                      publishTasks.some((t) => t.kind === 'story' && t.state === 'running')
                        ? 'ring-2 ring-blue-500 ring-offset-2 ring-offset-white dark:ring-offset-[#09152B] animate-pulse'
                        : ''
                    }`}
                  >
                    <Plus className="w-5 h-5 text-blue-600 dark:text-[#60A5FA]" />
                  </div>
                  <span className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 whitespace-nowrap">
                    Mon histoire
                  </span>
                </button>

                {storyGroups.length === 0 ? (
                  <div className="flex items-center px-4 py-3 rounded-2xl bg-white border border-slate-200 text-slate-600 dark:bg-[#122449] dark:border-white/10 text-xs dark:text-slate-300">
                    {storyFilter === 'abonnements'
                      ? 'Abonnez-vous à des techniciens pour voir leurs histoires ici.'
                      : 'Aucune histoire publiée pour le moment. Publiez la première !'}
                  </div>
                ) : (
                  storyGroups.map((group) => {
                    const seenFlags = group.stories.map((s) => seenStoryIds.has(s.id));
                    const isMine = Boolean(currentUser && group.authorUid === currentUser.uid);
                    const allSeen = seenFlags.every(Boolean);
                    return (
                      <button
                        key={group.authorUid}
                        type="button"
                        onClick={() => setActiveStoryAuthorUid(group.authorUid)}
                        className="flex flex-col items-center shrink-0 group cursor-pointer"
                      >
                        <SegmentedStoryRing seenFlags={seenFlags}>
                          <StoryAvatarVisual
                            name={group.authorName}
                            avatarUrl={group.authorAvatarUrl}
                            variant={group.stories[0]?.variant}
                            size="md"
                          />
                        </SegmentedStoryRing>
                        <span
                          className={`text-xs mt-1 max-w-[74px] truncate ${
                            allSeen
                              ? 'text-slate-400 dark:text-slate-400'
                              : 'text-slate-900 dark:text-slate-100 font-medium'
                          }`}
                        >
                          {isMine ? 'Votre statut' : group.authorName}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            {/* Hero Section */}
            <section className="space-y-5">
              <div className="space-y-3">
                <div className="inline-flex items-center px-4 py-1.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 dark:bg-[#152B56] dark:border-[#2563EB]/40 dark:text-[#60A5FA] text-xs sm:text-sm font-medium">
                  Le bon service, au bon moment
                </div>

                <h1
                  className="font-display text-[30px] sm:text-4xl lg:text-5xl font-extrabold leading-[1.12] tracking-tight text-slate-900 dark:text-white max-w-3xl"
                  style={{ textWrap: 'balance' }}
                >
                  Un coup de main fiable,{' '}
                  <span className="text-blue-600 dark:text-[#4F9CF9] block sm:inline">près de chez vous.</span>
                </h1>

                <p className="text-sm sm:text-base text-slate-600 dark:text-[#A3B4D0] leading-relaxed max-w-2xl">
                  Trouvez des professionnels vérifiés pour vos travaux et dépannages, partout au Cameroun.
                </p>
              </div>

              {/* Search Card with City & Current Neighborhood Proximity Filter */}
              <form
                onSubmit={handleSearchSubmit}
                className="bg-white border border-slate-200 dark:border-transparent rounded-[26px] p-4 sm:p-5 shadow-xl shadow-slate-900/10 dark:shadow-2xl dark:shadow-black/30 max-w-3xl"
              >
                <div className="flex items-center gap-3 pb-3.5 border-b border-slate-100">
                  <Search className="w-5 h-5 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Quel métier, artisan ou commune recherchez-vous ?"
                    className="w-full text-sm sm:text-base text-slate-800 placeholder:text-slate-400 bg-transparent focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label="Effacer la recherche"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] items-center gap-2.5 pt-3.5">
                  <div className="relative min-w-0">
                    <MapPin className="w-4 h-4 text-white/95 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      value={selectedCity}
                      onChange={(e) => {
                        const nextCity = e.target.value;
                        setSelectedCity(nextCity);
                        if (nextCity !== 'Toutes les villes') {
                          trackAnalyticsEvent('city_search', { city: nextCity, source: 'select' });
                        }
                      }}
                      aria-label="Choisir une ville ou commune du Cameroun"
                      className="w-full min-h-[46px] appearance-none bg-slate-800 hover:bg-slate-900 dark:bg-[#1A3365] dark:hover:bg-[#22417D] dark:border dark:border-white/20 text-white font-semibold text-sm rounded-xl pl-10 pr-9 transition-colors focus:outline-none cursor-pointer"
                    >
                      {CAMEROON_CITIES.map((c) => (
                        <option key={c} value={c} className="bg-[#0F2145] text-white">
                          {c === 'Toutes les villes'
                            ? `Toutes les villes (${CAMEROON_CITIES.length - 1})`
                            : c}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-white/95 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>

                  <div className="relative min-w-0">
                    <Navigation className="w-4 h-4 text-blue-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={userNeighborhood}
                      onChange={(e) => setUserNeighborhood(e.target.value)}
                      placeholder="Votre quartier (ex: Bastos, Akwa...)"
                      aria-label="Votre quartier actuel pour le tri par proximité"
                      className="w-full min-h-[46px] bg-slate-100 hover:bg-slate-200/80 focus:bg-white border border-slate-200 focus:border-blue-500 text-slate-900 placeholder:text-slate-600 font-medium text-sm rounded-xl pl-10 pr-8 transition-colors focus:outline-none"
                    />
                    {userNeighborhood && (
                      <button
                        type="button"
                        onClick={() => setUserNeighborhood('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                        aria-label="Effacer le quartier"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <button
                    type="submit"
                    className="min-h-[46px] px-6 sm:px-7 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold text-sm sm:text-base transition-colors shrink-0 cursor-pointer shadow-md shadow-blue-600/25"
                  >
                    Chercher
                  </button>
                </div>
              </form>

              {/* High-Contrast Above-the-Fold Action CTAs */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    trackAnalyticsEvent('cta_click', { cta: 'find_technician_hero', city: selectedCity });
                    resultsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className="min-h-[46px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold inline-flex items-center gap-2 shadow-lg shadow-blue-600/25 cursor-pointer transition-colors"
                >
                  <Search className="w-4 h-4" />
                  Trouver un technicien maintenant
                </button>
                <button
                  type="button"
                  onClick={() => {
                    trackAnalyticsEvent('cta_click', { cta: 'publish_pro_profile_hero' });
                    setAccountSubTab('profile');
                    setActiveTab('compte');
                  }}
                  className="min-h-[46px] px-5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-900 dark:bg-[#163063] dark:hover:bg-[#1E3F80] dark:border-blue-400/35 dark:text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <HardHat className="w-4 h-4 text-blue-700 dark:text-blue-300" />
                  Publier mon profil pro
                </button>
                <button
                  type="button"
                  onClick={() => {
                    trackAnalyticsEvent('cta_click', { cta: 'order_fcfa_hero' });
                    setActiveTab('boutique');
                  }}
                  className="min-h-[46px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-bold inline-flex items-center gap-2 shadow-md shadow-emerald-700/20 cursor-pointer transition-colors"
                >
                  <Store className="w-4 h-4" />
                  Commander en FCFA
                </button>
              </div>
            </section>

            {/* Catégories de services & Métiers techniques/artisanaux */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-sm sm:text-base font-semibold text-slate-700 dark:text-[#CBD5E1]">
                    Métiers techniques & artisanaux ({visibleCategories.length})
                  </h2>
                  <div className="inline-flex bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-xl p-1 text-xs font-semibold">
                    {(['Tous', 'Technique', 'Artisanat'] as const).map((grp) => (
                      <button
                        key={grp}
                        type="button"
                        onClick={() => setCategoryGroup(grp)}
                        className={`min-h-[36px] px-3 rounded-lg transition-colors cursor-pointer ${
                          categoryGroup === grp
                            ? 'bg-[#2563EB] text-white'
                            : 'text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white'
                        }`}
                      >
                        {grp}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {selectedCategory !== 'Toutes' && (
                    <button
                      type="button"
                      onClick={() => setSelectedCategory('Toutes')}
                      className="min-h-[40px] px-2 text-xs font-semibold text-blue-700 hover:text-blue-900 dark:text-[#60A5FA] dark:hover:text-white cursor-pointer"
                    >
                      Tout afficher
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowAllCategories((prev) => !prev)}
                    className="min-h-[40px] px-2 text-xs font-semibold text-blue-700 hover:text-blue-900 dark:text-blue-300 dark:hover:text-white cursor-pointer"
                  >
                    {showAllCategories ? 'Réduire la liste' : 'Voir tous les métiers'}
                  </button>
                </div>
              </div>

              <div
                className={
                  showAllCategories
                    ? 'grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7 gap-2.5'
                    : 'flex gap-3 overflow-x-auto no-scrollbar pb-1.5'
                }
              >
                {visibleCategories.map((cat) => {
                  const isActive = selectedCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        const nextCategory = selectedCategory === cat.id ? 'Toutes' : cat.id;
                        setSelectedCategory(nextCategory);
                        if (nextCategory !== 'Toutes') {
                          trackAnalyticsEvent('category_filter', {
                            category: nextCategory,
                            city: selectedCity,
                          });
                        }
                      }}
                      className={`${
                        showAllCategories ? 'min-w-0' : 'min-w-[110px] shrink-0'
                      } rounded-2xl px-3 py-3.5 flex flex-col items-center justify-center gap-2 border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-blue-600 border-blue-600 text-white dark:bg-[#1B3A75] dark:border-[#3B82F6]'
                          : 'bg-white border-slate-200 hover:border-blue-400 text-slate-800 dark:bg-[#122449] dark:border-white/10 dark:hover:border-[#3B82F6]/50 dark:text-slate-100'
                      }`}
                    >
                      <CategoryIcon
                        iconName={cat.iconName}
                        className={`w-5 h-5 ${isActive ? 'text-white' : 'text-[#2563EB] dark:text-[#3B82F6]'}`}
                      />
                      <span className="text-xs font-medium text-center leading-tight line-clamp-2">
                        {cat.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Techniciens Vérifiés Directory */}
            <section ref={resultsSectionRef} className="space-y-4 pt-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                    Techniciens disponibles ({filteredTechnicians.length})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
                    {selectedCity === 'Toutes les villes' ? 'Partout au Cameroun' : selectedCity}
                    {userNeighborhood.trim() ? ` · Proche de « ${userNeighborhood.trim()} »` : ''}
                    {selectedCategory !== 'Toutes' ? ` · ${selectedCategory}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
                  <div className="inline-flex items-center p-1 rounded-xl bg-white border border-slate-200 dark:bg-[#14274E] dark:border-white/10 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSortByProximity(true)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                        sortByProximity
                          ? 'bg-[#2563EB] text-white'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      Proximité
                    </button>
                    <button
                      type="button"
                      onClick={() => setSortByProximity(false)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                        !sortByProximity
                          ? 'bg-[#2563EB] text-white'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      <Star className="w-3.5 h-3.5" />
                      Mieux notés
                    </button>
                  </div>

                  {/* Desktop Grille / Liste view switcher */}
                  <div
                    role="group"
                    aria-label="Mode d'affichage des techniciens"
                    className="hidden md:inline-flex items-center p-1 rounded-xl bg-white border border-slate-200 dark:bg-[#14274E] dark:border-white/10 shrink-0"
                  >
                    <button
                      type="button"
                      aria-pressed={techViewMode === 'grid'}
                      onClick={() => setTechViewMode('grid')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                        techViewMode === 'grid'
                          ? 'bg-[#2563EB] text-white'
                          : 'text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      Grille
                    </button>
                    <button
                      type="button"
                      aria-pressed={techViewMode === 'list'}
                      onClick={() => setTechViewMode('list')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                        techViewMode === 'list'
                          ? 'bg-[#2563EB] text-white'
                          : 'text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white'
                      }`}
                    >
                      <List className="w-3.5 h-3.5" />
                      Liste
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setAccountSubTab('profile');
                      setActiveTab('compte');
                    }}
                    className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <HardHat className="w-3.5 h-3.5" />
                    Devenir technicien
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const targetTech =
                        filteredTechnicians[0]?.tech || allTechnicians[0];
                      if (!targetTech) {
                        showToast(
                          'Aucun technicien inscrit pour le moment. Créez un profil dans Compte.'
                        );
                        setAccountSubTab('profile');
                        setActiveTab('compte');
                        return;
                      }
                      setBookingTarget({
                        technicianUid: targetTech.uid,
                        technicianName: targetTech.name,
                        category:
                          selectedCategory !== 'Toutes' ? selectedCategory : targetTech.specialty,
                        city:
                          selectedCity !== 'Toutes les villes' ? selectedCity : targetTech.city,
                        suggestedRate: targetTech.hourlyRateFcfa || 5000,
                      });
                    }}
                    className="min-h-[42px] px-4 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-blue-700 dark:bg-[#152B56] dark:hover:bg-[#1D3970] dark:border-blue-400/30 text-xs font-semibold dark:text-blue-200 inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Send className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    Dépannage urgent
                  </button>
                </div>
              </div>

              {techniciansLoading ? (
                <div
                  className={
                    techViewMode === 'list'
                      ? 'grid grid-cols-1 md:flex md:flex-col gap-3'
                      : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4'
                  }
                  aria-busy="true"
                >
                  {[0, 1, 2].map((slot) => (
                    <motion.div
                      key={slot}
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, delay: slot * 0.05, ease: [0.16, 1, 0.3, 1] }}
                      className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-2xl p-4 space-y-4 animate-pulse"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-full bg-slate-200 dark:bg-white/10 shrink-0" />
                        <div className="flex-1 space-y-2">
                          <div className="h-4 w-2/3 rounded bg-slate-200 dark:bg-white/10" />
                          <div className="h-3 w-1/2 rounded bg-slate-200 dark:bg-white/10" />
                        </div>
                      </div>
                      <div className="h-10 rounded-xl bg-slate-100 dark:bg-white/5" />
                      <div className="grid grid-cols-2 gap-2">
                        <div className="h-10 rounded-xl bg-slate-200 dark:bg-white/10" />
                        <div className="h-10 rounded-xl bg-slate-200 dark:bg-white/10" />
                      </div>
                    </motion.div>
                  ))}
                </div>
              ) : filteredTechnicians.length === 0 ? (
                <div className="bg-white border border-slate-200 dark:bg-[#122449] dark:border-white/10 rounded-3xl p-8 text-center space-y-4">
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    {allTechnicians.length === 0
                      ? 'Aucun technicien ou artisan inscrit pour le moment. Publiez votre profil professionnel pour recevoir des demandes.'
                      : 'Aucun technicien ne correspond exactement à votre recherche actuelle.'}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    {allTechnicians.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAccountSubTab('profile');
                          setActiveTab('compte');
                        }}
                        className="min-h-[44px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold cursor-pointer"
                      >
                        Devenir technicien
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setSelectedCity('Toutes les villes');
                          setUserNeighborhood('');
                          setSelectedCategory('Toutes');
                        }}
                        className="min-h-[44px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold cursor-pointer"
                      >
                        Réinitialiser les filtres
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div
                  className={
                    techViewMode === 'list'
                      ? 'grid grid-cols-1 md:flex md:flex-col gap-3'
                      : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4'
                  }
                >
                  <AnimatePresence mode="popLayout">
                  {filteredTechnicians.map(({ tech, proximityLabel }, techIdx) => {
                    const isFollowed = followedIds.has(tech.uid);
                    const isFav = favoriteTechIds.has(tech.uid);
                    const isOwnTech = Boolean(currentUser && currentUser.uid === tech.uid);
                    const isListDesktop = techViewMode === 'list';
                    const safeAvatar = sanitizeMediaUrl(tech.avatarUrl);
                    const safePhotos = (tech.mediaUrls || []).map(sanitizeMediaUrl).filter(Boolean);
                    const waHref = buildWhatsAppUrl(
                      tech.whatsappPhone,
                      `Bonjour ${tech.name}, je vous contacte depuis FJ Cameroun pour un service de ${tech.specialty} à ${tech.city}.`
                    );
                    return (
                      <motion.article
                        key={tech.id}
                        initial={{ opacity: 0, y: 16 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        transition={{
                          duration: 0.22,
                          delay: Math.min(techIdx, 8) * 0.04,
                          ease: [0.16, 1, 0.3, 1],
                        }}
                        className={`bg-white border border-slate-200 hover:border-blue-400 shadow-sm dark:shadow-none dark:bg-[#122449] dark:border-white/10 rounded-2xl p-4 flex flex-col justify-between gap-4 dark:hover:border-blue-400/45 transition-colors ${
                          isListDesktop ? 'md:flex-row md:items-center md:gap-5 md:p-3.5' : ''
                        }`}
                      >
                        <div className={isListDesktop ? 'space-y-3 md:space-y-2 md:flex-1 md:min-w-0' : 'space-y-3'}>
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              {safeAvatar ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLightboxState({
                                      photos: [
                                        {
                                          url: safeAvatar,
                                          caption: `${tech.name} — ${tech.specialty} (${tech.city})`,
                                        },
                                      ],
                                      initialIndex: 0,
                                    })
                                  }
                                  className="shrink-0 cursor-pointer hover:scale-105 transition-transform rounded-full"
                                  aria-label={`Voir la photo de ${tech.name} en plein écran`}
                                >
                                  <StoryAvatarVisual
                                    name={tech.name}
                                    avatarUrl={safeAvatar}
                                    variant={tech.avatarVariant}
                                    specialty={tech.specialty}
                                    size="md"
                                  />
                                </button>
                              ) : (
                                <StoryAvatarVisual
                                  name={tech.name}
                                  avatarUrl={safeAvatar}
                                  variant={tech.avatarVariant}
                                  specialty={tech.specialty}
                                  size="md"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                                    {tech.name}
                                  </h3>
                                  {tech.verified && (
                                    <ShieldCheck
                                      className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0"
                                      aria-label="Vérifié"
                                    />
                                  )}
                                </div>
                                <p className="text-xs font-medium text-blue-600 dark:text-[#60A5FA] truncate">
                                  {tech.specialty} · {tech.experienceYears} ans d&apos;exp.
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {/* Compact thumbnail preview in desktop List mode */}
                              {isListDesktop && tech.mediaType === 'photos' && safePhotos.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLightboxState({
                                      photos: safePhotos.map((u, i) => ({
                                        url: u,
                                        caption: `${tech.name} — Réalisation ${i + 1}`,
                                      })),
                                      initialIndex: 0,
                                    })
                                  }
                                  className="hidden md:block relative w-16 h-11 rounded-lg overflow-hidden border border-slate-200 dark:border-white/15 shrink-0 cursor-pointer group"
                                  aria-label={`Voir les réalisations de ${tech.name} (${safePhotos.length})`}
                                >
                                  <img
                                    src={safePhotos[0]}
                                    alt={`${tech.name}, ${tech.specialty} à ${tech.city} — aperçu`}
                                    loading="lazy"
                                    decoding="async"
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                                  />
                                  {safePhotos.length > 1 && (
                                    <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/75 text-white text-[10px] font-bold">
                                      +{safePhotos.length - 1}
                                    </span>
                                  )}
                                </button>
                              )}

                              {!isOwnTech && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleFavorite(tech)}
                                    className={`min-h-[36px] min-w-[36px] px-2 rounded-lg text-xs font-semibold flex items-center justify-center cursor-pointer transition-colors ${
                                      isFav
                                        ? 'bg-rose-50 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300'
                                        : 'bg-slate-100 hover:bg-slate-200 text-slate-500 dark:bg-white/10 dark:hover:bg-white/15 dark:text-slate-300'
                                    }`}
                                    aria-label={isFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                                    title={isFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                                  >
                                    <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleFollow(tech.uid, tech.name, safeAvatar)}
                                    className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                                      isFollowed
                                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/15 dark:text-slate-200'
                                    }`}
                                    aria-label={isFollowed ? 'Se désabonner' : "S'abonner"}
                                    title={isFollowed ? 'Abonné' : "S'abonner"}
                                  >
                                    {isFollowed ? (
                                      <UserCheck className="w-3.5 h-3.5" />
                                    ) : (
                                      <UserPlus className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          {/* Large Clickable Portfolio Photos right on Technician Card (Grid & mobile) */}
                          {tech.mediaType === 'photos' && safePhotos.length > 0 && (
                            <div
                              className={`grid gap-2 ${
                                safePhotos.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                              } ${isListDesktop ? 'md:hidden' : ''}`}
                            >
                              {safePhotos.slice(0, 3).map((url, idx) => (
                                <button
                                  key={`${url}-${idx}`}
                                  type="button"
                                  onClick={() =>
                                    setLightboxState({
                                      photos: safePhotos.map((u, i) => ({
                                        url: u,
                                        caption: `${tech.name} — Réalisation ${i + 1}`,
                                      })),
                                      initialIndex: idx,
                                    })
                                  }
                                  className={`relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 dark:border-white/15 dark:bg-[#0B1A36] group cursor-pointer ${
                                    safePhotos.length === 1
                                      ? 'h-48'
                                      : idx === 0 && safePhotos.length === 3
                                        ? 'col-span-2 h-40'
                                        : 'h-36'
                                  }`}
                                  aria-label={`Agrandir la photo ${idx + 1} de ${tech.name}`}
                                >
                                  <img
                                    src={url}
                                    alt={`${tech.name}, ${tech.specialty} à ${tech.city} — réalisation ${idx + 1}`}
                                    loading="lazy"
                                    decoding="async"
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                  />
                                  <span className="absolute top-2 right-2 w-7 h-7 rounded-lg bg-black/60 text-white flex items-center justify-center">
                                    <Maximize2 className="w-3.5 h-3.5" />
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}

                          <p
                            className={`text-xs text-slate-600 dark:text-slate-300 leading-relaxed ${
                              isListDesktop ? 'line-clamp-2 md:line-clamp-1' : 'line-clamp-2'
                            }`}
                          >
                            {tech.bio}
                          </p>

                          <div className={isListDesktop ? 'space-y-1 pt-0.5 md:flex md:items-center md:gap-4 md:space-y-0' : 'space-y-1 pt-1'}>
                            <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                              <span className="flex items-center gap-1 truncate">
                                <MapPin className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                                {tech.city} · {tech.neighborhood}
                              </span>
                              <span className="flex items-center gap-1 text-amber-600 dark:text-amber-300 font-semibold tabular-nums shrink-0 ml-2">
                                <Star className="w-3.5 h-3.5 fill-amber-500 dark:fill-amber-300" />
                                {tech.rating.toFixed(1)}
                              </span>
                            </div>
                            {proximityLabel && (
                              <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-300 flex items-center gap-1 truncate">
                                <Navigation className="w-3 h-3 shrink-0" />
                                {proximityLabel}
                              </p>
                            )}
                          </div>
                        </div>

                        <div
                          className={`pt-3 border-t border-slate-100 dark:border-white/10 space-y-2.5 ${
                            isListDesktop
                              ? 'md:pt-0 md:border-t-0 md:border-l md:pl-5 md:w-[340px] lg:w-[370px] md:shrink-0 md:space-y-2'
                              : ''
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                              À partir de {formatFcfa(tech.hourlyRateFcfa)}
                            </span>
                            <span
                              className={
                                tech.available
                                  ? 'text-emerald-600 dark:text-emerald-300 font-medium'
                                  : 'text-amber-600 dark:text-amber-300'
                              }
                            >
                              {tech.available ? 'Disponible' : 'Sur rendez-vous'}
                            </span>
                          </div>

                          <div className={`grid ${!isOwnTech ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() =>
                                trackAnalyticsEvent('whatsapp_click', {
                                  context: 'technician_card',
                                  city: tech.city,
                                  category: tech.specialty,
                                })
                              }
                              className={`px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                                isListDesktop ? 'min-h-[44px] md:min-h-[38px]' : 'min-h-[44px]'
                              }`}
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              WhatsApp
                            </a>
                            {!isOwnTech && (
                              <button
                                type="button"
                                onClick={() => {
                                  trackAnalyticsEvent('chat_open', {
                                    context: 'technician_card',
                                    city: tech.city,
                                  });
                                  setChatTarget({
                                    recipientUid: tech.uid,
                                    recipientName: tech.name,
                                    recipientAvatarUrl: safeAvatar,
                                    whatsappPhone: tech.whatsappPhone,
                                    contextTitle: `${tech.specialty} · ${tech.city}`,
                                  });
                                }}
                                className={`px-3 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 dark:bg-[#1D3B72] dark:hover:bg-[#254A8D] dark:border-blue-400/30 dark:text-blue-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                                  isListDesktop ? 'min-h-[44px] md:min-h-[38px]' : 'min-h-[44px]'
                                }`}
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                                Sur FJ
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setDetailTech(tech)}
                              className={`px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-white/10 dark:hover:bg-white/15 dark:text-white text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                                isListDesktop ? 'min-h-[44px] md:min-h-[38px]' : 'min-h-[44px]'
                              }`}
                            >
                              Profil & Avis
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setBookingTarget({
                                  technicianUid: tech.uid,
                                  technicianName: tech.name,
                                  category: tech.specialty,
                                  city: tech.city,
                                  suggestedRate: tech.hourlyRateFcfa,
                                })
                              }
                              className={`flex-1 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                                isListDesktop ? 'min-h-[44px] md:min-h-[38px]' : 'min-h-[44px]'
                              }`}
                            >
                              <Send className="w-3.5 h-3.5" />
                              Demander intervention
                            </button>
                          </div>
                        </div>
                      </motion.article>
                    );
                  })}
                  </AnimatePresence>
                </div>
              )}

              {hasMoreTechnicians && (
                <div className="mt-8 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMoreTechnicians}
                    onClick={() => {
                      setLoadingMoreTechnicians(true);
                      setTechniciansLimit((n) => n + 24);
                    }}
                    className="min-h-[44px] px-6 py-2.5 rounded-xl bg-white dark:bg-white/10 hover:bg-slate-100 dark:hover:bg-white/15 border border-slate-300 dark:border-white/20 text-slate-800 dark:text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {loadingMoreTechnicians
                      ? 'Chargement des techniciens...'
                      : 'Charger plus de techniciens'}
                  </button>
                </div>
              )}
            </section>
          </motion.div>
        )}

        {routeView.kind === 'tab' && activeTab === 'boutique' && (
          <motion.div
            key="tab-boutique"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <Suspense
              fallback={
                <div className="py-16 flex justify-center">
                  <div
                    className="w-8 h-8 rounded-full border-2 border-blue-500 border-t-transparent animate-spin"
                    aria-label="Chargement de la boutique..."
                  />
                </div>
              }
            >
              <BoutiqueView
                remoteShops={remoteShops}
                remoteProducts={remoteProducts}
                currentUser={currentUser}
                userAccount={userAccount}
                hasMoreProducts={hasMoreProducts}
                loadingMoreProducts={loadingMoreProducts}
                onLoadMoreProducts={() => {
                  setLoadingMoreProducts(true);
                  setBoutiqueLimit((n) => n + 24);
                }}
                requestedShopId={requestedShopId}
                requestedProductId={requestedProductId}
                onClearRequestedShopId={() => setRequestedShopId(null)}
                onClearRequestedProductId={() => setRequestedProductId(null)}
                onRequestAuth={handleAuth}
                onNotify={showToast}
                onOpenPhotos={(photos, initialIndex) => setLightboxState({ photos, initialIndex })}
                onOpenChat={(target) => setChatTarget(target)}
              />
            </Suspense>
          </motion.div>
        )}

        {routeView.kind === 'tab' && activeTab === 'videos' && (
          <motion.div
            key="tab-videos"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <Suspense
              fallback={
                <div className="py-16 flex justify-center">
                  <div
                    className="w-8 h-8 rounded-full border-2 border-blue-500 border-t-transparent animate-spin"
                    aria-label="Chargement des vidéos..."
                  />
                </div>
              }
            >
              <VideosView
                remoteVideos={
                  sharedExtraVideo && !remoteVideos.some((v) => v.id === sharedExtraVideo.id)
                    ? [sharedExtraVideo, ...remoteVideos]
                    : remoteVideos
                }
                videoLikes={videoLikes}
                videoComments={videoComments}
                myLikedVideoIds={myLikedVideoIds}
                followedIds={followedIds}
                currentUser={currentUser}
                userAccount={userAccount}
                hasMoreVideos={hasMoreVideos}
                loadingMoreVideos={loadingMoreVideos}
                onLoadMoreVideos={() => {
                  setLoadingMoreVideos(true);
                  setVideosLimit((n) => n + 12);
                }}
                onToggleFollow={handleToggleFollow}
                onToggleLike={handleToggleVideoLike}
                onRecordView={handleRecordVideoView}
                onRecordShare={handleRecordVideoShare}
                onRequestAuth={handleAuth}
                onNotify={showToast}
                onStartBackgroundPublish={startBackgroundVideoPublish}
                onOpenChat={(target) => setChatTarget(target)}
                onContactTechnician={(techUid, techName, category, city) =>
                  setBookingTarget({
                    technicianUid: techUid,
                    technicianName: techName,
                    category,
                    city,
                  })
                }
                requestedVideoId={requestedVideoId}
                onRequestedVideoHandled={() => setRequestedVideoId(null)}
                storyGroups={storyGroups}
                seenStoryIds={seenStoryIds}
                onOpenStory={(authorUid) => setActiveStoryAuthorUid(authorUid)}
                onOpenCreateStory={() => setCreateStoryOpen(true)}
                allTechnicians={allTechnicians}
                onViewTechnician={(tech) => setDetailTech(tech)}
                onNavigateTab={(tab) => setActiveTab(tab)}
                onOpenPhotos={(photos, initialIndex) => setLightboxState({ photos, initialIndex })}
                createTriggerCount={feedCreateTrigger}
                pendingPublishTasks={publishTasks.filter((t) => t.kind === 'video')}
              />
            </Suspense>
          </motion.div>
        )}

        {routeView.kind === 'tab' && activeTab === 'entreprises' && (
          <motion.div
            key="tab-entreprises"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <Suspense
              fallback={
                <div className="py-16 flex justify-center">
                  <div
                    className="w-8 h-8 rounded-full border-2 border-blue-500 border-t-transparent animate-spin"
                    aria-label="Chargement des entreprises..."
                  />
                </div>
              }
            >
              <EntreprisesView
                remoteCompanies={remoteCompanies}
                currentUser={currentUser}
                userAccount={userAccount}
                hasMoreCompanies={hasMoreCompanies}
                loadingMoreCompanies={loadingMoreCompanies}
                onLoadMoreCompanies={() => {
                  setLoadingMoreCompanies(true);
                  setCompaniesLimit((n) => n + 16);
                }}
                requestedCompanyId={requestedCompanyId}
                onClearRequestedCompanyId={() => setRequestedCompanyId(null)}
                onRequestAuth={handleAuth}
                onNotify={showToast}
                onOpenPhotos={(photos, initialIndex) => setLightboxState({ photos, initialIndex })}
                onOpenChat={(target) => setChatTarget(target)}
              />
            </Suspense>
          </motion.div>
        )}

        {routeView.kind === 'tab' && activeTab === 'compte' && (
          <motion.div
            key="tab-compte"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <Suspense
              fallback={
                <div className="py-16 flex justify-center">
                  <div
                    className="w-8 h-8 rounded-full border-2 border-blue-500 border-t-transparent animate-spin"
                    aria-label="Chargement du compte..."
                  />
                </div>
              }
            >
              <AccountView
                currentUser={currentUser}
                userAccount={userAccount}
                myTechnicianProfile={myTechnicianProfile}
                allTechnicians={allTechnicians}
                favorites={favorites}
                follows={follows}
                followers={followers}
                myVideos={remoteVideos.filter((v) => Boolean(currentUser && v.authorUid === currentUser.uid))}
                videoLikes={videoLikes}
                videoComments={videoComments}
                sentRequests={sentRequests}
                receivedRequests={receivedRequests}
                orders={orders}
                quotes={quotes}
                fjMessages={fjMessages}
                initialSubTab={accountSubTab}
                onSubTabChange={setAccountSubTab}
                onToggleFollow={handleToggleFollow}
                onToggleFavorite={handleToggleFavorite}
                onViewTechnician={(tech) => setDetailTech(tech)}
                onBookTechnician={(tech) =>
                  setBookingTarget({
                    technicianUid: tech.uid,
                    technicianName: tech.name,
                    category: tech.specialty,
                    city: tech.city,
                    suggestedRate: tech.hourlyRateFcfa,
                  })
                }
                onOpenVideosTab={() => setActiveTab('videos')}
                onOpenCreateStory={() => setCreateStoryOpen(true)}
                onOpenChat={(target) => setChatTarget(target)}
                onSignIn={handleAuth}
                onSignOut={handleSignOut}
                onNotify={showToast}
                pushPermission={pushPermission}
                pushSubscribed={pushSubscribed}
                pushBusy={pushBusy}
                onEnablePush={handleEnableBackgroundPush}
                onDisablePush={handleDisableBackgroundPush}
                onTestPush={handleTestBackgroundPush}
              />
            </Suspense>
          </motion.div>
        )}
        {routeView.kind === 'tab' && activeTab === 'admin' && (
          <motion.div
            key="tab-admin"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <Suspense
              fallback={
                <div className="py-16 flex justify-center">
                  <div
                    className="w-8 h-8 rounded-full border-2 border-blue-500 border-t-transparent animate-spin"
                    aria-label="Chargement de la console administrateur..."
                  />
                </div>
              }
            >
              <AdminDashboardView
                currentUser={currentUser}
                allTechnicians={allTechnicians}
                remoteStories={remoteStories}
                remoteVideos={remoteVideos}
                remoteShops={remoteShops}
                remoteProducts={remoteProducts}
                remoteCompanies={remoteCompanies}
                videoLikes={videoLikes}
                videoComments={videoComments}
                reviews={reviews}
                onSignIn={handleAuth}
                onGoHome={() => setActiveTab('accueil')}
                onViewTechnician={(tech) => setDetailTech(tech)}
                onOpenChat={(target) => setChatTarget(target)}
                onNotify={showToast}
              />
            </Suspense>
          </motion.div>
        )}
        </AnimatePresence>

        {/* Accessible Site Footer */}
        <footer className="mt-10 pt-6 border-t border-slate-200 dark:border-white/10 text-xs text-slate-600 dark:text-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4">
          <div className="space-y-1">
            <p className="font-bold text-slate-900 dark:text-white">
              FJ-Tech Cameroun · Technicien Près de Chez Vous
            </p>
            <p>
              Douala · Yaoundé · Bertoua · Bafoussam · Garoua · Kribi · Tarifs en FCFA · Orange Money &amp; MTN MoMo
            </p>
          </div>

          <nav aria-label="Liens utiles et légaux" className="flex flex-wrap items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => openLegalPage('privacy')}
              className="min-h-[40px] px-2.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-white/10 font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              Politique de confidentialité
            </button>
            <button
              type="button"
              onClick={() => openLegalPage('terms')}
              className="min-h-[40px] px-2.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-white/10 font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              Conditions générales (CGU/CGV)
            </button>
            <button
              type="button"
              onClick={reopenCookieConsentBanner}
              className="min-h-[40px] px-2.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-white/10 font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              Gérer mes cookies
            </button>
          </nav>
        </footer>
      </main>

      {/* Bottom Navigation Bar (5 Tabs with Central Big Round + Button) */}
      <nav
        aria-label="Navigation mobile"
        className="fixed bottom-0 left-0 right-0 z-40 md:hidden bg-white/95 dark:bg-[#0B1933]/95 backdrop-blur-md border-t border-slate-200 dark:border-white/10 transition-colors"
      >
        <div className="grid grid-cols-5 items-center h-[64px] px-1">
          {navItems.map((item) => {
            const active = routeView.kind === 'tab' && activeTab === item.id;
            if (item.id === 'videos') {
              return (
                <div key={item.id} className="flex items-center justify-center h-full">
                  <button
                    type="button"
                    onClick={handlePlusFeedNavClick}
                    aria-label="Ouvrir le fil d'actualité et publier"
                    title="Fil d'actualité & Publier"
                    className={`w-14 h-14 -mt-5 rounded-full text-white flex items-center justify-center shadow-xl ring-4 ring-white dark:ring-[#0B1933] transition-transform active:scale-95 cursor-pointer ${
                      active
                        ? 'bg-[#1D4ED8] shadow-blue-600/45 scale-105'
                        : 'bg-[#2563EB] hover:bg-[#1D4ED8] shadow-blue-600/35'
                    }`}
                  >
                    <Plus className="w-7 h-7 stroke-[2.75]" />
                  </button>
                </div>
              );
            }
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className="flex flex-col items-center justify-center gap-1 h-full cursor-pointer"
              >
                <span
                  className={`relative w-10 h-8 rounded-xl flex items-center justify-center transition-colors ${
                    active
                      ? 'bg-blue-50 text-blue-600 dark:bg-[#1D3B72] dark:text-[#60A5FA]'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {item.icon}
                  {item.id === 'compte' && unreadNotificationsCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold tabular-nums flex items-center justify-center">
                      {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                    </span>
                  )}
                </span>
                <span
                  className={`text-[10px] font-medium leading-none ${
                    active ? 'text-blue-600 dark:text-[#60A5FA] font-semibold' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Slide-over Hamburger Menu Drawer */}
      {drawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setDrawerOpen(false)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex justify-end"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-80 max-w-full bg-white text-slate-900 border-l border-slate-200 dark:bg-[#0F2145] dark:text-white dark:border-white/15 h-full p-6 flex flex-col justify-between overflow-y-auto"
          >
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#2563EB] flex items-center justify-center">
                    <HardHat className="w-4 h-4 text-white" />
                  </div>
                  <div>
                    <p className="font-display font-bold text-slate-900 dark:text-white leading-none">FJ Cameroun</p>
                    <p className="text-[11px] text-blue-600 dark:text-blue-300 mt-0.5">Réseau National Artisans</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/15 dark:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-1.5">
                {navItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.id === 'videos') {
                        handlePlusFeedNavClick();
                      } else {
                        setActiveTab(item.id);
                      }
                      setDrawerOpen(false);
                    }}
                    className={`w-full min-h-[46px] px-4 rounded-xl flex items-center gap-3 text-sm font-semibold cursor-pointer transition-colors ${
                      activeTab === item.id
                        ? 'bg-[#2563EB] text-white'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/10'
                    }`}
                  >
                    {item.id === 'videos' ? (
                      <span className="w-6 h-6 rounded-full bg-[#2563EB] text-white border border-white/30 flex items-center justify-center">
                        <Plus className="w-4 h-4 stroke-[2.75]" />
                      </span>
                    ) : (
                      item.icon
                    )}
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-2">
                <PWAInstallButton />
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-[#152B56] dark:hover:bg-[#1D3970] dark:text-white text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    {theme === 'dark' ? (
                      <Sun className="w-4 h-4 text-amber-300" />
                    ) : (
                      <Moon className="w-4 h-4 text-blue-600" />
                    )}
                    {theme === 'dark' ? 'Passer au mode clair' : 'Passer au mode sombre'}
                  </span>
                  <span className="text-[11px] font-bold text-blue-600 dark:text-blue-300">
                    {theme === 'dark' ? 'Clair' : 'Sombre'}
                  </span>
                </button>

                {isAdminAccount && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      setActiveTab('admin');
                    }}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4" />
                      Console Admin (Temps réel)
                    </span>
                    <span className="text-[10px] uppercase tracking-wider bg-white/20 px-1.5 py-0.5 rounded">
                      Privé
                    </span>
                  </button>
                )}

                {currentUser && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      setNotificationsOpen(true);
                    }}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-[#152B56] dark:hover:bg-[#1D3970] dark:text-white text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      Notifications
                    </span>
                    {unreadNotificationsCount > 0 && (
                      <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-rose-500 text-white text-[11px] font-bold tabular-nums flex items-center justify-center">
                        {unreadNotificationsCount}
                      </span>
                    )}
                  </button>
                )}

                {currentUser && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      setAccountSubTab('favorites');
                      setActiveTab('compte');
                    }}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-[#152B56] dark:hover:bg-[#1D3970] dark:text-white text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Heart className="w-4 h-4 text-rose-500 dark:text-rose-400" />
                      Mes techniciens favoris
                    </span>
                    <span className="text-[11px] font-bold tabular-nums text-slate-500 dark:text-blue-300">
                      {favorites.length}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setAccountSubTab('profile');
                    setActiveTab('compte');
                  }}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 dark:bg-[#152B56] dark:hover:bg-[#1D3970] dark:text-blue-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <HardHat className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Devenir technicien partenaire
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setCreateStoryOpen(true);
                  }}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-white/10 dark:hover:bg-white/15 dark:text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Publier une histoire
                </button>

                <div className="pt-2 border-t border-slate-200 dark:border-white/10 space-y-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      openLegalPage('privacy');
                    }}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 dark:bg-white/5 dark:hover:bg-white/10 dark:text-slate-200 text-xs font-semibold flex items-center gap-2 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Politique de confidentialité
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      openLegalPage('terms');
                    }}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 dark:bg-white/5 dark:hover:bg-white/10 dark:text-slate-200 text-xs font-semibold flex items-center gap-2 cursor-pointer"
                  >
                    <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Conditions générales (CGU/CGV)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      reopenCookieConsentBanner();
                    }}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 dark:bg-white/5 dark:hover:bg-white/10 dark:text-slate-200 text-xs font-semibold flex items-center gap-2 cursor-pointer"
                  >
                    <Cookie className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Préférences cookies
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-white/10">
              {currentUser ? (
                <button
                  type="button"
                  onClick={async () => {
                    setDrawerOpen(false);
                    await handleSignOut();
                  }}
                  className="w-full min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/15 dark:text-slate-200 text-xs font-semibold cursor-pointer px-3 truncate"
                >
                  Se déconnecter ({currentUser.email})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    setDrawerOpen(false);
                    await handleAuth();
                  }}
                  className="w-full min-h-[46px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  Connexion avec Google
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <StoryViewerModal
        groups={storyGroups}
        initialAuthorUid={activeStoryAuthorUid}
        seenStoryIds={seenStoryIds}
        onMarkSeen={markStorySeen}
        currentUser={currentUser}
        userAccount={userAccount}
        followedIds={followedIds}
        onToggleFollow={handleToggleFollow}
        onRequestAuth={handleAuth}
        onBookAuthor={(authorUid, authorName, category, city) =>
          setBookingTarget({ technicianUid: authorUid, technicianName: authorName, category, city })
        }
        onNotify={showToast}
        onClose={() => setActiveStoryAuthorUid(null)}
      />

      <CreateStoryModal
        isOpen={createStoryOpen}
        currentUser={currentUser}
        userAccount={userAccount}
        onRequestAuth={handleAuth}
        onClose={() => setCreateStoryOpen(false)}
        onStartBackgroundPublish={startBackgroundStoryPublish}
      />

      <TechnicianDetailModal
        technician={detailTech}
        reviews={reviews}
        currentUser={currentUser}
        userAccount={userAccount}
        isFollowed={Boolean(detailTech && followedIds.has(detailTech.uid))}
        isFavorite={Boolean(detailTech && favoriteTechIds.has(detailTech.uid))}
        onToggleFollow={handleToggleFollow}
        onToggleFavorite={handleToggleFavorite}
        onRequestAuth={handleAuth}
        onBook={(tech) =>
          setBookingTarget({
            technicianUid: tech.uid,
            technicianName: tech.name,
            category: tech.specialty,
            city: tech.city,
            suggestedRate: tech.hourlyRateFcfa,
          })
        }
        onOpenPhotos={(photos, initialIndex) => setLightboxState({ photos, initialIndex })}
        onOpenChat={(target) => setChatTarget(target)}
        onClose={() => setDetailTech(null)}
        onNotify={showToast}
      />

      <ServiceRequestModal
        isOpen={Boolean(bookingTarget)}
        target={bookingTarget}
        currentUser={currentUser}
        userAccount={userAccount}
        onRequestAuth={handleAuth}
        onClose={() => setBookingTarget(null)}
        onCreated={showToast}
      />

      <PhotoLightboxModal
        photos={lightboxState?.photos || []}
        initialIndex={lightboxState?.initialIndex || 0}
        onClose={() => setLightboxState(null)}
      />

      <FjChatModal
        target={chatTarget}
        messages={fjMessages}
        currentUser={currentUser}
        userAccount={userAccount}
        onRequestAuth={handleAuth}
        onClose={() => setChatTarget(null)}
        onNotify={showToast}
      />

      <NotificationsPanel
        isOpen={notificationsOpen}
        notifications={notifications}
        onClose={() => setNotificationsOpen(false)}
        onSelectNotification={handleOpenNotification}
        onMarkAllRead={markAllNotificationsRead}
        onDeleteNotification={deleteNotification}
        pushPermission={pushPermission}
        pushSubscribed={pushSubscribed}
        pushBusy={pushBusy}
        onEnablePush={handleEnableBackgroundPush}
        onDisablePush={handleDisableBackgroundPush}
        onTestPush={handleTestBackgroundPush}
      />

      <IncomingNotificationBanner
        notification={liveAlertNotification}
        onOpen={handleOpenNotification}
        onDismiss={() => setLiveAlertNotification(null)}
      />

      {/* Floating Background Publish Progress Stack (Stories across all tabs + Videos when navigated away from Feed) */}
      {(() => {
        const isViewingFeed = routeView.kind === 'tab' && routeView.tab === 'videos';
        const floatingTasks = publishTasks.filter(
          (task) => task.kind !== 'video' || !isViewingFeed
        );
        if (floatingTasks.length === 0) return null;
        return (
          <aside
            aria-live="polite"
            aria-label="Publications en cours"
            className="fixed bottom-[78px] md:bottom-5 left-3 right-3 md:left-auto md:right-5 md:w-[360px] z-40 space-y-2 pointer-events-none"
          >
            {floatingTasks.map((task) => {
            const isError = task.state === 'error';
            const isDone = task.state === 'done';
            return (
              <div
                key={task.id}
                className="pointer-events-auto rounded-2xl bg-white/95 dark:bg-[#102349]/95 backdrop-blur-md border border-slate-200 dark:border-blue-400/30 shadow-2xl p-3.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-md ${
                          task.kind === 'video'
                            ? 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-200'
                            : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200'
                        }`}
                      >
                        {task.kind === 'video' ? 'Vidéo' : 'Statut 24 h'}
                      </span>
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {task.title}
                      </p>
                    </div>
                    <p
                      className={`text-[11px] truncate ${
                        isError
                          ? 'text-rose-600 dark:text-rose-300 font-medium'
                          : isDone
                            ? 'text-emerald-600 dark:text-emerald-300 font-medium'
                            : 'text-slate-600 dark:text-blue-200'
                      }`}
                    >
                      {isError ? task.errorMessage || task.statusText : task.statusText}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isDone ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    ) : isError ? (
                      <AlertCircle className="w-4 h-4 text-rose-500" />
                    ) : (
                      <span className="text-xs font-extrabold tabular-nums text-blue-600 dark:text-blue-300">
                        {task.percent}%
                      </span>
                    )}
                    {(isDone || isError) && (
                      <button
                        type="button"
                        onClick={() => dismissPublishTask(task.id)}
                        className="w-6 h-6 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-white/10 dark:hover:bg-white/20 dark:text-slate-200 flex items-center justify-center cursor-pointer"
                        aria-label="Fermer la notification de publication"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-200 ${
                      isError
                        ? 'bg-rose-500'
                        : isDone
                          ? 'bg-emerald-500'
                          : 'bg-blue-600 dark:bg-blue-400'
                    }`}
                    style={{ width: `${task.percent}%` }}
                  />
                </div>

                {!isDone && !isError && task.cancelFn && (
                  <div className="flex justify-end pt-0.5">
                    <button
                      type="button"
                      onClick={task.cancelFn}
                      className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-500/20 dark:hover:bg-rose-500/30 dark:text-rose-200 dark:border-rose-400/30 text-[11px] font-semibold cursor-pointer"
                      aria-label={`Annuler l'envoi de ${task.title}`}
                    >
                      <X className="w-3.5 h-3.5" />
                      Annuler l&apos;envoi
                    </button>
                  </div>
                )}

                {isError && task.retryFn && (
                  <div className="flex justify-end pt-0.5">
                    <button
                      type="button"
                      onClick={task.retryFn}
                      className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Réessayer
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          </aside>
        );
      })()}

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-sm w-[calc(100%-2rem)] bg-slate-900 border border-slate-700 text-white dark:bg-[#173267] dark:border-blue-400/40 px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-2.5 text-xs sm:text-sm font-medium"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="flex-1">{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {/* Cookie Consent Banner */}
      <CookieConsentBanner onOpenPrivacy={() => openLegalPage('privacy')} />
    </div>
    </MotionConfig>
  );
}
