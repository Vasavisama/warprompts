import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  Cpu,
  FileSearch,
  FolderSearch,
  History,
  LayoutDashboard,
  Menu,
  PackageCheck,
  PlusCircle,
  RefreshCw,
  Scale,
  SearchCheck,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';

export const ShellLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    user,
    demoModeEnabled,
    demoPersonas,
    systemStatus,
    unreadCount,
    switchDemoPersona,
    resetDemoData,
  } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const closeDrawerRef = useRef<HTMLButtonElement | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!mobileOpen) return;
    closeDrawerRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  const handlePersonaChange = async (personaId: string) => {
    setSwitching(true);
    setBanner(null);
    try {
      await switchDemoPersona(personaId);
    } finally {
      setSwitching(false);
    }
  };

  const handleResetDemo = async (switchToModFirst = false) => {
    setResetting(true);
    setBanner(null);
    try {
      navigate('/dashboard', { replace: true });
      await new Promise((r) => setTimeout(r, 0));
      if (switchToModFirst) {
        await switchDemoPersona('user_demo_mod');
      }
      await resetDemoData();
      setBanner({ type: 'success', text: 'Demo scenario reset to initial state.' });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to reset demo data.',
      });
    } finally {
      setResetting(false);
    }
  };

  const primaryNav = [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/report/lost', label: 'Report Lost Item', icon: ShieldAlert },
    { to: '/report/found', label: 'Report Found Item', icon: PlusCircle },
    { to: '/investigations', label: 'AI Investigation Centre', icon: Activity },
    { to: '/matches', label: 'Potential Matches', icon: SearchCheck },
    { to: '/verification', label: 'Ownership Verification', icon: UserCheck },
    { to: '/recovery', label: 'Recovery & Handover', icon: PackageCheck },
  ];

  const secondaryNav = [
    { to: '/reports', label: 'All Reports', icon: FolderSearch },
    { to: '/notifications', label: 'Notifications', icon: Bell, badge: unreadCount },
    { to: '/history', label: 'Investigation History', icon: History },
    { to: '/moderator', label: 'Moderator Review', icon: Scale },
  ];

  const renderLinks = (onNavigate?: () => void) => (
    <div className="flex flex-1 flex-col gap-6 overflow-y-auto px-3 py-4">
      <div>
        <p className="mb-2 px-3 font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Core Workflow
        </p>
        <nav aria-label="Core investigation workflow" className="space-y-1">
          {primaryNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-inset ring-cyan-500/30'
                      : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>

      <div>
        <p className="mb-2 px-3 font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Operations &amp; Audit
        </p>
        <nav aria-label="Operations and audit" className="space-y-1">
          {secondaryNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-inset ring-cyan-500/30'
                      : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                  }`
                }
              >
                <span className="flex items-center gap-3 truncate">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge ? (
                  <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-300">
                    {item.badge}
                  </span>
                ) : null}
              </NavLink>
            );
          })}
        </nav>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#060913] text-slate-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-cyan-400 focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-slate-950 focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Desktop Sidebar */}
      <aside
        aria-label="Primary sidebar"
        className="hidden w-64 shrink-0 flex-col border-r border-slate-800/90 bg-[#080D1A] lg:flex"
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-800/90 px-5">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/15 ring-1 ring-cyan-400/40">
              <FileSearch className="h-4 w-4 text-cyan-300" />
            </div>
            <div>
              <span className="block text-sm font-bold tracking-wider text-white">TRACE</span>
              <span className="block font-mono text-[10px] text-slate-400">DETECTIVE ENGINE</span>
            </div>
          </Link>
        </div>
        {renderLinks()}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside
            id="mobile-nav-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="relative flex w-72 flex-col border-r border-slate-800 bg-[#080D1A]"
          >
            <div className="flex h-16 items-center justify-between border-b border-slate-800 px-5">
              <span className="text-sm font-bold tracking-wider text-white">TRACE</span>
              <button
                ref={closeDrawerRef}
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileOpen(false)}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderLinks(() => setMobileOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-[#060913]/95 px-4 py-3 backdrop-blur lg:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav-drawer"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-slate-800 p-2 text-slate-300 hover:bg-slate-800 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            {/* Truthful System Mode Telemetry */}
            {systemStatus && (
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium ${
                    systemStatus.aiMode === 'live_gemini'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                  }`}
                >
                  <Cpu className="h-3.5 w-3.5" />
                  {systemStatus.aiMode === 'live_gemini'
                    ? `AI: LIVE GEMINI (${systemStatus.geminiModel})`
                    : 'AI: DETERMINISTIC FALLBACK'}
                </span>
                <span className="hidden items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/90 px-2.5 py-1 font-mono text-[11px] text-slate-300 sm:inline-flex">
                  {systemStatus.persistenceMode === 'supabase'
                    ? 'DB: SUPABASE POSTGRES'
                    : systemStatus.persistenceMode === 'firestore'
                      ? 'DB: FIRESTORE'
                      : 'DB: LOCAL STORE'}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {demoModeEnabled && demoPersonas.length > 0 && (
              <div className="flex items-center gap-2">
                <label htmlFor="demo-persona-select" className="sr-only">
                  Active Demo Persona
                </label>
                <select
                  id="demo-persona-select"
                  aria-label="Active Demo Persona"
                  disabled={switching}
                  value={user?.id ?? ''}
                  onChange={(e) => {
                    if (e.target.value) void handlePersonaChange(e.target.value);
                  }}
                  className="rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-1.5 text-xs font-medium text-slate-100 focus:border-cyan-400 focus:outline-none"
                >
                  <option value="" disabled>
                    Select Demo Persona...
                  </option>
                  {demoPersonas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.displayName} — {p.personaLabel || p.role}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void handleResetDemo(false)}
                  disabled={resetting}
                  title="Reset demo scenario to initial state (Moderator required)"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">Reset Demo</span>
                </button>
              </div>
            )}

            <Link
              to="/auth"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-[#0B1120] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/40"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-cyan-400" />
              <span>{user ? `${user.displayName} (${user.role})` : 'Sign In / Demo'}</span>
            </Link>
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-7xl flex-1 p-4 focus:outline-none lg:p-6"
        >
          {banner && (
            <div
              role={banner.type === 'error' ? 'alert' : 'status'}
              aria-live={banner.type === 'error' ? 'assertive' : 'polite'}
              className={`mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
                banner.type === 'error'
                  ? 'border-rose-500/40 bg-rose-950/30 text-rose-200'
                  : 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200'
              }`}
            >
              <span>{banner.text}</span>
              <div className="flex items-center gap-2">
                {banner.type === 'error' &&
                  demoModeEnabled &&
                  user?.role !== 'moderator' &&
                  user?.role !== 'admin' && (
                    <button
                      type="button"
                      onClick={() => void handleResetDemo(true)}
                      className="rounded border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 font-medium text-amber-200 hover:bg-amber-500/25"
                    >
                      Switch to Moderator (Agent Reed) &amp; Reset
                    </button>
                  )}
                <button
                  type="button"
                  aria-label="Dismiss message"
                  onClick={() => setBanner(null)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
};
