import type {
  AgentExecutionRecord,
  AuditLogRecord,
  FoundReportPublic,
  InvestigationRecord,
  LostReportPublic,
  MatchRecord,
  MatchingWeights,
  NotificationRecord,
  RecoveryPublic,
  SystemStatus,
  User,
  VerificationSessionPublic,
} from '@trace/shared';

export interface EnrichedMatch extends MatchRecord {
  lostReport: LostReportPublic | null;
  foundReport: FoundReportPublic | null;
  verificationSession: VerificationSessionPublic | null;
}

export interface DashboardData {
  stats: {
    lostCount: number;
    foundCount: number;
    activeInvestigations: number;
    qualifiedMatches: number;
    recoveredCount: number;
    unreadNotifications: number;
  };
  recentInvestigations: InvestigationRecord[];
  recentMatches: MatchRecord[];
  recentLost: LostReportPublic[];
  recentFound: FoundReportPublic[];
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers ?? {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getSystemStatus: () => requestJson<SystemStatus>('/api/system/status'),
  getAuthMe: () =>
    requestJson<{ user: User | null; demoModeEnabled: boolean; demoPersonas: User[] }>(
      '/api/auth/me',
    ),
  switchDemoPersona: (personaId: string) =>
    requestJson<{ user: User }>('/api/auth/demo-switch', {
      method: 'POST',
      body: JSON.stringify({ personaId }),
    }),
  login: (email: string, password: string) =>
    requestJson<{ user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (email: string, displayName: string, password: string) =>
    requestJson<{ user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, displayName, password }),
    }),
  logout: () => requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  resetDemo: () => requestJson<{ ok: boolean; message: string }>('/api/demo/reset', { method: 'POST' }),

  getDashboard: () => requestJson<DashboardData>('/api/dashboard'),

  listLostReports: () =>
    requestJson<{ reports: LostReportPublic[] }>('/api/reports/lost'),
  getLostReport: (id: string) =>
    requestJson<{ report: LostReportPublic & { privateVerificationTraits?: string[] } }>(
      `/api/reports/lost/${id}`,
    ),
  createLostReport: (formData: FormData) =>
    requestJson<{ report: LostReportPublic; investigation: InvestigationRecord }>(
      '/api/reports/lost?async=true',
      { method: 'POST', body: formData },
    ),

  listFoundReports: () =>
    requestJson<{ reports: FoundReportPublic[] }>('/api/reports/found'),
  getFoundReport: (id: string) =>
    requestJson<{ report: FoundReportPublic }>(`/api/reports/found/${id}`),
  createFoundReport: (formData: FormData) =>
    requestJson<{ report: FoundReportPublic; investigation: InvestigationRecord }>(
      '/api/reports/found?async=true',
      { method: 'POST', body: formData },
    ),

  listInvestigations: () =>
    requestJson<{ investigations: InvestigationRecord[] }>('/api/investigations'),
  getInvestigation: (id: string) =>
    requestJson<{
      investigation: InvestigationRecord;
      executions: AgentExecutionRecord[];
      matches: MatchRecord[];
    }>(`/api/investigations/${id}`),

  listMatches: () => requestJson<{ matches: EnrichedMatch[] }>('/api/matches'),
  getMatchDetail: (id: string) =>
    requestJson<{
      match: MatchRecord;
      lostReport: LostReportPublic | null;
      foundReport: FoundReportPublic | null;
      verificationSession: VerificationSessionPublic | null;
      recovery: RecoveryPublic | null;
    }>(`/api/matches/${id}`),

  listVerificationSessions: () =>
    requestJson<{ sessions: VerificationSessionPublic[] }>('/api/verification'),
  getVerificationSession: (id: string) =>
    requestJson<{
      session: VerificationSessionPublic;
      match: MatchRecord | null;
      lostReport: LostReportPublic | null;
      foundReport: FoundReportPublic | null;
      recovery: RecoveryPublic | null;
    }>(`/api/verification/${id}`),
  initiateVerification: (matchId: string) =>
    requestJson<{ session: VerificationSessionPublic }>('/api/verification/initiate', {
      method: 'POST',
      body: JSON.stringify({ matchId }),
    }),
  submitVerificationAnswers: (
    sessionId: string,
    answers: Array<{ questionId: string; answerText: string }>,
  ) =>
    requestJson<{
      session: VerificationSessionPublic;
      recovery: RecoveryPublic | null;
    }>(`/api/verification/${sessionId}/submit`, {
      method: 'POST',
      body: JSON.stringify({ answers }),
    }),
  moderatorResolveVerification: (
    sessionId: string,
    decision: 'passed' | 'failed',
    notes: string,
  ) =>
    requestJson<{ session: VerificationSessionPublic; recovery: RecoveryPublic | null }>(
      `/api/verification/${sessionId}/moderator-resolve`,
      {
        method: 'POST',
        body: JSON.stringify({ decision, notes }),
      },
    ),

  listNotifications: () =>
    requestJson<{ notifications: NotificationRecord[] }>('/api/notifications'),
  markNotificationRead: (id: string) =>
    requestJson<{ notification: NotificationRecord }>(`/api/notifications/${id}/read`, {
      method: 'POST',
    }),

  listRecoveries: () => requestJson<{ recoveries: RecoveryPublic[] }>('/api/recoveries'),
  getRecoveryDetail: (id: string) =>
    requestJson<{
      recovery: RecoveryPublic;
      lostReport: LostReportPublic | null;
      foundReport: FoundReportPublic | null;
      match: MatchRecord | null;
    }>(`/api/recoveries/${id}`),
  issuePickupCode: (id: string) =>
    requestJson<{ recovery: RecoveryPublic; handoverCode: string }>(
      `/api/recoveries/${id}/issue-code`,
      { method: 'POST' },
    ),
  scheduleRecovery: (
    id: string,
    payload: {
      handoverMethod: 'campus_desk' | 'safe_public_meetup' | 'courier';
      handoverLocation: string;
      scheduledFor: string;
      notes?: string;
    },
  ) =>
    requestJson<{ recovery: RecoveryPublic }>(`/api/recoveries/${id}/schedule`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  confirmHandover: (id: string, handoverCode: string, notes?: string) =>
    requestJson<{ recovery: RecoveryPublic }>(`/api/recoveries/${id}/confirm`, {
      method: 'POST',
      body: JSON.stringify({ handoverCode, notes }),
    }),

  getModeratorOverview: () =>
    requestJson<{
      pendingReviews: VerificationSessionPublic[];
      weights: MatchingWeights;
      auditLogs: AuditLogRecord[];
      investigations: InvestigationRecord[];
      systemStatus: SystemStatus;
    }>('/api/moderator/overview'),
  updateMatchingWeights: (weights: MatchingWeights) =>
    requestJson<{ weights: MatchingWeights }>('/api/moderator/weights', {
      method: 'PUT',
      body: JSON.stringify(weights),
    }),
};

export function subscribeInvestigationStream(
  investigationId: string,
  onUpdate: (payload: {
    investigation: InvestigationRecord;
    executions: AgentExecutionRecord[];
    matches: MatchRecord[];
  }) => void,
): () => void {
  const source = new EventSource(`/api/investigations/${investigationId}/stream`, {
    withCredentials: true,
  });
  source.onmessage = (event) => {
    try {
      const parsed = JSON.parse(event.data);
      onUpdate(parsed);
    } catch {
      // ignore malformed event
    }
  };
  return () => source.close();
}
