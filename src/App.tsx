import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  AlertCircle,
  Bell,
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
import { AdBanner } from './components/AdBanner';
import { AuthChoiceModal, AuthProviderButtons } from './components/AuthChoiceModal';
import { AuthOnboardingGate } from './components/AuthOnboardingGate';
import { CookieConsentBanner } from './components/CookieConsentBanner';
import { FjChatModal } from './components/FjChatModal';
import { FloatingHelpWidget } from './components/FloatingHelpWidget';
import {
  CreateStoryModal,
  ServiceRequestModal,
  UrgentDispatchModal,
} from './components/Modals';
import {
  IncomingNotificationBanner,
  NotificationsPanel,
} from './components/NotificationsPanel';
import { PhotoLightboxModal, type LightboxPhoto } from './components/PhotoLightboxModal';
import { PostPublishModal } from './components/PostPublishModal';
import { ProfileDetailModal } from './components/ProfileDetailModal';
import {
  GuidedTutorial,
  hasCompletedGuidedTutorial,
  type GuidedTutorialStepId,
} from './components/GuidedTutorial';
import { PWAInstallButton } from './components/PWAInstallButton';
import { PWAInstallEntryModal } from './components/PWAInstallEntryModal';
import { CategoryIcon, StoryAvatarVisual } from './components/StoryAvatarVisual';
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
  consumePostPublishAdEligibility,
  type PostPublishModalData,
} from './lib/adsense';
import {
  createSupabasePost,
  createSupabaseStatut,
  deleteSupabaseStatut,
  fetchActiveSupabaseStatuts,
  fetchSupabasePostById,
  fetchSupabasePosts,
  formatOAuthErrorMessage,
  mapSupabaseUser,
  signInWithApple,
  signInWithGoogle,
  signOutUser,
  supabase,
  upsertUserProfile,
  type AppUser as User,
  type OAuthProviderId,
} from './lib/supabase';
import {
  getPendingOnboardingRole,
  hasCompletedOnboarding,
  markOnboardingCompleted,
  setPendingOnboardingRole,
  type OnboardingRole,
} from './lib/onboardingRole';
import {
  SUPABASE_SYNC_EVENT,
  deleteSupabaseNotification,
  fetchMySupabaseFavorites,
  fetchMySupabaseFjMessages,
  fetchMySupabaseFollows,
  fetchMySupabaseNotifications,
  fetchMySupabaseOrders,
  fetchMySupabaseProfile,
  fetchMySupabaseQuotes,
  fetchMySupabaseServiceRequests,
  fetchMySupabaseTechnician,
  fetchMySupabaseVideoLikes,
  fetchSupabaseBoutiqueItems,
  fetchSupabaseCompanies,
  fetchSupabaseReviews,
  fetchSupabaseShops,
  fetchSupabaseTechnicians,
  fetchSupabaseVideoComments,
  fetchSupabaseVideoLikes,
  markAllSupabaseNotificationsRead,
  markSupabaseNotificationRead,
  notifyFollowersAboutActivity,
  toggleSupabaseFavorite,
  toggleSupabaseFollow,
  toggleSupabaseVideoLike,
} from './lib/supabaseDb';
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
  subscribeActiveMediaUploads,
  uploadCompressedMedia,
  uploadPreparedVideoMedia,
  type VideoPreuploadController,
} from './lib/mediaCompression';
import { getTimestampMillis, playNotificationChime } from './lib/notifications';
import {
  dispatchBackgroundPushNotification,
  dispatchBulkBackgroundPushNotifications,
  ensureWebPushSubscribed,
  isNotificationPermissionSupported,
  recordAppVisitAndScheduleReengagement,
  requestSystemNotificationPermission,
  showLocalSystemNotification,
  syncAppIconBadge,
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
import { getStoryCreatedMillis, isStoryExpired } from './lib/storyUtils';
import { isAuthorizedAdminUser } from './lib/admin';
import { lazyWithRetry } from './lib/lazyWithRetry';
import { sanitizeMediaUrl } from './lib/url';
import { useUserUsageTracker } from './lib/usageTracker';
import {
  ensureOriginPreconnect,
  warmMediaImage,
} from './lib/videoPreloader';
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
  ProfileViewTarget,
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

const CACHED_TECHNICIANS_KEY = 'fj_cached_technicians_v2';
const LEGACY_CACHED_TECHNICIANS_KEY = 'fj_cached_technicians_v1';
const USER_NEIGHBORHOOD_KEY = 'fj_user_neighborhood_v1';
const THEME_STORAGE_KEY = 'fj_theme_v1';
const TECH_VIEW_MODE_KEY = 'fj_tech_view_mode_v1';
const LIVE_FEED_NOTIFS_KEY = 'fj_live_feed_notifs_v1';
const AUTO_NOTIF_PROMPT_SESSION_KEY = 'fj_auto_notif_prompt_v1';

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
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [selectedOnboardingRole, setSelectedOnboardingRole] = useState<OnboardingRole>(
    () => getPendingOnboardingRole() || 'client'
  );
  const [onboardingMode, setOnboardingMode] = useState<
    'none' | 'role' | 'technician' | 'company'
  >('none');
  const [userProfileHydrated, setUserProfileHydrated] = useState(false);
  const [installModalVisible, setInstallModalVisible] = useState(true);
  const [guidedTutorialOpen, setGuidedTutorialOpen] = useState(false);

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

  useEffect(() => {
    if (
      !currentUser ||
      !userProfileHydrated ||
      onboardingMode !== 'none' ||
      installModalVisible ||
      hasCompletedGuidedTutorial()
    ) {
      return;
    }
    if (routeView.kind !== 'tab') return;
    const timer = window.setTimeout(() => {
      if (!hasCompletedGuidedTutorial()) {
        setGuidedTutorialOpen(true);
      }
    }, 320);
    return () => window.clearTimeout(timer);
  }, [currentUser, userProfileHydrated, onboardingMode, installModalVisible, routeView.kind]);
  const isAdminAccount = isAuthorizedAdminUser(currentUser);
  const trackedViewName = routeView.kind === 'tab' ? routeView.tab : routeView.kind;
  useUserUsageTracker(currentUser, userAccount, trackedViewName);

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
  const [brokenMediaUrls, setBrokenMediaUrls] = useState<Set<string>>(() => new Set());

  const markMediaUrlBroken = useCallback((url: string) => {
    setBrokenMediaUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  }, []);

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
  const [notificationsHydratedState, setNotificationsHydratedState] = useState<boolean>(false);
  const [liveFeedNotifications, setLiveFeedNotifications] = useState<AppNotification[]>(() => {
    try {
      const raw = localStorage.getItem(LIVE_FEED_NOTIFS_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      if (Array.isArray(parsed)) {
        const cutoff = Date.now() - 24 * 60 * 60 * 1000;
        return parsed.filter(
          (item): item is AppNotification =>
            Boolean(item && typeof item === 'object' && typeof (item as AppNotification).id === 'string') &&
            getTimestampMillis((item as AppNotification).createdAt) >= cutoff
        );
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [liveAlertNotification, setLiveAlertNotification] = useState<AppNotification | null>(null);
  const currentUserRef = useRef<User | null>(null);
  const userAccountRef = useRef<UserAccount | null>(null);
  const followersRef = useRef<FollowItem[]>([]);
  const followedIdsRef = useRef<Set<string>>(new Set());
  const postsHydratedRef = useRef(false);
  const seenPostIdsRef = useRef<Set<string>>(new Set());
  const statutsHydratedRef = useRef(false);
  const seenStatutIdsRef = useRef<Set<string>>(new Set());
  const boutiqueHydratedRef = useRef(false);
  const seenBoutiqueIdsRef = useRef<Set<string>>(new Set());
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
  const [profileTarget, setProfileTarget] = useState<ProfileViewTarget | null>(null);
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
  const [urgentDispatchOpen, setUrgentDispatchOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [postPublishData, setPostPublishData] = useState<PostPublishModalData | null>(null);
  const [publishTasks, setPublishTasks] = useState<BackgroundPublishTask[]>([]);
  const [activeMediaUploadCount, setActiveMediaUploadCount] = useState(0);

  const triggerPostPublishScreen = useCallback((data: PostPublishModalData) => {
    if (consumePostPublishAdEligibility()) {
      setPostPublishData(data);
    }
  }, []);

  const openUserProfile = useCallback((target: ProfileViewTarget) => {
    setProfileTarget(target);
  }, []);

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
      msg.includes('micro-coupure') ||
      msg.includes('failed to fetch') ||
      msg.includes('offline') ||
      msg.includes('délai') ||
      msg.includes('segment bloqué')
    );
  }, []);

  const publishTasksRef = useRef<BackgroundPublishTask[]>(publishTasks);
  publishTasksRef.current = publishTasks;

  useEffect(() => {
    return subscribeActiveMediaUploads((count) => {
      setActiveMediaUploadCount(count);
    });
  }, []);

  const hasOngoingUpload =
    activeMediaUploadCount > 0 || publishTasks.some((t) => t.state === 'running');

  useEffect(() => {
    if (!hasOngoingUpload || typeof window === 'undefined') return;

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
      return '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);

    let wakeLockSentinel: { release: () => Promise<void> } | null = null;
    let released = false;

    const requestWakeLock = async () => {
      if (released || document.visibilityState !== 'visible') return;
      const navWithWakeLock = navigator as Navigator & {
        wakeLock?: {
          request: (type: 'screen') => Promise<{ release: () => Promise<void> }>;
        };
      };
      if (!navWithWakeLock.wakeLock || typeof navWithWakeLock.wakeLock.request !== 'function') {
        return;
      }
      try {
        wakeLockSentinel = await navWithWakeLock.wakeLock.request('screen');
      } catch {
        // Wake Lock may be unavailable or denied on battery-saver mode; beforeunload still protects tab close.
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !wakeLockSentinel) {
        void requestWakeLock();
      }
    };

    void requestWakeLock();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      released = true;
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (wakeLockSentinel) {
        void wakeLockSentinel.release().catch(() => {});
        wakeLockSentinel = null;
      }
    };
  }, [hasOngoingUpload]);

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

  const triggerIncomingNotificationAlert = useCallback((latest: AppNotification) => {
    setLiveAlertNotification(latest);
    playNotificationChime();
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      const targetUrl =
        latest.type === 'message'
          ? `/?tab=compte&subtab=requests&chatUid=${encodeURIComponent(latest.senderUid)}&chatName=${encodeURIComponent(latest.senderName || 'Membre FJ')}`
          : (latest.type === 'publication' || latest.type === 'comment' || latest.type === 'like') && latest.relatedId
            ? `/?tab=videos&video=${encodeURIComponent(latest.relatedId)}`
            : latest.type === 'statut'
              ? '/?tab=videos'
              : '/?tab=compte&subtab=requests';

      void showLocalSystemNotification({
        title: latest.title || 'FJ Cameroun',
        body: latest.body || 'Nouvelle activité sur FJ Cameroun.',
        tag: `fj-rt-${latest.id}`,
        type: latest.type,
        relatedId: latest.relatedId,
        senderUid: latest.senderUid,
        senderName: latest.senderName,
        url: targetUrl,
      });
    }
    if (liveAlertTimerRef.current) {
      window.clearTimeout(liveAlertTimerRef.current);
    }
    liveAlertTimerRef.current = window.setTimeout(() => {
      setLiveAlertNotification((curr) => (curr?.id === latest.id ? null : curr));
    }, 7000);
  }, []);

  const pushLiveFeedNotification = useCallback(
    (notif: AppNotification) => {
      setLiveFeedNotifications((prev) => {
        if (prev.some((n) => n.id === notif.id)) return prev;
        const next = [notif, ...prev].slice(0, 20);
        try {
          localStorage.setItem(LIVE_FEED_NOTIFS_KEY, JSON.stringify(next));
        } catch {
          // ignore storage quota errors
        }
        return next;
      });
      triggerIncomingNotificationAlert(notif);
    },
    [triggerIncomingNotificationAlert]
  );

  const refreshSupabasePosts = useCallback(
    async (limitOverride?: number) => {
      const targetLimit = limitOverride ?? videosLimit;
      try {
        const nextVideos = await fetchSupabasePosts(targetLimit);
        setRemoteVideos(nextVideos);
        setHasMoreVideos(nextVideos.length >= targetLimit);

        const videoCandidates = nextVideos.filter((v) => Boolean(sanitizeMediaUrl(v.videoUrl)));
        if (videoCandidates.length > 0) {
          ensureOriginPreconnect(videoCandidates[0].videoUrl);
          videoCandidates.slice(0, 3).forEach((v) => warmMediaImage(v.thumbnailUrl));
        }

        if (!postsHydratedRef.current) {
          for (const post of nextVideos) {
            seenPostIdsRef.current.add(post.id);
          }
          postsHydratedRef.current = true;
          return;
        }

        const myUid = currentUserRef.current?.uid || '';
        const unseen = nextVideos.filter(
          (post) => !seenPostIdsRef.current.has(post.id) && post.authorUid !== myUid
        );
        for (const post of nextVideos) {
          seenPostIdsRef.current.add(post.id);
        }
        if (unseen.length > 0) {
          const newest = unseen[0];
          const isFollowedAuthor = Boolean(newest.authorUid && followedIdsRef.current.has(newest.authorUid));
          pushLiveFeedNotification({
            id: `live-post-${newest.id}`,
            recipientUid: myUid || 'guest',
            senderUid: newest.authorUid || '',
            senderName: newest.authorName || 'Membre FJ',
            senderAvatarUrl: newest.authorAvatarUrl || '',
            type: 'publication',
            title: isFollowedAuthor
              ? `Nouvelle publication de ${newest.authorName}`
              : 'Nouvelle publication sur FJ Cameroun',
            body: `${newest.authorName} : ${newest.title || newest.summary || 'Nouvelle publication disponible.'}`.slice(
              0,
              240
            ),
            contextTitle: `${newest.category} · ${newest.city}`,
            relatedId: newest.id,
            read: false,
            createdAt: newest.createdAt || Date.now(),
          });
        }
      } catch (err) {
        console.error('Supabase posts load error:', err);
      } finally {
        setLoadingMoreVideos(false);
      }
    },
    [pushLiveFeedNotification, videosLimit]
  );

  const refreshSupabaseStatuts = useCallback(async () => {
    try {
      const items = await fetchActiveSupabaseStatuts(120);
      setRemoteStories(items);

      if (!statutsHydratedRef.current) {
        for (const story of items) {
          seenStatutIdsRef.current.add(story.id);
        }
        statutsHydratedRef.current = true;
        return;
      }

      const myUid = currentUserRef.current?.uid || '';
      const unseen = items.filter(
        (story) => !seenStatutIdsRef.current.has(story.id) && story.authorUid !== myUid
      );
      for (const story of items) {
        seenStatutIdsRef.current.add(story.id);
      }
      if (unseen.length > 0) {
        const newest = unseen[0];
        pushLiveFeedNotification({
          id: `live-statut-${newest.id}`,
          recipientUid: myUid || 'guest',
          senderUid: newest.authorUid || '',
          senderName: newest.authorName || 'Membre FJ',
          senderAvatarUrl: newest.authorAvatarUrl || '',
          type: 'statut',
          title: `Nouveau statut de ${newest.authorName}`,
          body: (newest.caption || newest.title || 'Nouveau statut visible pendant 24 h.').slice(0, 240),
          contextTitle: `${newest.category} · ${newest.city}`,
          relatedId: newest.authorUid || newest.id,
          read: false,
          createdAt: newest.createdAt || Date.now(),
        });
      }
    } catch (err) {
      console.error('Supabase statuts load error:', err);
    }
  }, [pushLiveFeedNotification]);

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

            const safeCity =
              payload.city.trim().length >= 2 ? payload.city.trim().slice(0, 50) : 'Bertoua';
            const safeCategory =
              payload.category.trim().length >= 2 ? payload.category.trim().slice(0, 50) : 'Électricité';
            const safeTitle =
              payload.title.trim().length >= 2
                ? payload.title.trim().slice(0, 120)
                : `Publication ${safeCategory} · ${safeCity}`;
            const caption =
              safeTitle && safeTitle !== safeSummary
                ? `${safeTitle}\n${safeSummary}`
                : safeSummary;

            const createdPost = await createSupabasePost({
              userId: payload.authorUid,
              caption,
              mediaUrl: '',
              mediaType: 'text',
            });
            await refreshSupabasePosts();
            if (followersRef.current.length > 0) {
              const authorName =
                (userAccountRef.current?.displayName || currentUserRef.current?.displayName || 'Membre FJ')
                  .trim()
                  .slice(0, 80);
              const authorAvatarUrl = (
                userAccountRef.current?.avatarUrl ||
                currentUserRef.current?.photoURL ||
                ''
              ).slice(0, 1000);
              const followerUids = followersRef.current.map((f) => f.followerUid);
              const postId = createdPost?.id || '';
              const notifTitle = `Nouvelle publication de ${authorName}`;
              const notifBody = safeTitle || safeSummary;
              await notifyFollowersAboutActivity({
                followerUids,
                senderUid: payload.authorUid,
                senderName: authorName,
                senderAvatarUrl: authorAvatarUrl,
                type: 'publication',
                title: notifTitle,
                body: notifBody,
                contextTitle: `${safeCategory} · ${safeCity}`,
                relatedId: postId,
              });
              dispatchBulkBackgroundPushNotifications(
                currentUserRef.current,
                followerUids.map((recipientUid) => ({
                  recipientUid,
                  type: 'publication',
                  title: notifTitle,
                  body: notifBody.slice(0, 220),
                  relatedId: postId,
                  senderName: authorName,
                  url: postId ? `/?tab=videos&video=${encodeURIComponent(postId)}` : '/?tab=videos',
                }))
              );
            }

            updatePublishTask(taskId, (t) => ({
              ...t,
              percent: 100,
              state: 'done',
              statusText: 'Texte publié !',
              cancelFn: undefined,
            }));
            showToast('Publication texte publiée dans le fil !');
            triggerPostPublishScreen({
              kind: 'post',
              title: safeTitle,
              subtitle: `Votre publication (${safeCategory} · ${safeCity}) est maintenant en ligne.`,
            });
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
                  abortController.signal,
                  'posts',
                  `${docId}_${idx}.webp`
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
            const summaryText = payload.summary.trim().slice(0, 1500);
            const caption = summaryText ? `${safeTitle}\n${summaryText}` : safeTitle;

            const createdPost = await createSupabasePost({
              userId: payload.authorUid,
              caption,
              mediaUrl: safePhotoUrls[0],
              mediaType: 'image',
            });
            await refreshSupabasePosts();
            if (followersRef.current.length > 0) {
              const authorName =
                (userAccountRef.current?.displayName || currentUserRef.current?.displayName || 'Membre FJ')
                  .trim()
                  .slice(0, 80);
              const authorAvatarUrl = (
                userAccountRef.current?.avatarUrl ||
                currentUserRef.current?.photoURL ||
                ''
              ).slice(0, 1000);
              const safeCity =
                payload.city.trim().length >= 2 ? payload.city.trim().slice(0, 50) : 'Cameroun';
              const followerUids = followersRef.current.map((f) => f.followerUid);
              const postId = createdPost?.id || '';
              const notifTitle = `Nouvelle publication de ${authorName}`;
              await notifyFollowersAboutActivity({
                followerUids,
                senderUid: payload.authorUid,
                senderName: authorName,
                senderAvatarUrl: authorAvatarUrl,
                type: 'publication',
                title: notifTitle,
                body: safeTitle,
                contextTitle: `${safeCategory} · ${safeCity}`,
                relatedId: postId,
              });
              dispatchBulkBackgroundPushNotifications(
                currentUserRef.current,
                followerUids.map((recipientUid) => ({
                  recipientUid,
                  type: 'publication',
                  title: notifTitle,
                  body: safeTitle.slice(0, 220),
                  relatedId: postId,
                  senderName: authorName,
                  url: postId ? `/?tab=videos&video=${encodeURIComponent(postId)}` : '/?tab=videos',
                }))
              );
            }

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
            triggerPostPublishScreen({
              kind: 'post',
              title: safeTitle,
              subtitle: `${safePhotoUrls.length} photo${safePhotoUrls.length > 1 ? 's' : ''} publiée${safePhotoUrls.length > 1 ? 's' : ''} dans le fil FJ Cameroun.`,
            });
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
          const freshToken =
            (await supabase.auth
              .getSession()
              .then(({ data }) => data.session?.access_token || '')
              .catch(() => '')) || '';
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
            idToken: freshToken,
            videoBlob: preuploadResult ? null : payload.preparedVideo?.videoBlob || null,
            videoMimeType: payload.preparedVideo?.videoMimeType || 'video/mp4',
            thumbnailBlob: preuploadResult ? null : payload.preparedVideo?.thumbnailBlob || null,
            thumbnailMimeType: payload.preparedVideo?.thumbnailMimeType || 'image/jpeg',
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
                      abortController.signal,
                      MAX_VIDEO_DURATION_SECONDS,
                      'posts',
                      `${docId}.mp4`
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
                    abortController.signal,
                    MAX_VIDEO_DURATION_SECONDS,
                    'posts',
                    `${docId}.mp4`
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

              const safeCity =
                payload.city.trim().length >= 2 ? payload.city.trim().slice(0, 50) : 'Bertoua';
              const safeCategory =
                payload.category.trim().length >= 2 ? payload.category.trim().slice(0, 50) : 'Électricité';
              const safeTitle =
                payload.title.trim().length >= 2
                  ? payload.title.trim().slice(0, 120)
                  : `Démonstration ${safeCategory} · ${safeCity}`;
              const summaryText = payload.summary.trim().slice(0, 1500);
              const caption = summaryText ? `${safeTitle}\n${summaryText}` : safeTitle;

              const createdPost = await createSupabasePost({
                userId: payload.authorUid,
                caption,
                mediaUrl: sanitizeMediaUrl(videoUrl).slice(0, 1000),
                mediaType: 'video',
              });
              await refreshSupabasePosts();
              if (followersRef.current.length > 0) {
                const authorName =
                  (userAccountRef.current?.displayName || currentUserRef.current?.displayName || 'Membre FJ')
                    .trim()
                    .slice(0, 80);
                const authorAvatarUrl = (
                  userAccountRef.current?.avatarUrl ||
                  currentUserRef.current?.photoURL ||
                  ''
                ).slice(0, 1000);
                const followerUids = followersRef.current.map((f) => f.followerUid);
                const postId = createdPost?.id || '';
                const notifTitle = `Nouvelle vidéo de ${authorName}`;
                await notifyFollowersAboutActivity({
                  followerUids,
                  senderUid: payload.authorUid,
                  senderName: authorName,
                  senderAvatarUrl: authorAvatarUrl,
                  type: 'publication',
                  title: notifTitle,
                  body: safeTitle,
                  contextTitle: `${safeCategory} · ${safeCity}`,
                  relatedId: postId,
                });
                dispatchBulkBackgroundPushNotifications(
                  currentUserRef.current,
                  followerUids.map((recipientUid) => ({
                    recipientUid,
                    type: 'publication',
                    title: notifTitle,
                    body: safeTitle.slice(0, 220),
                    relatedId: postId,
                    senderName: authorName,
                    url: postId ? `/?tab=videos&video=${encodeURIComponent(postId)}` : '/?tab=videos',
                  }))
                );
              }

              await deleteBgPublishJob(taskId);

              updatePublishTask(taskId, (t) => ({
                ...t,
                percent: 100,
                state: 'done',
                statusText: 'Vidéo publiée !',
                cancelFn: undefined,
              }));
              showToast('Votre vidéo de démonstration a été publiée !');
              triggerPostPublishScreen({
                kind: 'post',
                title: safeTitle,
                subtitle: `Votre vidéo (${safeCategory} · ${safeCity}) est visible dans le fil.`,
              });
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
      refreshSupabasePosts,
      schedulePublishTaskDismiss,
      showToast,
      triggerPostPublishScreen,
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
      const customTitle = (payload.title || '').trim().slice(0, VALIDATION_LIMITS.STORY_TITLE_MAX);
      const rawCaption = (payload.caption || '').trim().slice(0, VALIDATION_LIMITS.STORY_CAPTION_MAX);
      const safeCaption = rawCaption;
      const safeTitle =
        customTitle.length >= 2
          ? customTitle
          : rawCaption
            ? rawCaption.slice(0, 60)
            : `Statut ${safeCategory}`;
      const safeAccentColor = (payload.accentColor || '#2563EB').trim().slice(0, 20) || '#2563EB';
      const safeWhatsappPhone = (payload.whatsappPhone || '').trim().slice(0, VALIDATION_LIMITS.PHONE_MAX);

      const durationSeconds = payload.preparedVideo
        ? Math.min(MAX_VIDEO_DURATION_SECONDS, Math.max(1, Math.round(payload.preparedVideo.durationSeconds)))
        : 0;

      const initialSnap =
        payload.preuploadController && !payload.preuploadController.isAborted()
          ? payload.preuploadController.getSnapshot()
          : {
              percent: 0,
              status: payload.preparedVideo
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

      const preupload = payload.preuploadController;
      const preuploadResult =
        preupload && !preupload.isAborted() ? preupload.getResult() : null;
      const immediateUnsubscribe =
        preupload && !preupload.isAborted() ? preupload.subscribe(onProgress, onStatus) : null;

      void (async () => {
        try {
          const freshToken =
            (await supabase.auth
              .getSession()
              .then(({ data }) => data.session?.access_token || '')
              .catch(() => '')) || '';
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
            idToken: freshToken,
            videoBlob: preuploadResult ? null : payload.preparedVideo?.videoBlob || null,
            videoMimeType: payload.preparedVideo?.videoMimeType || 'video/mp4',
            thumbnailBlob: preuploadResult ? null : payload.preparedVideo?.thumbnailBlob || null,
            thumbnailMimeType: payload.preparedVideo?.thumbnailMimeType || 'image/jpeg',
            imageBlob: payload.preparedImage?.blob || null,
            imageMimeType: payload.preparedImage?.mimeType || 'image/webp',
            uploadedVideoUrl: preuploadResult ? preuploadResult.videoUrl : '',
            uploadedThumbnailUrl: preuploadResult ? preuploadResult.thumbnailUrl : '',
            uploadedImageUrl: '',
            durationSeconds: resolvedDurationSeconds,
            payload: {
              authorUid: payload.authorUid,
              authorName: safeAuthorName,
              authorAvatarUrl: safeAuthorAvatarUrl,
              whatsappPhone: safeWhatsappPhone,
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

              if (payload.preparedImage) {
                mediaType = 'image';
                mediaUrl =
                  latest?.uploadedImageUrl ||
                  (await uploadCompressedMedia(
                    payload.preparedImage.blob,
                    payload.preparedImage.mimeType,
                    onProgress,
                    onStatus,
                    abortController.signal,
                    'statuts',
                    `${docId}.webp`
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
                        abortController.signal,
                        MAX_VIDEO_DURATION_SECONDS,
                        'statuts',
                        `${docId}.mp4`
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
                      abortController.signal,
                      MAX_VIDEO_DURATION_SECONDS,
                      'statuts',
                      `${docId}.mp4`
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

              const createdStatut = await createSupabaseStatut({
                userId: payload.authorUid,
                mediaUrl: mediaType === 'text' ? '' : sanitizeMediaUrl(mediaUrl).slice(0, 1000),
                mediaType,
                caption: safeCaption,
                title: customTitle,
                city: safeCity,
                category: safeCategory,
                accentColor: safeAccentColor,
                whatsappPhone: safeWhatsappPhone,
              });
              if (createdStatut) {
                seenStatutIdsRef.current.add(createdStatut.id);
                setRemoteStories((prev) => [
                  createdStatut,
                  ...prev.filter((s) => s.id !== createdStatut.id),
                ]);
              }
              await refreshSupabaseStatuts();
              if (followersRef.current.length > 0) {
                const followerUids = followersRef.current.map((f) => f.followerUid);
                const statutRefId = createdStatut?.authorUid || createdStatut?.id || '';
                const notifTitle = `Nouveau statut de ${safeAuthorName}`;
                const notifBody = safeCaption || safeTitle;
                await notifyFollowersAboutActivity({
                  followerUids,
                  senderUid: payload.authorUid,
                  senderName: safeAuthorName,
                  senderAvatarUrl: safeAuthorAvatarUrl,
                  type: 'statut',
                  title: notifTitle,
                  body: notifBody,
                  contextTitle: `${safeCategory} · ${safeCity}`,
                  relatedId: statutRefId,
                });
                dispatchBulkBackgroundPushNotifications(
                  currentUserRef.current,
                  followerUids.map((recipientUid) => ({
                    recipientUid,
                    type: 'statut',
                    title: notifTitle,
                    body: notifBody.slice(0, 220),
                    relatedId: statutRefId,
                    senderName: safeAuthorName,
                    url: '/?tab=videos',
                  }))
                );
              }

              await deleteBgPublishJob(taskId);

              updatePublishTask(taskId, (t) => ({
                ...t,
                percent: 100,
                state: 'done',
                statusText: 'Statut publié (24 h) !',
                cancelFn: undefined,
              }));
              showToast('Votre statut a été publié (visible pendant 24 h).');
              triggerPostPublishScreen({
                kind: 'statut',
                title: safeTitle,
                subtitle: `Votre statut (${safeCategory} · ${safeCity}) reste visible pendant 24 heures.`,
              });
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
      refreshSupabaseStatuts,
      schedulePublishTaskDismiss,
      showToast,
      triggerPostPublishScreen,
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
  useBackHandler(profileTarget !== null, () => setProfileTarget(null));
  useBackHandler(bookingTarget !== null, () => setBookingTarget(null));
  useBackHandler(urgentDispatchOpen, () => setUrgentDispatchOpen(false));
  useBackHandler(chatTarget !== null, () => setChatTarget(null));
  useBackHandler(notificationsOpen, () => setNotificationsOpen(false));
  useBackHandler(lightboxState !== null, () => setLightboxState(null));
  useBackHandler(postPublishData !== null, () => setPostPublishData(null));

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
      openUserProfile({ uid: found.uid, technician: found });
      setRequestedTechId(null);
    } else if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestedTechId)) {
      openUserProfile({ uid: requestedTechId });
      setRequestedTechId(null);
    } else {
      setRequestedTechId(null);
      showToast('Profil technicien introuvable ou retiré.');
    }
  }, [requestedTechId, techniciansLoading, remoteTechnicians, openUserProfile, showToast]);

  useEffect(() => {
    if (!requestedVideoId) return;
    if (remoteVideos.some((v) => v.id === requestedVideoId) || sharedExtraVideo?.id === requestedVideoId) {
      return;
    }
    let active = true;
    void (async () => {
      try {
        const post = await fetchSupabasePostById(requestedVideoId);
        if (!active) return;
        if (!post) {
          setRequestedVideoId(null);
          showToast('Vidéo introuvable ou retirée.');
          return;
        }
        setSharedExtraVideo(post);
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

  // Startup cleanup of legacy pre-Supabase cache, online/offline listeners & Supabase Google Auth
  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_CACHED_TECHNICIANS_KEY);
    } catch {
      // ignore storage errors
    }

    let active = true;
    setServerReachable(typeof navigator !== 'undefined' ? navigator.onLine : true);
    const handleOnline = () => {
      setIsOnline(true);
      setServerReachable(true);
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    void supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return;
      const mapped = mapSupabaseUser(session?.user ?? null);
      setCurrentUser(mapped);
      setAuthReady(true);
      if (session?.user) {
        void upsertUserProfile(session.user);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      const mapped = mapSupabaseUser(session?.user ?? null);
      setCurrentUser(mapped);
      setAuthReady(true);
      if (session?.user) {
        void upsertUserProfile(session.user);
      }
    });

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      subscription.unsubscribe();
    };
  }, []);

  // Supabase Realtime feed (posts & active 24h statuts)
  useEffect(() => {
    void refreshSupabaseStatuts();
    const channel = supabase
      .channel('fj-realtime-feed')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'posts' },
        () => {
          void refreshSupabasePosts();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'statuts' },
        () => {
          void refreshSupabaseStatuts();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [refreshSupabasePosts, refreshSupabaseStatuts]);

  // Public Supabase listeners (reviews, shops, likes, comments)
  useEffect(() => {
    let active = true;

    const loadPublicSupabase = async () => {
      try {
        const [r, s, l, c] = await Promise.all([
          fetchSupabaseReviews(undefined, 100),
          fetchSupabaseShops(100),
          fetchSupabaseVideoLikes(400),
          fetchSupabaseVideoComments(undefined, 150),
        ]);
        if (!active) return;
        setReviews(r);
        setRemoteShops(s);
        setVideoLikes(l);
        setVideoComments(c);
        setServerReachable(true);
      } catch {
        // Keep existing state on transient errors
      }
    };

    void loadPublicSupabase();

    const handleSync = (event: Event) => {
      const scope = (event as CustomEvent<{ scope?: string }>).detail?.scope;
      if (
        !scope ||
        scope === 'reviews' ||
        scope === 'shops' ||
        scope === 'video_likes' ||
        scope === 'video_comments'
      ) {
        void loadPublicSupabase();
      }
    };
    window.addEventListener(SUPABASE_SYNC_EVENT, handleSync);

    const publicChannel = supabase
      .channel('fj-public-collections')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reviews' }, () => {
        void loadPublicSupabase();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shops' }, () => {
        void loadPublicSupabase();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'video_likes' }, () => {
        void loadPublicSupabase();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'video_comments' }, () => {
        void loadPublicSupabase();
      })
      .subscribe();

    return () => {
      active = false;
      window.removeEventListener(SUPABASE_SYNC_EVENT, handleSync);
      void supabase.removeChannel(publicChannel);
    };
  }, []);

  useEffect(() => {
    setTechniciansLimit(24);
  }, [selectedCity]);

  // Paginated & city-scoped Supabase listener for technicians
  useEffect(() => {
    let active = true;
    const isAllCities = selectedCity === 'Toutes les villes';

    const loadSupabaseTechs = async () => {
      try {
        const items = await fetchSupabaseTechnicians(selectedCity, techniciansLimit);
        if (!active) return;
        setRemoteTechnicians(items);
        setServerReachable(true);
        if (isAllCities) {
          try {
            if (items.length > 0) {
              localStorage.setItem(CACHED_TECHNICIANS_KEY, JSON.stringify(items.slice(0, 24)));
            } else {
              localStorage.removeItem(CACHED_TECHNICIANS_KEY);
            }
          } catch {
            // ignore storage quota errors
          }
        }
        setHasMoreTechnicians(items.length >= techniciansLimit);
      } catch {
        if (active && typeof navigator !== 'undefined' && !navigator.onLine) {
          setServerReachable(false);
        }
      } finally {
        if (active) {
          setTechniciansLoading(false);
          setLoadingMoreTechnicians(false);
        }
      }
    };

    void loadSupabaseTechs();

    const handleSync = (event: Event) => {
      const scope = (event as CustomEvent<{ scope?: string }>).detail?.scope;
      if (!scope || scope === 'technicians') {
        void loadSupabaseTechs();
      }
    };
    window.addEventListener(SUPABASE_SYNC_EVENT, handleSync);

    const techChannel = supabase
      .channel(`fj-technicians-${selectedCity}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'technicians' }, () => {
        void loadSupabaseTechs();
      })
      .subscribe();

    return () => {
      active = false;
      window.removeEventListener(SUPABASE_SYNC_EVENT, handleSync);
      void supabase.removeChannel(techChannel);
    };
  }, [techniciansLimit, selectedCity]);

  // Paginated public Supabase listener for boutique articles
  useEffect(() => {
    let active = true;

    const loadSupabaseProducts = async () => {
      try {
        const items = await fetchSupabaseBoutiqueItems(boutiqueLimit);
        if (!active) return;
        setRemoteProducts(items);
        setHasMoreProducts(items.length >= boutiqueLimit);

        if (!boutiqueHydratedRef.current) {
          for (const prod of items) {
            seenBoutiqueIdsRef.current.add(prod.id);
          }
          boutiqueHydratedRef.current = true;
          return;
        }

        const myUid = currentUserRef.current?.uid || '';
        const unseen = items.filter(
          (prod) => !seenBoutiqueIdsRef.current.has(prod.id) && prod.ownerUid !== myUid
        );
        for (const prod of items) {
          seenBoutiqueIdsRef.current.add(prod.id);
        }
        if (unseen.length > 0) {
          const newest = unseen[0];
          pushLiveFeedNotification({
            id: `live-product-${newest.id}`,
            recipientUid: myUid || 'guest',
            senderUid: newest.ownerUid || '',
            senderName: newest.shopName || newest.ownerName || 'Boutique FJ',
            senderAvatarUrl: newest.shopLogoUrl || newest.ownerAvatarUrl || '',
            type: 'publication',
            title: `Nouvel article : ${newest.title}`,
            body: `${newest.priceFcfa.toLocaleString('fr-FR')} FCFA · ${newest.stockCity || 'Cameroun'}`,
            contextTitle: `Boutique · ${newest.category}`,
            relatedId: '',
            read: false,
            createdAt: Date.now(),
          });
        }
      } catch {
        // Keep existing state on transient errors
      } finally {
        if (active) setLoadingMoreProducts(false);
      }
    };

    void loadSupabaseProducts();

    const handleSync = (event: Event) => {
      const scope = (event as CustomEvent<{ scope?: string }>).detail?.scope;
      if (!scope || scope === 'boutique_items') {
        void loadSupabaseProducts();
      }
    };
    window.addEventListener(SUPABASE_SYNC_EVENT, handleSync);

    const boutiqueChannel = supabase
      .channel('fj-boutique-items')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'boutique_items' }, () => {
        void loadSupabaseProducts();
      })
      .subscribe();

    return () => {
      active = false;
      window.removeEventListener(SUPABASE_SYNC_EVENT, handleSync);
      void supabase.removeChannel(boutiqueChannel);
    };
  }, [boutiqueLimit]);

  // Paginated public Supabase listener for partner companies
  useEffect(() => {
    let active = true;

    const loadSupabaseCompanies = async () => {
      try {
        const items = await fetchSupabaseCompanies(companiesLimit);
        if (!active) return;
        setRemoteCompanies(items);
        setHasMoreCompanies(items.length >= companiesLimit);
      } catch {
        // Keep existing state on transient errors
      } finally {
        if (active) setLoadingMoreCompanies(false);
      }
    };

    void loadSupabaseCompanies();

    const handleSync = (event: Event) => {
      const scope = (event as CustomEvent<{ scope?: string }>).detail?.scope;
      if (!scope || scope === 'companies') {
        void loadSupabaseCompanies();
      }
    };
    window.addEventListener(SUPABASE_SYNC_EVENT, handleSync);

    const companiesChannel = supabase
      .channel('fj-companies')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'companies' }, () => {
        void loadSupabaseCompanies();
      })
      .subscribe();

    return () => {
      active = false;
      window.removeEventListener(SUPABASE_SYNC_EVENT, handleSync);
      void supabase.removeChannel(companiesChannel);
    };
  }, [companiesLimit]);

  // Paginated Supabase loader for posts
  useEffect(() => {
    void refreshSupabasePosts(videosLimit);
  }, [videosLimit, refreshSupabasePosts]);

  // Private authenticated user listeners (Supabase + Realtime + sync events)
  useEffect(() => {
    if (!authReady) return;
    if (!currentUser) {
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
      setNotificationsHydratedState(true);
      setNotificationsOpen(false);
      setLiveAlertNotification(null);
      setOnboardingMode('none');
      setUserProfileHydrated(true);
      return;
    }

    setNotificationsHydratedState(false);
    setUserProfileHydrated(false);

    let active = true;
    const uid = currentUser.uid;
    setUserAccount((prev) =>
      prev && prev.uid === uid
        ? prev
        : {
            uid,
            displayName:
              currentUser.displayName || currentUser.email?.split('@')[0] || 'Membre FJ',
            email: currentUser.email || '',
            phone: '',
            city: 'Bertoua',
            accountType: 'client',
            avatarUrl: currentUser.photoURL || '',
          }
    );

    let notificationsHydrated = false;
    const seenNotificationIds = new Set<string>();

    const refreshUserCollections = async () => {
      try {
        const [
          profile,
          ownTech,
          myLikes,
          followData,
          reqData,
          orderItems,
          quoteItems,
          messageItems,
          notifItems,
          favoriteItems,
          ownCompanyRes,
        ] = await Promise.all([
          fetchMySupabaseProfile(uid),
          fetchMySupabaseTechnician(uid),
          fetchMySupabaseVideoLikes(uid),
          fetchMySupabaseFollows(uid),
          fetchMySupabaseServiceRequests(uid),
          fetchMySupabaseOrders(uid),
          fetchMySupabaseQuotes(uid),
          fetchMySupabaseFjMessages(uid),
          fetchMySupabaseNotifications(uid),
          fetchMySupabaseFavorites(uid),
          supabase.from('companies').select('id').eq('owner_uid', uid).limit(1),
        ]);

        if (!active) return;

        if (profile) {
          setUserAccount(profile);
        }
        setOwnTechnicianProfile(ownTech);
        setMyVideoLikes(myLikes);
        setFollows(followData.follows);
        setFollowers(followData.followers);
        setSentRequests(reqData.sent);
        setReceivedRequests(reqData.received);
        setOrders(orderItems);
        setQuotes(quoteItems);
        setFjMessages(messageItems);

        const sortedNotifs = [...notifItems].sort(
          (a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt)
        );
        setNotifications(sortedNotifs);

        if (notificationsHydrated) {
          const newlyAdded = sortedNotifs.filter(
            (item) => !item.read && !seenNotificationIds.has(item.id)
          );
          if (newlyAdded.length > 0) {
            triggerIncomingNotificationAlert(newlyAdded[0]);
          }
        }
        seenNotificationIds.clear();
        for (const item of sortedNotifs) {
          seenNotificationIds.add(item.id);
        }
        notificationsHydrated = true;
        setNotificationsHydratedState(true);

        setFavorites(favoriteItems);

        // Determine post-login onboarding step cleanly
        const hasTechProfile = Boolean(ownTech);
        const hasCompanyListing = Boolean(
          Array.isArray(ownCompanyRes?.data) && ownCompanyRes.data.length > 0
        );
        const pendingRole = getPendingOnboardingRole();
        const doneBefore = hasCompletedOnboarding(uid);

        if (pendingRole === 'technician') {
          if (hasTechProfile) {
            markOnboardingCompleted(uid);
            setOnboardingMode('none');
          } else {
            setSelectedOnboardingRole('technician');
            setOnboardingMode('technician');
          }
        } else if (pendingRole === 'company') {
          if (hasCompanyListing) {
            markOnboardingCompleted(uid);
            setOnboardingMode('none');
          } else {
            setSelectedOnboardingRole('company');
            setOnboardingMode('company');
          }
        } else if (pendingRole === 'vendor') {
          markOnboardingCompleted(uid);
          setOnboardingMode('none');
          setRouteView({ kind: 'tab', tab: 'boutique' });
          showToast('Bienvenue ! Créez votre boutique pour vendre en FCFA.');
        } else if (pendingRole === 'client') {
          markOnboardingCompleted(uid);
          setOnboardingMode('none');
        } else if (
          doneBefore ||
          hasTechProfile ||
          hasCompanyListing ||
          Boolean(profile?.phone) ||
          profile?.accountType === 'technician'
        ) {
          markOnboardingCompleted(uid);
          setOnboardingMode('none');
        } else {
          setOnboardingMode('role');
        }
      } catch (err) {
        console.warn('Supabase user collections sync error:', err);
      } finally {
        if (active) {
          setUserProfileHydrated(true);
        }
      }
    };

    void refreshUserCollections();

    const handleSyncEvent = () => {
      void refreshUserCollections();
    };
    window.addEventListener(SUPABASE_SYNC_EVENT, handleSyncEvent);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshUserCollections();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    void currentUser
      .getIdToken()
      .then((token) => {
        if (token && active) {
          void supabase.realtime.setAuth(token);
        }
      })
      .catch(() => {});

    const userChannel = supabase
      .channel(`fj-user-private-${uid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles', filter: `id=eq.${uid}` }, () => {
        void refreshUserCollections();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'technicians', filter: `uid=eq.${uid}` }, () => {
        void refreshUserCollections();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'service_requests' }, () => {
        void refreshUserCollections();
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `recipient_uid=eq.${uid}` },
        () => {
          void refreshUserCollections();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'fj_messages', filter: `recipient_uid=eq.${uid}` },
        () => {
          void refreshUserCollections();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'fj_messages', filter: `sender_uid=eq.${uid}` },
        () => {
          void refreshUserCollections();
        }
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'follows' }, () => {
        void refreshUserCollections();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'favorites', filter: `user_uid=eq.${uid}` }, () => {
        void refreshUserCollections();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `buyer_uid=eq.${uid}` }, () => {
        void refreshUserCollections();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'quotes', filter: `client_uid=eq.${uid}` }, () => {
        void refreshUserCollections();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'video_likes', filter: `user_uid=eq.${uid}` }, () => {
        void refreshUserCollections();
      })
      .subscribe();

    const fallbackPollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshUserCollections();
      }
    }, 12_000);

    return () => {
      active = false;
      window.clearInterval(fallbackPollTimer);
      window.removeEventListener(SUPABASE_SYNC_EVENT, handleSyncEvent);
      document.removeEventListener('visibilitychange', handleVisibility);
      void supabase.removeChannel(userChannel);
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
    currentUserRef.current = currentUser;
    userAccountRef.current = userAccount;
    followersRef.current = followers;
    followedIdsRef.current = followedIds;
  }, [currentUser, userAccount, followers, followedIds]);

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
      void deleteSupabaseStatut(story.id)
        .then(() => refreshSupabaseStatuts())
        .catch(() => {
          cleanedExpiredStoryIdsRef.current.delete(story.id);
        });
    }
  }, [remoteStories, currentUser, storyNowMs, refreshSupabaseStatuts]);

  const activeStories = useMemo(
    () => remoteStories.filter((s) => !isStoryExpired(s.createdAt, storyNowMs)),
    [remoteStories, storyNowMs]
  );

  const storyGroups = useMemo<StoryGroup[]>(() => {
    const techMap = new Map<string, TechnicianProfile>();
    for (const t of allTechnicians) {
      techMap.set(t.uid, t);
    }
    const myUidLower = (currentUser?.uid || '').trim().toLowerCase();
    const byAuthor = new Map<string, StoryGroup>();
    for (const story of activeStories) {
      const authorKey = (story.authorUid || '').trim();
      const existing = byAuthor.get(authorKey);
      if (existing) {
        existing.stories.push(story);
        if (story.whatsappPhone && !existing.whatsappPhone) {
          existing.whatsappPhone = story.whatsappPhone;
        }
      } else {
        const matchedTech = techMap.get(authorKey);
        byAuthor.set(authorKey, {
          authorUid: authorKey,
          authorName: story.authorName,
          authorAvatarUrl: story.authorAvatarUrl || matchedTech?.avatarUrl,
          whatsappPhone: story.whatsappPhone || matchedTech?.whatsappPhone,
          stories: [story],
        });
      }
    }

    const groups = Array.from(byAuthor.values()).map((g) => {
      const sortedStories = [...g.stories].sort(
        (a, b) =>
          (getStoryCreatedMillis(a.createdAt) ?? 0) -
          (getStoryCreatedMillis(b.createdAt) ?? 0)
      );
      const latestStoryPhone = [...sortedStories]
        .reverse()
        .find((s) => Boolean(s.whatsappPhone))?.whatsappPhone;
      return {
        ...g,
        whatsappPhone: latestStoryPhone || g.whatsappPhone,
        stories: sortedStories,
      };
    });

    groups.sort((a, b) => {
      const aIsMine = Boolean(myUidLower && a.authorUid.trim().toLowerCase() === myUidLower);
      const bIsMine = Boolean(myUidLower && b.authorUid.trim().toLowerCase() === myUidLower);
      if (aIsMine !== bIsMine) return aIsMine ? -1 : 1;

      const aHasUnseen = a.stories.some((s) => !seenStoryIds.has(s.id));
      const bHasUnseen = b.stories.some((s) => !seenStoryIds.has(s.id));
      if (aHasUnseen !== bHasUnseen) return aHasUnseen ? -1 : 1;

      const aLatest = getStoryCreatedMillis(a.stories[a.stories.length - 1]?.createdAt) ?? 0;
      const bLatest = getStoryCreatedMillis(b.stories[b.stories.length - 1]?.createdAt) ?? 0;
      return bLatest - aLatest;
    });

    return groups;
  }, [activeStories, allTechnicians, currentUser, seenStoryIds]);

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

  const handleAuthWithProvider = useCallback(async (provider: OAuthProviderId) => {
    try {
      const user =
        provider === 'apple' ? await signInWithApple() : await signInWithGoogle();
      if (user) {
        showToast(`Bienvenue, ${user.displayName || 'membre FJ Cameroun'} !`);
      }
    } catch (error) {
      console.error(`${provider} Sign-In error:`, error);
      showToast(formatOAuthErrorMessage(provider, error));
    }
  }, []);

  const handleAuth = useCallback(async () => {
    setAuthModalOpen(true);
  }, []);

  const handlePrepareTutorialStep = useCallback((stepId: GuidedTutorialStepId) => {
    const tabByStep: Record<GuidedTutorialStepId, TabId | null> = {
      accueil: 'accueil',
      'publish-media': 'videos',
      'publish-story': 'videos',
      'publish-shop': 'boutique',
      'publish-company': 'entreprises',
      'publish-technician': 'compte',
      notifications: null,
    };
    const nextTab = tabByStep[stepId];
    if (nextTab) {
      setRouteView({ kind: 'tab', tab: nextTab });
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const handleTutorialStepAction = useCallback((stepId: GuidedTutorialStepId) => {
    if (stepId === 'notifications') {
      setNotificationsOpen(true);
    }
  }, []);

  const handleCloseGuidedTutorial = useCallback(() => {
    setGuidedTutorialOpen(false);
    setRouteView({ kind: 'tab', tab: 'accueil' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleSignOut = async () => {
    setPendingOnboardingRole(null);
    await signOutUser();
    setCurrentUser(null);
    setOnboardingMode('none');
    setGuidedTutorialOpen(false);
    showToast('Vous êtes déconnecté.');
  };

  const handleGateSignIn = useCallback(
    async (provider: OAuthProviderId, role: OnboardingRole) => {
      setSelectedOnboardingRole(role);
      setPendingOnboardingRole(role);
      try {
        const user =
          provider === 'apple' ? await signInWithApple() : await signInWithGoogle();
        if (user) {
          showToast(`Bienvenue, ${user.displayName || 'membre FJ Cameroun'} !`);
        }
      } catch (error) {
        setPendingOnboardingRole(null);
        throw new Error(formatOAuthErrorMessage(provider, error));
      }
    },
    []
  );

  const handleConfirmOnboardingRole = useCallback(
    async (role: OnboardingRole) => {
      if (!currentUser) return;
      setSelectedOnboardingRole(role);
      if (role === 'technician') {
        setPendingOnboardingRole('technician');
        setOnboardingMode('technician');
        return;
      }
      if (role === 'company') {
        setPendingOnboardingRole('company');
        setOnboardingMode('company');
        return;
      }
      markOnboardingCompleted(currentUser.uid);
      setOnboardingMode('none');
      if (role === 'vendor') {
        setRouteView({ kind: 'tab', tab: 'boutique' });
        showToast('Bienvenue ! Créez votre boutique pour vendre en FCFA.');
      } else {
        setRouteView({ kind: 'tab', tab: 'accueil' });
        showToast(`Bienvenue, ${currentUser.displayName || 'membre FJ Cameroun'} !`);
      }
    },
    [currentUser]
  );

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
      const outcome = await toggleSupabaseFollow({
        followerUid: currentUser.uid,
        targetTechId,
        targetName: targetName.slice(0, 80),
        followerName,
        followerAvatarUrl,
        targetAvatarUrl: resolvedTargetAvatar,
        existingId: existing?.id,
      });
      if (outcome === 'removed') {
        showToast(`Désabonné de ${targetName}.`);
      } else {
        showToast(`Vous suivez maintenant ${targetName}.`);
        dispatchBackgroundPushNotification(currentUser, {
          recipientUid: targetTechId,
          type: 'follow',
          title: `${followerName} s'est abonné(e) à vous`,
          body: 'Vous avez un nouvel abonné sur FJ Cameroun.',
          relatedId: followDocId,
          senderName: followerName,
          url: '/?tab=compte&subtab=community',
        });
      }
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : 'Impossible de mettre à jour votre abonnement pour le moment.'
      );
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
      const outcome = await toggleSupabaseFavorite({
        userUid: currentUser.uid,
        tech,
        existingId: existing?.id,
      });
      if (outcome === 'removed') {
        showToast(`${tech.name} retiré de vos favoris.`);
      } else {
        showToast(`${tech.name} ajouté à vos favoris !`);
      }
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : 'Impossible de mettre à jour vos favoris pour le moment.'
      );
    }
  };

  const handleToggleVideoLike = async (videoId: string) => {
    if (!currentUser) {
      await handleAuth();
      return;
    }
    const existing =
      myVideoLikes.find((l) => l.videoId === videoId && l.userUid === currentUser.uid) ||
      videoLikes.find((l) => l.videoId === videoId && l.userUid === currentUser.uid);
    const targetVideo = remoteVideos.find((v) => v.id === videoId);
    const likerName = (userAccount?.displayName || currentUser.displayName || 'Membre FJ')
      .trim()
      .slice(0, 80);
    const likerAvatarUrl = (userAccount?.avatarUrl || currentUser.photoURL || '').slice(0, 1000);
    try {
      const outcome = await toggleSupabaseVideoLike({
        videoId,
        userUid: currentUser.uid,
        existingId: existing?.id,
        videoAuthorUid: targetVideo?.authorUid,
        likerName,
        likerAvatarUrl,
        videoTitle: targetVideo?.title,
      });
      if (outcome === 'added' && targetVideo?.authorUid && targetVideo.authorUid !== currentUser.uid) {
        dispatchBackgroundPushNotification(currentUser, {
          recipientUid: targetVideo.authorUid,
          type: 'like',
          title: `${likerName} aime votre publication`,
          body: targetVideo.title || 'Votre publication a reçu un J’aime.',
          relatedId: videoId,
          senderName: likerName,
          url: `/?tab=videos&video=${encodeURIComponent(videoId)}`,
        });
      }
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Impossible d'enregistrer votre J'aime."
      );
    }
  };

  const handleRecordVideoView = useCallback(async (_videoId: string) => {
    // Video views are tracked in-session; legacy Firestore counter writes removed
  }, []);

  const handleRecordVideoShare = useCallback(async (_videoId: string) => {
    // Video shares are tracked via share intent; legacy Firestore counter writes removed
  }, []);

  const allNotifications = useMemo(() => {
    const merged = new Map<string, AppNotification>();
    for (const item of liveFeedNotifications) {
      merged.set(item.id, item);
    }
    for (const item of notifications) {
      merged.set(item.id, item);
    }
    return Array.from(merged.values()).sort(
      (a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt)
    );
  }, [liveFeedNotifications, notifications]);

  const unreadNotificationsCount = useMemo(
    () => allNotifications.filter((n) => !n.read).length,
    [allNotifications]
  );

  useEffect(() => {
    if (!authReady || !notificationsHydratedState) return;
    void syncAppIconBadge(unreadNotificationsCount);
  }, [authReady, notificationsHydratedState, unreadNotificationsCount]);

  useEffect(() => {
    if (!authReady || !notificationsHydratedState || typeof document === 'undefined') return;
    const handleVisibilityBadgeSync = () => {
      if (document.visibilityState === 'hidden' && unreadNotificationsCount > 0) {
        void syncAppIconBadge(unreadNotificationsCount, { ensureOsBadge: true });
      } else if (document.visibilityState === 'visible') {
        void syncAppIconBadge(unreadNotificationsCount);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityBadgeSync);
    window.addEventListener('pagehide', handleVisibilityBadgeSync);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityBadgeSync);
      window.removeEventListener('pagehide', handleVisibilityBadgeSync);
    };
  }, [authReady, notificationsHydratedState, unreadNotificationsCount]);

  const markNotificationRead = useCallback(
    async (notificationId: string) => {
      if (notificationId.startsWith('live-')) {
        setLiveFeedNotifications((prev) => {
          const next = prev.map((n) => (n.id === notificationId ? { ...n, read: true } : n));
          try {
            localStorage.setItem(LIVE_FEED_NOTIFS_KEY, JSON.stringify(next));
          } catch {
            // ignore storage errors
          }
          return next;
        });
        return;
      }
      if (!currentUser) return;
      setNotifications((prev) =>
        prev.map((n) => (n.id === notificationId ? { ...n, read: true } : n))
      );
      try {
        await markSupabaseNotificationRead(notificationId);
      } catch (err) {
        console.warn('Mark notification read error:', err);
      }
    },
    [currentUser]
  );

  const markAllNotificationsRead = useCallback(async () => {
    setLiveFeedNotifications((prev) => {
      const next = prev.map((n) => ({ ...n, read: true }));
      try {
        localStorage.setItem(LIVE_FEED_NOTIFS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
    if (!currentUser) return;
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    try {
      await markAllSupabaseNotificationsRead(unread.map((n) => n.id));
    } catch (err) {
      console.warn('Mark all notifications read error:', err);
    }
  }, [currentUser, notifications]);

  const deleteNotification = useCallback(
    async (notificationId: string) => {
      if (notificationId.startsWith('live-')) {
        setLiveFeedNotifications((prev) => {
          const next = prev.filter((n) => n.id !== notificationId);
          try {
            localStorage.setItem(LIVE_FEED_NOTIFS_KEY, JSON.stringify(next));
          } catch {
            // ignore storage errors
          }
          return next;
        });
        return;
      }
      if (!currentUser) return;
      setNotifications((prev) => prev.filter((n) => n.id !== notificationId));
      try {
        await deleteSupabaseNotification(notificationId);
      } catch (err) {
        console.warn('Delete notification error:', err);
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
        return;
      }

      if (
        notification.type === 'publication' ||
        notification.type === 'comment' ||
        notification.type === 'like'
      ) {
        if (notification.relatedId) {
          setRequestedVideoId(notification.relatedId);
          setActiveTab('videos');
        } else if (notification.contextTitle?.startsWith('Boutique')) {
          setActiveTab('boutique');
        } else {
          setActiveTab('videos');
        }
        return;
      }

      if (notification.type === 'statut') {
        setActiveTab('videos');
        if (notification.senderUid) {
          setActiveStoryAuthorUid(notification.senderUid);
        }
        return;
      }

      if (notification.type === 'follow') {
        if (notification.senderUid) {
          const followerTech = allTechnicians.find((t) => t.uid === notification.senderUid);
          openUserProfile({
            uid: notification.senderUid,
            name: notification.senderName,
            avatarUrl: notification.senderAvatarUrl,
            technician: followerTech,
          });
        } else {
          setAccountSubTab('community');
          setActiveTab('compte');
        }
        return;
      }

      if (notification.type === 'review') {
        setAccountSubTab('profile');
        setActiveTab('compte');
        return;
      }

      if (notification.type === 'order') {
        setAccountSubTab('orders');
        setActiveTab('compte');
        return;
      }

      setAccountSubTab('requests');
      setActiveTab('compte');
    },
    [allTechnicians, markNotificationRead, openUserProfile, setActiveTab]
  );

  // Auto-mark unread direct message notifications as read when opening that conversation
  useEffect(() => {
    if (!currentUser || !chatTarget) return;
    const matchingUnread = notifications.filter(
      (n) => !n.read && n.type === 'message' && n.senderUid === chatTarget.recipientUid
    );
    if (matchingUnread.length === 0) return;

    void markAllSupabaseNotificationsRead(matchingUnread.map((n) => n.id)).catch(() => {});
  }, [currentUser, chatTarget, notifications]);

  // Automatic notification authorization + push subscription + visit tracking right on app entry
  useEffect(() => {
    void recordAppVisitAndScheduleReengagement(currentUserRef.current).catch(() => {});

    if (!isNotificationPermissionSupported()) return;

    if (Notification.permission === 'granted') {
      void ensureWebPushSubscribed(currentUserRef.current, false).catch(() => {});
      return;
    }

    if (Notification.permission === 'denied') return;

    try {
      if (sessionStorage.getItem(AUTO_NOTIF_PROMPT_SESSION_KEY) === '1') {
        return;
      }
    } catch {
      // ignore storage errors
    }

    let cancelled = false;
    let cleanupListeners: (() => void) | null = null;

    const markPromptHandled = () => {
      try {
        sessionStorage.setItem(AUTO_NOTIF_PROMPT_SESSION_KEY, '1');
      } catch {
        // ignore storage errors
      }
    };

    const syncIfGranted = (perm: string) => {
      if (perm === 'granted' || perm === 'denied') {
        markPromptHandled();
      }
      if (perm === 'granted') {
        void ensureWebPushSubscribed(currentUserRef.current, false).catch(() => {});
        void recordAppVisitAndScheduleReengagement(currentUserRef.current, true).catch(() => {});
      }
    };

    const handleFirstGesture = () => {
      if (cleanupListeners) {
        cleanupListeners();
        cleanupListeners = null;
      }
      if (cancelled || Notification.permission !== 'default') return;
      void requestSystemNotificationPermission()
        .then((perm) => {
          if (cancelled) return;
          syncIfGranted(perm);
        })
        .catch(() => {});
    };

    // Mobile browsers (Android Chrome / Safari) ignore unprompted permission calls on load:
    // trigger cleanly on the user's very first tap/interaction so the system banner prompt actually appears.
    window.addEventListener('pointerdown', handleFirstGesture, { capture: true, once: true, passive: true });
    window.addEventListener('click', handleFirstGesture, { capture: true, once: true });
    window.addEventListener('touchend', handleFirstGesture, { capture: true, once: true, passive: true });
    window.addEventListener('keydown', handleFirstGesture, { capture: true, once: true });

    cleanupListeners = () => {
      window.removeEventListener('pointerdown', handleFirstGesture, true);
      window.removeEventListener('click', handleFirstGesture, true);
      window.removeEventListener('touchend', handleFirstGesture, true);
      window.removeEventListener('keydown', handleFirstGesture, true);
    };

    return () => {
      cancelled = true;
      if (cleanupListeners) {
        cleanupListeners();
        cleanupListeners = null;
      }
    };
  }, []);

  // Automatic silent system notification registration (visitors + authenticated users) & deep link handling
  useEffect(() => {
    if (!authReady) return;

    if (currentUser && pendingDeepLinkChatRef.current) {
      const pending = pendingDeepLinkChatRef.current;
      pendingDeepLinkChatRef.current = null;
      if (pending.uid !== currentUser.uid) {
        setChatTarget({
          recipientUid: pending.uid,
          recipientName: pending.name,
        });
      }
    }

    void recordAppVisitAndScheduleReengagement(currentUser).catch(() => {});

    if (!isNotificationPermissionSupported()) return;

    if (Notification.permission === 'granted') {
      void ensureWebPushSubscribed(currentUser, false).catch(() => {});
    }

    const handlePwaInstalled = () => {
      void recordAppVisitAndScheduleReengagement(currentUser, true).catch(() => {});
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && 'serviceWorker' in navigator) {
        const target = navigator.serviceWorker.controller;
        target?.postMessage({ type: 'CHECK_REENGAGEMENT' });
      }
    };

    window.addEventListener('fj-pwa-installed', handlePwaInstalled);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('fj-pwa-installed', handlePwaInstalled);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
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
      if (
        (notif.type === 'video_comment' ||
          notif.type === 'comment' ||
          notif.type === 'like' ||
          notif.type === 'publication') &&
        notif.relatedId
      ) {
        setRequestedVideoId(notif.relatedId);
        setActiveTab('videos');
        return;
      }
      if (notif.type === 'statut') {
        setActiveTab('videos');
        return;
      }
      if (notif.type === 'follow') {
        setAccountSubTab('community');
        setActiveTab('compte');
        return;
      }
      if (notif.type === 'summary') {
        setNotificationsOpen(true);
        return;
      }
      if (notif.type === 'reengagement') {
        setActiveTab('accueil');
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

  const isLegalRoute = routeView.kind === 'privacy' || routeView.kind === 'terms';

  if (isLegalRoute && (!currentUser || onboardingMode !== 'none')) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-gradient-to-b dark:from-[#0B1A36] dark:via-[#0F2043] dark:to-[#09152C] dark:text-white p-4 sm:p-6">
          <div className="max-w-4xl mx-auto">
            <Suspense
              fallback={
                <div className="py-24 flex justify-center">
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
          </div>
        </div>
      </MotionConfig>
    );
  }

  if (!authReady || (currentUser && !userProfileHydrated)) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="min-h-screen bg-slate-50 dark:bg-[#0B1A36] text-slate-900 dark:text-white flex flex-col items-center justify-center gap-4 p-6">
          <div className="w-12 h-12 rounded-2xl bg-[#2563EB] flex items-center justify-center shadow-lg shadow-blue-600/25">
            <HardHat className="w-6 h-6 text-white" />
          </div>
          <div
            className="w-7 h-7 rounded-full border-2 border-[#2563EB] border-t-transparent animate-spin"
            aria-label="Chargement..."
          />
        </div>
      </MotionConfig>
    );
  }

  if (!currentUser) {
    return (
      <MotionConfig reducedMotion="user">
        <AuthOnboardingGate
          mode="auth"
          currentUser={null}
          userAccount={null}
          selectedRole={selectedOnboardingRole}
          onSelectRole={setSelectedOnboardingRole}
          onSignIn={handleGateSignIn}
          onConfirmRole={handleConfirmOnboardingRole}
          onChangeMode={setOnboardingMode}
          onTechnicianCompleted={() => {}}
          onCompanyCompleted={() => {}}
          onSignOut={handleSignOut}
          onOpenLegal={openLegalPage}
        />
      </MotionConfig>
    );
  }

  if (onboardingMode !== 'none') {
    return (
      <MotionConfig reducedMotion="user">
        <AuthOnboardingGate
          mode={onboardingMode}
          currentUser={currentUser}
          userAccount={userAccount}
          selectedRole={selectedOnboardingRole}
          onSelectRole={setSelectedOnboardingRole}
          onSignIn={handleGateSignIn}
          onConfirmRole={handleConfirmOnboardingRole}
          onChangeMode={setOnboardingMode}
          onTechnicianCompleted={(savedAccount, savedTech) => {
            setUserAccount(savedAccount);
            setOwnTechnicianProfile(savedTech);
            markOnboardingCompleted(currentUser.uid);
            setOnboardingMode('none');
            setRouteView({ kind: 'tab', tab: 'accueil' });
            showToast('Votre fiche technicien est en ligne dans l’annuaire !');
          }}
          onCompanyCompleted={(savedAccount, savedCompany) => {
            setUserAccount(savedAccount);
            setRemoteCompanies((prev) => [
              savedCompany,
              ...prev.filter((c) => c.id !== savedCompany.id),
            ]);
            markOnboardingCompleted(currentUser.uid);
            setOnboardingMode('none');
            setRouteView({ kind: 'tab', tab: 'entreprises' });
            showToast('Votre entreprise est inscrite dans l’annuaire !');
          }}
          onSignOut={handleSignOut}
          onOpenLegal={openLegalPage}
        />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen overflow-x-hidden bg-slate-50 text-slate-900 dark:bg-gradient-to-b dark:from-[#0B1A36] dark:via-[#0F2043] dark:to-[#09152C] dark:text-white pb-24 md:pb-12 transition-colors duration-200">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0B1A36]/95 backdrop-blur-md border-b border-slate-200 dark:border-white/10 transition-colors">
        <div className="max-w-6xl mx-auto px-2.5 sm:px-4 lg:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4 lg:gap-6">
          {/* Brand */}
          <button
            type="button"
            onClick={() => setActiveTab('accueil')}
            className="flex items-center gap-2 sm:gap-3 text-left shrink-0 cursor-pointer"
          >
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#2563EB] flex items-center justify-center shadow-md shadow-blue-600/30">
              <HardHat className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
            </div>
            <div>
              <p className="font-display text-sm sm:text-base font-extrabold leading-none text-slate-900 dark:text-white">FJ</p>
              <p className="text-[10px] sm:text-[11px] font-bold tracking-wider text-blue-600 dark:text-[#4F9CF9] uppercase mt-0.5">
                CAMEROUN
              </p>
            </div>
          </button>

          {/* Desktop Navigation */}
          <nav aria-label="Navigation principale" className="hidden md:flex items-center gap-3 lg:gap-5">
            {navItems.map((item) => {
              const isActive = routeView.kind === 'tab' && activeTab === item.id;
              if (item.id === 'videos') {
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-tour={`nav-${item.id}`}
                    onClick={handlePlusFeedNavClick}
                    aria-label="Fil d'actualité et publication"
                    title="Fil d'actualité & Publier"
                    className={`w-9 h-9 lg:w-10 lg:h-10 rounded-full flex items-center justify-center text-white shadow-md transition-all cursor-pointer active:scale-95 ${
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
                  data-tour={`nav-${item.id}`}
                  onClick={() => setActiveTab(item.id)}
                  className={`relative text-xs lg:text-sm font-medium whitespace-nowrap shrink-0 pb-1.5 transition-colors cursor-pointer ${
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
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={toggleTheme}
              className="min-h-[36px] min-w-[36px] sm:min-h-[42px] sm:min-w-[42px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 dark:bg-[#152B56] dark:hover:bg-[#1B3569] dark:border-white/15 dark:text-amber-300 transition-colors cursor-pointer"
              aria-label={theme === 'dark' ? 'Passer au mode clair' : 'Passer au mode sombre'}
              title={theme === 'dark' ? 'Mode clair' : 'Mode sombre'}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 sm:w-5 sm:h-5" /> : <Moon className="w-4 h-4 sm:w-5 sm:h-5" />}
            </button>

            <button
              type="button"
              data-tour="nav-notifications"
              onClick={() => {
                setNotificationsOpen((open) => !open);
              }}
              className="relative min-h-[36px] min-w-[36px] sm:min-h-[42px] sm:min-w-[42px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 dark:bg-[#152B56] dark:hover:bg-[#1B3569] dark:border-white/15 dark:text-slate-100 transition-colors cursor-pointer"
              aria-label={
                unreadNotificationsCount > 0
                  ? `Notifications (${unreadNotificationsCount} non lues)`
                  : 'Notifications'
              }
              title="Notifications"
            >
              <Bell className="w-4 h-4 sm:w-5 sm:h-5" />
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
                className={`hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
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
                title="Mon compte"
                className="hidden sm:inline-flex items-center gap-2 px-2 xl:px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 dark:bg-[#152B56] dark:hover:bg-[#1B3569] dark:border-white/15 dark:text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <StoryAvatarVisual
                  name={userAccount?.displayName || currentUser.displayName || 'U'}
                  avatarUrl={userAccount?.avatarUrl || currentUser.photoURL || undefined}
                  size="xs"
                />
                <span className="hidden xl:inline">Mon compte</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleAuth}
                title="Connexion"
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 lg:px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Connexion</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="min-h-[36px] min-w-[36px] sm:min-h-[42px] sm:min-w-[42px] flex items-center justify-center rounded-xl text-blue-600 hover:bg-slate-100 dark:text-[#60A5FA] dark:hover:bg-white/10 transition-colors cursor-pointer"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-5 h-5 sm:w-6 sm:h-6" />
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
                    onClick={() => setUrgentDispatchOpen(true)}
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
                  {filteredTechnicians.flatMap(({ tech, proximityLabel }, techIdx) => {
                    const isFollowed = followedIds.has(tech.uid);
                    const isFav = favoriteTechIds.has(tech.uid);
                    const isOwnTech = Boolean(currentUser && currentUser.uid === tech.uid);
                    const isListDesktop = techViewMode === 'list';
                    const safeAvatar = sanitizeMediaUrl(tech.avatarUrl);
                    const safePhotos = (tech.mediaUrls || [])
                      .map(sanitizeMediaUrl)
                      .filter((url) => Boolean(url) && !brokenMediaUrls.has(url));
                    const waHref = buildWhatsAppUrl(
                      tech.whatsappPhone,
                      `Bonjour ${tech.name}, je vous contacte depuis FJ Cameroun pour un service de ${tech.specialty} à ${tech.city}.`
                    );
                    const cardNode = (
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
                                <button
                                  type="button"
                                  onClick={() => openUserProfile({ uid: tech.uid, technician: tech })}
                                  className="shrink-0 cursor-pointer hover:scale-105 transition-transform rounded-full"
                                  aria-label={`Ouvrir le profil de ${tech.name}`}
                                >
                                  <StoryAvatarVisual
                                    name={tech.name}
                                    avatarUrl={safeAvatar}
                                    variant={tech.avatarVariant}
                                    specialty={tech.specialty}
                                    size="md"
                                  />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openUserProfile({ uid: tech.uid, technician: tech })}
                                className="min-w-0 text-left cursor-pointer group"
                                aria-label={`Voir tout le profil de ${tech.name}`}
                              >
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <h3 className="text-base font-bold text-slate-900 dark:text-white truncate group-hover:text-blue-600 dark:group-hover:text-blue-300 transition-colors">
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
                              </button>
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
                                    onError={() => markMediaUrlBroken(safePhotos[0])}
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
                                    onError={() => markMediaUrlBroken(url)}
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
                              onClick={() => openUserProfile({ uid: tech.uid, technician: tech })}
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
                    if ((techIdx + 1) % 5 === 0) {
                      return [
                        cardNode,
                        <AdBanner
                          key={`ad-tech-${tech.id}`}
                          slotId={import.meta.env.VITE_ADSENSE_FEED_SLOT}
                          variant="feed"
                          className="col-span-full"
                        />,
                      ];
                    }
                    return [cardNode];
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
                onOpenProfile={openUserProfile}
                onProductPublished={(productTitle, shopName) =>
                  triggerPostPublishScreen({
                    kind: 'product',
                    title: productTitle,
                    subtitle: `Disponible dès maintenant dans la boutique « ${shopName} ».`,
                  })
                }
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
                onViewTechnician={(tech) => openUserProfile({ uid: tech.uid, technician: tech })}
                onOpenProfile={openUserProfile}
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
                onOpenProfile={openUserProfile}
                onCompanyPublished={(companyName) =>
                  triggerPostPublishScreen({
                    kind: 'company',
                    title: companyName,
                    subtitle: 'Votre fiche entreprise est visible dans le répertoire B2B FJ Cameroun.',
                  })
                }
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
                onViewTechnician={(tech) => openUserProfile({ uid: tech.uid, technician: tech })}
                onOpenProfile={openUserProfile}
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
                onSignInWithProvider={handleAuthWithProvider}
                onSignOut={handleSignOut}
                onNotify={showToast}
                onTechnicianPublished={(techName) =>
                  triggerPostPublishScreen({
                    kind: 'technician',
                    title: techName,
                    subtitle: 'Votre profil professionnel est en ligne dans l’annuaire des techniciens.',
                  })
                }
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
                onViewTechnician={(tech) => openUserProfile({ uid: tech.uid, technician: tech })}
                onOpenChat={(target) => setChatTarget(target)}
                onNotify={showToast}
                onPostDeleted={(postId) => {
                  setRemoteVideos((prev) => prev.filter((v) => v.id !== postId));
                }}
                onStoryDeleted={(storyId) => {
                  setRemoteStories((prev) => prev.filter((s) => s.id !== storyId));
                }}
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
                    data-tour={`nav-${item.id}`}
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
                data-tour={`nav-${item.id}`}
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

                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setActiveTab('accueil');
                    window.setTimeout(() => setGuidedTutorialOpen(true), 180);
                  }}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-[#152B56] dark:hover:bg-[#1D3970] dark:text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Navigation className="w-4 h-4 text-blue-600 dark:text-blue-300" />
                  <span>Revoir le tutoriel guidé</span>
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
                <AuthProviderButtons
                  onSelectProvider={async (provider) => {
                    setDrawerOpen(false);
                    await handleAuthWithProvider(provider);
                  }}
                />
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
        onOpenProfile={openUserProfile}
        onNotify={showToast}
        onStoryDeleted={(storyId) => {
          setRemoteStories((prev) => prev.filter((s) => s.id !== storyId));
        }}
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

      <ProfileDetailModal
        target={profileTarget}
        allTechnicians={allTechnicians}
        remoteVideos={remoteVideos}
        remoteCompanies={remoteCompanies}
        remoteShops={remoteShops}
        remoteProducts={remoteProducts}
        reviews={reviews}
        currentUser={currentUser}
        userAccount={userAccount}
        followedIds={followedIds}
        favoriteTechIds={favoriteTechIds}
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
        onOpenVideo={(video) => {
          setProfileTarget(null);
          setRequestedVideoId(video.id);
          setActiveTab('videos');
        }}
        onOpenShop={(shop) => {
          setProfileTarget(null);
          setRequestedShopId(shop.id);
          setActiveTab('boutique');
        }}
        onOpenCompany={(company) => {
          setProfileTarget(null);
          setRequestedCompanyId(company.id);
          setActiveTab('entreprises');
        }}
        onClose={() => setProfileTarget(null)}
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

      <UrgentDispatchModal
        isOpen={urgentDispatchOpen}
        initialCategory={selectedCategory !== 'Toutes' ? selectedCategory : 'Électricité'}
        initialCity={
          selectedCity !== 'Toutes les villes'
            ? selectedCity
            : userAccount?.city || 'Bertoua'
        }
        allTechnicians={allTechnicians}
        currentUser={currentUser}
        userAccount={userAccount}
        onRequestAuth={handleAuth}
        onOpenChat={(target) => {
          setUrgentDispatchOpen(false);
          setChatTarget(target);
        }}
        onClose={() => setUrgentDispatchOpen(false)}
        onDispatched={(count, category, city) =>
          showToast(
            `Message « Dépannage urgent » envoyé à ${count} technicien${count > 1 ? 's' : ''} en ${category} à ${city} !`
          )
        }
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
        onOpenProfile={openUserProfile}
        onClose={() => setChatTarget(null)}
        onNotify={showToast}
      />

      <NotificationsPanel
        isOpen={notificationsOpen}
        notifications={allNotifications}
        currentUser={currentUser}
        onNotify={showToast}
        onClose={() => setNotificationsOpen(false)}
        onSelectNotification={handleOpenNotification}
        onMarkAllRead={markAllNotificationsRead}
        onDeleteNotification={deleteNotification}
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

      {/* Floating Help & Customer Support Button */}
      <FloatingHelpWidget
        hideTrigger={Boolean(
          activeStoryAuthorUid ||
            createStoryOpen ||
            profileTarget ||
            bookingTarget ||
            lightboxState ||
            chatTarget ||
            notificationsOpen ||
            drawerOpen ||
            postPublishData
        )}
        onNavigate={(tab, subTab) => {
          if (subTab) {
            setAccountSubTab(subTab);
          }
          setActiveTab(tab);
        }}
      />

      {/* Fullscreen Post-Publish Confirmation & Ad Screen (Frequency Capped) */}
      <PostPublishModal
        data={postPublishData}
        onClose={() => setPostPublishData(null)}
      />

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
      {/* Google & Apple (iCloud) Sign-In Choice Modal */}
      <AuthChoiceModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSelectProvider={handleAuthWithProvider}
      />
      {/* Entry PWA Install Prompt Modal */}
      <PWAInstallEntryModal onVisibilityChange={setInstallModalVisible} />
      {/* First-Time Guided Spotlight Tutorial */}
      <GuidedTutorial
        open={guidedTutorialOpen}
        isAuthenticated={Boolean(currentUser)}
        onClose={handleCloseGuidedTutorial}
        onPrepareStep={handlePrepareTutorialStep}
        onStepAction={handleTutorialStepAction}
      />
    </div>
    </MotionConfig>
  );
}
