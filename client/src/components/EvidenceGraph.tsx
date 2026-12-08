import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileSearch,
  GitBranch,
  HelpCircle,
  Layers,
  Table2,
} from 'lucide-react';
import {
  buildEvidenceGraph,
  type EvidenceEdgeKind,
  type EvidenceGraphEdge,
  type EvidenceGraphNode,
  type FoundReportPublic,
  type LostReportPublic,
  type MatchRecord,
} from '@trace/shared';

interface EvidenceGraphProps {
  match: MatchRecord;
  lostReport: LostReportPublic | null;
  foundReport: FoundReportPublic | null;
}

const EDGE_STYLE: Record<
  EvidenceEdgeKind,
  { stroke: string; dash?: string; badgeClass: string; label: string }
> = {
  confirmed_fact: {
    stroke: '#10B981',
    badgeClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
    label: 'Confirmed Fact',
  },
  ai_inference: {
    stroke: '#22D3EE',
    dash: '7 5',
    badgeClass: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
    label: 'AI Inference',
  },
  conflict: {
    stroke: '#F43F5E',
    badgeClass: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
    label: 'Conflicting Evidence',
  },
  missing: {
    stroke: '#F59E0B',
    dash: '3 5',
    badgeClass: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
    label: 'Missing Information',
  },
};

function renderNodeIcon(node: EvidenceGraphNode) {
  if (node.kind === 'conflict') return <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />;
  if (node.kind === 'missing') return <HelpCircle className="h-4 w-4 shrink-0 text-amber-400" />;
  if (node.certainty === 'ai_inference') return <Cpu className="h-4 w-4 shrink-0 text-cyan-400" />;
  if (node.kind === 'anchor_lost' || node.kind === 'anchor_found') {
    return <FileSearch className="h-4 w-4 shrink-0 text-cyan-300" />;
  }
  return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />;
}

export const EvidenceGraph: React.FC<EvidenceGraphProps> = ({
  match,
  lostReport,
  foundReport,
}) => {
  const graph = useMemo(
    () => buildEvidenceGraph(match, lostReport, foundReport),
    [match, lostReport, foundReport],
  );

  const [viewMode, setViewMode] = useState<'graph' | 'matrix'>('graph');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  const activeNodeId = hoveredNodeId ?? selectedNodeId;

  const leftNode = graph.nodes.find((n) => n.column === 'left') ?? null;
  const rightNode = graph.nodes.find((n) => n.column === 'right') ?? null;
  const centerNodes = graph.nodes.filter((n) => n.column === 'center');

  const selectedNode =
    graph.nodes.find((n) => n.id === (selectedNodeId ?? centerNodes[0]?.id)) ?? null;
  const selectedEdge = graph.edges.find((e) => e.id === selectedEdgeId) ?? null;

  const isEdgeHighlighted = (edge: EvidenceGraphEdge): boolean => {
    if (selectedEdgeId) return edge.id === selectedEdgeId;
    if (!activeNodeId) return true;
    return edge.from === activeNodeId || edge.to === activeNodeId;
  };

  const isNodeHighlighted = (nodeId: string): boolean => {
    if (selectedEdge) {
      return selectedEdge.from === nodeId || selectedEdge.to === nodeId;
    }
    if (!activeNodeId) return true;
    if (nodeId === activeNodeId) return true;
    return graph.edges.some(
      (e) =>
        (e.from === activeNodeId && e.to === nodeId) ||
        (e.to === activeNodeId && e.from === nodeId),
    );
  };

  const handleSelectNode = (nodeId: string) => {
    setSelectedEdgeId(null);
    setSelectedNodeId((prev) => (prev === nodeId ? null : nodeId));
  };

  const handleSelectEdge = (edgeId: string) => {
    setSelectedNodeId(null);
    setSelectedEdgeId((prev) => (prev === edgeId ? null : edgeId));
  };

  if (graph.isEmpty || graph.nodes.length === 0) {
    return (
      <section className="command-card p-6" aria-label="TRACE Evidence Graph">
        <div className="flex items-center gap-2">
          <GitBranch className="h-5 w-5 text-cyan-400" />
          <h2 className="text-lg font-semibold text-white">TRACE Evidence Graph</h2>
        </div>
        <p className="mt-3 text-sm text-slate-400">
          No traceable evidence graph data available for this match yet.
        </p>
      </section>
    );
  }

  return (
    <section className="command-card space-y-5 p-5" aria-label="TRACE Evidence Graph">
      {/* Header + View Mode Toggle */}
      <div className="flex flex-col justify-between gap-3 border-b border-slate-800 pb-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <GitBranch className="h-5 w-5 text-cyan-400" />
            <h2 className="text-lg font-semibold text-white">TRACE Evidence Graph</h2>
            <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-[11px] text-cyan-300">
              {graph.nodes.length} NODES · {graph.edges.length} EDGES
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Interactive forensic map derived strictly from persisted match evidence. Select any node or edge to inspect source provenance.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-800 bg-[#060913] p-1" role="group" aria-label="Evidence view mode">
          <button
            type="button"
            aria-pressed={viewMode === 'graph'}
            onClick={() => setViewMode('graph')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              viewMode === 'graph'
                ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Graph View
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'matrix'}
            onClick={() => setViewMode('matrix')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              viewMode === 'matrix'
                ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Table2 className="h-3.5 w-3.5" />
            Matrix View
          </button>
        </div>
      </div>

      {/* Evidence Legend */}
      <div className="flex flex-wrap items-center gap-4 rounded-lg border border-slate-800/80 bg-[#060913] px-4 py-2.5 text-xs" aria-label="Evidence legend">
        {(Object.keys(EDGE_STYLE) as EvidenceEdgeKind[]).map((kind) => {
          const style = EDGE_STYLE[kind];
          return (
            <div key={kind} className="flex items-center gap-2">
              <svg width="28" height="10" aria-hidden="true">
                <line
                  x1="0"
                  y1="5"
                  x2="28"
                  y2="5"
                  stroke={style.stroke}
                  strokeWidth="2.5"
                  strokeDasharray={style.dash}
                />
              </svg>
              <span className="text-slate-300">{style.label}</span>
            </div>
          );
        })}
      </div>

      {viewMode === 'graph' ? (
        <div className="grid gap-5 xl:grid-cols-12">
          {/* Tri-Column Forensic Canvas */}
          <div className="relative rounded-xl border border-slate-800 bg-[#060913] p-4 xl:col-span-8">
            {/* Desktop SVG Edges Overlay */}
            <svg
              className="pointer-events-none absolute inset-4 hidden h-[calc(100%-2rem)] w-[calc(100%-2rem)] lg:block"
              viewBox="0 0 1000 1000"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {centerNodes.map((node, idx) => {
                const total = Math.max(1, centerNodes.length);
                const cy = ((idx + 0.5) / total) * 1000;
                const leftEdge = graph.edges.find(
                  (e) => e.from === 'node_lost' && e.to === node.id,
                );
                const rightEdge = graph.edges.find(
                  (e) => e.from === node.id && e.to === 'node_found',
                );

                return (
                  <g key={node.id}>
                    {leftEdge && (
                      <path
                        d={`M 235 500 C 258 500, 258 ${cy}, 280 ${cy}`}
                        fill="none"
                        stroke={EDGE_STYLE[leftEdge.kind].stroke}
                        strokeDasharray={EDGE_STYLE[leftEdge.kind].dash}
                        strokeWidth={isEdgeHighlighted(leftEdge) ? 3.5 : 1.8}
                        opacity={isEdgeHighlighted(leftEdge) ? 0.95 : 0.16}
                        role="button"
                        tabIndex={0}
                        aria-label={`Inspect evidence edge: ${leftEdge.label}`}
                        className="pointer-events-auto cursor-pointer transition-opacity"
                        onClick={() => handleSelectEdge(leftEdge.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSelectEdge(leftEdge.id);
                          }
                        }}
                      />
                    )}
                    {rightEdge && (
                      <path
                        d={`M 720 ${cy} C 742 ${cy}, 742 500, 765 500`}
                        fill="none"
                        stroke={EDGE_STYLE[rightEdge.kind].stroke}
                        strokeDasharray={EDGE_STYLE[rightEdge.kind].dash}
                        strokeWidth={isEdgeHighlighted(rightEdge) ? 3.5 : 1.8}
                        opacity={isEdgeHighlighted(rightEdge) ? 0.95 : 0.16}
                        role="button"
                        tabIndex={0}
                        aria-label={`Inspect evidence edge: ${rightEdge.label}`}
                        className="pointer-events-auto cursor-pointer transition-opacity"
                        onClick={() => handleSelectEdge(rightEdge.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSelectEdge(rightEdge.id);
                          }
                        }}
                      />
                    )}
                  </g>
                );
              })}
            </svg>

            <div className="relative z-10 grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
              {/* Left Anchor: Lost Report */}
              <div className="lg:col-span-3">
                {leftNode && (
                  <button
                    type="button"
                    onClick={() => handleSelectNode(leftNode.id)}
                    onMouseEnter={() => setHoveredNodeId(leftNode.id)}
                    onMouseLeave={() => setHoveredNodeId(null)}
                    onFocus={() => setHoveredNodeId(leftNode.id)}
                    onBlur={() => setHoveredNodeId(null)}
                    aria-pressed={selectedNodeId === leftNode.id}
                    className={`w-full rounded-xl border p-3.5 text-left transition ${
                      selectedNodeId === leftNode.id
                        ? 'border-amber-400 bg-amber-950/35 ring-2 ring-amber-400/40'
                        : 'border-amber-500/40 bg-[#0B1120] hover:border-amber-400'
                    } ${isNodeHighlighted(leftNode.id) ? 'opacity-100' : 'opacity-45'}`}
                  >
                    <div className="flex items-center gap-2">
                      {renderNodeIcon(leftNode)}
                      <span className="font-mono text-[10px] font-semibold uppercase text-amber-300">
                        Lost Report
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs font-semibold text-white">{leftNode.title}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                      {lostReport?.locationName}
                    </p>
                  </button>
                )}
              </div>

              {/* Center Column: Signal, Conflict & Missing Nodes */}
              <div className="space-y-3 lg:col-span-6 lg:px-3">
                {centerNodes.map((node) => {
                  const style =
                    node.certainty === 'anchor'
                      ? EDGE_STYLE.confirmed_fact
                      : EDGE_STYLE[node.certainty];
                  const isSelected = selectedNodeId === node.id;

                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => handleSelectNode(node.id)}
                      onMouseEnter={() => setHoveredNodeId(node.id)}
                      onMouseLeave={() => setHoveredNodeId(null)}
                      onFocus={() => setHoveredNodeId(node.id)}
                      onBlur={() => setHoveredNodeId(null)}
                      aria-pressed={isSelected}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        isSelected
                          ? 'border-cyan-400 bg-[#101B33] ring-2 ring-cyan-400/40'
                          : 'border-slate-700/90 bg-[#0B1120] hover:border-slate-500'
                      } ${isNodeHighlighted(node.id) ? 'opacity-100' : 'opacity-40'}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {renderNodeIcon(node)}
                          <span className="text-xs font-semibold text-white">{node.title}</span>
                        </div>
                        <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${style.badgeClass}`}>
                          {style.label}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-slate-400">{node.subtitle}</p>
                    </button>
                  );
                })}
              </div>

              {/* Right Anchor: Found Report */}
              <div className="lg:col-span-3">
                {rightNode && (
                  <button
                    type="button"
                    onClick={() => handleSelectNode(rightNode.id)}
                    onMouseEnter={() => setHoveredNodeId(rightNode.id)}
                    onMouseLeave={() => setHoveredNodeId(null)}
                    onFocus={() => setHoveredNodeId(rightNode.id)}
                    onBlur={() => setHoveredNodeId(null)}
                    aria-pressed={selectedNodeId === rightNode.id}
                    className={`w-full rounded-xl border p-3.5 text-left transition ${
                      selectedNodeId === rightNode.id
                        ? 'border-cyan-400 bg-cyan-950/35 ring-2 ring-cyan-400/40'
                        : 'border-cyan-500/40 bg-[#0B1120] hover:border-cyan-400'
                    } ${isNodeHighlighted(rightNode.id) ? 'opacity-100' : 'opacity-45'}`}
                  >
                    <div className="flex items-center gap-2">
                      {renderNodeIcon(rightNode)}
                      <span className="font-mono text-[10px] font-semibold uppercase text-cyan-300">
                        Found Report
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs font-semibold text-white">{rightNode.title}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                      {foundReport?.locationName}
                    </p>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Forensic Inspector Panel */}
          <aside
            className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#060913] p-4 xl:col-span-4"
            aria-label="Forensic Inspector"
          >
            {selectedEdge ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                  <span className="font-mono text-[11px] uppercase text-slate-400">
                    Edge Inspector
                  </span>
                  <span
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                      EDGE_STYLE[selectedEdge.kind].badgeClass
                    }`}
                  >
                    {EDGE_STYLE[selectedEdge.kind].label}
                  </span>
                </div>
                <h3 className="text-sm font-semibold text-white">{selectedEdge.label}</h3>
                <p className="font-mono text-[11px] text-cyan-300">
                  Source: {selectedEdge.source}
                </p>
                {selectedEdge.score !== undefined && (
                  <p className="font-mono text-xs text-slate-300">
                    Dimension Score: {selectedEdge.score}/100 ({selectedEdge.weightPct ?? 0}% weight)
                  </p>
                )}
                <ul className="space-y-1.5 text-xs text-slate-300">
                  {selectedEdge.details.map((d, i) => (
                    <li key={i} className="rounded bg-[#0B1120] p-2">
                      {d}
                    </li>
                  ))}
                </ul>
              </div>
            ) : selectedNode ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                  <span className="font-mono text-[11px] uppercase text-slate-400">
                    Forensic Inspector
                  </span>
                  {selectedNode.certainty !== 'anchor' && (
                    <span
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                        EDGE_STYLE[selectedNode.certainty].badgeClass
                      }`}
                    >
                      {EDGE_STYLE[selectedNode.certainty].label}
                    </span>
                  )}
                </div>
                <h3 className="text-sm font-semibold text-white">{selectedNode.title}</h3>
                <p className="font-mono text-[11px] text-cyan-300">
                  Source: {selectedNode.source}
                </p>
                {selectedNode.score !== undefined && (
                  <p className="font-mono text-xs text-slate-300">
                    Score: {selectedNode.score}/100 · Weight: {selectedNode.weightPct ?? 0}%
                  </p>
                )}
                <ul className="space-y-1.5 text-xs text-slate-300">
                  {selectedNode.details.map((d, i) => (
                    <li key={i} className="rounded bg-[#0B1120] p-2">
                      {d}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-800 pt-3 font-mono text-[11px]">
              <div className="rounded bg-[#0B1120] p-2 text-emerald-300">
                Facts: {graph.summary.confirmedFactCount}
              </div>
              <div className="rounded bg-[#0B1120] p-2 text-cyan-300">
                AI Inferences: {graph.summary.aiInferenceCount}
              </div>
              <div className="rounded bg-[#0B1120] p-2 text-rose-300">
                Conflicts: {graph.summary.conflictCount}
              </div>
              <div className="rounded bg-[#0B1120] p-2 text-amber-300">
                Missing: {graph.summary.missingCount}
              </div>
            </div>
          </aside>
        </div>
      ) : (
        /* Matrix View */
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#060913]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-[#0B1120] font-mono text-[11px] uppercase text-slate-400">
              <tr>
                <th scope="col" className="px-4 py-3">Signal / Node</th>
                <th scope="col" className="px-4 py-3">Classification</th>
                <th scope="col" className="px-4 py-3">Score / Weight</th>
                <th scope="col" className="px-4 py-3">Traceable Source</th>
                <th scope="col" className="px-4 py-3">Evidence Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {centerNodes.map((node) => {
                const style =
                  node.certainty === 'anchor'
                    ? EDGE_STYLE.confirmed_fact
                    : EDGE_STYLE[node.certainty];
                return (
                  <tr key={node.id} className="hover:bg-slate-900/40">
                    <td className="px-4 py-3 font-medium text-white">{node.title}</td>
                    <td className="px-4 py-3">
                      <span className={`rounded border px-2 py-0.5 font-mono text-[10px] ${style.badgeClass}`}>
                        {style.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-300">
                      {node.score !== undefined ? `${node.score}/100 (${node.weightPct ?? 0}%)` : '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-cyan-300">{node.source}</td>
                    <td className="px-4 py-3 text-slate-300">{node.details.join(' · ')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
