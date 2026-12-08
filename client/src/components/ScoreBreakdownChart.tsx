import React from 'react';
import { DIMENSION_LABELS, DEFAULT_MATCHING_WEIGHTS, type DimensionScores } from '@trace/shared';

export const ScoreBreakdownChart: React.FC<{
  scores: DimensionScores;
}> = ({ scores }) => {
  const entries = Object.keys(DIMENSION_LABELS) as Array<keyof DimensionScores>;

  return (
    <div className="space-y-3" aria-label="9-dimension matching score breakdown">
      {entries.map((key) => {
        const value = scores[key] ?? 0;
        const weightPct = Math.round((DEFAULT_MATCHING_WEIGHTS[key] ?? 0) * 100);
        const barColor =
          value >= 75
            ? 'bg-emerald-400'
            : value >= 50
              ? 'bg-cyan-400'
              : value >= 30
                ? 'bg-amber-400'
                : 'bg-rose-400';

        return (
          <div key={key} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-200">
                {DIMENSION_LABELS[key]}{' '}
                <span className="font-mono text-slate-500">({weightPct}% wt)</span>
              </span>
              <span className="font-mono font-semibold text-slate-100">{value}/100</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-900">
              <div
                className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                style={{ width: `${Math.max(2, Math.min(100, value))}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};
