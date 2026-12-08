import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { AppProvider } from '../context/AppContext';

describe('TRACE Frontend UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    globalThis.fetch = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/auth/me')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              user: {
                id: 'user_demo_maya',
                email: 'maya.lin@campus.edu',
                displayName: 'Maya Lin',
                role: 'user',
                isDemoUser: true,
                personaLabel: 'Claimant',
                createdAt: new Date().toISOString(),
              },
              demoModeEnabled: true,
              demoPersonas: [
                {
                  id: 'user_demo_maya',
                  email: 'maya.lin@campus.edu',
                  displayName: 'Maya Lin',
                  role: 'user',
                  isDemoUser: true,
                  personaLabel: 'Claimant',
                  createdAt: new Date().toISOString(),
                },
                {
                  id: 'user_demo_mod',
                  email: 'reed.safety@campus.edu',
                  displayName: 'Agent Reed',
                  role: 'moderator',
                  isDemoUser: true,
                  personaLabel: 'Moderator',
                  createdAt: new Date().toISOString(),
                },
              ],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/system/status')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              status: 'ok',
              aiMode: 'demo_fallback',
              geminiConfigured: false,
              geminiModel: 'gemini-2.5-flash',
              persistenceMode: 'local_json',
              storageMode: 'local_disk',
              demoModeEnabled: true,
              timestamp: new Date().toISOString(),
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/notifications')) {
        return Promise.resolve(new Response(JSON.stringify({ notifications: [] }), { status: 200 }));
      }
      if (url.includes('/api/dashboard')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              stats: {
                lostCount: 5,
                foundCount: 1,
                activeInvestigations: 1,
                qualifiedMatches: 1,
                recoveredCount: 1,
                unreadNotifications: 0,
              },
              recentInvestigations: [],
              recentMatches: [],
              recentLost: [],
              recentFound: [],
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    }) as unknown as typeof fetch;
  });

  it('renders landing page mission and demo entry actions', async () => {
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );

    expect(screen.getByText(/Every lost item leaves a trace/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Launch Demo as Finder/i })).toBeInTheDocument();
  });

  it('renders Dashboard with truthful Deterministic Fallback banner and metrics', async () => {
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/dashboard']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Deterministic Fallback Mode Active/i)).toBeInTheDocument();
    });
    expect(screen.getByText('Investigation Command Dashboard')).toBeInTheDocument();
    expect(screen.getByText('Lost Reports')).toBeInTheDocument();
  });

  it('renders Report Lost Item form with private ownership clues section', async () => {
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/report/lost']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Private Ownership Verification Clues/i)).toBeInTheDocument();
    });
    expect(screen.getByLabelText(/Item Title/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Private verification clue 1/i)).toBeInTheDocument();
  });

  it('synchronizes verification sidebar list immediately after submitting answers', async () => {
    const baseSession = {
      id: 'ver_sync_1',
      matchId: 'match_1',
      lostReportId: 'lost_1',
      foundReportId: 'found_1',
      claimantId: 'user_demo_maya',
      status: 'pending',
      questions: [{ id: 'q_1', prompt: 'Describe the hidden sticker', traitCategory: 'markings' }],
      answers: [],
      evaluation: null,
      attemptCount: 0,
      maxAttempts: 3,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const passedSession = {
      ...baseSession,
      status: 'passed',
      attemptCount: 1,
      answers: [{ questionId: 'q_1', answerText: 'Teal NIAT Robotics sticker', submittedAt: new Date().toISOString() }],
      evaluation: {
        outcome: 'passed',
        score: 100,
        summary: 'Ownership verification passed.',
        perQuestionResults: [{ questionId: 'q_1', status: 'matched', note: 'Matches private clue.' }],
        evaluationMode: 'deterministic_rubric',
      },
    };

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/verification')) {
        return Promise.resolve(new Response(JSON.stringify({ sessions: [baseSession] }), { status: 200 }));
      }
      if (url.endsWith('/api/verification/ver_sync_1')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              session: baseSession,
              match: null,
              lostReport: { id: 'lost_1', title: 'Blue Bag' },
              foundReport: { id: 'found_1', title: 'Found Bag', locationName: 'Library' },
              recovery: null,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.endsWith('/api/verification/ver_sync_1/submit') && init?.method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ session: passedSession, recovery: null }),
            { status: 200 },
          ),
        );
      }
      return origFetch(input, init);
    }) as unknown as typeof fetch;

    const user = userEvent.setup();
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/verification/ver_sync_1']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Attempt 0\/3/i)).toBeInTheDocument();
    });

    await user.type(screen.getByLabelText(/Describe the hidden sticker/i), 'Teal NIAT Robotics sticker');
    await user.click(screen.getByRole('button', { name: /Submit Verification Answers/i }));

    await waitFor(() => {
      expect(screen.getByText(/Attempt 1\/3/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Attempt 0\/3/i)).not.toBeInTheDocument();
  });

  it('navigates to /dashboard before resetting demo data from a detail page and never auto-fills handover code', async () => {
    let resetCalls = 0;
    const fetchedAfterReset: string[] = [];

    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (resetCalls > 0) fetchedAfterReset.push(url);

      if (url.includes('/api/auth/me')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              user: {
                id: 'user_demo_mod',
                email: 'reed.safety@campus.edu',
                displayName: 'Agent Reed',
                role: 'moderator',
                isDemoUser: true,
                personaLabel: 'Moderator',
                createdAt: new Date().toISOString(),
              },
              demoModeEnabled: true,
              demoPersonas: [
                {
                  id: 'user_demo_mod',
                  email: 'reed.safety@campus.edu',
                  displayName: 'Agent Reed',
                  role: 'moderator',
                  isDemoUser: true,
                  personaLabel: 'Moderator',
                  createdAt: new Date().toISOString(),
                },
              ],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/system/status')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              status: 'ok',
              aiMode: 'demo_fallback',
              geminiConfigured: false,
              geminiModel: 'gemini-2.5-flash',
              persistenceMode: 'local_json',
              storageMode: 'local_disk',
              demoModeEnabled: true,
              timestamp: new Date().toISOString(),
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/notifications')) {
        return Promise.resolve(new Response(JSON.stringify({ notifications: [] }), { status: 200 }));
      }
      if (url.endsWith('/api/recoveries')) {
        return Promise.resolve(new Response(JSON.stringify({ recoveries: [] }), { status: 200 }));
      }
      if (url.endsWith('/api/recoveries/rec_detail_1')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              recovery: {
                id: 'rec_detail_1',
                matchId: 'm1',
                verificationSessionId: 'v1',
                lostReportId: 'l1',
                foundReportId: 'f1',
                claimantId: 'user_demo_maya',
                finderId: 'user_demo_marcus',
                status: 'ready_for_pickup',
                handoverMethod: 'campus_desk',
                handoverLocation: 'North Library Desk',
                scheduledFor: null,
                claimantConfirmedAt: null,
                finderConfirmedAt: null,
                recoveredAt: null,
                notes: '',
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              lostReport: { id: 'l1', title: 'Lost Bag' },
              foundReport: { id: 'f1', title: 'Found Bag' },
              match: null,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.endsWith('/api/demo/reset') && init?.method === 'POST') {
        resetCalls += 1;
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, message: 'Demo scenario reset to initial state.' }), {
            status: 200,
          }),
        );
      }
      if (url.includes('/api/dashboard')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              stats: { lostCount: 5, foundCount: 1, activeInvestigations: 0, qualifiedMatches: 0, recoveredCount: 1, unreadNotifications: 0 },
              recentInvestigations: [],
              recentMatches: [],
              recentLost: [],
              recentFound: [],
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    }) as unknown as typeof fetch;

    const user = userEvent.setup();
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/recovery/rec_detail_1']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/6-Character Confirmation Code/i)).toBeInTheDocument();
    });

    // Confirmation code input must NEVER be auto-filled
    expect((screen.getByLabelText(/6-Character Confirmation Code/i) as HTMLInputElement).value).toBe('');

    await user.click(screen.getByRole('button', { name: /Reset Demo/i }));

    await waitFor(() => {
      expect(screen.getByText(/Demo scenario reset to initial state\./i)).toBeInTheDocument();
    });
    expect(screen.getByText('Investigation Command Dashboard')).toBeInTheDocument();
    expect(fetchedAfterReset.some((u) => u.includes('rec_detail_1'))).toBe(false);
  });
});
