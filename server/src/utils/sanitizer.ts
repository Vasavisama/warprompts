import type {
  FoundReportPublic,
  FoundReportRecord,
  LostReportPublic,
  LostReportRecord,
  RecoveryPublic,
  RecoveryRecord,
  User,
  UserRecord,
  VerificationSessionPublic,
  VerificationSessionRecord,
} from '@trace/shared';

/** Strips password hashes before exposing a user record over HTTP responses. */
export function sanitizeUser(user: UserRecord): User {
  const { passwordHash: _pw, ...safe } = user;
  return safe;
}

/** Returns true when the authenticated viewer holds moderator or administrator privileges. */
export function isPrivilegedRole(viewer: User | null): boolean {
  return viewer?.role === 'moderator' || viewer?.role === 'admin';
}

/** Redacts private ownership verification traits unless the viewer owns the lost report or is privileged. */
export function sanitizeLostReport(
  report: LostReportRecord,
  viewer: User | null,
  includePrivateForOwner = false,
): LostReportPublic & { privateVerificationTraits?: string[] } {
  const { privateVerificationTraits, ...publicPart } = report;
  if (
    includePrivateForOwner &&
    viewer &&
    (viewer.id === report.reporterId || isPrivilegedRole(viewer))
  ) {
    return { ...publicPart, privateVerificationTraits };
  }
  return publicPart;
}

/** Redacts withheld finder verification details unless the viewer owns the found report or is privileged. */
export function sanitizeFoundReport(
  report: FoundReportRecord,
  viewer: User | null,
  includePrivateForOwner = false,
): FoundReportPublic & { unexposedVisualDetails?: string[] } {
  const { unexposedVisualDetails, ...publicPart } = report;
  if (
    includePrivateForOwner &&
    viewer &&
    (viewer.id === report.finderId || isPrivilegedRole(viewer))
  ) {
    return { ...publicPart, unexposedVisualDetails };
  }
  return publicPart;
}

/**
 * CRITICAL SECURITY INVARIANT:
 * Server-side verification answers & rubric (serverRubric) must NEVER be
 * returned in API responses to claimants or unauthenticated callers.
 */
export function sanitizeVerificationSession(
  session: VerificationSessionRecord,
): VerificationSessionPublic {
  const { serverRubric: _rubric, ...safe } = session;
  return safe;
}

/** Removes the SHA-256 handover code hash and reveals the plaintext pickup code only once to the claimant. */
export function sanitizeRecovery(
  recovery: RecoveryRecord,
  viewer: User | null,
  claimantOneTimeCode?: string,
): RecoveryPublic {
  const { handoverCodeHash: _hash, ...rest } = recovery;
  if (
    claimantOneTimeCode &&
    viewer &&
    viewer.id === recovery.claimantId
  ) {
    return { ...rest, handoverCode: claimantOneTimeCode };
  }
  return rest;
}

/** Strips ASCII control characters and angle brackets from user-supplied text fields. */
export function cleanText(input: string): string {
  return input.replace(/[\u0000-\u001F\u007F<>]/g, '').trim();
}
