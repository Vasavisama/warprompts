import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { FoundReportPublic, LostReportPublic } from '@trace/shared';
import { api } from '../services/api';
import { StatusBadge } from '../components/StatusBadge';

export const AllReportsPage: React.FC = () => {
  const [lost, setLost] = useState<LostReportPublic[]>([]);
  const [found, setFound] = useState<FoundReportPublic[]>([]);
  const [tab, setTab] = useState<'all' | 'lost' | 'found'>('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    Promise.all([api.listLostReports(), api.listFoundReports()]).then(([l, f]) => {
      setLost(l.reports);
      setFound(f.reports);
    });
  }, []);

  const q = query.toLowerCase().trim();
  const filteredLost = lost.filter(
    (r) =>
      !q ||
      r.title.toLowerCase().includes(q) ||
      r.locationName.toLowerCase().includes(q) ||
      r.color.toLowerCase().includes(q),
  );
  const filteredFound = found.filter(
    (r) =>
      !q ||
      r.title.toLowerCase().includes(q) ||
      r.locationName.toLowerCase().includes(q) ||
      r.color.toLowerCase().includes(q),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">All Public Reports</h1>
          <p className="mt-1 text-sm text-slate-400">
            Sanitized public directory — private ownership clues are stripped server-side.
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/report/lost" className="command-btn-secondary text-xs">
            + Lost Item
          </Link>
          <Link to="/report/found" className="command-btn-primary text-xs">
            + Found Item
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          {(['all', 'lost', 'found'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition ${
                tab === t
                  ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
                  : 'bg-slate-900 text-slate-400 hover:text-white'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <input
          aria-label="Filter reports"
          placeholder="Search title, colour, or location..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="command-input max-w-xs"
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {(tab === 'all' || tab === 'lost') &&
          filteredLost.map((r) => (
            <article key={r.id} className="command-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-amber-300">LOST · {r.id}</span>
                <StatusBadge value={r.status} />
              </div>
              <h2 className="mt-2 text-base font-semibold text-white">{r.title}</h2>
              <p className="mt-1 text-xs text-slate-300">{r.publicDescription}</p>
              <div className="mt-3 flex flex-wrap gap-3 font-mono text-[11px] text-slate-400">
                <span>Colour: {r.color}</span>
                <span>Brand: {r.brand}</span>
                <span>Location: {r.locationName}</span>
              </div>
            </article>
          ))}

        {(tab === 'all' || tab === 'found') &&
          filteredFound.map((r) => (
            <article key={r.id} className="command-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-cyan-300">FOUND · {r.id}</span>
                <StatusBadge value={r.status} />
              </div>
              <h2 className="mt-2 text-base font-semibold text-white">{r.title}</h2>
              <p className="mt-1 text-xs text-slate-300">{r.description}</p>
              <div className="mt-3 flex flex-wrap gap-3 font-mono text-[11px] text-slate-400">
                <span>Colour: {r.color}</span>
                <span>Custody: {r.custodyLocation}</span>
                <span>Location: {r.locationName}</span>
              </div>
            </article>
          ))}
      </div>
    </div>
  );
};
