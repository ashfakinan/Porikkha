import type { User } from 'firebase/auth';

// ============================================================================
// ADMIN UID CONFIGURATION
// Replace 'REPLACE_WITH_YOUR_ADMIN_UID' with your Firebase Auth Google UID.
// You can view and copy your UID from the Profile tab after signing in.
// IMPORTANT: Also update the matching UID in firestore.rules!
// ============================================================================
export const ADMIN_UID = 'REPLACE_WITH_YOUR_ADMIN_UID';

// Bootstrapped owner email used until ADMIN_UID is replaced with your exact UID.
export const ADMIN_EMAIL = 'ashfakinan60@gmail.com';

export function isAdminUser(user: User | null | undefined): boolean {
  if (!user) return false;
  if (user.uid === ADMIN_UID) return true;
  if (
    ADMIN_UID === 'REPLACE_WITH_YOUR_ADMIN_UID' &&
    user.email === ADMIN_EMAIL &&
    user.emailVerified
  ) {
    return true;
  }
  return false;
}
