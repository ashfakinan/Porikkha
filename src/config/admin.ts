import type { User } from 'firebase/auth';

// ============================================================================
// STRICT ADMIN ACCESS CONTROL
// Only this verified Google account can open /admin and pass Firestore admin rules.
// Matching rule enforced server-side in firestore.rules -> isAdmin().
// ============================================================================
export const ADMIN_EMAIL = 'ashfakinan26@gmail.com';

export function isAdminUser(user: User | null | undefined): boolean {
  if (!user) return false;
  return (
    user.email?.trim().toLowerCase() === ADMIN_EMAIL &&
    user.emailVerified === true
  );
}
