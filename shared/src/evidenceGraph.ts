import { DEFAULT_MATCHING_WEIGHTS } from './matchingConfig.js';
import type {
  DimensionScores,
  FoundReportPublic,
  LostReportPublic,
  MatchEvidenceItem,
  MatchRecord,
} from './types.js';

export type EvidenceNodeKind =
  | 'anchor_lost'
  | 'anchor_found'
  | 'signal'
  | 'conflict'
  | 'missing';

export type EvidenceEdgeKind = 'confirmed_fact' | 'ai_inference' | 'conflict' | 'missing';

export interface EvidenceGraphNode {
  id: string;
  kind: EvidenceNodeKind;
  column: 'left' | 'center' | 'right';
  title: string;
  subtitle: string;
  score?: number;
  weightPct?: number;
  certainty: EvidenceEdgeKind | 'anchor';
  source: string;
  details: string[];
  dimensions?: Array<keyof DimensionScores>;
}

export interface EvidenceGraphEdge {
  id: string;
  from: string;
  to: string;
  kind: EvidenceEdgeKind;
  label: string;
  source: string;
  score?: number;
  weightPct?: number;
  details: string[];
}

export interface EvidenceGraph {
  matchId: string;
  overallScore: number;
  isEmpty: boolean;
  nodes: EvidenceGraphNode[];
  edges: EvidenceGraphEdge[];
  summary: {
    confirmedFactCount: number;
    aiInferenceCount: number;
    conflictCount: number;
    missingCount: number;
  };
}

function sumWeightPct(dims: Array<keyof DimensionScores>): number {
  const total = dims.reduce((acc, d) => acc + (DEFAULT_MATCHING_WEIGHTS[d] ?? 0), 0);
  return Math.round(total * 100);
}

function avgScore(scores: DimensionScores, dims: Array<keyof DimensionScores>): number {
  if (dims.length === 0) return 0;
  const total = dims.reduce((acc, d) => acc + (scores[d] ?? 0), 0);
  return Math.round(total / dims.length);
}

function resolveEdgeCertainty(
  items: MatchEvidenceItem[],
  fallback: 'confirmed_fact' | 'ai_inference',
): 'confirmed_fact' | 'ai_inference' {
  if (items.some((i) => i.certainty === 'confirmed_fact')) return 'confirmed_fact';
  if (items.some((i) => i.certainty === 'ai_inference')) return 'ai_inference';
  return fallback;
}

function formatTimeDelta(lostIso?: string, foundIso?: string): string | null {
  if (!lostIso || !foundIso) return null;
  const lostMs = Date.parse(lostIso);
  const foundMs = Date.parse(foundIso);
  if (Number.isNaN(lostMs) || Number.isNaN(foundMs)) return null;
  const diffHours = Math.round((foundMs - lostMs) / (1000 * 60 * 60));
  if (diffHours < 0) return `${Math.abs(diffHours)}h before reported loss`;
  return `${diffHours}h after reported loss`;
}

/**
 * Pure deterministic transformer creating the TRACE Evidence Graph strictly
 * from persisted MatchRecord + sanitized public report attributes.
 * Never reads or exposes privateVerificationTraits or unexposedVisualDetails.
 */
export function buildEvidenceGraph(
  match: MatchRecord,
  lostReport: LostReportPublic | null,
  foundReport: FoundReportPublic | null,
): EvidenceGraph {
  const hasAnyEvidence =
    match.matchingEvidence.length > 0 ||
    match.conflictingEvidence.length > 0 ||
    match.missingInformation.length > 0;

  if (!lostReport && !foundReport && !hasAnyEvidence) {
    return {
      matchId: match.id,
      overallScore: match.overallScore,
      isEmpty: true,
      nodes: [],
      edges: [],
      summary: {
        confirmedFactCount: 0,
        aiInferenceCount: 0,
        conflictCount: 0,
        missingCount: 0,
      },
    };
  }

  const nodes: EvidenceGraphNode[] = [];
  const edges: EvidenceGraphEdge[] = [];

  if (lostReport) {
    nodes.push({
      id: 'node_lost',
      kind: 'anchor_lost',
      column: 'left',
      title: lostReport.title,
      subtitle: `Lost Report · ${lostReport.id}`,
      certainty: 'anchor',
      source: 'Submitted Lost Report (public projection)',
      details: [
        `Category: ${lostReport.category}`,
        `Colour: ${lostReport.color} · Brand: ${lostReport.brand}`,
        `Location: ${lostReport.locationName}`,
        `Reported Loss: ${lostReport.occurredAt}`,
        'Private verification clues are strictly excluded from this graph.',
      ],
    });
  }

  if (foundReport) {
    nodes.push({
      id: 'node_found',
      kind: 'anchor_found',
      column: 'right',
      title: foundReport.title,
      subtitle: `Found Report · ${foundReport.id}`,
      certainty: 'anchor',
      source: foundReport.visualMetadata
        ? `Found Report + VisualIntelligenceAgent (${foundReport.visualMetadata.analysisMode})`
        : 'Submitted Found Report (public projection)',
      details: [
        `Category: ${foundReport.category}`,
        `Colour: ${foundReport.color} · Brand: ${foundReport.brand}`,
        `Location: ${foundReport.locationName}`,
        `Custody: ${foundReport.custodyLocation}`,
        foundReport.visualMetadata
          ? `Visual AI: ${foundReport.visualMetadata.primaryColor} ${foundReport.visualMetadata.subtype} (${foundReport.visualMetadata.confidence} confidence)`
          : 'No visual AI metadata attached.',
      ],
    });
  }

  const byDims = (dims: Array<keyof DimensionScores>) =>
    match.matchingEvidence.filter((e) => dims.includes(e.dimension));

  const connectSignalNode = (node: EvidenceGraphNode) => {
    nodes.push(node);
    const edgeKind: EvidenceEdgeKind =
      node.certainty === 'anchor' ? 'confirmed_fact' : node.certainty;

    if (lostReport) {
      edges.push({
        id: `edge_lost_${node.id}`,
        from: 'node_lost',
        to: node.id,
        kind: edgeKind,
        label: node.title,
        source: node.source,
        score: node.score,
        weightPct: node.weightPct,
        details: node.details,
      });
    }
    if (foundReport) {
      edges.push({
        id: `edge_${node.id}_found`,
        from: node.id,
        to: 'node_found',
        kind: edgeKind,
        label: node.title,
        source: node.source,
        score: node.score,
        weightPct: node.weightPct,
        details: node.details,
      });
    }
  };

  // 1. Visual Characteristics
  const visualItems = byDims(['visual', 'characteristics']);
  if (visualItems.length > 0 || foundReport?.visualMetadata || match.dimensionScores.visual > 0) {
    const dims: Array<keyof DimensionScores> = ['visual', 'characteristics'];
    const details = visualItems.map((i) => i.claim);
    if (foundReport?.visualMetadata) {
      details.push(
        `Extracted subtype: ${foundReport.visualMetadata.subtype}, material: ${foundReport.visualMetadata.material}, shape: ${foundReport.visualMetadata.shape}`,
      );
      if (foundReport.visualMetadata.visualEvidence.length > 0) {
        details.push(...foundReport.visualMetadata.visualEvidence);
      }
    }
    connectSignalNode({
      id: 'node_visual',
      kind: 'signal',
      column: 'center',
      title: 'Visual & Physical Characteristics',
      subtitle: `${avgScore(match.dimensionScores, dims)}/100 avg · ${sumWeightPct(dims)}% weight`,
      score: avgScore(match.dimensionScores, dims),
      weightPct: sumWeightPct(dims),
      certainty: resolveEdgeCertainty(
        visualItems,
        foundReport?.visualMetadata ? 'ai_inference' : 'confirmed_fact',
      ),
      source:
        visualItems[0]?.source ||
        (foundReport?.visualMetadata
          ? `VisualIntelligenceAgent (${foundReport.visualMetadata.analysisMode})`
          : 'Structured report characteristics'),
      details: details.length > 0 ? details : ['Physical characteristics compared deterministically.'],
      dimensions: dims,
    });
  }

  // 2. Category, Colour & Brand
  const attrDims: Array<keyof DimensionScores> = ['category', 'color', 'brand'];
  const attrItems = byDims(attrDims);
  if (attrItems.length > 0 || lostReport || foundReport) {
    const details = attrItems.map((i) => i.claim);
    if (lostReport && foundReport && details.length === 0) {
      details.push(
        `Category: ${lostReport.category} vs ${foundReport.category}`,
        `Colour: ${lostReport.color} vs ${foundReport.color}`,
        `Brand: ${lostReport.brand} vs ${foundReport.brand}`,
      );
    }
    connectSignalNode({
      id: 'node_attributes',
      kind: 'signal',
      column: 'center',
      title: 'Category, Colour & Brand',
      subtitle: `${avgScore(match.dimensionScores, attrDims)}/100 avg · ${sumWeightPct(attrDims)}% weight`,
      score: avgScore(match.dimensionScores, attrDims),
      weightPct: sumWeightPct(attrDims),
      certainty: resolveEdgeCertainty(attrItems, 'confirmed_fact'),
      source: attrItems.map((i) => i.source).join(' · ') || 'Submitted item attributes',
      details,
      dimensions: attrDims,
    });
  }

  // 3. Distinctive Marks (strictly public / redacted)
  const markDims: Array<keyof DimensionScores> = ['distinctiveMarks'];
  const markItems = byDims(markDims);
  if (
    markItems.length > 0 ||
    Boolean(lostReport?.distinctivePublicSummary) ||
    Boolean(foundReport?.distinctiveMarks)
  ) {
    const details = markItems.map((i) => i.claim);
    if (lostReport?.distinctivePublicSummary) {
      details.push(`Lost public summary: ${lostReport.distinctivePublicSummary}`);
    }
    if (foundReport?.distinctiveMarks) {
      details.push(`Found visible marks: ${foundReport.distinctiveMarks}`);
    }
    connectSignalNode({
      id: 'node_distinctive',
      kind: 'signal',
      column: 'center',
      title: 'Distinctive Marks',
      subtitle: `${match.dimensionScores.distinctiveMarks}/100 · ${sumWeightPct(markDims)}% weight`,
      score: match.dimensionScores.distinctiveMarks,
      weightPct: sumWeightPct(markDims),
      certainty: resolveEdgeCertainty(markItems, 'confirmed_fact'),
      source: markItems[0]?.source || 'Public distinctive marks comparison',
      details: details.length > 0 ? details : ['Public distinctive marks evaluated.'],
      dimensions: markDims,
    });
  }

  // 4. Description Similarity
  const descDims: Array<keyof DimensionScores> = ['description'];
  const descItems = byDims(descDims);
  if (descItems.length > 0 || (lostReport && foundReport)) {
    connectSignalNode({
      id: 'node_description',
      kind: 'signal',
      column: 'center',
      title: 'Description Similarity',
      subtitle: `${match.dimensionScores.description}/100 · ${sumWeightPct(descDims)}% weight`,
      score: match.dimensionScores.description,
      weightPct: sumWeightPct(descDims),
      certainty: resolveEdgeCertainty(descItems, 'confirmed_fact'),
      source: descItems[0]?.source || 'Narrative description token overlap',
      details:
        descItems.length > 0
          ? descItems.map((i) => i.claim)
          : [`Narrative token overlap scored ${match.dimensionScores.description}/100.`],
      dimensions: descDims,
    });
  }

  // 5. Time Proximity
  const timeDims: Array<keyof DimensionScores> = ['timeProximity'];
  const timeItems = byDims(timeDims);
  const delta = formatTimeDelta(lostReport?.occurredAt, foundReport?.foundAt);
  if (timeItems.length > 0 || delta) {
    const details = timeItems.map((i) => i.claim);
    if (delta && details.length === 0) details.push(`Temporal delta: ${delta}.`);
    connectSignalNode({
      id: 'node_time',
      kind: 'signal',
      column: 'center',
      title: 'Time Proximity',
      subtitle: `${match.dimensionScores.timeProximity}/100 · ${sumWeightPct(timeDims)}% weight`,
      score: match.dimensionScores.timeProximity,
      weightPct: sumWeightPct(timeDims),
      certainty: resolveEdgeCertainty(timeItems, 'confirmed_fact'),
      source: timeItems[0]?.source || 'Reported timestamps',
      details,
      dimensions: timeDims,
    });
  }

  // 6. Location Proximity
  const locDims: Array<keyof DimensionScores> = ['locationProximity'];
  const locItems = byDims(locDims);
  if (locItems.length > 0 || (lostReport?.locationName && foundReport?.locationName)) {
    const details = locItems.map((i) => i.claim);
    if (details.length === 0 && lostReport && foundReport) {
      details.push(`Locations compared: "${lostReport.locationName}" vs "${foundReport.locationName}".`);
    }
    connectSignalNode({
      id: 'node_location',
      kind: 'signal',
      column: 'center',
      title: 'Location Proximity',
      subtitle: `${match.dimensionScores.locationProximity}/100 · ${sumWeightPct(locDims)}% weight`,
      score: match.dimensionScores.locationProximity,
      weightPct: sumWeightPct(locDims),
      certainty: resolveEdgeCertainty(locItems, 'confirmed_fact'),
      source: locItems[0]?.source || 'Reported locations',
      details,
      dimensions: locDims,
    });
  }

  // 7. Conflicting Evidence
  if (match.conflictingEvidence.length > 0) {
    connectSignalNode({
      id: 'node_conflicts',
      kind: 'conflict',
      column: 'center',
      title: `Conflicting Evidence (${match.conflictingEvidence.length})`,
      subtitle: 'Detected contradictions',
      certainty: 'conflict',
      source: 'DetectiveMatchingAgent conflict analysis',
      details: [...match.conflictingEvidence],
    });
  }

  // 8. Missing Information
  if (match.missingInformation.length > 0) {
    connectSignalNode({
      id: 'node_missing',
      kind: 'missing',
      column: 'center',
      title: `Missing Information (${match.missingInformation.length})`,
      subtitle: 'Unconfirmed gaps',
      certainty: 'missing',
      source: 'DetectiveMatchingAgent completeness audit',
      details: [...match.missingInformation],
    });
  }

  const confirmedFactCount = match.matchingEvidence.filter(
    (e) => e.certainty === 'confirmed_fact',
  ).length;
  const aiInferenceCount = match.matchingEvidence.filter(
    (e) => e.certainty === 'ai_inference',
  ).length;

  return {
    matchId: match.id,
    overallScore: match.overallScore,
    isEmpty: false,
    nodes,
    edges,
    summary: {
      confirmedFactCount,
      aiInferenceCount,
      conflictCount: match.conflictingEvidence.length,
      missingCount: match.missingInformation.length,
    },
  };
}
