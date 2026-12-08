import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Bot,
  CheckCircle2,
  Clock,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import type {
  AgentExecutionRecord,
  InvestigationRecord,
  MatchRecord,
} from '@trace/shared';
import { api, subscribeInvestigationStream } from '../services/api';
import { StatusBadge } from '../components/StatusBadge';

export const InvestigationCentrePage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [investigations, setInvestigations] = useState<InvestigationRecord[]>([]);
  const [selectedInv, setSelectedInv] = useState<InvestigationRecord | null>(null);
  const [executions, setExecutions] = useState<AgentExecutionRecord[]>([]);
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .listInvestigations()
      .then((res) => {
        if (!active) return;
        setInvestigations(res.investigations);
        if (!id && res.investigations.length > 0) {
          navigate(`/investigations/${res.investigations[0].id}`, { replace: true });
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load investigations.');
      })
      .finally(() => {
        if (active && !id) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, navigate]);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);

    api
      .getInvestigation(id)
      .then((res) => {
        if (!active) return;
        setSelectedInv(res.investigation);
        setExecutions(res.executions);
        setMatches(res.matches);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Investigation not found.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const unsub = subscribeInvestigationStream(id, (payload) => {
      if (!active) return;
      if (payload.investigation) {
        setSelectedInv(payload.investigation);
        setInvestigations((prev) => {
          const exists = prev.some((i) => i.id === payload.investigation.id);
          return exists
            ? prev.map((i) => (i.id === payload.investigation.id ? payload.investigation : i))
            : [payload.investigation, ...prev];
        });
      }
      if (payload.executions) setExecutions(payload.executions);
      if (payload.matches) setMatches(payload.matches);
    });

    return () => {
      active = false;
      unsub();
    };
  }, [id]);

  // Adaptive polling safety net while investigation is still queued/running (serverless resilience)
  useEffect(() => {
    if (!id || !selectedInv) return;
    if (selectedInv.status !== 'queued' && selectedInv.status !== 'running') return;

    let active = true;
    const timer = setInterval(() => {
      void api
        .getInvestigation(id)
        .then((res) => {
          if (!active) return;
          setSelectedInv(res.investigation);
          setExecutions(res.executions);
          setMatches(res.matches);
        })
        .catch(() => undefined);
    }, 2000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [id, selectedInv?.status]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">AI Investigation Centre</h1>
          <p className="mt-1 text-sm text-slate-400">
            Live multi-agent execution telemetry backed by persisted backend investigation records.
          </p>
        </div>
        <Link to="/report/found" className="command-btn-primary text-xs">
          New Found Investigation
        </Link>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3.5 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Case Selector Sidebar */}
        <aside className="command-card p-4 lg:col-span-4" aria-label="Investigations list">
          <h2 className="mb-3 font-mono text-xs font-semibold uppercase tracking-wider text-slate-400">
            Investigation Cases ({investigations.length})
          </h2>
          <div className="space-y-2">
            {investigations.map((inv) => {
              const active = inv.id === selectedInv?.id;
              return (
                <Link
                  key={inv.id}
                  to={`/investigations/${inv.id}`}
                  className={`block rounded-lg border p-3 transition ${
                    active
                      ? 'border-cyan-500/60 bg-cyan-950/25'
                      : 'border-slate-800 bg-[#060913] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-cyan-300">{inv.id}</span>
                    <StatusBadge value={inv.status} />
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-xs text-slate-300">{inv.summary}</p>
                  <p className="mt-1 font-mono text-[10px] text-slate-500">
                    {new Date(inv.startedAt).toLocaleString()}
                  </p>
                </Link>
              );
            })}
          </div>
        </aside>

        {/* Execution Timeline & Candidate Matches */}
        <div className="space-y-6 lg:col-span-8">
          {loading ? (
            <div className="command-card p-8 text-center text-sm text-slate-400">
              Loading investigation execution trace...
            </div>
          ) : selectedInv ? (
            <>
              <div className="command-card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Activity className="h-4 w-4 text-cyan-400" />
                      <span className="font-mono text-sm font-bold text-white">
                        {selectedInv.id}
                      </span>
                      <StatusBadge value={selectedInv.aiMode} mono />
                      <StatusBadge value={selectedInv.status} />
                      {(selectedInv.status === 'queued' || selectedInv.status === 'running') && (
                        <span className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 font-mono text-[11px] font-medium text-cyan-300">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-400" />
                          STREAMING LIVE
                        </span>
                      )}
                    </div>
                    <p className="mt-2 text-sm text-slate-200">{selectedInv.summary}</p>
                  </div>
                  <div className="text-right font-mono text-xs text-slate-400">
                    <div>Stage: {selectedInv.currentStage}</div>
                    <div>Trigger: {selectedInv.triggerReportId}</div>
                  </div>
                </div>

                {/* Agent Execution Steps */}
                <div className="mt-5 space-y-4">
                  <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Orchestrator Agent Execution Trace
                  </h3>

                  {executions.length === 0 ? (
                    <p className="text-sm text-slate-500">No agent executions recorded yet.</p>
                  ) : (
                    <ol className="space-y-3">
                      {executions.map((exec) => (
                        <li
                          key={exec.id}
                          className="rounded-xl border border-slate-800 bg-[#060913] p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              {exec.status === 'succeeded' ? (
                                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                              ) : exec.status === 'failed' ? (
                                <XCircle className="h-4 w-4 text-rose-400" />
                              ) : exec.status === 'retrying' ? (
                                <RefreshCw className="h-4 w-4 animate-spin text-amber-400" />
                              ) : (
                                <Bot className="h-4 w-4 text-cyan-400" />
                              )}
                              <span className="font-mono text-xs text-slate-500">
                                STEP {exec.stepOrder}
                              </span>
                              <span className="text-sm font-semibold text-white">
                                {exec.agentName}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusBadge value={exec.executionMode} mono />
                              <StatusBadge value={exec.status} />
                              {exec.durationMs !== null && (
                                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-400">
                                  <Clock className="h-3 w-3" /> {exec.durationMs}ms
                                </span>
                              )}
                            </div>
                          </div>

                          <p className="mt-2 text-xs text-slate-400">
                            <span className="font-semibold text-slate-300">Input:</span>{' '}
                            {exec.inputSummary}
                          </p>
                          <p className="mt-1 text-sm text-slate-200">{exec.outputSummary}</p>

                          {exec.errorMessage && (
                            <p className="mt-2 rounded bg-rose-950/40 px-2.5 py-1.5 font-mono text-xs text-rose-300">
                              Error (Attempt {exec.attempt}/{exec.maxAttempts}): {exec.errorMessage}
                            </p>
                          )}

                          {exec.structuredOutput && (
                            <details className="mt-2.5">
                              <summary className="cursor-pointer font-mono text-[11px] text-cyan-400 hover:text-cyan-300">
                                Inspect structured JSON output
                              </summary>
                              <pre className="mt-2 max-h-48 overflow-auto rounded-lg border border-slate-800 bg-[#0B1120] p-3 font-mono text-[11px] text-slate-300">
                                {JSON.stringify(exec.structuredOutput, null, 2)}
                              </pre>
                            </details>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>

              {/* Ranked Candidate Matches Produced */}
              <div className="command-card p-5">
                <h3 className="mb-3 text-base font-semibold text-white">
                  Ranked Candidate Matches ({matches.length})
                </h3>
                {matches.length === 0 ? (
                  <p className="text-sm text-slate-400">No candidate matches scored in this investigation.</p>
                ) : (
                  <div className="space-y-3">
                    {matches.map((m, idx) => (
                      <div
                        key={m.id}
                        className="flex flex-col justify-between gap-3 rounded-lg border border-slate-800 bg-[#060913] p-4 sm:flex-row sm:items-center"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-cyan-400">
                              #{idx + 1}
                            </span>
                            <span className="font-mono text-sm font-semibold text-white">
                              {m.lostReportId}
                            </span>
                            <StatusBadge value={m.confidenceBand} />
                            <StatusBadge value={m.status} />
                          </div>
                          <p className="mt-1 text-xs text-slate-400">{m.recommendedAction}</p>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="text-right">
                            <div className="font-mono text-lg font-bold text-cyan-300">
                              {m.overallScore}/100
                            </div>
                            <div className="font-mono text-[10px] text-slate-500">
                              COMPOSITE INDEX
                            </div>
                          </div>
                          <Link
                            to={`/matches/${m.id}`}
                            className="command-btn-primary px-3 py-2 text-xs"
                          >
                            Evidence <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="command-card p-8 text-center text-sm text-slate-400">
              Select an investigation case on the left or submit a found item report.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
