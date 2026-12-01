import type { AppUser as User } from './supabase';

export const ADMIN_EMAIL = 'fotsojunior756@gmail.com';

export function isAuthorizedAdminUser(user: User | null | undefined): boolean {
  if (!user || !user.emailVerified || !user.email) {
    return false;
  }
  return user.email.trim().toLowerCase() === ADMIN_EMAIL;
}
