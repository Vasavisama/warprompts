import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, History } from 'lucide-react';
import type { InvestigationRecord } from '@trace/shared';
import { api } from '../services/api';
import { StatusBadge } from '../components/StatusBadge';

export const HistoryPage: React.FC = () => {
  const [investigations, setInvestigations] = useState<InvestigationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .listInvestigations()
      .then((res) => {
        if (active) {
          setInvestigations(res.investigations);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load investigation history.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Investigation History</h1>
        <p className="mt-1 text-sm text-slate-400">
          Complete chronological ledger of investigations, stages, and outcomes.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3.5 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div role="status" aria-live="polite" className="command-card p-8 text-center text-sm text-slate-400">
          Loading investigation history...
        </div>
      ) : investigations.length === 0 ? (
        <div className="command-card p-8 text-center text-sm text-slate-400">
          No investigations recorded yet.
        </div>
      ) : (
        <div className="space-y-3">
          {investigations.map((inv) => (
            <div
              key={inv.id}
              className="command-card flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <History className="h-4 w-4 text-cyan-400" />
                  <span className="font-mono text-xs text-cyan-300">{inv.id}</span>
                  <StatusBadge value={inv.aiMode} mono />
                  <StatusBadge value={inv.status} />
                </div>
                <p className="text-sm text-slate-200">{inv.summary}</p>
                <p className="font-mono text-[11px] text-slate-500">
                  Started: {new Date(inv.startedAt).toLocaleString()} · Stage: {inv.currentStage}
                </p>
              </div>
              <Link to={`/investigations/${inv.id}`} className="command-btn-secondary shrink-0 text-xs">
                View Trace <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
