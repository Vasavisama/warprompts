import React from 'react';

type Tone = 'cyan' | 'emerald' | 'amber' | 'rose' | 'slate';

const TONE_CLASSES: Record<Tone, string> = {
  cyan: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
  emerald: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  amber: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  rose: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  slate: 'border-slate-700 bg-slate-800/80 text-slate-300',
};

const STATUS_TONE: Record<string, Tone> = {
  // Investigation & Execution
  succeeded: 'emerald',
  completed: 'emerald',
  passed: 'emerald',
  verified: 'emerald',
  recovered: 'emerald',
  high: 'emerald',
  live_gemini: 'cyan',
  running: 'cyan',
  awaiting_claimant_verification: 'amber',
  awaiting_recovery: 'cyan',
  ready_for_pickup: 'cyan',
  initiated: 'cyan',
  handover_scheduled: 'cyan',
  moderate: 'cyan',
  verification_pending: 'amber',
  pending: 'amber',
  manual_review: 'amber',
  paused_manual_review: 'amber',
  retrying: 'amber',
  demo_fallback: 'amber',
  deterministic_engine: 'slate',
  deterministic_rubric: 'slate',
  low: 'amber',
  failed: 'rose',
  rejected: 'rose',
  insufficient: 'rose',
  disputed: 'rose',
};

export const StatusBadge: React.FC<{
  value: string;
  label?: string;
  tone?: Tone;
  mono?: boolean;
}> = ({ value, label, tone, mono = false }) => {
  const resolvedTone = tone ?? STATUS_TONE[value] ?? 'slate';
  const display = label ?? value.replace(/_/g, ' ');

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium capitalize ${
        mono ? 'font-mono' : ''
      } ${TONE_CLASSES[resolvedTone]}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          resolvedTone === 'emerald'
            ? 'bg-emerald-400'
            : resolvedTone === 'cyan'
              ? 'bg-cyan-400'
              : resolvedTone === 'amber'
                ? 'bg-amber-400'
                : resolvedTone === 'rose'
                  ? 'bg-rose-400'
                  : 'bg-slate-400'
        }`}
      />
      {display}
    </span>
  );
};
