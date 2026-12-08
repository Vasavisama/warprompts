import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Scale, Sliders, XCircle } from 'lucide-react';
import {
  DIMENSION_LABELS,
  type AuditLogRecord,
  type DimensionScores,
  type MatchingWeights,
  type VerificationSessionPublic,
} from '@trace/shared';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { StatusBadge } from '../components/StatusBadge';

export const ModeratorPage: React.FC = () => {
  const { user, demoModeEnabled, switchDemoPersona } = useApp();
  const [pendingReviews, setPendingReviews] = useState<VerificationSessionPublic[]>([]);
  const [weights, setWeights] = useState<MatchingWeights | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [notesBySession, setNotesBySession] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadOverview = async () => {
    try {
      const res = await api.getModeratorOverview();
      setPendingReviews(res.pendingReviews);
      setWeights(res.weights);
      setAuditLogs(res.auditLogs);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Moderator access required.');
    }
  };

  useEffect(() => {
    if (user && (user.role === 'moderator' || user.role === 'admin')) {
      void loadOverview();
    }
  }, [user]);

  const handleResolve = async (sessionId: string, decision: 'passed' | 'failed') => {
    setError(null);
    setMsg(null);
    try {
      const notes = notesBySession[sessionId]?.trim() || `Moderator ${decision} decision`;
      await api.moderatorResolveVerification(sessionId, decision, notes);
      setMsg(`Verification ${sessionId} marked ${decision}.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resolve verification.');
    }
  };

  const handleSaveWeights = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!weights) return;
    setError(null);
    setMsg(null);
    try {
      const res = await api.updateMatchingWeights(weights);
      setWeights(res.weights);
      setMsg('Matching weights updated.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save matching weights.');
    }
  };

  if (!user || (user.role !== 'moderator' && user.role !== 'admin')) {
    return (
      <div className="command-card mx-auto max-w-xl space-y-4 p-8 text-center">
        <Scale className="mx-auto h-8 w-8 text-amber-400" />
        <h1 className="text-lg font-semibold text-white">Moderator Privileges Required</h1>
        <p className="text-sm text-slate-400">
          {demoModeEnabled
            ? 'Switch to the Moderator Demo Persona (Agent Reed) to review ambiguous verifications, adjust matching weights, and inspect audit logs.'
            : 'Sign in with a Moderator or Administrator account to review ambiguous verifications, adjust matching weights, and inspect audit logs.'}
        </p>
        {demoModeEnabled ? (
          <button
            type="button"
            onClick={() => void switchDemoPersona('user_demo_mod')}
            className="command-btn-primary text-xs"
          >
            Switch to Agent Reed (Moderator)
          </button>
        ) : (
          <Link to="/auth" className="command-btn-primary inline-flex text-xs">
            Sign In as Moderator
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">
          Moderator &amp; Governance Console
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Human-in-the-loop review for inconclusive verifications, configurable matching weights, and security audit trail.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3.5 text-sm text-rose-200">
          {error}
        </div>
      )}
      {msg && (
        <div role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-950/25 p-3.5 text-sm text-emerald-200">
          {msg}
        </div>
      )}

      {/* Manual Review Queue */}
      <section className="command-card space-y-4 p-5">
        <h2 className="text-base font-semibold text-white">
          Verification Review Queue ({pendingReviews.length})
        </h2>
        {pendingReviews.length === 0 ? (
          <p className="text-xs text-slate-400">No ambiguous or failed verification sessions pending review.</p>
        ) : (
          <div className="space-y-3">
            {pendingReviews.map((s) => (
              <div key={s.id} className="rounded-xl border border-slate-800 bg-[#060913] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs text-cyan-300">{s.id} · Match {s.matchId}</span>
                  <StatusBadge value={s.status} />
                </div>
                {s.evaluation && <p className="text-xs text-slate-300">{s.evaluation.summary}</p>}
                <div className="flex flex-wrap gap-2">
                  <input
                    aria-label={`Moderator review rationale for ${s.id}`}
                    placeholder="Moderator review rationale..."
                    value={notesBySession[s.id] ?? ''}
                    onChange={(e) =>
                      setNotesBySession({ ...notesBySession, [s.id]: e.target.value })
                    }
                    className="command-input flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => void handleResolve(s.id, 'passed')}
                    className="command-btn-primary bg-emerald-500 text-xs hover:bg-emerald-400"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleResolve(s.id, 'failed')}
                    className="command-btn-secondary border-rose-500/40 text-xs text-rose-300"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Matching Weights */}
        {weights && (
          <form onSubmit={handleSaveWeights} className="command-card space-y-4 p-5">
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <Sliders className="h-4 w-4 text-cyan-400" />
              <h2 className="text-base font-semibold text-white">9-Dimension Matching Weights</h2>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {(Object.keys(DIMENSION_LABELS) as Array<keyof DimensionScores>).map((k) => (
                <div key={k}>
                  <label htmlFor={`wt-${k}`} className="mb-1 block text-xs text-slate-300">
                    {DIMENSION_LABELS[k]}
                  </label>
                  <input
                    id={`wt-${k}`}
                    type="number"
                    step="0.01"
                    min="0"
                    max="1"
                    value={weights[k]}
                    onChange={(e) =>
                      setWeights({ ...weights, [k]: Number(e.target.value) })
                    }
                    className="command-input font-mono text-xs"
                  />
                </div>
              ))}
            </div>
            <button type="submit" className="command-btn-primary text-xs">
              Save Matching Weights
            </button>
          </form>
        )}

        {/* Audit Logs */}
        <section className="command-card space-y-3 p-5">
          <h2 className="border-b border-slate-800 pb-3 text-base font-semibold text-white">
            Recent Security Audit Logs
          </h2>
          <div className="max-h-80 space-y-2 overflow-y-auto">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-lg border border-slate-800 bg-[#060913] p-2.5 font-mono text-[11px]"
              >
                <div className="flex justify-between text-cyan-300">
                  <span>{log.action}</span>
                  <span className="text-slate-500">
                    {new Date(log.createdAt).toLocaleTimeString()}
                  </span>
                </div>
                <div className="mt-0.5 text-slate-400">
                  Actor: {log.actorId} ({log.actorRole}) · {log.resourceType}:{log.resourceId}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
