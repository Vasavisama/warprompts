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

export function sanitizeUser(user: UserRecord): User {
  const { passwordHash: _pw, ...safe } = user;
  return safe;
}

export function isPrivilegedRole(viewer: User | null): boolean {
  return viewer?.role === 'moderator' || viewer?.role === 'admin';
}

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

export function cleanText(input: string): string {
  return input.replace(/[\u0000-\u001F\u007F<>]/g, '').trim();
}
