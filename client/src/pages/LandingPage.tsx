import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Cpu,
  FileSearch,
  Lock,
  PackageCheck,
  SearchCheck,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';

export const LandingPage: React.FC = () => {
  const { switchDemoPersona, demoModeEnabled, systemStatus } = useApp();
  const navigate = useNavigate();
  const [demoError, setDemoError] = React.useState<string | null>(null);

  const handleEnterDemo = async (personaId: string, destination: string) => {
    setDemoError(null);
    try {
      await switchDemoPersona(personaId);
      navigate(destination);
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'Unable to switch demo persona.');
    }
  };

  return (
    <div className="min-h-screen bg-[#060913] text-slate-100">
      <header className="border-b border-slate-800/80 bg-[#060913]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-500/15 ring-1 ring-cyan-400/40">
              <FileSearch className="h-5 w-5 text-cyan-300" />
            </div>
            <div>
              <span className="block text-base font-bold tracking-wider text-white">TRACE</span>
              <span className="block font-mono text-[10px] text-slate-400">
                INTELLIGENT LOST &amp; FOUND DETECTIVE
              </span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Link to="/auth" className="command-btn-secondary text-xs">
              Sign In / Personas
            </Link>
            <Link to="/dashboard" className="command-btn-primary text-xs">
              Open Command Centre
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-14">
        <div className="max-w-3xl space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 font-mono text-xs text-cyan-300">
            <Cpu className="h-3.5 w-3.5" />
            {systemStatus?.aiMode === 'live_gemini'
              ? `LIVE GEMINI MULTIMODAL (${systemStatus.geminiModel})`
              : 'MULTI-AGENT ORCHESTRATION READY (DETERMINISTIC + GEMINI ADAPTER)'}
          </div>

          <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl">
            Every lost item leaves a trace.{' '}
            <span className="text-cyan-400">Let AI investigate it.</span>
          </h1>

          <p className="text-base leading-relaxed text-slate-300">
            TRACE is a multi-agent Lost &amp; Found investigation platform. Specialised Visual Intelligence, 9-Dimension Detective Matching, Private Ownership Verification, Notification, and Recovery Agents collaborate under a central Investigation Orchestrator to reunite owners with lost belongings safely.
          </p>

          <div className="flex flex-wrap gap-3 pt-2">
            {demoModeEnabled ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleEnterDemo('user_demo_marcus', '/report/found')}
                  className="command-btn-primary"
                >
                  Launch Demo as Finder (Marcus) <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleEnterDemo('user_demo_maya', '/dashboard')}
                  className="command-btn-secondary"
                >
                  Enter Demo as Claimant (Maya)
                </button>
              </>
            ) : (
              <>
                <Link to="/report/found" className="command-btn-primary">
                  Report Found Item <ArrowRight className="h-4 w-4" />
                </Link>
                <Link to="/report/lost" className="command-btn-secondary">
                  Report Lost Item
                </Link>
              </>
            )}
            <Link to="/investigations" className="command-btn-secondary">
              View AI Investigation Centre
            </Link>
          </div>

          {demoError && (
            <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
              {demoError}
            </div>
          )}
        </div>

        <section className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4" aria-label="Multi-Agent Pipeline">
          <div className="command-card p-5">
            <Activity className="h-5 w-5 text-cyan-400" />
            <h2 className="mt-3 text-sm font-semibold text-white">Visual Intelligence</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Extracts structured category, colour, material, markings, and uncertainty notes from item photos via Gemini Vision.
            </p>
          </div>

          <div className="command-card p-5">
            <SearchCheck className="h-5 w-5 text-cyan-400" />
            <h2 className="mt-3 text-sm font-semibold text-white">Detective Matching</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Transparent 9-dimension weighted scoring separates confirmed facts from AI inferences and highlights conflicts.
            </p>
          </div>

          <div className="command-card p-5">
            <Lock className="h-5 w-5 text-amber-400" />
            <h2 className="mt-3 text-sm font-semibold text-white">Ownership Verification</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Never leaks private details. Generates challenge questions only when claimants initiate verification, with human-review fallback.
            </p>
          </div>

          <div className="command-card p-5">
            <PackageCheck className="h-5 w-5 text-emerald-400" />
            <h2 className="mt-3 text-sm font-semibold text-white">Verified Handover</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Coordinates safe pickup with a 6-character code and enforces dual-party confirmation before closing a recovery.
            </p>
          </div>
        </section>

        <section className="command-card mt-10 flex flex-col justify-between gap-4 p-6 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            <div>
              <h2 className="text-sm font-semibold text-white">Security &amp; Privacy Architecture</h2>
              <p className="mt-1 text-xs text-slate-400">
                Server-side AI &amp; credential isolation, EXIF stripping, authenticated image proxy, Zod validation, and strict public/private DTO boundaries.
              </p>
            </div>
          </div>
          <Link to="/dashboard" className="command-btn-secondary shrink-0 text-xs">
            Explore Dashboard
          </Link>
        </section>
      </main>
    </div>
  );
};
