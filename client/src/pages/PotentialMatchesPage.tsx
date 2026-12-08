import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { api, type EnrichedMatch } from '../services/api';
import { StatusBadge } from '../components/StatusBadge';

export const PotentialMatchesPage: React.FC = () => {
  const [matches, setMatches] = useState<EnrichedMatch[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .listMatches()
      .then((res) => setMatches(res.matches))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Potential Matches</h1>
        <p className="mt-1 text-sm text-slate-400">
          Ranked candidate pairs scored by the 9-dimension Detective Matching Agent.
        </p>
      </div>

      {loading ? (
        <div className="command-card p-8 text-center text-sm text-slate-400">Loading matches...</div>
      ) : matches.length === 0 ? (
        <div className="command-card p-8 text-center text-sm text-slate-400">
          No candidate matches scored yet.
        </div>
      ) : (
        <div className="space-y-3">
          {matches.map((m) => (
            <div
              key={m.id}
              className="command-card flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-cyan-300">{m.id}</span>
                  <StatusBadge value={m.confidenceBand} />
                  <StatusBadge value={m.status} />
                </div>
                <p className="text-sm font-semibold text-white">
                  Lost: {m.lostReport?.title || m.lostReportId} ↔ Found:{' '}
                  {m.foundReport?.title || m.foundReportId}
                </p>
                <p className="text-xs text-slate-400">{m.recommendedAction}</p>
              </div>
              <div className="flex items-center gap-4">
                <div className="text-right">
                  <div className="font-mono text-xl font-bold text-cyan-300">{m.overallScore}/100</div>
                  <div className="font-mono text-[10px] text-slate-500">COMPOSITE INDEX</div>
                </div>
                <Link to={`/matches/${m.id}`} className="command-btn-primary text-xs">
                  Inspect <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
