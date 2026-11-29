import { serverTimestamp } from 'firebase/firestore';
import type { NotificationType } from '../types';

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidFirestoreId(value: string | undefined | null): value is string {
  return typeof value === 'string' && VALID_ID_REGEX.test(value);
}

export interface CreateNotificationInput {
  recipientUid: string;
  senderUid: string;
  senderName: string;
  senderAvatarUrl?: string;
  type: NotificationType;
  title: string;
  body: string;
  contextTitle?: string;
  relatedId: string;
}

export function buildNotificationPayload(input: CreateNotificationInput) {
  const safeSenderName = (input.senderName || 'Membre FJ').trim().slice(0, 80);
  const resolvedSenderName = safeSenderName.length >= 2 ? safeSenderName : 'Membre FJ';

  const safeTitle = (input.title || 'Nouvelle notification').trim().slice(0, 120);
  const resolvedTitle = safeTitle.length >= 2 ? safeTitle : 'Notification FJ';

  const safeBody = (input.body || 'Nouvelle activité sur votre compte.').trim().slice(0, 300);
  const resolvedBody = safeBody.length >= 1 ? safeBody : 'Nouvelle activité.';

  return {
    recipientUid: input.recipientUid.slice(0, 128),
    senderUid: input.senderUid.slice(0, 128),
    senderName: resolvedSenderName,
    senderAvatarUrl: (input.senderAvatarUrl || '').slice(0, 1000),
    type: input.type,
    title: resolvedTitle,
    body: resolvedBody,
    contextTitle: (input.contextTitle || '').trim().slice(0, 120),
    relatedId: input.relatedId.slice(0, 128),
    read: false,
    createdAt: serverTimestamp(),
  };
}

export function getTimestampMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return Number.isFinite(ts) ? ts : 0;
  if (ts instanceof Date) return Number.isFinite(ts.getTime()) ? ts.getTime() : 0;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof ts === 'object') {
    const obj = ts as { toMillis?: () => number; seconds?: unknown; nanoseconds?: unknown };
    if (typeof obj.toMillis === 'function') {
      return obj.toMillis();
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      const nanos = typeof obj.nanoseconds === 'number' && Number.isFinite(obj.nanoseconds) ? obj.nanoseconds : 0;
      return obj.seconds * 1000 + Math.floor(nanos / 1e6);
    }
  }
  return 0;
}

export function formatRelativeTimeFr(ts: unknown): string {
  const ms = getTimestampMillis(ts);
  if (!ms) return "À l'instant";
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 45) return "À l'instant";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Il y a ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Il y a ${diffHours} h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Hier';
  if (diffDays < 7) return `Il y a ${diffDays} j`;
  return new Date(ms).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
}

export function playNotificationChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playNote = (freq: number, start: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.06, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    };

    playNote(784, now, 0.14);
    playNote(1046.5, now + 0.11, 0.18);

    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 500);
  } catch {
    // Ignore audio errors if blocked by browser autoplay policy
  }
}
