import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FolderSearch,
  PackageCheck,
  PlusCircle,
  SearchCheck,
  ShieldAlert,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api, type DashboardData } from '../services/api';
import { StatusBadge } from '../components/StatusBadge';

export const DashboardPage: React.FC = () => {
  const { user, systemStatus, switchDemoPersona } = useApp();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getDashboard()
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load dashboard');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Investigation Command Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Autonomous multi-agent triage, transparent matching, and verified handover tracking.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Link to="/report/lost" className="command-btn-secondary">
            <ShieldAlert className="h-4 w-4 text-amber-400" />
            Report Lost Item
          </Link>
          <Link to="/report/found" className="command-btn-primary">
            <PlusCircle className="h-4 w-4" />
            Report Found Item
          </Link>
        </div>
      </div>

      {/* Explicit Demo & AI Mode Banner */}
      {systemStatus && (
        <div
          className={`flex flex-col justify-between gap-3 rounded-xl border p-4 sm:flex-row sm:items-center ${
            systemStatus.aiMode === 'live_gemini'
              ? 'border-emerald-500/30 bg-emerald-950/20'
              : 'border-amber-500/30 bg-amber-950/20'
          }`}
        >
          <div className="flex items-start gap-3">
            {systemStatus.aiMode === 'live_gemini' ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            ) : (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            )}
            <div className="text-sm">
              <p className="font-semibold text-slate-100">
                {systemStatus.aiMode === 'live_gemini'
                  ? `Live Gemini Multimodal Active (${systemStatus.geminiModel})`
                  : 'Deterministic Fallback Mode Active (GEMINI_API_KEY not configured)'}
              </p>
              <p className="text-slate-300">
                {systemStatus.aiMode === 'live_gemini'
                  ? 'Visual Intelligence and semantic verification run on Google Gemini; 9-dimension Detective Matching runs deterministically.'
                  : 'Agent orchestration, 9-dimension matching, verification rubrics, and local persistent storage are running live. Fallback visual analysis is explicitly badged.'}
              </p>
            </div>
          </div>
          {!user && (
            <button
              type="button"
              onClick={() => void switchDemoPersona('user_demo_marcus')}
              className="command-btn-primary shrink-0 text-xs"
            >
              Enter Demo as Finder (Marcus)
            </button>
          )}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Metrics Row */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <div className="command-card p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Lost Reports</span>
            <ShieldAlert className="h-4 w-4 text-amber-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-white">
            {loading ? '—' : data?.stats.lostCount ?? 0}
          </p>
        </div>

        <div className="command-card p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Found Reports</span>
            <FolderSearch className="h-4 w-4 text-cyan-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-white">
            {loading ? '—' : data?.stats.foundCount ?? 0}
          </p>
        </div>

        <div className="command-card p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Active Cases</span>
            <Activity className="h-4 w-4 text-cyan-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-white">
            {loading ? '—' : data?.stats.activeInvestigations ?? 0}
          </p>
        </div>

        <div className="command-card p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Qualified Matches</span>
            <SearchCheck className="h-4 w-4 text-cyan-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-white">
            {loading ? '—' : data?.stats.qualifiedMatches ?? 0}
          </p>
        </div>

        <div className="command-card col-span-2 p-4 lg:col-span-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Recovered Items</span>
            <PackageCheck className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-300">
            {loading ? '—' : data?.stats.recoveredCount ?? 0}
          </p>
        </div>
      </div>

      {/* Walkthrough Strip for Judges */}
      <section className="command-card p-5" aria-labelledby="demo-walkthrough-heading">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <h2 id="demo-walkthrough-heading" className="text-base font-semibold text-white">
              Reproducible Campus Scenario: Blue Laptop Bag Recovery
            </h2>
            <p className="text-xs text-slate-400">
              Maya Lin reported a lost Navy Blue 15&quot; Laptop Bag (with 3 concealed verification clues). Run the found-item investigation end-to-end:
            </p>
          </div>
          <Link to="/report/found" className="text-xs font-semibold text-cyan-400 hover:text-cyan-300">
            Start Demo Flow →
          </Link>
        </div>
        <ol className="mt-4 grid gap-3 text-xs sm:grid-cols-4">
          <li className="rounded-lg border border-slate-800 bg-[#060913] p-3">
            <span className="font-mono text-cyan-400">01 / FINDER</span>
            <p className="mt-1 font-medium text-slate-200">Switch to Marcus Vance &amp; submit Found Bag with sample photo.</p>
          </li>
          <li className="rounded-lg border border-slate-800 bg-[#060913] p-3">
            <span className="font-mono text-cyan-400">02 / AGENTS A→D</span>
            <p className="mt-1 font-medium text-slate-200">Observe Visual, Matching &amp; Notification execution logs live.</p>
          </li>
          <li className="rounded-lg border border-slate-800 bg-[#060913] p-3">
            <span className="font-mono text-cyan-400">03 / CLAIMANT</span>
            <p className="mt-1 font-medium text-slate-200">Switch to Maya Lin, inspect match evidence &amp; pass verification.</p>
          </li>
          <li className="rounded-lg border border-slate-800 bg-[#060913] p-3">
            <span className="font-mono text-cyan-400">04 / HANDOVER</span>
            <p className="mt-1 font-medium text-slate-200">Confirm handover code from both Claimant &amp; Finder to recover.</p>
          </li>
        </ol>
      </section>

      {/* Recent Investigations & Matches */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="command-card p-5" aria-labelledby="recent-investigations-heading">
          <div className="mb-4 flex items-center justify-between">
            <h2 id="recent-investigations-heading" className="text-base font-semibold text-white">
              Recent Investigations
            </h2>
            <Link
              to="/investigations"
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300"
            >
              Open Centre <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="space-y-3">
            {data?.recentInvestigations.length ? (
              data.recentInvestigations.map((inv) => (
                <Link
                  key={inv.id}
                  to={`/investigations/${inv.id}`}
                  className="block rounded-lg border border-slate-800/80 bg-[#060913] p-3.5 transition hover:border-cyan-500/40"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs text-cyan-300">{inv.id}</span>
                    <div className="flex items-center gap-2">
                      <StatusBadge value={inv.aiMode} mono />
                      <StatusBadge value={inv.status} />
                    </div>
                  </div>
                  <p className="mt-2 text-sm text-slate-200">{inv.summary}</p>
                  <p className="mt-1 font-mono text-[11px] text-slate-500">
                    Stage: {inv.currentStage}
                  </p>
                </Link>
              ))
            ) : (
              <p className="text-sm text-slate-500">No investigations recorded yet.</p>
            )}
          </div>
        </section>

        <section className="command-card p-5" aria-labelledby="recent-matches-heading">
          <div className="mb-4 flex items-center justify-between">
            <h2 id="recent-matches-heading" className="text-base font-semibold text-white">
              Ranked Match Candidates
            </h2>
            <Link
              to="/matches"
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300"
            >
              View All <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="space-y-3">
            {data?.recentMatches.length ? (
              data.recentMatches.map((m) => (
                <Link
                  key={m.id}
                  to={`/matches/${m.id}`}
                  className="block rounded-lg border border-slate-800/80 bg-[#060913] p-3.5 transition hover:border-cyan-500/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-slate-300">
                      {m.lostReportId} ↔ {m.foundReportId}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-cyan-300">
                        {m.overallScore}/100
                      </span>
                      <StatusBadge value={m.confidenceBand} />
                    </div>
                  </div>
                  <p className="mt-2 text-xs text-slate-400">{m.recommendedAction}</p>
                </Link>
              ))
            ) : (
              <p className="text-sm text-slate-500">
                Submit a found item report to trigger Detective Matching.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
