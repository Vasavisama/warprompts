import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  HelpCircle,
  Lock,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type {
  FoundReportPublic,
  LostReportPublic,
  MatchRecord,
  RecoveryPublic,
  VerificationSessionPublic,
} from '@trace/shared';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { ScoreBreakdownChart } from '../components/ScoreBreakdownChart';
import { StatusBadge } from '../components/StatusBadge';
import { EvidenceGraph } from '../components/EvidenceGraph';

export const MatchDetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, switchDemoPersona } = useApp();

  const [match, setMatch] = useState<MatchRecord | null>(null);
  const [lostReport, setLostReport] = useState<LostReportPublic | null>(null);
  const [foundReport, setFoundReport] = useState<FoundReportPublic | null>(null);
  const [session, setSession] = useState<VerificationSessionPublic | null>(null);
  const [recovery, setRecovery] = useState<RecoveryPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [initiating, setInitiating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    api
      .getMatchDetail(id)
      .then((res) => {
        if (!active) return;
        setMatch(res.match);
        setLostReport(res.lostReport);
        setFoundReport(res.foundReport);
        setSession(res.verificationSession);
        setRecovery(res.recovery);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Match not found.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, user?.id]);

  const handleInitiateVerification = async () => {
    if (!match) return;
    setInitiating(true);
    setError(null);
    try {
      const res = await api.initiateVerification(match.id);
      navigate(`/verification/${res.session.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start verification.');
    } finally {
      setInitiating(false);
    }
  };

  if (loading) {
    return <div className="command-card p-8 text-center text-sm text-slate-400">Loading match evidence...</div>;
  }

  if (!match) {
    return (
      <div className="command-card p-8 text-center text-sm text-rose-300">
        {error || 'Match not found.'}
      </div>
    );
  }

  const isClaimantOwner = user && lostReport && user.id === lostReport.reporterId;
  const isMod = user && (user.role === 'moderator' || user.role === 'admin');
  const canInitiate = isClaimantOwner || isMod;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-white">Match Evidence Dossier</h1>
            <StatusBadge value={match.confidenceBand} />
            <StatusBadge value={match.status} />
          </div>
          <p className="mt-1 font-mono text-xs text-slate-400">
            {match.id} · Investigation {match.investigationId}
          </p>
        </div>

        <div className="flex items-center gap-3">
          {recovery ? (
            <Link to={`/recovery/${recovery.id}`} className="command-btn-primary">
              Open Recovery &amp; Handover <ArrowRight className="h-4 w-4" />
            </Link>
          ) : session ? (
            <Link to={`/verification/${session.id}`} className="command-btn-primary">
              <UserCheck className="h-4 w-4" />
              Continue Ownership Verification
            </Link>
          ) : canInitiate ? (
            <button
              type="button"
              disabled={initiating}
              onClick={handleInitiateVerification}
              className="command-btn-primary"
            >
              <ShieldCheck className="h-4 w-4" />
              {initiating ? 'Generating Challenge...' : 'Initiate Ownership Verification'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void switchDemoPersona('user_demo_maya')}
              className="command-btn-secondary border-amber-500/40 text-amber-200"
            >
              <Lock className="h-4 w-4 text-amber-400" />
              Switch to Claimant ({lostReport?.reporterName || 'Maya Lin'}) to Verify
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3.5 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Disclaimer */}
      <div className="rounded-xl border border-cyan-500/25 bg-cyan-950/15 p-4 text-xs text-cyan-100">
        <span className="font-semibold text-cyan-300">Composite Heuristic Index ({match.overallScore}/100):</span>{' '}
        This score reflects weighted multi-dimensional evidence alignment, not a calibrated statistical probability. TRACE never establishes ownership without claimant verification.
      </div>

      {/* Main Visual Feature: TRACE Evidence Graph */}
      <EvidenceGraph match={match} lostReport={lostReport} foundReport={foundReport} />

      {/* Side-by-Side Comparison */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="command-card p-5" aria-label="Lost Item Report">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-amber-400">
            Lost Item Record ({lostReport?.id})
          </p>
          <h2 className="mt-1 text-lg font-semibold text-white">{lostReport?.title}</h2>
          <p className="mt-2 text-sm text-slate-300">{lostReport?.publicDescription}</p>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg bg-[#060913] p-2.5">
              <dt className="text-slate-500">Colour / Brand</dt>
              <dd className="mt-0.5 font-medium text-slate-200">
                {lostReport?.color} · {lostReport?.brand}
              </dd>
            </div>
            <div className="rounded-lg bg-[#060913] p-2.5">
              <dt className="text-slate-500">Location</dt>
              <dd className="mt-0.5 font-medium text-slate-200">{lostReport?.locationName}</dd>
            </div>
          </dl>
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-950/15 p-2.5 text-xs text-amber-200">
            <Lock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>Private ownership clues remain hidden server-side until verification.</span>
          </div>
        </section>

        <section className="command-card p-5" aria-label="Found Item Report">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-cyan-400">
            Found Item Record ({foundReport?.id})
          </p>
          <h2 className="mt-1 text-lg font-semibold text-white">{foundReport?.title}</h2>
          <p className="mt-2 text-sm text-slate-300">{foundReport?.description}</p>
          {foundReport && foundReport.imageIds.length > 0 && user && (
            <div className="mt-3 overflow-hidden rounded-lg border border-slate-800 bg-[#060913]">
              <img
                src={`/api/images/${foundReport.imageIds[0]}`}
                alt={foundReport.title}
                className="max-h-48 w-full object-contain"
              />
            </div>
          )}
          <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg bg-[#060913] p-2.5">
              <dt className="text-slate-500">Colour / Brand</dt>
              <dd className="mt-0.5 font-medium text-slate-200">
                {foundReport?.color} · {foundReport?.brand}
              </dd>
            </div>
            <div className="rounded-lg bg-[#060913] p-2.5">
              <dt className="text-slate-500">Custody Desk</dt>
              <dd className="mt-0.5 font-medium text-slate-200">{foundReport?.custodyLocation}</dd>
            </div>
          </dl>
        </section>
      </div>

      {/* 9-Dimension Breakdown + Evidence */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="command-card p-5 lg:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">9-Dimension Score Breakdown</h2>
            <span className="font-mono text-lg font-bold text-cyan-300">
              {match.overallScore}/100
            </span>
          </div>
          <ScoreBreakdownChart scores={match.dimensionScores} />
        </section>

        <section className="command-card space-y-5 p-5 lg:col-span-7">
          <div>
            <h2 className="mb-3 text-base font-semibold text-white">
              Matching Evidence (Confirmed Facts vs. AI Inferences)
            </h2>
            <ul className="space-y-2.5">
              {match.matchingEvidence.map((item, idx) => (
                <li
                  key={idx}
                  className="flex items-start justify-between gap-3 rounded-lg border border-slate-800 bg-[#060913] p-3 text-xs"
                >
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    <div>
                      <p className="text-slate-200">{item.claim}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                        Source: {item.source}
                      </p>
                    </div>
                  </div>
                  <StatusBadge
                    value={item.certainty}
                    tone={item.certainty === 'confirmed_fact' ? 'emerald' : 'cyan'}
                  />
                </li>
              ))}
            </ul>
          </div>

          {match.conflictingEvidence.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-rose-300">Conflicting Evidence</h3>
              <ul className="space-y-2">
                {match.conflictingEvidence.map((c, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-950/20 p-3 text-xs text-rose-200"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <span>{c}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {match.missingInformation.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-amber-300">Missing Information</h3>
              <ul className="space-y-2">
                {match.missingInformation.map((m, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-950/15 p-3 text-xs text-amber-200"
                  >
                    <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <span>{m}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
