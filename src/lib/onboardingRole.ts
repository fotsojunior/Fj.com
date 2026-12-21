export type OnboardingRole = 'client' | 'technician' | 'vendor' | 'company';

const PENDING_ROLE_KEY = 'fj_pending_onboarding_role_v1';
const ONBOARDING_DONE_PREFIX = 'fj_onboarding_done_v1:';

export function isValidOnboardingRole(value: unknown): value is OnboardingRole {
  return (
    value === 'client' ||
    value === 'technician' ||
    value === 'vendor' ||
    value === 'company'
  );
}

export function getPendingOnboardingRole(): OnboardingRole | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PENDING_ROLE_KEY);
    return isValidOnboardingRole(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function setPendingOnboardingRole(role: OnboardingRole | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (role) {
      window.localStorage.setItem(PENDING_ROLE_KEY, role);
    } else {
      window.localStorage.removeItem(PENDING_ROLE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function hasCompletedOnboarding(uid: string): boolean {
  if (typeof window === 'undefined' || !uid) return false;
  try {
    return window.localStorage.getItem(`${ONBOARDING_DONE_PREFIX}${uid}`) === '1';
  } catch {
    return false;
  }
}

export function markOnboardingCompleted(uid: string): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(`${ONBOARDING_DONE_PREFIX}${uid}`, '1');
    window.localStorage.removeItem(PENDING_ROLE_KEY);
  } catch {
    // ignore storage errors
  }
}
