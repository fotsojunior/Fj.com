import React, { useEffect, useMemo, useState } from 'react';
import type { AppUser as User } from '../lib/supabase';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  Activity,
  BadgeCheck,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  Film,
  Flame,
  HardHat,
  Heart,
  Image as ImageIcon,
  Lock,
  LogIn,
  MapPin,
  MessageSquare,
  Monitor,
  Package,
  Phone,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Store,
  Trash2,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { formatFcfa } from '../data/cameroonData';
import { ADMIN_EMAIL, isAuthorizedAdminUser } from '../lib/admin';
import { auth as firebaseAuth, db, isFirestoreOfflineError } from '../lib/firebase';
import {
  deleteSupabasePost,
  deleteSupabaseStatut,
  fetchSupabaseProfiles,
} from '../lib/supabase';
import {
  deleteSupabaseTableRow,
  fetchAdminSupabaseSnapshot,
  toggleSupabaseTechnicianVerified,
  updateSupabaseOrderStatus,
  updateSupabaseQuoteStatus,
} from '../lib/supabaseDb';
import { getTimestampMillis } from '../lib/notifications';
import {
  formatDurationHuman,
  formatRelativeActivity,
  getLocalDateKey,
  isUserOnlineNow,
} from '../lib/usageTracker';
import type {
  BoutiqueOrder,
  BoutiqueProduct,
  ChatTarget,
  CompanyListing,
  CompanyQuote,
  FjMessage,
  FollowItem,
  ReviewItem,
  ServiceRequest,
  ShopStorefront,
  StoryItem,
  TechnicianProfile,
  UserAccount,
  UserUsageRecord,
  VideoComment,
  VideoLike,
  VideoPost,
} from '../types';
import { StoryAvatarVisual } from './StoryAvatarVisual';

interface AdminDashboardViewProps {
  currentUser: User | null;
  allTechnicians: TechnicianProfile[];
  remoteStories: StoryItem[];
  remoteVideos: VideoPost[];
  remoteShops: ShopStorefront[];
  remoteProducts: BoutiqueProduct[];
  remoteCompanies: CompanyListing[];
  videoLikes: VideoLike[];
  videoComments: VideoComment[];
  reviews: ReviewItem[];
  onSignIn: () => Promise<void>;
  onGoHome: () => void;
  onViewTechnician: (tech: TechnicianProfile) => void;
  onOpenChat: (target: ChatTarget) => void;
  onNotify: (msg: string) => void;
  onPostDeleted?: (postId: string) => void;
  onStoryDeleted?: (storyId: string) => void;
}

type AdminSection = 'overview' | 'users' | 'publications' | 'operations';
type PublicationFilter = 'all' | 'videos' | 'stories' | 'technicians' | 'boutique' | 'companies' | 'comments';
type OperationTab = 'requests' | 'orders' | 'quotes' | 'messages';

const TAB_LABELS: Record<string, string> = {
  accueil: 'Accueil',
  boutique: 'Boutique',
  videos: "Fil d'actualité",
  entreprises: 'Entreprises',
  compte: 'Mon Compte',
  admin: 'Administration',
};

function formatDateTimeShort(ts: unknown): string {
  const ms = getTimestampMillis(ts);
  if (!ms) return '—';
  return new Date(ms).toLocaleString('fr-FR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface MergedUserRow {
  uid: string;
  displayName: string;
  email: string;
  phone: string;
  city: string;
  avatarUrl: string;
  accountType: 'client' | 'technician';
  usage: UserUsageRecord | null;
  technician: TechnicianProfile | null;
  isOnline: boolean;
  todaySeconds: number;
  totalSeconds: number;
  sessionCount: number;
  currentTab: string;
  deviceType: 'mobile' | 'desktop';
  lastActiveMs: number;
  postsCount: number;
  storiesCount: number;
  shopsCount: number;
  productsCount: number;
  companiesCount: number;
  commentsCount: number;
  totalPublications: number;
  followersCount: number;
  createdAtMs: number;
}

export function AdminDashboardView(props: AdminDashboardViewProps) {
  const { currentUser, onSignIn, onGoHome } = props;
  const authorized = isAuthorizedAdminUser(currentUser);

  if (!currentUser) {
    return (
      <section className="max-w-xl mx-auto my-8 bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl p-8 text-center space-y-5">
        <div className="w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-400/30 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6 text-blue-600 dark:text-blue-300" />
        </div>
        <div className="space-y-2">
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Administration FJ Cameroun
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Cet espace temps réel est strictement réservé au compte administrateur autorisé ({ADMIN_EMAIL}).
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => void onSignIn()}
            className="min-h-[44px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            Se connecter avec Google
          </button>
          <button
            type="button"
            onClick={onGoHome}
            className="min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/15 dark:text-slate-200 text-sm font-semibold cursor-pointer"
          >
            Retour à l&apos;accueil
          </button>
        </div>
      </section>
    );
  }

  if (!authorized) {
    return (
      <section className="max-w-xl mx-auto my-8 bg-white dark:bg-[#112349] border border-rose-200 dark:border-rose-500/30 rounded-2xl p-8 text-center space-y-5">
        <div className="w-14 h-14 rounded-2xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6 text-rose-600 dark:text-rose-400" />
        </div>
        <div className="space-y-2">
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Accès refusé
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Le compte connecté ({currentUser.email || 'inconnu'}) n&apos;est pas autorisé à accéder à la console d&apos;administration. Seul le compte vérifié {ADMIN_EMAIL} dispose des droits d&apos;accès.
          </p>
        </div>
        <div className="pt-2">
          <button
            type="button"
            onClick={onGoHome}
            className="min-h-[44px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold cursor-pointer"
          >
            Retour à l&apos;accueil
          </button>
        </div>
      </section>
    );
  }

  return <AdminDashboardContent {...props} currentUser={currentUser} />;
}

interface AdminDashboardContentProps extends AdminDashboardViewProps {
  currentUser: User;
}

function AdminDashboardContent({
  currentUser,
  allTechnicians,
  remoteStories,
  remoteVideos,
  remoteShops,
  remoteProducts,
  remoteCompanies,
  videoLikes,
  videoComments,
  reviews,
  onGoHome,
  onViewTechnician,
  onOpenChat,
  onNotify,
  onPostDeleted,
  onStoryDeleted,
}: AdminDashboardContentProps) {
  const [section, setSection] = useState<AdminSection>('overview');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Admin-only real-time collections
  const [supabaseProfiles, setSupabaseProfiles] = useState<UserAccount[]>([]);
  const [adminUsers, setAdminUsers] = useState<UserAccount[]>([]);
  const [usageRecords, setUsageRecords] = useState<UserUsageRecord[]>([]);
  const [serviceRequests, setServiceRequests] = useState<ServiceRequest[]>([]);
  const [orders, setOrders] = useState<BoutiqueOrder[]>([]);
  const [quotes, setQuotes] = useState<CompanyQuote[]>([]);
  const [messages, setMessages] = useState<FjMessage[]>([]);
  const [follows, setFollows] = useState<FollowItem[]>([]);
  const [loadingAdminData, setLoadingAdminData] = useState(true);

  // Filters & inspector state
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'online' | 'technician' | 'client'>('all');
  const [userSort, setUserSort] = useState<'recent' | 'totalTime' | 'todayTime' | 'publications'>('recent');
  const [selectedUserUid, setSelectedUserUid] = useState<string | null>(null);

  const [pubFilter, setPubFilter] = useState<PublicationFilter>('all');
  const [pubSearch, setPubSearch] = useState('');
  const [pendingDeleteKey, setPendingDeleteKey] = useState<string | null>(null);
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);

  const [opTab, setOpTab] = useState<OperationTab>('requests');
  const [opStatusFilter, setOpStatusFilter] = useState<string>('all');

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    const loadProfiles = async () => {
      const profiles = await fetchSupabaseProfiles(250);
      if (!active) return;
      setSupabaseProfiles(
        profiles.map((p) => ({
          uid: p.id,
          displayName: p.full_name || p.email || 'Membre FJ',
          email: p.email || '',
          phone: '',
          city: 'Bertoua',
          accountType: 'client',
          avatarUrl: p.avatar_url || '',
          createdAt: p.created_at,
          updatedAt: p.updated_at,
        }))
      );
      const snap = await fetchAdminSupabaseSnapshot();
      if (!active) return;
      setServiceRequests(snap.serviceRequests);
      setOrders(snap.orders);
      setQuotes(snap.quotes);
      setMessages(snap.messages);
      setFollows(snap.follows);
      setLoadingAdminData(false);
    };
    void loadProfiles();
    const timer = window.setInterval(() => {
      void loadProfiles();
    }, 20_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!firebaseAuth.currentUser || firebaseAuth.currentUser.uid !== currentUser.uid) {
      setLoadingAdminData(false);
      return;
    }

    let hydratedCount = 0;
    const markHydrated = () => {
      hydratedCount += 1;
      if (hydratedCount >= 2) {
        setLoadingAdminData(false);
      }
    };

    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(250)),
      (snap) => {
        setAdminUsers(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              uid: String(data.uid || d.id),
              displayName: String(data.displayName || ''),
              email: String(data.email || ''),
              phone: String(data.phone || ''),
              city: String(data.city || 'Bertoua'),
              accountType: data.accountType === 'technician' ? 'technician' : 'client',
              avatarUrl: String(data.avatarUrl || ''),
              createdAt: data.createdAt,
              updatedAt: data.updatedAt,
            };
          })
        );
        markHydrated();
      },
      (err) => {
        markHydrated();
        if (!isFirestoreOfflineError(err)) {
          console.error('Admin users listener error:', err);
        }
      }
    );

    const unsubUsage = onSnapshot(
      query(collection(db, 'userUsage'), orderBy('lastActiveAt', 'desc'), limit(250)),
      (snap) => {
        setUsageRecords(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              uid: String(data.uid || d.id),
              displayName: String(data.displayName || ''),
              email: String(data.email || ''),
              avatarUrl: String(data.avatarUrl || ''),
              city: String(data.city || 'Bertoua'),
              totalSeconds: Math.max(0, Number(data.totalSeconds || 0)),
              todaySeconds: Math.max(0, Number(data.todaySeconds || 0)),
              todayDateKey: String(data.todayDateKey || ''),
              sessionCount: Math.max(1, Number(data.sessionCount || 1)),
              currentTab: String(data.currentTab || 'accueil'),
              deviceType: data.deviceType === 'mobile' ? 'mobile' : 'desktop',
              lastActiveAt: data.lastActiveAt,
              createdAt: data.createdAt,
              updatedAt: data.updatedAt,
            };
          })
        );
        markHydrated();
      },
      (err) => {
        markHydrated();
        if (!isFirestoreOfflineError(err)) {
          console.error('Admin userUsage listener error:', err);
        }
      }
    );

    const unsubRequests = onSnapshot(
      query(collection(db, 'serviceRequests'), orderBy('createdAt', 'desc'), limit(150)),
      (snap) => {
        setServiceRequests(
          snap.docs.map((d) => {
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
          })
        );
      },
      (err) => {
        if (!isFirestoreOfflineError(err)) console.error('Admin requests listener error:', err);
      }
    );

    const unsubOrders = onSnapshot(
      query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(150)),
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
        if (!isFirestoreOfflineError(err)) console.error('Admin orders listener error:', err);
      }
    );

    const unsubQuotes = onSnapshot(
      query(collection(db, 'quotes'), orderBy('createdAt', 'desc'), limit(150)),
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
        if (!isFirestoreOfflineError(err)) console.error('Admin quotes listener error:', err);
      }
    );

    const unsubMessages = onSnapshot(
      query(collection(db, 'fjMessages'), orderBy('createdAt', 'desc'), limit(150)),
      (snap) => {
        setMessages(
          snap.docs.map((d) => {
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
          })
        );
      },
      (err) => {
        if (!isFirestoreOfflineError(err)) console.error('Admin messages listener error:', err);
      }
    );

    const unsubFollows = onSnapshot(
      query(collection(db, 'follows'), limit(300)),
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
        if (!isFirestoreOfflineError(err)) console.error('Admin follows listener error:', err);
      }
    );

    return () => {
      unsubUsers();
      unsubUsage();
      unsubRequests();
      unsubOrders();
      unsubQuotes();
      unsubMessages();
      unsubFollows();
    };
  }, []);

  const todayKey = getLocalDateKey(new Date(nowMs));

  // Merge all users known across Supabase profiles, Firestore users, userUsage, technicians, and publications
  const mergedUsers = useMemo<MergedUserRow[]>(() => {
    const userMap = new Map<string, UserAccount>();
    for (const u of supabaseProfiles) {
      userMap.set(u.uid, u);
    }
    for (const u of adminUsers) {
      const existing = userMap.get(u.uid);
      userMap.set(u.uid, existing ? { ...existing, ...u } : u);
    }

    const usageMap = new Map<string, UserUsageRecord>();
    for (const u of usageRecords) {
      usageMap.set(u.uid, u);
    }

    const techMap = new Map<string, TechnicianProfile>();
    for (const t of allTechnicians) {
      techMap.set(t.uid, t);
    }

    const postsCountByUid = new Map<string, number>();
    for (const v of remoteVideos) {
      if (v.authorUid) {
        postsCountByUid.set(v.authorUid, (postsCountByUid.get(v.authorUid) || 0) + 1);
      }
    }

    const storiesCountByUid = new Map<string, number>();
    for (const s of remoteStories) {
      if (s.authorUid) {
        storiesCountByUid.set(s.authorUid, (storiesCountByUid.get(s.authorUid) || 0) + 1);
      }
    }

    const shopsCountByUid = new Map<string, number>();
    for (const sh of remoteShops) {
      if (sh.ownerUid) {
        shopsCountByUid.set(sh.ownerUid, (shopsCountByUid.get(sh.ownerUid) || 0) + 1);
      }
    }

    const productsCountByUid = new Map<string, number>();
    for (const p of remoteProducts) {
      if (p.ownerUid) {
        productsCountByUid.set(p.ownerUid, (productsCountByUid.get(p.ownerUid) || 0) + 1);
      }
    }

    const companiesCountByUid = new Map<string, number>();
    for (const c of remoteCompanies) {
      if (c.ownerUid) {
        companiesCountByUid.set(c.ownerUid, (companiesCountByUid.get(c.ownerUid) || 0) + 1);
      }
    }

    const commentsCountByUid = new Map<string, number>();
    for (const cm of videoComments) {
      if (cm.authorUid) {
        commentsCountByUid.set(cm.authorUid, (commentsCountByUid.get(cm.authorUid) || 0) + 1);
      }
    }

    const followersCountByUid = new Map<string, number>();
    for (const f of follows) {
      if (f.targetTechId) {
        followersCountByUid.set(f.targetTechId, (followersCountByUid.get(f.targetTechId) || 0) + 1);
      }
    }

    const allUids = new Set<string>([
      ...userMap.keys(),
      ...usageMap.keys(),
      ...techMap.keys(),
      ...postsCountByUid.keys(),
      ...storiesCountByUid.keys(),
      ...shopsCountByUid.keys(),
      ...companiesCountByUid.keys(),
    ]);

    const rows: MergedUserRow[] = [];
    for (const uid of allUids) {
      const acct = userMap.get(uid) || null;
      const usage = usageMap.get(uid) || null;
      const tech = techMap.get(uid) || null;

      const sampleVideo = remoteVideos.find((v) => v.authorUid === uid);
      const sampleStory = remoteStories.find((s) => s.authorUid === uid);
      const sampleShop = remoteShops.find((sh) => sh.ownerUid === uid);

      const displayName =
        acct?.displayName ||
        usage?.displayName ||
        tech?.name ||
        sampleVideo?.authorName ||
        sampleStory?.authorName ||
        sampleShop?.ownerName ||
        'Membre FJ';

      const email = acct?.email || usage?.email || '—';
      const phone = acct?.phone || tech?.whatsappPhone || sampleShop?.whatsappPhone || '';
      const city = acct?.city || usage?.city || tech?.city || sampleVideo?.city || 'Cameroun';
      const avatarUrl =
        acct?.avatarUrl ||
        usage?.avatarUrl ||
        tech?.avatarUrl ||
        sampleVideo?.authorAvatarUrl ||
        sampleStory?.authorAvatarUrl ||
        '';

      const postsCount = postsCountByUid.get(uid) || 0;
      const storiesCount = storiesCountByUid.get(uid) || 0;
      const shopsCount = shopsCountByUid.get(uid) || 0;
      const productsCount = productsCountByUid.get(uid) || 0;
      const companiesCount = companiesCountByUid.get(uid) || 0;
      const commentsCount = commentsCountByUid.get(uid) || 0;
      const totalPublications =
        postsCount + storiesCount + shopsCount + productsCount + companiesCount + (tech ? 1 : 0);

      const isOnline = usage ? isUserOnlineNow(usage.lastActiveAt, nowMs) : false;
      const todaySeconds = usage && usage.todayDateKey === todayKey ? usage.todaySeconds : 0;
      const totalSeconds = usage?.totalSeconds || 0;

      rows.push({
        uid,
        displayName,
        email,
        phone,
        city,
        avatarUrl,
        accountType: tech || acct?.accountType === 'technician' ? 'technician' : 'client',
        usage,
        technician: tech,
        isOnline,
        todaySeconds,
        totalSeconds,
        sessionCount: usage?.sessionCount || 0,
        currentTab: usage?.currentTab || '—',
        deviceType: usage?.deviceType || 'desktop',
        lastActiveMs: getTimestampMillis(usage?.lastActiveAt),
        postsCount,
        storiesCount,
        shopsCount,
        productsCount,
        companiesCount,
        commentsCount,
        totalPublications,
        followersCount: followersCountByUid.get(uid) || 0,
        createdAtMs: getTimestampMillis(acct?.createdAt || usage?.createdAt),
      });
    }

    return rows;
  }, [
    supabaseProfiles,
    adminUsers,
    usageRecords,
    allTechnicians,
    remoteVideos,
    remoteStories,
    remoteShops,
    remoteProducts,
    remoteCompanies,
    videoComments,
    follows,
    nowMs,
    todayKey,
  ]);

  const kpis = useMemo(() => {
    const onlineUsers = mergedUsers.filter((u) => u.isOnline);
    const totalCumulativeSeconds = mergedUsers.reduce((acc, u) => acc + u.totalSeconds, 0);
    const totalTodaySeconds = mergedUsers.reduce((acc, u) => acc + u.todaySeconds, 0);
    const totalSessions = mergedUsers.reduce((acc, u) => acc + u.sessionCount, 0);
    const avgSecondsPerUser =
      mergedUsers.length > 0 ? Math.round(totalCumulativeSeconds / mergedUsers.length) : 0;

    const totalPublications =
      remoteVideos.length +
      remoteStories.length +
      allTechnicians.length +
      remoteShops.length +
      remoteProducts.length +
      remoteCompanies.length;

    const pendingRequests = serviceRequests.filter((r) => r.status === 'pending').length;
    const pendingOrders = orders.filter((o) => o.status === 'pending').length;
    const ordersVolumeFcfa = orders
      .filter((o) => o.status !== 'cancelled')
      .reduce((sum, o) => sum + (Number(o.totalFcfa) || 0), 0);
    const pendingQuotes = quotes.filter((q) => q.status === 'pending').length;

    const tabCounts = new Map<string, number>();
    for (const u of onlineUsers) {
      tabCounts.set(u.currentTab, (tabCounts.get(u.currentTab) || 0) + 1);
    }

    const cityCounts = new Map<string, number>();
    for (const u of mergedUsers) {
      const c = u.city || 'Autre';
      cityCounts.set(c, (cityCounts.get(c) || 0) + 1);
    }
    const topCities = Array.from(cityCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);

    return {
      totalUsers: mergedUsers.length,
      onlineUsers,
      technicianAccountsCount: mergedUsers.filter((u) => u.accountType === 'technician').length,
      totalCumulativeSeconds,
      totalTodaySeconds,
      totalSessions,
      avgSecondsPerUser,
      totalPublications,
      pendingRequests,
      pendingOrders,
      ordersVolumeFcfa,
      pendingQuotes,
      tabCounts: Array.from(tabCounts.entries()).sort((a, b) => b[1] - a[1]),
      topCities,
    };
  }, [
    mergedUsers,
    remoteVideos.length,
    remoteStories.length,
    allTechnicians.length,
    remoteShops.length,
    remoteProducts.length,
    remoteCompanies.length,
    serviceRequests,
    orders,
    quotes,
  ]);

  const recentFeedActivity = useMemo(() => {
    type ActivityItem = {
      id: string;
      kind: 'post' | 'story' | 'request' | 'order' | 'quote' | 'user';
      title: string;
      subtitle: string;
      tsMs: number;
    };
    const items: ActivityItem[] = [];

    for (const v of remoteVideos.slice(0, 8)) {
      const kindLabel = v.mediaType === 'text' ? 'Texte' : v.mediaType === 'photos' ? 'Photos' : 'Vidéo';
      items.push({
        id: `vid-${v.id}`,
        kind: 'post',
        title: `${v.authorName} a publié (${kindLabel})`,
        subtitle: `${v.title} · ${v.city}`,
        tsMs: getTimestampMillis(v.createdAt),
      });
    }
    for (const s of remoteStories.slice(0, 6)) {
      items.push({
        id: `story-${s.id}`,
        kind: 'story',
        title: `${s.authorName} — Statut 24h`,
        subtitle: `${s.title} · ${s.city}`,
        tsMs: getTimestampMillis(s.createdAt),
      });
    }
    for (const r of serviceRequests.slice(0, 6)) {
      items.push({
        id: `req-${r.id}`,
        kind: 'request',
        title: `Demande : ${r.clientName} → ${r.technicianName}`,
        subtitle: `${r.category} · ${r.city} · ${formatFcfa(r.estimatedBudgetFcfa)}`,
        tsMs: getTimestampMillis(r.createdAt),
      });
    }
    for (const o of orders.slice(0, 6)) {
      items.push({
        id: `ord-${o.id}`,
        kind: 'order',
        title: `Commande boutique par ${o.buyerName}`,
        subtitle: `${o.itemTitles.length} article(s) · ${formatFcfa(o.totalFcfa)} · ${o.city}`,
        tsMs: getTimestampMillis(o.createdAt),
      });
    }
    for (const q of quotes.slice(0, 4)) {
      items.push({
        id: `quo-${q.id}`,
        kind: 'quote',
        title: `Devis ${q.companyName}`,
        subtitle: `${q.clientName} · ${q.projectType}`,
        tsMs: getTimestampMillis(q.createdAt),
      });
    }

    return items.sort((a, b) => b.tsMs - a.tsMs).slice(0, 14);
  }, [remoteVideos, remoteStories, serviceRequests, orders, quotes]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    const list = mergedUsers.filter((u) => {
      if (userFilter === 'online' && !u.isOnline) return false;
      if (userFilter === 'technician' && u.accountType !== 'technician') return false;
      if (userFilter === 'client' && u.accountType !== 'client') return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.city.toLowerCase().includes(q) ||
        u.phone.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (userSort === 'totalTime') return b.totalSeconds - a.totalSeconds;
      if (userSort === 'todayTime') return b.todaySeconds - a.todaySeconds;
      if (userSort === 'publications') return b.totalPublications - a.totalPublications;
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      return b.lastActiveMs - a.lastActiveMs;
    });
    return list;
  }, [mergedUsers, userSearch, userFilter, userSort]);

  const selectedUser = useMemo(
    () => mergedUsers.find((u) => u.uid === selectedUserUid) || null,
    [mergedUsers, selectedUserUid]
  );

  // Unified real-time publications list for moderation & inspection
  const unifiedPublications = useMemo(() => {
    type PubItem = {
      key: string;
      collectionName: 'videos' | 'stories' | 'technicians' | 'shops' | 'boutiqueItems' | 'companies' | 'videoComments';
      docId: string;
      typeLabel: string;
      filterBucket: Exclude<PublicationFilter, 'all'>;
      title: string;
      authorName: string;
      authorUid: string;
      authorAvatarUrl?: string;
      city: string;
      category: string;
      summary: string;
      metrics: string;
      tsMs: number;
      verified?: boolean;
      technicianObj?: TechnicianProfile;
    };

    const items: PubItem[] = [];

    for (const v of remoteVideos) {
      const likes = videoLikes.filter((l) => l.videoId === v.id).length;
      const comments = videoComments.filter((c) => c.videoId === v.id).length;
      const typeLabel =
        v.mediaType === 'text' ? 'Post Texte' : v.mediaType === 'photos' ? 'Post Photos' : 'Vidéo';
      items.push({
        key: `videos:${v.id}`,
        collectionName: 'videos',
        docId: v.id,
        typeLabel,
        filterBucket: 'videos',
        title: v.title,
        authorName: v.authorName,
        authorUid: v.authorUid || '',
        authorAvatarUrl: v.authorAvatarUrl,
        city: v.city,
        category: v.category,
        summary: v.summary,
        metrics: `${v.viewsCount || 0} vues · ${likes} j'aime · ${comments} com. · ${v.sharesCount || 0} partages`,
        tsMs: getTimestampMillis(v.createdAt),
      });
    }

    for (const s of remoteStories) {
      items.push({
        key: `stories:${s.id}`,
        collectionName: 'stories',
        docId: s.id,
        typeLabel: `Statut (${s.mediaType || 'text'})`,
        filterBucket: 'stories',
        title: s.title,
        authorName: s.authorName,
        authorUid: s.authorUid,
        authorAvatarUrl: s.authorAvatarUrl,
        city: s.city,
        category: s.category,
        summary: s.caption,
        metrics: s.durationSeconds ? `${s.durationSeconds}s` : 'Statut 24h',
        tsMs: getTimestampMillis(s.createdAt),
      });
    }

    for (const t of allTechnicians) {
      items.push({
        key: `technicians:${t.id}`,
        collectionName: 'technicians',
        docId: t.id,
        typeLabel: 'Profil Technicien',
        filterBucket: 'technicians',
        title: `${t.name} — ${t.specialty}`,
        authorName: t.name,
        authorUid: t.uid,
        authorAvatarUrl: t.avatarUrl,
        city: t.city,
        category: t.specialty,
        summary: t.bio,
        metrics: `${formatFcfa(t.hourlyRateFcfa)}/h · ${t.rating.toFixed(1)}★ (${t.reviewCount}) · ${t.verified ? 'Vérifié' : 'Non vérifié'}`,
        tsMs: 0,
        verified: t.verified,
        technicianObj: t,
      });
    }

    for (const sh of remoteShops) {
      items.push({
        key: `shops:${sh.id}`,
        collectionName: 'shops',
        docId: sh.id,
        typeLabel: 'Boutique',
        filterBucket: 'boutique',
        title: sh.name,
        authorName: sh.ownerName,
        authorUid: sh.ownerUid,
        authorAvatarUrl: sh.ownerAvatarUrl,
        city: sh.city,
        category: sh.category,
        summary: sh.description,
        metrics: `${remoteProducts.filter((p) => p.shopId === sh.id).length} produit(s)`,
        tsMs: getTimestampMillis(sh.createdAt),
      });
    }

    for (const p of remoteProducts) {
      items.push({
        key: `boutiqueItems:${p.id}`,
        collectionName: 'boutiqueItems',
        docId: p.id,
        typeLabel: 'Article Boutique',
        filterBucket: 'boutique',
        title: p.title,
        authorName: p.ownerName || p.shopName || 'Vendeur',
        authorUid: p.ownerUid || '',
        authorAvatarUrl: p.ownerAvatarUrl,
        city: p.stockCity,
        category: p.category,
        summary: p.description,
        metrics: `${formatFcfa(p.priceFcfa)} · ${p.brand}`,
        tsMs: 0,
      });
    }

    for (const c of remoteCompanies) {
      items.push({
        key: `companies:${c.id}`,
        collectionName: 'companies',
        docId: c.id,
        typeLabel: 'Entreprise',
        filterBucket: 'companies',
        title: c.name,
        authorName: c.ownerName || c.name,
        authorUid: c.ownerUid || '',
        authorAvatarUrl: c.ownerAvatarUrl,
        city: c.city,
        category: c.sector,
        summary: c.description,
        metrics: `${c.teamSize} · Dès ${formatFcfa(c.startingBudgetFcfa)}`,
        tsMs: 0,
      });
    }

    for (const cm of videoComments) {
      items.push({
        key: `videoComments:${cm.id}`,
        collectionName: 'videoComments',
        docId: cm.id,
        typeLabel: 'Commentaire',
        filterBucket: 'comments',
        title: cm.text,
        authorName: cm.authorName,
        authorUid: cm.authorUid,
        authorAvatarUrl: cm.authorAvatarUrl,
        city: '—',
        category: 'Fil social',
        summary: `Sur publication #${cm.videoId.slice(0, 8)}`,
        metrics: 'Commentaire public',
        tsMs: getTimestampMillis(cm.createdAt),
      });
    }

    const q = pubSearch.trim().toLowerCase();
    return items
      .filter((item) => {
        if (pubFilter !== 'all' && item.filterBucket !== pubFilter) return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.authorName.toLowerCase().includes(q) ||
          item.city.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          item.summary.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.tsMs - a.tsMs);
  }, [
    remoteVideos,
    remoteStories,
    allTechnicians,
    remoteShops,
    remoteProducts,
    remoteCompanies,
    videoLikes,
    videoComments,
    pubFilter,
    pubSearch,
  ]);

  const handleToggleVerifyTech = async (tech: TechnicianProfile) => {
    const key = `verify:${tech.id}`;
    setBusyActionKey(key);
    try {
      await toggleSupabaseTechnicianVerified(tech.id, !tech.verified);
      if (firebaseAuth.currentUser?.uid === currentUser.uid) {
        await updateDoc(doc(db, 'technicians', tech.id), {
          verified: !tech.verified,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      onNotify(
        !tech.verified
          ? `${tech.name} est maintenant marqué comme technicien vérifié.`
          : `Badge vérifié retiré pour ${tech.name}.`
      );
    } catch (err) {
      console.error('Admin verify tech error:', err);
      onNotify('Impossible de modifier le statut de vérification.');
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleDeleteDocument = async (
    collectionName: 'videos' | 'stories' | 'technicians' | 'shops' | 'boutiqueItems' | 'companies' | 'videoComments',
    docId: string,
    label: string
  ) => {
    const key = `${collectionName}:${docId}`;
    setBusyActionKey(key);
    try {
      if (collectionName === 'videos') {
        await deleteSupabasePost(docId);
        onPostDeleted?.(docId);
      } else if (collectionName === 'stories') {
        await deleteSupabaseStatut(docId);
        onStoryDeleted?.(docId);
      } else {
        const tableMap = {
          technicians: 'technicians',
          shops: 'shops',
          boutiqueItems: 'boutique_items',
          companies: 'companies',
          videoComments: 'video_comments',
        } as const;
        await deleteSupabaseTableRow(tableMap[collectionName], docId);
        if (firebaseAuth.currentUser?.uid === currentUser.uid) {
          await deleteDoc(doc(db, collectionName, docId)).catch(() => {});
        }
      }
      setPendingDeleteKey(null);
      onNotify(`Élément supprimé : ${label}`);
    } catch (err) {
      console.error('Admin delete doc error:', err);
      onNotify('Suppression refusée ou impossible pour le moment.');
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleUpdateOrderStatus = async (order: BoutiqueOrder, nextStatus: BoutiqueOrder['status']) => {
    if (order.status === nextStatus) return;
    setBusyActionKey(`order:${order.id}`);
    try {
      await updateSupabaseOrderStatus(order.id, nextStatus);
      setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, status: nextStatus } : o)));
      onNotify(`Commande #${order.id.slice(0, 6)} mise à jour (${nextStatus}).`);
    } catch (err) {
      console.error('Admin update order error:', err);
      onNotify('Impossible de mettre à jour cette commande.');
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleUpdateQuoteStatus = async (quote: CompanyQuote, nextStatus: CompanyQuote['status']) => {
    if (quote.status === nextStatus) return;
    setBusyActionKey(`quote:${quote.id}`);
    try {
      await updateSupabaseQuoteStatus(quote.id, nextStatus);
      setQuotes((prev) => prev.map((q) => (q.id === quote.id ? { ...q, status: nextStatus } : q)));
      onNotify(`Devis #${quote.id.slice(0, 6)} mis à jour (${nextStatus}).`);
    } catch (err) {
      console.error('Admin update quote error:', err);
      onNotify('Impossible de mettre à jour ce devis.');
    } finally {
      setBusyActionKey(null);
    }
  };

  const navButtons: { id: AdminSection; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'overview', label: "Vue d'ensemble", icon: <Activity className="w-4 h-4" /> },
    {
      id: 'users',
      label: 'Utilisateurs & Temps',
      icon: <Users className="w-4 h-4" />,
      badge: kpis.onlineUsers.length,
    },
    {
      id: 'publications',
      label: 'Publications',
      icon: <Film className="w-4 h-4" />,
      badge: kpis.totalPublications,
    },
    {
      id: 'operations',
      label: 'Opérations',
      icon: <Briefcase className="w-4 h-4" />,
      badge: kpis.pendingRequests + kpis.pendingOrders + kpis.pendingQuotes,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top Workspace Header */}
      <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>FJ Cameroun</span>
            <span>/</span>
            <span>Administration</span>
            <span>/</span>
            <span className="font-semibold text-blue-600 dark:text-blue-300">
              {navButtons.find((b) => b.id === section)?.label}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Console Temps Réel
            </h1>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 dark:bg-emerald-500/15 dark:border-emerald-400/30 dark:text-emerald-300 text-xs font-semibold tabular-nums">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              {kpis.onlineUsers.length} en ligne
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs">
            <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="font-medium text-slate-700 dark:text-slate-200 truncate max-w-[200px]">
              {currentUser.email}
            </span>
          </div>
          <button
            type="button"
            onClick={onGoHome}
            className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-white/10 dark:hover:bg-white/15 dark:text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Quitter Admin
          </button>
        </div>
      </div>

      {/* Workspace Layout: Left Sidebar (Desktop) + Main Viewport */}
      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-5 items-start">
        {/* Sidebar Navigation */}
        <aside className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl p-2.5 lg:sticky lg:top-20">
          <nav aria-label="Sections administration" className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-1 gap-1.5">
            {navButtons.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#2563EB] text-white'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/10'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0 truncate">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.badge === 'number' && (
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[11px] font-bold tabular-nums shrink-0 ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="hidden lg:block mt-4 pt-3 border-t border-slate-200 dark:border-white/10 px-2 space-y-2 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="flex items-center justify-between">
              <span>Temps total plateforme</span>
              <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                {formatDurationHuman(kpis.totalCumulativeSeconds)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Aujourd&apos;hui</span>
              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-300 tabular-nums">
                {formatDurationHuman(kpis.totalTodaySeconds)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Messages échangés</span>
              <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                {messages.length}
              </span>
            </div>
          </div>
        </aside>

        {/* Main Content Viewport */}
        <div className="space-y-5 min-w-0">
          {/* SECTION 1: OVERVIEW */}
          {section === 'overview' && (
            <>
              {/* Top KPI Strip (Single-Elevation, 1px hairline border) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
                <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <span>Utilisateurs inscrits</span>
                    <Users className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  </div>
                  <p className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                    {loadingAdminData ? '—' : kpis.totalUsers}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                    <span className="font-semibold text-emerald-600 dark:text-emerald-300">
                      {kpis.onlineUsers.length} actifs
                    </span>{' '}
                    · {kpis.technicianAccountsCount} techniciens
                  </p>
                </div>

                <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <span>Publications totales</span>
                    <Film className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  </div>
                  <p className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                    {kpis.totalPublications}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums truncate">
                    {remoteVideos.length} posts · {remoteStories.length} statuts · {remoteProducts.length} produits
                  </p>
                </div>

                <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <span>Temps d&apos;utilisation</span>
                    <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  </div>
                  <p className="text-2xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
                    {formatDurationHuman(kpis.totalCumulativeSeconds)}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                    Aujourd&apos;hui : {formatDurationHuman(kpis.totalTodaySeconds)} · {kpis.totalSessions} sess.
                  </p>
                </div>

                <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <span>Commandes & Demandes</span>
                    <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <p className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                    {formatFcfa(kpis.ordersVolumeFcfa)}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                    {kpis.pendingRequests} demandes · {kpis.pendingOrders} cmd · {kpis.pendingQuotes} devis
                  </p>
                </div>
              </div>

              {/* Two-column Live Presence + Activity Stream */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {/* Online Now */}
                <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl overflow-hidden">
                  <div className="px-4 py-3.5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Flame className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                        Utilisateurs actifs en direct ({kpis.onlineUsers.length})
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSection('users')}
                      className="text-xs font-semibold text-blue-600 dark:text-blue-300 hover:underline cursor-pointer"
                    >
                      Voir tout
                    </button>
                  </div>

                  {kpis.onlineUsers.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      Aucun autre utilisateur connecté dans les 90 dernières secondes.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-white/10">
                      {kpis.onlineUsers.slice(0, 8).map((u) => (
                        <button
                          key={u.uid}
                          type="button"
                          onClick={() => {
                            setSelectedUserUid(u.uid);
                            setSection('users');
                          }}
                          className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-white/5 text-left transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="relative shrink-0">
                              <StoryAvatarVisual
                                name={u.displayName}
                                avatarUrl={u.avatarUrl || undefined}
                                size="sm"
                              />
                              <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#112349]" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {u.displayName}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                Écran : {TAB_LABELS[u.currentTab] || u.currentTab} · {u.city}
                              </p>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <p className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-300 tabular-nums">
                              {formatDurationHuman(u.todaySeconds)}
                            </p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                              Total {formatDurationHuman(u.totalSeconds)}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Real-time Recent Activity Stream */}
                <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl overflow-hidden">
                  <div className="px-4 py-3.5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                        Activité récente en temps réel
                      </h2>
                    </div>
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Mise à jour auto
                    </span>
                  </div>

                  {recentFeedActivity.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      Aucune activité enregistrée pour le moment.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-white/10 max-h-[380px] overflow-y-auto">
                      {recentFeedActivity.map((ev) => (
                        <div key={ev.id} className="px-4 py-2.5 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {ev.title}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {ev.subtitle}
                            </p>
                          </div>
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                            {ev.tsMs ? new Date(ev.tsMs).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Distribution Breakdowns: By City + By Publication Type */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      Répartition des utilisateurs par ville
                    </h2>
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      Top {kpis.topCities.length}
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {kpis.topCities.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">Aucune donnée disponible.</p>
                    ) : (
                      kpis.topCities.map(([city, count]) => {
                        const pct = kpis.totalUsers > 0 ? Math.round((count / kpis.totalUsers) * 100) : 0;
                        return (
                          <div key={city} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-slate-800 dark:text-slate-200">{city}</span>
                              <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                                {count} ({pct}%)
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
                              <div className="h-full bg-[#2563EB] rounded-full" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      Inventaire des contenus & interactions
                    </h2>
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      Temps réel
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-white/10 text-xs">
                    {[
                      { label: "Publications fil d'actualité (Vidéos / Photos / Texte)", val: remoteVideos.length },
                      { label: 'Histoires / Statuts 24h', val: remoteStories.length },
                      { label: 'Fiches Techniciens (dont vérifiés)', val: `${allTechnicians.length} (${allTechnicians.filter((t) => t.verified).length})` },
                      { label: 'Boutiques & Articles quincaillerie', val: `${remoteShops.length} / ${remoteProducts.length}` },
                      { label: 'Entreprises BTP & Services', val: remoteCompanies.length },
                      { label: 'Commentaires, Avis & Abonnements', val: `${videoComments.length} / ${reviews.length} / ${follows.length}` },
                    ].map((row) => (
                      <div key={row.label} className="py-2 flex items-center justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-300">{row.label}</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums shrink-0">
                          {row.val}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* SECTION 2: USERS & USAGE TIME */}
          {section === 'users' && (
            <div className="space-y-4">
              {/* Filter & Search Bar */}
              <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl p-4 space-y-3">
                <div className="flex flex-col md:flex-row md:items-center gap-3">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Rechercher par nom, email, ville ou téléphone..."
                      className="w-full min-h-[40px] pl-10 pr-8 rounded-xl bg-slate-50 dark:bg-[#0D1C3A] border border-slate-200 dark:border-white/15 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                    />
                    {userSearch && (
                      <button
                        type="button"
                        onClick={() => setUserSearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <select
                      value={userSort}
                      onChange={(e) => setUserSort(e.target.value as typeof userSort)}
                      aria-label="Trier les utilisateurs"
                      className="min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#0D1C3A] border border-slate-200 dark:border-white/15 text-xs font-semibold text-slate-800 dark:text-white cursor-pointer"
                    >
                      <option value="recent">Tri : Activité récente</option>
                      <option value="totalTime">Tri : Temps total</option>
                      <option value="todayTime">Tri : Temps aujourd&apos;hui</option>
                      <option value="publications">Tri : Publications</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: 'all', label: `Tous (${mergedUsers.length})` },
                      { id: 'online', label: `En ligne (${kpis.onlineUsers.length})` },
                      { id: 'technician', label: `Techniciens (${kpis.technicianAccountsCount})` },
                      { id: 'client', label: `Clients (${mergedUsers.length - kpis.technicianAccountsCount})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setUserFilter(f.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                        userFilter === f.id
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Selected User Inspector Panel (if user clicked) */}
              {selectedUser && (
                <div className="bg-white dark:bg-[#112349] border border-blue-300 dark:border-blue-400/40 rounded-2xl p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <StoryAvatarVisual
                        name={selectedUser.displayName}
                        avatarUrl={selectedUser.avatarUrl || undefined}
                        size="md"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                            {selectedUser.displayName}
                          </h3>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                              selectedUser.isOnline
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300'
                            }`}
                          >
                            {selectedUser.usage
                              ? formatRelativeActivity(selectedUser.usage.lastActiveAt, nowMs)
                              : 'Aucune session mesurée'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                          {selectedUser.email} {selectedUser.phone ? `· ${selectedUser.phone}` : ''} · {selectedUser.city}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedUserUid(null)}
                      className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-white/10 dark:hover:bg-white/15 dark:text-slate-300 cursor-pointer"
                      aria-label="Fermer les détails utilisateur"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D1C3A] border border-slate-200 dark:border-white/10">
                      <p className="text-slate-500 dark:text-slate-400">Temps total</p>
                      <p className="text-sm font-mono font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                        {formatDurationHuman(selectedUser.totalSeconds)}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D1C3A] border border-slate-200 dark:border-white/10">
                      <p className="text-slate-500 dark:text-slate-400">Aujourd&apos;hui</p>
                      <p className="text-sm font-mono font-bold text-emerald-600 dark:text-emerald-300 mt-0.5 tabular-nums">
                        {formatDurationHuman(selectedUser.todaySeconds)}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D1C3A] border border-slate-200 dark:border-white/10">
                      <p className="text-slate-500 dark:text-slate-400">Sessions & Appareil</p>
                      <p className="text-sm font-mono font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                        {selectedUser.sessionCount} · {selectedUser.deviceType === 'mobile' ? 'Mobile' : 'PC'}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D1C3A] border border-slate-200 dark:border-white/10">
                      <p className="text-slate-500 dark:text-slate-400">Publications</p>
                      <p className="text-sm font-mono font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                        {selectedUser.postsCount} posts · {selectedUser.storiesCount} statuts
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {selectedUser.uid !== currentUser.uid && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenChat({
                            recipientUid: selectedUser.uid,
                            recipientName: selectedUser.displayName,
                            recipientAvatarUrl: selectedUser.avatarUrl,
                            whatsappPhone: selectedUser.phone,
                            contextTitle: 'Message Administrateur FJ',
                          })
                        }
                        className="min-h-[38px] px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Envoyer un message FJ
                      </button>
                    )}

                    {selectedUser.technician && (
                      <>
                        <button
                          type="button"
                          onClick={() => onViewTechnician(selectedUser.technician!)}
                          className="min-h-[38px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-white/10 dark:hover:bg-white/15 dark:text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Voir fiche technicien
                        </button>
                        <button
                          type="button"
                          disabled={busyActionKey === `verify:${selectedUser.technician.id}`}
                          onClick={() => void handleToggleVerifyTech(selectedUser.technician!)}
                          className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                            selectedUser.technician.verified
                              ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-400/30'
                              : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                          }`}
                        >
                          <BadgeCheck className="w-3.5 h-3.5" />
                          {selectedUser.technician.verified ? 'Retirer badge vérifié' : 'Vérifier ce technicien'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* High-Density Users Table */}
              <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-[#0D1C3A]/80 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-4">Utilisateur</th>
                        <th className="py-3 px-3">Présence & Écran</th>
                        <th className="py-3 px-3">Ville</th>
                        <th className="py-3 px-3 text-right">Aujourd&apos;hui</th>
                        <th className="py-3 px-3 text-right">Temps total</th>
                        <th className="py-3 px-3 text-right">Sessions</th>
                        <th className="py-3 px-4 text-right">Publications</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/10 text-xs">
                      {loadingAdminData ? (
                        [0, 1, 2, 3].map((i) => (
                          <tr key={i} className="animate-pulse">
                            <td colSpan={7} className="py-3 px-4">
                              <div className="h-5 rounded bg-slate-100 dark:bg-white/10" />
                            </td>
                          </tr>
                        ))
                      ) : filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-10 text-center text-slate-500 dark:text-slate-400">
                            Aucun utilisateur ne correspond à ce filtre.
                          </td>
                        </tr>
                      ) : (
                        filteredUsers.map((u) => (
                          <tr
                            key={u.uid}
                            onClick={() => setSelectedUserUid(u.uid)}
                            className={`hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer ${
                              selectedUserUid === u.uid ? 'bg-blue-50/70 dark:bg-blue-500/10' : ''
                            }`}
                          >
                            <td className="py-2.5 px-4">
                              <div className="flex items-center gap-2.5 min-w-[180px]">
                                <div className="relative shrink-0">
                                  <StoryAvatarVisual
                                    name={u.displayName}
                                    avatarUrl={u.avatarUrl || undefined}
                                    size="xs"
                                  />
                                  {u.isOnline && (
                                    <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#112349]" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-bold text-slate-900 dark:text-white truncate max-w-[150px]">
                                      {u.displayName}
                                    </span>
                                    {u.technician?.verified && (
                                      <BadgeCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                                    )}
                                  </div>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                                    {u.email !== '—' ? u.email : u.phone || u.uid.slice(0, 10)}
                                  </p>
                                </div>
                              </div>
                            </td>

                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                {u.deviceType === 'mobile' ? (
                                  <Smartphone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                ) : (
                                  <Monitor className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                )}
                                <span
                                  className={`font-semibold ${
                                    u.isOnline
                                      ? 'text-emerald-600 dark:text-emerald-300'
                                      : 'text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {u.usage ? formatRelativeActivity(u.usage.lastActiveAt, nowMs) : 'Hors ligne'}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {u.currentTab !== '—' ? TAB_LABELS[u.currentTab] || u.currentTab : '—'}
                              </p>
                            </td>

                            <td className="py-2.5 px-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                              {u.city}
                            </td>

                            <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap tabular-nums">
                              {formatDurationHuman(u.todaySeconds)}
                            </td>

                            <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                              {formatDurationHuman(u.totalSeconds)}
                            </td>

                            <td className="py-2.5 px-3 text-right font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap tabular-nums">
                              {u.sessionCount}
                            </td>

                            <td className="py-2.5 px-4 text-right whitespace-nowrap tabular-nums">
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {u.totalPublications}
                              </span>
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 ml-1">
                                ({u.postsCount}p / {u.storiesCount}s)
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* SECTION 3: PUBLICATIONS & MODERATION */}
          {section === 'publications' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl p-4 space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={pubSearch}
                    onChange={(e) => setPubSearch(e.target.value)}
                    placeholder="Filtrer publications par titre, auteur, ville, métier..."
                    className="w-full min-h-[40px] pl-10 pr-8 rounded-xl bg-slate-50 dark:bg-[#0D1C3A] border border-slate-200 dark:border-white/15 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  />
                  {pubSearch && (
                    <button
                      type="button"
                      onClick={() => setPubSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: 'all', label: 'Toutes' },
                      { id: 'videos', label: `Fil (${remoteVideos.length})` },
                      { id: 'stories', label: `Statuts (${remoteStories.length})` },
                      { id: 'technicians', label: `Techniciens (${allTechnicians.length})` },
                      { id: 'boutique', label: `Boutiques (${remoteShops.length + remoteProducts.length})` },
                      { id: 'companies', label: `Entreprises (${remoteCompanies.length})` },
                      { id: 'comments', label: `Commentaires (${videoComments.length})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setPubFilter(f.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                        pubFilter === f.id
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl divide-y divide-slate-100 dark:divide-white/10">
                {unifiedPublications.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    Aucune publication trouvée.
                  </div>
                ) : (
                  unifiedPublications.slice(0, 120).map((item) => {
                    const isConfirming = pendingDeleteKey === item.key;
                    const isBusy = busyActionKey === item.key || busyActionKey === `verify:${item.docId}`;
                    return (
                      <div key={item.key} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <StoryAvatarVisual
                            name={item.authorName}
                            avatarUrl={item.authorAvatarUrl}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-500/20 text-blue-700 dark:text-blue-200 text-[11px] font-bold">
                                {item.typeLabel}
                              </span>
                              <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {item.title}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                              {item.summary || '—'}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              <span className="font-semibold text-slate-700 dark:text-slate-200">
                                {item.authorName}
                              </span>
                              <span>·</span>
                              <span>{item.city}</span>
                              <span>·</span>
                              <span>{item.metrics}</span>
                              {item.tsMs > 0 && (
                                <>
                                  <span>·</span>
                                  <span>{formatDateTimeShort(item.tsMs)}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                          {item.technicianObj && (
                            <>
                              <button
                                type="button"
                                onClick={() => onViewTechnician(item.technicianObj!)}
                                className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/15 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                              >
                                Voir
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleToggleVerifyTech(item.technicianObj!)}
                                className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                  item.verified
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-400/30'
                                    : 'bg-blue-600 hover:bg-blue-500 text-white'
                                }`}
                              >
                                <BadgeCheck className="w-3.5 h-3.5" />
                                {item.verified ? 'Vérifié' : 'Vérifier'}
                              </button>
                            </>
                          )}

                          {isConfirming ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleDeleteDocument(item.collectionName, item.docId, item.title)
                                }
                                className="min-h-[34px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {isBusy ? '...' : 'Confirmer'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingDeleteKey(null)}
                                className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                              >
                                Annuler
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setPendingDeleteKey(item.key)}
                              className="min-h-[34px] px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 dark:text-rose-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                              title="Supprimer cette publication"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Supprimer
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* SECTION 4: OPERATIONS (REQUESTS, ORDERS, QUOTES, MESSAGES) */}
          {section === 'operations' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: 'requests', label: `Demandes (${serviceRequests.length})` },
                      { id: 'orders', label: `Commandes (${orders.length})` },
                      { id: 'quotes', label: `Devis (${quotes.length})` },
                      { id: 'messages', label: `Messages (${messages.length})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setOpTab(t.id);
                        setOpStatusFilter('all');
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer tabular-nums ${
                        opTab === t.id
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {opTab !== 'messages' && (
                  <select
                    value={opStatusFilter}
                    onChange={(e) => setOpStatusFilter(e.target.value)}
                    aria-label="Filtrer par statut"
                    className="min-h-[36px] px-3 rounded-lg bg-slate-50 dark:bg-[#0D1C3A] border border-slate-200 dark:border-white/15 text-xs font-semibold text-slate-800 dark:text-white cursor-pointer"
                  >
                    <option value="all">Tous les statuts</option>
                    <option value="pending">En attente</option>
                    {opTab === 'requests' && (
                      <>
                        <option value="accepted">Acceptées</option>
                        <option value="in_progress">En cours</option>
                        <option value="completed">Terminées</option>
                        <option value="cancelled">Annulées</option>
                      </>
                    )}
                    {opTab === 'orders' && (
                      <>
                        <option value="confirmed">Confirmées</option>
                        <option value="delivered">Livrées</option>
                        <option value="cancelled">Annulées</option>
                      </>
                    )}
                    {opTab === 'quotes' && (
                      <>
                        <option value="reviewed">Étudiés</option>
                        <option value="closed">Clôturés</option>
                      </>
                    )}
                  </select>
                )}
              </div>

              {opTab === 'requests' && (
                <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl divide-y divide-slate-100 dark:divide-white/10">
                  {serviceRequests
                    .filter((r) => opStatusFilter === 'all' || r.status === opStatusFilter)
                    .map((r) => (
                      <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              {r.clientName} → {r.technicianName}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/10 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                              {r.status}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                            {r.description}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {r.category} · {r.city} ({r.neighborhood}) · Budget : {formatFcfa(r.estimatedBudgetFcfa)} · {r.clientPhone}
                          </p>
                        </div>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                          {formatDateTimeShort(r.createdAt)}
                        </span>
                      </div>
                    ))}
                  {serviceRequests.filter((r) => opStatusFilter === 'all' || r.status === opStatusFilter).length === 0 && (
                    <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                      Aucune demande trouvée.
                    </div>
                  )}
                </div>
              )}

              {opTab === 'orders' && (
                <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl divide-y divide-slate-100 dark:divide-white/10">
                  {orders
                    .filter((o) => opStatusFilter === 'all' || o.status === opStatusFilter)
                    .map((o) => (
                      <div key={o.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              {o.buyerName} · {formatFcfa(o.totalFcfa)}
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              {o.buyerPhone}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                            {o.itemTitles.join(', ')}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {o.city} — {o.deliveryAddress} · {formatDateTimeShort(o.createdAt)}
                          </p>
                        </div>

                        <select
                          value={o.status}
                          disabled={busyActionKey === `order:${o.id}`}
                          onChange={(e) =>
                            void handleUpdateOrderStatus(o, e.target.value as BoutiqueOrder['status'])
                          }
                          aria-label={`Statut commande ${o.id}`}
                          className="min-h-[36px] px-3 rounded-lg bg-slate-50 dark:bg-[#0D1C3A] border border-slate-200 dark:border-white/15 text-xs font-semibold text-slate-800 dark:text-white cursor-pointer shrink-0"
                        >
                          <option value="pending">En attente</option>
                          <option value="confirmed">Confirmée</option>
                          <option value="delivered">Livrée</option>
                          <option value="cancelled">Annulée</option>
                        </select>
                      </div>
                    ))}
                  {orders.filter((o) => opStatusFilter === 'all' || o.status === opStatusFilter).length === 0 && (
                    <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                      Aucune commande trouvée.
                    </div>
                  )}
                </div>
              )}

              {opTab === 'quotes' && (
                <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl divide-y divide-slate-100 dark:divide-white/10">
                  {quotes
                    .filter((q) => opStatusFilter === 'all' || q.status === opStatusFilter)
                    .map((q) => (
                      <div key={q.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-white">
                            {q.clientName} → {q.companyName}
                          </p>
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                            {q.projectType} : {q.details}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {q.city} · {q.clientPhone} · {formatDateTimeShort(q.createdAt)}
                          </p>
                        </div>

                        <select
                          value={q.status}
                          disabled={busyActionKey === `quote:${q.id}`}
                          onChange={(e) =>
                            void handleUpdateQuoteStatus(q, e.target.value as CompanyQuote['status'])
                          }
                          aria-label={`Statut devis ${q.id}`}
                          className="min-h-[36px] px-3 rounded-lg bg-slate-50 dark:bg-[#0D1C3A] border border-slate-200 dark:border-white/15 text-xs font-semibold text-slate-800 dark:text-white cursor-pointer shrink-0"
                        >
                          <option value="pending">En attente</option>
                          <option value="reviewed">Étudié</option>
                          <option value="closed">Clôturé</option>
                        </select>
                      </div>
                    ))}
                  {quotes.filter((q) => opStatusFilter === 'all' || q.status === opStatusFilter).length === 0 && (
                    <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                      Aucun devis trouvé.
                    </div>
                  )}
                </div>
              )}

              {opTab === 'messages' && (
                <div className="bg-white dark:bg-[#112349] border border-slate-200 dark:border-white/10 rounded-2xl divide-y divide-slate-100 dark:divide-white/10">
                  {messages.slice(0, 60).map((m) => (
                    <div key={m.id} className="p-4 flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-white">
                          {m.senderName} → {m.recipientName}
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-300">{m.text}</p>
                        {m.contextTitle && (
                          <p className="text-[11px] text-blue-600 dark:text-blue-300">{m.contextTitle}</p>
                        )}
                      </div>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                        {formatDateTimeShort(m.createdAt)}
                      </span>
                    </div>
                  ))}
                  {messages.length === 0 && (
                    <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                      Aucun message enregistré.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
