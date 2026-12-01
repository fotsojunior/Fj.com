import { useEffect, useRef } from 'react';
import type { AppUser as User } from './supabase';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth as firebaseAuth, db, isFirestoreOfflineError } from './firebase';
import { getTimestampMillis } from './notifications';
import { sanitizeMediaUrl } from './url';
import type { UserAccount } from '../types';

export const ONLINE_THRESHOLD_MS = 90_000;
const FLUSH_INTERVAL_MS = 30_000;

export function getLocalDateKey(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatDurationHuman(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;

  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  }
  return `${seconds}s`;
}

export function formatRelativeActivity(lastActiveAt: unknown, nowMs = Date.now()): string {
  const ts = getTimestampMillis(lastActiveAt);
  if (!ts) return 'Jamais';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec <= 90) return 'En ligne';
  if (diffSec < 3600) return `Il y a ${Math.floor(diffSec / 60)} min`;
  if (diffSec < 86_400) return `Il y a ${Math.floor(diffSec / 3600)} h`;
  const days = Math.floor(diffSec / 86_400);
  return `Il y a ${days} j`;
}

export function isUserOnlineNow(lastActiveAt: unknown, nowMs = Date.now()): boolean {
  const ts = getTimestampMillis(lastActiveAt);
  if (!ts) return false;
  return nowMs - ts <= ONLINE_THRESHOLD_MS;
}

interface UsageAccumulator {
  uid: string;
  hydrated: boolean;
  docExists: boolean;
  baseTotalSeconds: number;
  baseTodaySeconds: number;
  baseDateKey: string;
  sessionCount: number;
  pendingSeconds: number;
  sessionIncremented: boolean;
  flushing: boolean;
}

export function useUserUsageTracker(
  currentUser: User | null,
  userAccount: UserAccount | null,
  currentTab: string
): void {
  const currentTabRef = useRef(currentTab);
  const userAccountRef = useRef(userAccount);
  const userRef = useRef(currentUser);
  currentTabRef.current = currentTab;
  userAccountRef.current = userAccount;
  userRef.current = currentUser;

  const accRef = useRef<UsageAccumulator | null>(null);

  useEffect(() => {
    if (!currentUser || !currentUser.emailVerified || firebaseAuth.currentUser?.uid !== currentUser.uid) {
      accRef.current = null;
      return;
    }

    const uid = currentUser.uid;
    let cancelled = false;
    const todayKey = getLocalDateKey();

    accRef.current = {
      uid,
      hydrated: false,
      docExists: false,
      baseTotalSeconds: 0,
      baseTodaySeconds: 0,
      baseDateKey: todayKey,
      sessionCount: 1,
      pendingSeconds: 0,
      sessionIncremented: false,
      flushing: false,
    };

    const resolveMeta = () => {
      const user = userRef.current;
      const acct = userAccountRef.current;
      const rawName = (
        acct?.displayName ||
        user?.displayName ||
        user?.email?.split('@')[0] ||
        'Membre FJ'
      ).trim();
      const displayName = rawName.length >= 2 ? rawName.slice(0, 80) : 'Membre FJ';
      const rawEmail = (acct?.email || user?.email || 'user@fjcameroun.cm').trim();
      const email = rawEmail.length >= 3 ? rawEmail.slice(0, 160) : 'user@fjcameroun.cm';
      const avatarUrl = sanitizeMediaUrl(acct?.avatarUrl || user?.photoURL || '').slice(0, 1000);
      const rawCity = (acct?.city || 'Bertoua').trim();
      const city = rawCity.length >= 2 ? rawCity.slice(0, 50) : 'Bertoua';
      const tabRaw = (currentTabRef.current || 'accueil').trim();
      const safeTab = tabRaw.length >= 2 ? tabRaw.slice(0, 40) : 'accueil';
      const deviceType: 'mobile' | 'desktop' =
        typeof window !== 'undefined' && window.innerWidth < 768 ? 'mobile' : 'desktop';
      return { displayName, email, avatarUrl, city, safeTab, deviceType };
    };

    const flush = async (forceWrite = false) => {
      const acc = accRef.current;
      const user = userRef.current;
      if (!acc || acc.uid !== uid || !acc.hydrated || acc.flushing || !user || !user.emailVerified) {
        return;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return;
      }
      if (!forceWrite && acc.pendingSeconds <= 0 && acc.docExists) {
        return;
      }

      acc.flushing = true;
      const delta = Math.max(0, Math.min(3600, Math.floor(acc.pendingSeconds)));
      acc.pendingSeconds = Math.max(0, acc.pendingSeconds - delta);

      const nowDateKey = getLocalDateKey();
      const nextTotal = Math.min(100_000_000, acc.baseTotalSeconds + delta);
      const nextTodayBase = acc.baseDateKey === nowDateKey ? acc.baseTodaySeconds : 0;
      const nextToday = Math.min(86_400, nextTodayBase + delta);
      const nextSessions = acc.docExists
        ? acc.sessionIncremented
          ? acc.sessionCount
          : Math.min(1_000_000, acc.sessionCount + 1)
        : 1;

      const { displayName, email, avatarUrl, city, safeTab, deviceType } = resolveMeta();
      const usageDocRef = doc(db, 'userUsage', uid);

      try {
        if (!acc.docExists) {
          await setDoc(usageDocRef, {
            uid,
            displayName,
            email,
            avatarUrl,
            city,
            totalSeconds: Math.min(3600, nextTotal),
            todaySeconds: Math.min(3600, nextToday),
            todayDateKey: nowDateKey,
            sessionCount: 1,
            currentTab: safeTab,
            deviceType,
            lastActiveAt: serverTimestamp(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          acc.docExists = true;
          acc.sessionIncremented = true;
        } else {
          await updateDoc(usageDocRef, {
            displayName,
            email,
            avatarUrl,
            city,
            totalSeconds: nextTotal,
            todaySeconds: nextToday,
            todayDateKey: nowDateKey,
            sessionCount: nextSessions,
            currentTab: safeTab,
            deviceType,
            lastActiveAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          acc.sessionIncremented = true;
        }

        acc.baseTotalSeconds = nextTotal;
        acc.baseTodaySeconds = nextToday;
        acc.baseDateKey = nowDateKey;
        acc.sessionCount = nextSessions;
      } catch (err) {
        // Restore unsaved delta so active time is not lost on transient failures
        acc.pendingSeconds += delta;
        if (!isFirestoreOfflineError(err)) {
          // Non-fatal telemetry write error
        }
      } finally {
        acc.flushing = false;
      }
    };

    void (async () => {
      try {
        const snap = await getDoc(doc(db, 'userUsage', uid));
        if (cancelled || !accRef.current || accRef.current.uid !== uid) return;
        if (snap.exists()) {
          const data = snap.data();
          accRef.current.docExists = true;
          accRef.current.baseTotalSeconds = Math.max(0, Number(data.totalSeconds || 0));
          accRef.current.baseTodaySeconds = Math.max(0, Number(data.todaySeconds || 0));
          accRef.current.baseDateKey = String(data.todayDateKey || todayKey);
          accRef.current.sessionCount = Math.max(1, Number(data.sessionCount || 1));
        }
        accRef.current.hydrated = true;
        await flush(true);
      } catch {
        if (!cancelled && accRef.current && accRef.current.uid === uid) {
          accRef.current.hydrated = true;
        }
      }
    })();

    const tickInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible' && accRef.current?.uid === uid) {
        accRef.current.pendingSeconds += 1;
      }
    }, 1000);

    const flushInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void flush(true);
      }
    }, FLUSH_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flush(true);
      } else {
        void flush(true);
      }
    };

    const handlePageHide = () => {
      void flush(true);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      cancelled = true;
      window.clearInterval(tickInterval);
      window.clearInterval(flushInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      void flush(true);
    };
  }, [currentUser?.uid, currentUser?.emailVerified]);

  // Flush tab change immediately so admin sees real-time screen changes
  useEffect(() => {
    const acc = accRef.current;
    const user = userRef.current;
    if (!acc || !acc.hydrated || !acc.docExists || acc.flushing || !user || !user.emailVerified || firebaseAuth.currentUser?.uid !== user.uid) {
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const tabRaw = (currentTab || 'accueil').trim();
    const safeTab = tabRaw.length >= 2 ? tabRaw.slice(0, 40) : 'accueil';
    void updateDoc(doc(db, 'userUsage', user.uid), {
      currentTab: safeTab,
      lastActiveAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => {
      // ignore transient telemetry error
    });
  }, [currentTab]);
}
