export const STORY_TTL_MS = 24 * 60 * 60 * 1000;

export function getStoryCreatedMillis(createdAt: unknown): number | null {
  if (!createdAt) return null;
  if (typeof createdAt === 'number' && Number.isFinite(createdAt)) {
    return createdAt;
  }
  if (createdAt instanceof Date) {
    const ms = createdAt.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  const maybeTs = createdAt as {
    toMillis?: () => number;
    seconds?: number;
    nanoseconds?: number;
  };
  if (typeof maybeTs.toMillis === 'function') {
    const ms = maybeTs.toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof maybeTs.seconds === 'number' && Number.isFinite(maybeTs.seconds)) {
    const nanos = typeof maybeTs.nanoseconds === 'number' ? maybeTs.nanoseconds : 0;
    return maybeTs.seconds * 1000 + Math.floor(nanos / 1_000_000);
  }
  return null;
}

export function isStoryExpired(createdAt: unknown, nowMs = Date.now()): boolean {
  const createdMs = getStoryCreatedMillis(createdAt);
  if (createdMs === null) {
    // Pending serverTimestamp on an optimistic local write -> keep visible
    return false;
  }
  return nowMs - createdMs >= STORY_TTL_MS;
}

export function formatStoryRemainingTime(createdAt: unknown, nowMs = Date.now()): string {
  const createdMs = getStoryCreatedMillis(createdAt);
  if (createdMs === null) return '24 h restantes';
  const remainingMs = Math.max(0, createdMs + STORY_TTL_MS - nowMs);
  if (remainingMs <= 0) return 'Expiré';
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  if (totalMinutes < 60) {
    return `${totalMinutes} min restantes`;
  }
  const remainingHours = Math.ceil(remainingMs / (60 * 60_000));
  return `${remainingHours} h restantes`;
}
