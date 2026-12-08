import { describe, expect, it } from 'vitest';
import {
  buildEvidenceGraph,
  type FoundReportPublic,
  type LostReportPublic,
  type MatchRecord,
} from '@trace/shared';

function baseMatch(overrides: Partial<MatchRecord> = {}): MatchRecord {
  return {
    id: 'match_1',
    lostReportId: 'lost_1',
    foundReportId: 'found_1',
    investigationId: 'inv_1',
    overallScore: 86,
    confidenceBand: 'high',
    dimensionScores: {
      visual: 90,
      category: 100,
      color: 100,
      brand: 100,
      characteristics: 88,
      distinctiveMarks: 80,
      description: 85,
      timeProximity: 95,
      locationProximity: 92,
    },
    matchingEvidence: [
      {
        claim: 'Both reports belong to category "bag".',
        source: 'Submitted item category',
        certainty: 'confirmed_fact',
        dimension: 'category',
      },
      {
        claim: 'Visual AI subtype "laptop bag" aligns with lost item profile.',
        source: 'VisualIntelligenceAgent (demo_fallback)',
        certainty: 'ai_inference',
        dimension: 'visual',
      },
      {
        claim: 'Publicly visible distinctive markings match between reports.',
        source: 'Distinctive marks comparison',
        certainty: 'confirmed_fact',
        dimension: 'distinctiveMarks',
      },
      {
        claim: 'Narrative descriptions share item terminology.',
        source: 'Description similarity',
        certainty: 'confirmed_fact',
        dimension: 'description',
      },
      {
        claim: 'Found within 4 hours of reported loss.',
        source: 'Reported timestamps',
        certainty: 'confirmed_fact',
        dimension: 'timeProximity',
      },
      {
        claim: 'Both reported at North Campus Library.',
        source: 'Reported locations',
        certainty: 'confirmed_fact',
        dimension: 'locationProximity',
      },
    ],
    conflictingEvidence: ['Minor strap wear noted on found bag not mentioned in lost report.'],
    missingInformation: ['Serial number not visible in found photograph.'],
    recommendedAction: 'Notify claimant to initiate Ownership Verification.',
    status: 'candidate',
    createdAt: '2026-12-08T10:00:00.000Z',
    updatedAt: '2026-12-08T10:00:00.000Z',
    ...overrides,
  };
}

const sampleLost: LostReportPublic = {
  id: 'lost_1',
  reporterId: 'u_1',
  reporterName: 'Maya Lin',
  status: 'matched',
  category: 'bag',
  title: 'Navy Blue 15-inch Laptop Bag',
  publicDescription: 'Navy blue padded laptop bag lost near library.',
  color: 'Navy Blue',
  brand: 'Targus',
  distinctivePublicSummary: 'Silver zipper pulls',
  locationName: 'North Campus Library',
  occurredAt: '2026-12-08T06:00:00.000Z',
  imageIds: [],
  visualMetadata: null,
  isDemoSeed: true,
  createdAt: '2026-12-08T06:30:00.000Z',
  updatedAt: '2026-12-08T06:30:00.000Z',
};

const sampleFound: FoundReportPublic = {
  id: 'found_1',
  finderId: 'u_2',
  finderName: 'Marcus Vance',
  status: 'matched',
  category: 'bag',
  title: 'Found Navy Blue Laptop Bag',
  description: 'Found navy blue Targus laptop bag near North Campus Library.',
  color: 'Navy Blue',
  brand: 'Targus',
  distinctiveMarks: 'Silver zipper pulls',
  locationName: 'North Campus Library',
  foundAt: '2026-12-08T10:00:00.000Z',
  custodyLocation: 'North Library Security Desk',
  imageIds: ['img_1'],
  visualMetadata: {
    category: 'bag',
    subtype: 'laptop bag',
    primaryColor: 'Navy Blue',
    secondaryColors: ['black'],
    brand: 'Targus',
    shape: 'rectangular carry case',
    material: 'woven nylon',
    visibleDamage: [],
    stickersOrMarkings: [],
    distinctiveFeatures: ['silver zipper pulls'],
    confidence: 'medium',
    visualEvidence: ['RGB channel means align with navy blue tones.'],
    uncertaintyNotes: [],
    analysisMode: 'demo_fallback',
    analyzedAt: '2026-12-08T10:01:00.000Z',
  },
  isDemoSeed: false,
  createdAt: '2026-12-08T10:00:00.000Z',
  updatedAt: '2026-12-08T10:01:00.000Z',
};

describe('buildEvidenceGraph', () => {
  it('builds complete graph with anchors, all signal nodes, conflicts, missing info, and traceable sources', () => {
    const graph = buildEvidenceGraph(baseMatch(), sampleLost, sampleFound);

    expect(graph.isEmpty).toBe(false);
    const nodeIds = graph.nodes.map((n) => n.id);
    expect(nodeIds).toContain('node_lost');
    expect(nodeIds).toContain('node_found');
    expect(nodeIds).toContain('node_visual');
    expect(nodeIds).toContain('node_attributes');
    expect(nodeIds).toContain('node_distinctive');
    expect(nodeIds).toContain('node_description');
    expect(nodeIds).toContain('node_time');
    expect(nodeIds).toContain('node_location');
    expect(nodeIds).toContain('node_conflicts');
    expect(nodeIds).toContain('node_missing');

    // Every node and edge must have a non-empty traceable source
    for (const node of graph.nodes) {
      expect(node.source.trim().length).toBeGreaterThan(0);
    }
    for (const edge of graph.edges) {
      expect(edge.source.trim().length).toBeGreaterThan(0);
    }
  });

  it('classifies confirmed facts, AI inferences, conflicts, and missing information accurately', () => {
    const graph = buildEvidenceGraph(baseMatch(), sampleLost, sampleFound);

    expect(graph.summary).toEqual({
      confirmedFactCount: 5,
      aiInferenceCount: 1,
      conflictCount: 1,
      missingCount: 1,
    });

    const visualNode = graph.nodes.find((n) => n.id === 'node_visual')!;
    expect(visualNode.certainty).toBe('ai_inference');

    const attrNode = graph.nodes.find((n) => n.id === 'node_attributes')!;
    expect(attrNode.certainty).toBe('confirmed_fact');

    const conflictEdges = graph.edges.filter((e) => e.kind === 'conflict');
    expect(conflictEdges.length).toBe(2);

    const missingEdges = graph.edges.filter((e) => e.kind === 'missing');
    expect(missingEdges.length).toBe(2);
  });

  it('never exposes privateVerificationTraits or unexposedVisualDetails even if present on input objects', () => {
    const lostWithSecrets = {
      ...sampleLost,
      privateVerificationTraits: ['SECRET_MOUNTAIN_PIN_99', 'SECRET_NIAT_STICKER_42'],
    } as unknown as LostReportPublic;

    const foundWithSecrets = {
      ...sampleFound,
      unexposedVisualDetails: ['UNEXPOSED_USB_CABLE_77'],
    } as unknown as FoundReportPublic;

    const graph = buildEvidenceGraph(baseMatch(), lostWithSecrets, foundWithSecrets);
    const serialized = JSON.stringify(graph);
    expect(serialized).not.toContain('SECRET_MOUNTAIN_PIN_99');
    expect(serialized).not.toContain('SECRET_NIAT_STICKER_42');
    expect(serialized).not.toContain('UNEXPOSED_USB_CABLE_77');
  });

  it('returns an explicit empty graph state when reports and evidence are absent', () => {
    const emptyMatch = baseMatch({
      overallScore: 0,
      matchingEvidence: [],
      conflictingEvidence: [],
      missingInformation: [],
    });

    const graph = buildEvidenceGraph(emptyMatch, null, null);
    expect(graph.isEmpty).toBe(true);
    expect(graph.nodes).toEqual([]);
    expect(graph.edges).toEqual([]);
  });
});
