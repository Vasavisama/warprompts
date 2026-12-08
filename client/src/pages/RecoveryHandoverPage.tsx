import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, KeyRound, MapPin, PackageCheck, RefreshCw, ShieldCheck } from 'lucide-react';
import type {
  FoundReportPublic,
  HandoverMethod,
  LostReportPublic,
  RecoveryPublic,
} from '@trace/shared';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { StatusBadge } from '../components/StatusBadge';

export const RecoveryHandoverPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, switchDemoPersona } = useApp();

  const [recoveries, setRecoveries] = useState<RecoveryPublic[]>([]);
  const [recovery, setRecovery] = useState<RecoveryPublic | null>(null);
  const [lostReport, setLostReport] = useState<LostReportPublic | null>(null);
  const [foundReport, setFoundReport] = useState<FoundReportPublic | null>(null);
  const [issuedPickupCode, setIssuedPickupCode] = useState<string | null>(
    () => (location.state as { issuedHandoverCode?: string } | null)?.issuedHandoverCode ?? null,
  );

  const [handoverMethod, setHandoverMethod] = useState<HandoverMethod>('campus_desk');
  const [handoverLocation, setHandoverLocation] = useState('North Library Security Desk');
  const [scheduledFor, setScheduledFor] = useState(() =>
    new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 16),
  );
  const [scheduleNotes, setScheduleNotes] = useState('');
  const [confirmCode, setConfirmCode] = useState('');
  const [confirmNotes, setConfirmNotes] = useState('');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const applyDetail = (res: Awaited<ReturnType<typeof api.getRecoveryDetail>>) => {
    setRecovery(res.recovery);
    setLostReport(res.lostReport);
    setFoundReport(res.foundReport);
    setHandoverMethod(res.recovery.handoverMethod);
    setHandoverLocation(res.recovery.handoverLocation);
    // Security rule: never auto-fill confirmCode for either party
  };

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    let active = true;
    api
      .listRecoveries()
      .then((res) => {
        if (!active) return;
        setRecoveries(res.recoveries);
        if (!id && res.recoveries.length > 0) {
          navigate(`/recovery/${res.recoveries[0].id}`, { replace: true });
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load recoveries.');
      })
      .finally(() => {
        if (active && !id) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, user, navigate]);

  useEffect(() => {
    if (!id || !user) return;
    let active = true;
    setLoading(true);
    setConfirmCode('');
    api
      .getRecoveryDetail(id)
      .then((res) => {
        if (!active) return;
        applyDetail(res);
        if (user.id !== res.recovery.claimantId) {
          setIssuedPickupCode(null);
        }
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Recovery record not found.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, user]);

  const handleIssuePickupCode = async () => {
    if (!recovery) return;
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.issuePickupCode(recovery.id);
      setRecovery(res.recovery);
      setIssuedPickupCode(res.handoverCode);
      setSuccessMsg('Fresh 6-character pickup code issued. Present this code at handover.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to issue pickup code.');
    } finally {
      setBusy(false);
    }
  };

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recovery) return;
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.scheduleRecovery(recovery.id, {
        handoverMethod,
        handoverLocation,
        scheduledFor: new Date(scheduledFor).toISOString(),
        notes: scheduleNotes,
      });
      setRecovery(res.recovery);
      setRecoveries((prev) =>
        prev.map((r) => (r.id === res.recovery.id ? res.recovery : r)),
      );
      setSuccessMsg('Safe handover schedule updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scheduling failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recovery) return;
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.confirmHandover(recovery.id, confirmCode, confirmNotes);
      setRecovery(res.recovery);
      setRecoveries((prev) =>
        prev.map((r) => (r.id === res.recovery.id ? res.recovery : r)),
      );
      setSuccessMsg(
        res.recovery.status === 'recovered'
          ? 'Both parties confirmed handover — item is officially RECOVERED!'
          : 'Your handover confirmation is recorded. Waiting for the other party to confirm.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Handover confirmation failed.');
    } finally {
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <div className="command-card p-8 text-center text-sm text-slate-300">
        Sign in or select a Demo Persona to coordinate Recovery &amp; Handover.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Recovery &amp; Handover</h1>
        <p className="mt-1 text-sm text-slate-400">
          Unlocked only after Ownership Verification passes. Dual confirmation from both Claimant and Finder is mandatory before marking an item recovered.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3.5 text-sm text-rose-200">
          {error}
        </div>
      )}
      {successMsg && (
        <div role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-950/25 p-3.5 text-sm text-emerald-200">
          {successMsg}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <aside className="command-card p-4 lg:col-span-4">
          <h2 className="mb-3 font-mono text-xs font-semibold uppercase tracking-wider text-slate-400">
            Authorized Recoveries ({recoveries.length})
          </h2>
          {recoveries.length === 0 ? (
            <p className="text-xs text-slate-500">
              No recovery workflows unlocked yet. Complete Ownership Verification first.
            </p>
          ) : (
            <div className="space-y-2">
              {recoveries.map((r) => (
                <Link
                  key={r.id}
                  to={`/recovery/${r.id}`}
                  className={`block rounded-lg border p-3 transition ${
                    r.id === recovery?.id
                      ? 'border-cyan-500/60 bg-cyan-950/25'
                      : 'border-slate-800 bg-[#060913] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-cyan-300">{r.id}</span>
                    <StatusBadge value={r.status} />
                  </div>
                  <p className="mt-1 text-xs text-slate-400">{r.handoverLocation}</p>
                </Link>
              ))}
            </div>
          )}
        </aside>

        <div className="space-y-6 lg:col-span-8">
          {loading ? (
            <div className="command-card p-8 text-center text-sm text-slate-400">
              Loading recovery details...
            </div>
          ) : recovery ? (
            <>
              {/* Status & Handover Code */}
              <div className="command-card space-y-4 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <PackageCheck className="h-5 w-5 text-emerald-400" />
                      <h2 className="text-lg font-semibold text-white">
                        {lostReport?.title || foundReport?.title || recovery.id}
                      </h2>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      Custody / Meetup: {recovery.handoverLocation}
                    </p>
                  </div>
                  <StatusBadge value={recovery.status} />
                </div>

                {recovery.status !== 'recovered' && user.id === recovery.claimantId && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-500/30 bg-cyan-950/20 p-4">
                    <div className="flex items-center gap-3">
                      <KeyRound className="h-5 w-5 text-cyan-400" />
                      <div>
                        <p className="text-xs font-medium text-cyan-200">
                          Claimant Pickup Confirmation Code
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {issuedPickupCode
                            ? 'Present this code to the finder or security desk at pickup. Stored only as a cryptographic hash.'
                            : 'For security, pickup codes are not stored in plaintext. Issue a fresh one-time pickup code before meetup.'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5">
                      {issuedPickupCode && (
                        <span className="rounded-lg border border-cyan-400/40 bg-[#060913] px-4 py-2 font-mono text-lg font-bold tracking-widest text-cyan-300">
                          {issuedPickupCode}
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleIssuePickupCode()}
                        className="command-btn-secondary text-xs"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        {issuedPickupCode ? 'Re-issue Code' : 'Issue Pickup Code'}
                      </button>
                    </div>
                  </div>
                )}

                {recovery.status !== 'recovered' && user.id === recovery.finderId && (
                  <div className="flex items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-xs text-amber-200">
                    <KeyRound className="h-5 w-5 shrink-0 text-amber-400" />
                    <span>
                      Ask the verified claimant to present their 6-character pickup code in person, then enter it below to confirm release.
                    </span>
                  </div>
                )}

                {/* Dual Confirmation Tracker */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-300">Claimant Confirmation</span>
                      {recovery.claimantConfirmedAt ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <span className="font-mono text-[11px] text-amber-400">PENDING</span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {recovery.claimantConfirmedAt
                        ? `Confirmed ${new Date(recovery.claimantConfirmedAt).toLocaleString()}`
                        : 'Awaiting claimant pickup confirmation'}
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-300">Finder / Desk Confirmation</span>
                      {recovery.finderConfirmedAt ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <span className="font-mono text-[11px] text-amber-400">PENDING</span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {recovery.finderConfirmedAt
                        ? `Confirmed ${new Date(recovery.finderConfirmedAt).toLocaleString()}`
                        : 'Awaiting finder / desk release confirmation'}
                    </p>
                  </div>
                </div>

                {/* Quick Demo Helper to test dual-side confirmation */}
                {recovery.status !== 'recovered' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/50 p-3 text-xs text-slate-300">
                    <span>Demo Persona Switch (for dual-party handover testing):</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void switchDemoPersona('user_demo_maya')}
                        className="command-btn-secondary px-2.5 py-1 text-xs"
                      >
                        Act as Claimant (Maya)
                      </button>
                      <button
                        type="button"
                        onClick={() => void switchDemoPersona('user_demo_marcus')}
                        className="command-btn-secondary px-2.5 py-1 text-xs"
                      >
                        Act as Finder (Marcus)
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {recovery.status !== 'recovered' && (
                <div className="grid gap-6 md:grid-cols-2">
                  {/* Schedule Safe Handover */}
                  <form onSubmit={handleSchedule} className="command-card space-y-3.5 p-5">
                    <div className="flex items-center gap-2 border-b border-slate-800 pb-2.5">
                      <MapPin className="h-4 w-4 text-cyan-400" />
                      <h3 className="text-sm font-semibold text-white">Schedule Safe Handover</h3>
                    </div>

                    <div>
                      <label htmlFor="rec-method" className="mb-1 block text-xs text-slate-300">
                        Handover Method
                      </label>
                      <select
                        id="rec-method"
                        value={handoverMethod}
                        onChange={(e) => setHandoverMethod(e.target.value as HandoverMethod)}
                        className="command-input"
                      >
                        <option value="campus_desk">Campus Security / Lost &amp; Found Desk</option>
                        <option value="safe_public_meetup">Supervised Public Campus Meetup</option>
                        <option value="courier">Verified Campus Courier</option>
                      </select>
                    </div>

                    <div>
                      <label htmlFor="rec-location" className="mb-1 block text-xs text-slate-300">
                        Location
                      </label>
                      <input
                        id="rec-location"
                        required
                        value={handoverLocation}
                        onChange={(e) => setHandoverLocation(e.target.value)}
                        className="command-input"
                      />
                    </div>

                    <div>
                      <label htmlFor="rec-time" className="mb-1 block text-xs text-slate-300">
                        Pickup Time
                      </label>
                      <input
                        id="rec-time"
                        type="datetime-local"
                        required
                        value={scheduledFor}
                        onChange={(e) => setScheduledFor(e.target.value)}
                        className="command-input"
                      />
                    </div>

                    <div>
                      <label htmlFor="rec-notes" className="mb-1 block text-xs text-slate-300">
                        Notes
                      </label>
                      <input
                        id="rec-notes"
                        value={scheduleNotes}
                        onChange={(e) => setScheduleNotes(e.target.value)}
                        placeholder="Optional coordination instructions"
                        className="command-input"
                      />
                    </div>

                    <button type="submit" disabled={busy} className="command-btn-secondary w-full">
                      Update Handover Schedule
                    </button>
                  </form>

                  {/* Confirm Handover */}
                  <form onSubmit={handleConfirm} className="command-card space-y-3.5 p-5">
                    <div className="flex items-center gap-2 border-b border-slate-800 pb-2.5">
                      <ShieldCheck className="h-4 w-4 text-emerald-400" />
                      <h3 className="text-sm font-semibold text-white">
                        Confirm Physical Handover ({user.displayName})
                      </h3>
                    </div>

                    <p className="text-xs text-slate-400">
                      Enter the 6-character handover code to confirm your side of the exchange.
                    </p>

                    <div>
                      <label htmlFor="rec-code" className="mb-1 block text-xs text-slate-300">
                        6-Character Confirmation Code *
                      </label>
                      <input
                        id="rec-code"
                        required
                        value={confirmCode}
                        onChange={(e) => setConfirmCode(e.target.value.toUpperCase())}
                        placeholder="e.g. A7K9M2"
                        className="command-input font-mono uppercase tracking-widest"
                      />
                    </div>

                    <div>
                      <label htmlFor="rec-confirm-notes" className="mb-1 block text-xs text-slate-300">
                        Handover Remarks
                      </label>
                      <input
                        id="rec-confirm-notes"
                        value={confirmNotes}
                        onChange={(e) => setConfirmNotes(e.target.value)}
                        placeholder="Item received in good condition"
                        className="command-input"
                      />
                    </div>

                    <button type="submit" disabled={busy} className="command-btn-primary w-full">
                      Confirm Handover
                    </button>
                  </form>
                </div>
              )}
            </>
          ) : (
            <div className="command-card p-8 text-center text-sm text-slate-400">
              Select a recovery record on the left.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
