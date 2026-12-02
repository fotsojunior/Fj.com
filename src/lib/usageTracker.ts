import { useEffect, useRef } from 'react';
import { supabase, type AppUser as User } from './supabase';
import { getTimestampMillis } from './notifications';
import type { UserAccount } from '../types';

export const ONLINE_THRESHOLD_MS = 120_000;
const HEARTBEAT_INTERVAL_MS = 60_000;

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
  if (diffSec <= 120) return 'En ligne';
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

export function useUserUsageTracker(
  currentUser: User | null,
  _userAccount: UserAccount | null,
  _currentTab: string
): void {
  const lastTouchRef = useRef(0);

  useEffect(() => {
    if (!currentUser || !currentUser.emailVerified) return;
    const uid = currentUser.uid;

    const touchSupabasePresence = async (force = false) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const now = Date.now();
      if (!force && now - lastTouchRef.current < 45_000) return;
      lastTouchRef.current = now;
      await supabase
        .from('profiles')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', uid)
        .then(() => undefined, () => undefined);
    };

    void touchSupabasePresence(true);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void touchSupabasePresence(false);
      }
    }, HEARTBEAT_INTERVAL_MS);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void touchSupabasePresence(false);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [currentUser?.uid, currentUser?.emailVerified]);
}
