import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Lock,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  FoundReportPublic,
  LostReportPublic,
  RecoveryPublic,
  VerificationSessionPublic,
} from '@trace/shared';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { StatusBadge } from '../components/StatusBadge';

export const OwnershipVerificationPage: React.FC = () => {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const { user } = useApp();

  const [sessions, setSessions] = useState<VerificationSessionPublic[]>([]);
  const [session, setSession] = useState<VerificationSessionPublic | null>(null);
  const [lostReport, setLostReport] = useState<LostReportPublic | null>(null);
  const [foundReport, setFoundReport] = useState<FoundReportPublic | null>(null);
  const [recovery, setRecovery] = useState<RecoveryPublic | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setSessions([]);
      setSession(null);
      setRecovery(null);
      setLoading(false);
      return;
    }
    let active = true;
    api
      .listVerificationSessions()
      .then((res) => {
        if (!active) return;
        setSessions(res.sessions);
        if (!sessionId) {
          if (res.sessions.length > 0) {
            navigate(`/verification/${res.sessions[0].id}`, { replace: true });
          } else {
            setSession(null);
            setRecovery(null);
            setLoading(false);
          }
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load sessions.');
      })
      .finally(() => {
        if (active && !sessionId) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionId, user, navigate]);

  useEffect(() => {
    if (!sessionId || !user) return;
    let active = true;
    setLoading(true);
    api
      .getVerificationSession(sessionId)
      .then((res) => {
        if (!active) return;
        setSession(res.session);
        setLostReport(res.lostReport);
        setFoundReport(res.foundReport);
        setRecovery(res.recovery);
        const initial: Record<string, string> = {};
        for (const q of res.session.questions) {
          const prev = res.session.answers.find((a) => a.questionId === q.id);
          initial[q.id] = prev?.answerText ?? '';
        }
        setAnswers(initial);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load verification session.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionId, user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload = session.questions.map((q) => ({
        questionId: q.id,
        answerText: answers[q.id] ?? '',
      }));
      const res = await api.submitVerificationAnswers(session.id, payload);
      setSession(res.session);
      setSessions((prev) => {
        const exists = prev.some((s) => s.id === res.session.id);
        return exists
          ? prev.map((s) => (s.id === res.session.id ? res.session : s))
          : [res.session, ...prev];
      });
      setRecovery(res.recovery);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!user) {
    return (
      <div className="command-card p-8 text-center text-sm text-slate-300">
        Sign in or select the Claimant Demo Persona (Maya Lin) to access Ownership Verification.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Ownership Verification</h1>
        <p className="mt-1 text-sm text-slate-400">
          Agent C generates private challenge questions without exposing stored answers. Only verified owners unlock Recovery &amp; Handover.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3.5 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <aside className="command-card p-4 lg:col-span-4">
          <h2 className="mb-3 font-mono text-xs font-semibold uppercase tracking-wider text-slate-400">
            Verification Sessions ({sessions.length})
          </h2>
          {sessions.length === 0 ? (
            <p className="text-xs text-slate-500">
              No verification sessions initiated yet. Open a qualified match in Match Details to initiate verification.
            </p>
          ) : (
            <div className="space-y-2">
              {sessions.map((s) => (
                <Link
                  key={s.id}
                  to={`/verification/${s.id}`}
                  className={`block rounded-lg border p-3 transition ${
                    s.id === session?.id
                      ? 'border-cyan-500/60 bg-cyan-950/25'
                      : 'border-slate-800 bg-[#060913] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-cyan-300">{s.id}</span>
                    <StatusBadge value={s.status} />
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    Attempt {s.attemptCount}/{s.maxAttempts} · Match {s.matchId}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </aside>

        <div className="space-y-6 lg:col-span-8">
          {loading ? (
            <div className="command-card p-8 text-center text-sm text-slate-400">
              Loading challenge questions...
            </div>
          ) : session ? (
            <div className="command-card space-y-5 p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-5 w-5 text-cyan-400" />
                    <h2 className="text-lg font-semibold text-white">
                      {lostReport?.title || 'Ownership Challenge'}
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    Found candidate: {foundReport?.title} ({foundReport?.locationName})
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge value={session.status} />
                  <span className="font-mono text-xs text-slate-400">
                    Attempts: {session.attemptCount}/{session.maxAttempts}
                  </span>
                </div>
              </div>

              {/* Outcome Feedback */}
              {session.evaluation && (
                <div
                  className={`rounded-xl border p-4 ${
                    session.status === 'passed'
                      ? 'border-emerald-500/40 bg-emerald-950/25'
                      : session.status === 'manual_review'
                        ? 'border-amber-500/40 bg-amber-950/25'
                        : 'border-rose-500/40 bg-rose-950/25'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      {session.status === 'passed' ? (
                        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                      ) : session.status === 'manual_review' ? (
                        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                      ) : (
                        <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
                      )}
                      <div>
                        <p className="text-sm font-semibold text-white">
                          {session.evaluation.summary}
                        </p>
                        <ul className="mt-2 space-y-1 text-xs text-slate-300">
                          {session.evaluation.perQuestionResults.map((r, i) => (
                            <li key={r.questionId}>
                              Q{i + 1}: <span className="font-semibold capitalize">{r.status}</span> — {r.note}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>

                  {recovery && (
                    <div className="mt-4 flex justify-end">
                      <Link
                        to={`/recovery/${recovery.id}`}
                        state={{ issuedHandoverCode: recovery.handoverCode }}
                        className="command-btn-primary text-xs"
                      >
                        Proceed to Recovery &amp; Handover <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  )}
                </div>
              )}

              {/* Challenge Questions Form */}
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#060913] p-3 text-xs text-slate-400">
                  <Lock className="h-4 w-4 shrink-0 text-amber-400" />
                  <span>
                    Answers are evaluated server-side against your private lost-item clues. Expected answers are never sent to the browser.
                  </span>
                </div>

                {session.questions.map((q, idx) => (
                  <div key={q.id} className="space-y-1.5">
                    <label
                      htmlFor={`ver-q-${q.id}`}
                      className="block text-sm font-medium text-slate-200"
                    >
                      <span className="font-mono text-xs text-cyan-400">Q{idx + 1}.</span> {q.prompt}
                    </label>
                    <input
                      id={`ver-q-${q.id}`}
                      required
                      disabled={session.status === 'passed' || session.attemptCount >= session.maxAttempts}
                      placeholder="Enter your specific answer..."
                      value={answers[q.id] ?? ''}
                      onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                      className="command-input"
                    />
                  </div>
                ))}

                {session.status !== 'passed' && session.attemptCount < session.maxAttempts && (
                  <div className="flex justify-end">
                    <button type="submit" disabled={submitting} className="command-btn-primary">
                      {submitting ? 'Evaluating Answers...' : 'Submit Verification Answers'}
                    </button>
                  </div>
                )}
              </form>
            </div>
          ) : (
            <div className="command-card p-8 text-center text-sm text-slate-400">
              Select a verification session or initiate one from Match Details.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
