import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { AppProvider } from '../context/AppContext';
import { prepareImageForUpload } from '../utils/imageUpload';

function mockFetchHandlers(overrides?: {
  user?: Record<string, unknown> | null;
  demoModeEnabled?: boolean;
  notifications?: Array<Record<string, unknown>>;
  investigations?: Array<Record<string, unknown>>;
  failInvestigations?: boolean;
  failDemoSwitch?: boolean;
  onMarkRead?: (id: string) => void;
  onSaveWeights?: (body: unknown) => void;
}) {
  const user =
    overrides?.user === undefined
      ? {
          id: 'user_demo_maya',
          email: 'maya.lin@campus.edu',
          displayName: 'Maya Lin',
          role: 'user',
          isDemoUser: true,
          personaLabel: 'Claimant',
          createdAt: '2026-01-01T00:00:00.000Z',
        }
      : overrides.user;

  return vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();

    if (url.includes('/api/auth/me')) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            user,
            demoModeEnabled: overrides?.demoModeEnabled ?? true,
            demoPersonas: [],
          }),
          { status: 200 },
        ),
      );
    }
    if (url.includes('/api/auth/demo-switch') && init?.method === 'POST') {
      if (overrides?.failDemoSwitch) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: 'Demo mode disabled on server.' }), {
            status: 403,
          }),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({ user }), { status: 200 }));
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
            demoModeEnabled: overrides?.demoModeEnabled ?? true,
            timestamp: '2026-01-01T00:00:00.000Z',
          }),
          { status: 200 },
        ),
      );
    }
    if (url.match(/\/api\/notifications\/([^/]+)\/read/) && init?.method === 'POST') {
      const id = url.match(/\/api\/notifications\/([^/]+)\/read/)?.[1] ?? '';
      overrides?.onMarkRead?.(id);
      return Promise.resolve(new Response(JSON.stringify({ notification: { id } }), { status: 200 }));
    }
    if (url.includes('/api/notifications')) {
      return Promise.resolve(
        new Response(
          JSON.stringify({ notifications: overrides?.notifications ?? [] }),
          { status: 200 },
        ),
      );
    }
    if (url.endsWith('/api/investigations')) {
      if (overrides?.failInvestigations) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: 'Database offline' }), { status: 500 }),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({ investigations: overrides?.investigations ?? [] }),
          { status: 200 },
        ),
      );
    }
    if (url.endsWith('/api/moderator/overview')) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            pendingReviews: [],
            weights: {
              visual: 0.2,
              category: 0.14,
              color: 0.12,
              brand: 0.1,
              characteristics: 0.14,
              distinctiveMarks: 0.1,
              description: 0.08,
              timeProximity: 0.06,
              locationProximity: 0.06,
            },
            auditLogs: [
              {
                id: 'aud_1',
                actorId: 'user_demo_mod',
                actorRole: 'moderator',
                action: 'system_boot',
                resourceType: 'system',
                resourceId: 'trace',
                metadata: {},
                createdAt: '2026-01-01T00:00:00.000Z',
              },
            ],
            investigations: [],
            systemStatus: {},
          }),
          { status: 200 },
        ),
      );
    }
    if (url.endsWith('/api/moderator/weights') && init?.method === 'PUT') {
      const body = init.body ? JSON.parse(String(init.body)) : {};
      overrides?.onSaveWeights?.(body);
      return Promise.resolve(new Response(JSON.stringify({ weights: body }), { status: 200 }));
    }
    return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
  }) as unknown as typeof fetch;
}

describe('Client Upload Utils & Accessible Pages', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('validates MIME types and size limits in prepareImageForUpload', async () => {
    const badMime = new File(['abc'], 'doc.pdf', { type: 'application/pdf' });
    await expect(prepareImageForUpload(badMime)).rejects.toThrow(/Unsupported image format/i);

    const oversized = new File([new Uint8Array(10 * 1024 * 1024 + 10)], 'huge.jpg', {
      type: 'image/jpeg',
    });
    await expect(prepareImageForUpload(oversized)).rejects.toThrow(/maximum 10 MB/i);

    const validSmall = new File([new Uint8Array(1024)], 'photo.png', { type: 'image/png' });
    const prepared = await prepareImageForUpload(validSmall);
    expect(prepared).toBe(validSmall);
  });

  it('exposes skip link, accessible mobile drawer, and Escape dismissal in ShellLayout', async () => {
    globalThis.fetch = mockFetchHandlers();
    const user = userEvent.setup();

    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/history']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );

    const skipLink = await screen.findByRole('link', { name: /Skip to main content/i });
    expect(skipLink).toHaveAttribute('href', '#main-content');
    expect(document.getElementById('main-content')).toHaveAttribute('tabindex', '-1');

    const menuButton = screen.getByRole('button', { name: /Open navigation menu/i });
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');

    await user.click(menuButton);
    expect(menuButton).toHaveAttribute('aria-expanded', 'true');
    const drawer = screen.getByRole('dialog', { name: /Navigation menu/i });
    expect(drawer).toHaveAttribute('aria-modal', 'true');

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Navigation menu/i })).not.toBeInTheDocument();
    });
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');
  });

  it('hides demo shortcuts when demoModeEnabled is false and reports demo switch errors cleanly', async () => {
    globalThis.fetch = mockFetchHandlers({ demoModeEnabled: false });

    const { unmount } = render(
      <AppProvider>
        <MemoryRouter initialEntries={['/']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Report Found Item/i })).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Launch Demo as Finder/i })).not.toBeInTheDocument();
    unmount();

    globalThis.fetch = mockFetchHandlers({ demoModeEnabled: true, failDemoSwitch: true });
    const user = userEvent.setup();
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );

    const demoBtn = await screen.findByRole('button', { name: /Launch Demo as Finder/i });
    await user.click(demoBtn);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Demo mode disabled on server/i);
    });
  });

  it('renders HistoryPage empty, populated, and error states cleanly', async () => {
    globalThis.fetch = mockFetchHandlers({ failInvestigations: true });
    const { unmount } = render(
      <AppProvider>
        <MemoryRouter initialEntries={['/history']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Database offline/i);
    });
    unmount();

    globalThis.fetch = mockFetchHandlers({
      investigations: [
        {
          id: 'inv_hist_1',
          triggerReportId: 'found_1',
          triggerReportType: 'found',
          status: 'completed',
          currentStage: 'Recovered',
          aiMode: 'demo_fallback',
          startedAt: '2026-01-01T10:00:00.000Z',
          completedAt: '2026-01-01T10:05:00.000Z',
          summary: 'Matched and recovered item cleanly.',
          error: null,
        },
      ],
    });
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/history']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Matched and recovered item cleanly\./i)).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /View Trace/i })).toHaveAttribute(
      'href',
      '/investigations/inv_hist_1',
    );
  });

  it('renders NotificationsPage mark-as-read action and ModeratorPage governance console', async () => {
    const markReadSpy = vi.fn();
    globalThis.fetch = mockFetchHandlers({
      notifications: [
        {
          id: 'notif_1',
          userId: 'user_demo_maya',
          type: 'match_found',
          title: 'Potential Match Found',
          body: 'Review candidate match and verify ownership.',
          relatedEntityType: 'match',
          relatedEntityId: 'match_9',
          dedupeKey: 'k1',
          readAt: null,
          createdAt: '2026-01-01T10:00:00.000Z',
        },
      ],
      onMarkRead: markReadSpy,
    });

    const user = userEvent.setup();
    const { unmount } = render(
      <AppProvider>
        <MemoryRouter initialEntries={['/notifications']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Potential Match Found')).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: /Read/i }));
    await waitFor(() => {
      expect(markReadSpy).toHaveBeenCalledWith('notif_1');
    });
    unmount();

    const saveWeightsSpy = vi.fn();
    globalThis.fetch = mockFetchHandlers({
      user: {
        id: 'user_demo_mod',
        email: 'reed.safety@campus.edu',
        displayName: 'Agent Reed',
        role: 'moderator',
        isDemoUser: true,
        personaLabel: 'Moderator',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      onSaveWeights: saveWeightsSpy,
    });

    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/moderator']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/9-Dimension Matching Weights/i)).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: /Save Matching Weights/i }));
    await waitFor(() => {
      expect(saveWeightsSpy).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByRole('status')).toHaveTextContent(/Matching weights updated\./i);
  });
});
