import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FoundReportPublic, LostReportPublic, MatchRecord } from '@trace/shared';
import { EvidenceGraph } from '../components/EvidenceGraph';

const matchFixture: MatchRecord = {
  id: 'match_ui_1',
  lostReportId: 'lost_ui_1',
  foundReportId: 'found_ui_1',
  investigationId: 'inv_ui_1',
  overallScore: 88,
  confidenceBand: 'high',
  dimensionScores: {
    visual: 90,
    category: 100,
    color: 100,
    brand: 100,
    characteristics: 85,
    distinctiveMarks: 80,
    description: 84,
    timeProximity: 96,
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
      claim: 'Visual AI detected navy blue laptop bag.',
      source: 'VisualIntelligenceAgent (demo_fallback)',
      certainty: 'ai_inference',
      dimension: 'visual',
    },
  ],
  conflictingEvidence: ['Small scuff on corner not noted by owner.'],
  missingInformation: ['Serial tag not photographed.'],
  recommendedAction: 'Notify claimant.',
  status: 'candidate',
  createdAt: '2026-12-08T10:00:00.000Z',
  updatedAt: '2026-12-08T10:00:00.000Z',
};

const lostFixture: LostReportPublic = {
  id: 'lost_ui_1',
  reporterId: 'u1',
  reporterName: 'Maya Lin',
  status: 'matched',
  category: 'bag',
  title: 'Navy Blue Laptop Bag',
  publicDescription: 'Lost near library.',
  color: 'Navy Blue',
  brand: 'Targus',
  distinctivePublicSummary: 'Silver pulls',
  locationName: 'North Campus Library',
  occurredAt: '2026-12-08T08:00:00.000Z',
  imageIds: [],
  visualMetadata: null,
  isDemoSeed: true,
  createdAt: '2026-12-08T08:00:00.000Z',
  updatedAt: '2026-12-08T08:00:00.000Z',
};

const foundFixture: FoundReportPublic = {
  id: 'found_ui_1',
  finderId: 'u2',
  finderName: 'Marcus Vance',
  status: 'matched',
  category: 'bag',
  title: 'Found Navy Blue Laptop Bag',
  description: 'Found near library.',
  color: 'Navy Blue',
  brand: 'Targus',
  distinctiveMarks: 'Silver pulls',
  locationName: 'North Campus Library',
  foundAt: '2026-12-08T10:00:00.000Z',
  custodyLocation: 'Security Desk',
  imageIds: [],
  visualMetadata: null,
  isDemoSeed: false,
  createdAt: '2026-12-08T10:00:00.000Z',
  updatedAt: '2026-12-08T10:00:00.000Z',
};

describe('EvidenceGraph component', () => {
  it('renders graph view, legend, interactive inspector, and matrix view toggle', async () => {
    const user = userEvent.setup();
    render(
      <EvidenceGraph
        match={matchFixture}
        lostReport={lostFixture}
        foundReport={foundFixture}
      />,
    );

    expect(screen.getByText('TRACE Evidence Graph')).toBeInTheDocument();
    expect(screen.getByLabelText('Evidence legend')).toBeInTheDocument();
    expect(screen.getByText(/Conflicting Evidence \(1\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Missing Information \(1\)/i)).toBeInTheDocument();

    // Select Conflict node and verify Forensic Inspector updates
    await user.click(screen.getByRole('button', { name: /Conflicting Evidence \(1\)/i }));
    expect(screen.getByText(/Small scuff on corner not noted by owner\./i)).toBeInTheDocument();
    expect(screen.getByText(/DetectiveMatchingAgent conflict analysis/i)).toBeInTheDocument();

    // Switch to Matrix View
    await user.click(screen.getByRole('button', { name: /Matrix View/i }));
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText(/Serial tag not photographed\./i)).toBeInTheDocument();
  });

  it('renders empty graph state cleanly when no reports or evidence exist', () => {
    const emptyMatch: MatchRecord = {
      ...matchFixture,
      overallScore: 0,
      matchingEvidence: [],
      conflictingEvidence: [],
      missingInformation: [],
    };
    render(<EvidenceGraph match={emptyMatch} lostReport={null} foundReport={null} />);
    expect(
      screen.getByText(/No traceable evidence graph data available for this match yet\./i),
    ).toBeInTheDocument();
  });
});
