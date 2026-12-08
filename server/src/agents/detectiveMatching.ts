import crypto from 'node:crypto';
import {
  classifyConfidenceBand,
  DEFAULT_MATCHING_WEIGHTS,
  type DimensionScores,
  type FoundReportRecord,
  type LostReportRecord,
  type MatchEvidenceItem,
  type MatchRecord,
  type MatchingWeights,
} from '@trace/shared';

function tokenize(text: string): Set<string> {
  const stopWords = new Set([
    'the',
    'and',
    'with',
    'near',
    'from',
    'that',
    'this',
    'have',
    'lost',
    'found',
    'item',
    'inside',
    'around',
    'about',
  ]);
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !stopWords.has(t)),
  );
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function normalizeColorFamily(raw: string): { family: string; tokens: Set<string> } {
  const lower = raw.toLowerCase();
  const tokens = tokenize(lower);
  if (lower.includes('navy') || lower.includes('blue') || lower.includes('cobalt')) {
    return { family: 'blue', tokens };
  }
  if (lower.includes('black') || lower.includes('obsidian')) {
    return { family: 'black', tokens };
  }
  if (lower.includes('grey') || lower.includes('gray') || lower.includes('charcoal') || lower.includes('silver')) {
    return { family: 'grey', tokens };
  }
  if (lower.includes('red') || lower.includes('burgundy') || lower.includes('maroon')) {
    return { family: 'red', tokens };
  }
  if (lower.includes('green') || lower.includes('teal') || lower.includes('olive')) {
    return { family: 'green', tokens };
  }
  if (lower.includes('brown') || lower.includes('tan') || lower.includes('leather')) {
    return { family: 'brown', tokens };
  }
  if (lower.includes('white') || lower.includes('cream')) {
    return { family: 'white', tokens };
  }
  return { family: lower.trim() || 'unknown', tokens };
}

function scoreColor(lostColor: string, foundColor: string, foundVisualColor?: string): {
  score: number;
  conflict?: string;
  evidence?: string;
} {
  const lost = normalizeColorFamily(lostColor);
  const foundPrimary = normalizeColorFamily(foundVisualColor || foundColor);
  const foundText = normalizeColorFamily(foundColor);

  if (lost.family === 'unknown' || foundPrimary.family === 'unknown') {
    return { score: 0.4 };
  }

  const exactOverlap = jaccardSimilarity(lost.tokens, foundPrimary.tokens);
  if (exactOverlap >= 0.5 || lostColor.toLowerCase().trim() === foundColor.toLowerCase().trim()) {
    return {
      score: 1.0,
      evidence: `Exact colour alignment: "${lostColor}" matches "${foundVisualColor || foundColor}".`,
    };
  }
  if (lost.family === foundPrimary.family || lost.family === foundText.family) {
    return {
      score: 0.85,
      evidence: `Shared colour family (${lost.family}): "${lostColor}" aligns with "${foundVisualColor || foundColor}".`,
    };
  }
  return {
    score: 0.08,
    conflict: `Colour mismatch: lost report states "${lostColor}" whereas found item appears "${foundVisualColor || foundColor}".`,
  };
}

function scoreBrand(lostBrand: string, foundBrand: string, foundVisualBrand?: string | null): {
  score: number;
  conflict?: string;
  evidence?: string;
  missing?: string;
} {
  const a = lostBrand.trim().toLowerCase();
  const b = (foundVisualBrand || foundBrand || '').trim().toLowerCase();
  const isUnknown = (v: string) => !v || v === 'unknown' || v === 'unbranded' || v === 'none';

  if (isUnknown(a) || isUnknown(b)) {
    return {
      score: 0.45,
      missing: 'Brand was not confirmed on one or both reports.',
    };
  }
  if (a === b || a.includes(b) || b.includes(a)) {
    return {
      score: 1.0,
      evidence: `Confirmed brand match: "${lostBrand}" / "${foundVisualBrand || foundBrand}".`,
    };
  }
  return {
    score: 0.05,
    conflict: `Brand conflict: lost report specifies "${lostBrand}" while found item specifies "${foundVisualBrand || foundBrand}".`,
  };
}

function scoreTimeProximity(lostIso: string, foundIso: string): {
  score: number;
  conflict?: string;
  evidence?: string;
} {
  const lostMs = Date.parse(lostIso);
  const foundMs = Date.parse(foundIso);
  if (Number.isNaN(lostMs) || Number.isNaN(foundMs)) {
    return { score: 0.5 };
  }

  const diffHours = (foundMs - lostMs) / (1000 * 60 * 60);
  if (diffHours < -6) {
    return {
      score: 0.1,
      conflict: `Timeline discrepancy: found timestamp (${foundIso}) precedes reported loss (${lostIso}) by ${Math.abs(Math.round(diffHours))} hours.`,
    };
  }
  if (diffHours >= -6 && diffHours <= 48) {
    return {
      score: 0.96,
      evidence: `Tight temporal alignment: found within ${Math.max(0, Math.round(diffHours))} hours of reported loss.`,
    };
  }
  if (diffHours <= 168) {
    return {
      score: 0.72,
      evidence: `Found within ${Math.round(diffHours / 24)} days of reported loss.`,
    };
  }
  return {
    score: 0.35,
  };
}

function scoreLocation(lostLoc: string, foundLoc: string): {
  score: number;
  evidence?: string;
  conflict?: string;
} {
  const a = tokenize(lostLoc);
  const b = tokenize(foundLoc);
  const sim = jaccardSimilarity(a, b);
  if (sim >= 0.45) {
    return {
      score: Math.min(1, 0.7 + sim * 0.3),
      evidence: `Location proximity: "${lostLoc}" and "${foundLoc}" share campus/area markers.`,
    };
  }
  if (sim > 0) {
    return {
      score: 0.6,
      evidence: `Partial location overlap between "${lostLoc}" and "${foundLoc}".`,
    };
  }
  return {
    score: 0.25,
    conflict: `Different reported zones: "${lostLoc}" vs "${foundLoc}".`,
  };
}

export interface MatchingInput {
  lostReport: LostReportRecord;
  foundReport: FoundReportRecord;
  investigationId: string;
  weights?: MatchingWeights;
}

/**
 * Agent B: Detective Matching Agent (Deterministic 9-Dimension Scoring Engine).
 * Operates independently of Gemini, never exposes privateVerificationTraits,
 * and distinguishes confirmed_fact vs ai_inference.
 */
export function evaluateCandidatePair(input: MatchingInput): MatchRecord {
  const { lostReport, foundReport, investigationId } = input;
  const weights = input.weights ?? DEFAULT_MATCHING_WEIGHTS;
  const evidence: MatchEvidenceItem[] = [];
  const conflicts: string[] = [];
  const missing: string[] = [];

  // 1. Category
  let categoryScore = 0;
  if (lostReport.category === foundReport.category) {
    categoryScore = 1.0;
    evidence.push({
      claim: `Both reports belong to category "${lostReport.category}".`,
      source: 'Submitted item category',
      certainty: 'confirmed_fact',
      dimension: 'category',
    });
  } else if (
    (lostReport.category === 'bag' && foundReport.category === 'accessories') ||
    (lostReport.category === 'accessories' && foundReport.category === 'bag')
  ) {
    categoryScore = 0.35;
    conflicts.push(`Category differs slightly (${lostReport.category} vs ${foundReport.category}).`);
  } else {
    categoryScore = 0.0;
    conflicts.push(`Category mismatch: lost "${lostReport.category}" vs found "${foundReport.category}".`);
  }

  // 2. Colour
  const colorEval = scoreColor(
    lostReport.color,
    foundReport.color,
    foundReport.visualMetadata?.primaryColor,
  );
  if (colorEval.evidence) {
    evidence.push({
      claim: colorEval.evidence,
      source: foundReport.visualMetadata ? 'Visual analysis + report colour' : 'Report colour',
      certainty: foundReport.visualMetadata ? 'ai_inference' : 'confirmed_fact',
      dimension: 'color',
    });
  }
  if (colorEval.conflict) conflicts.push(colorEval.conflict);

  // 3. Brand
  const brandEval = scoreBrand(
    lostReport.brand,
    foundReport.brand,
    foundReport.visualMetadata?.brand,
  );
  if (brandEval.evidence) {
    evidence.push({
      claim: brandEval.evidence,
      source: 'Brand field',
      certainty: 'confirmed_fact',
      dimension: 'brand',
    });
  }
  if (brandEval.conflict) conflicts.push(brandEval.conflict);
  if (brandEval.missing) missing.push(brandEval.missing);

  // 4. Visual similarity (using visualMetadata when available, or structured visual traits)
  const lostVisualTokens = tokenize(
    [
      lostReport.title,
      lostReport.color,
      lostReport.publicDescription,
      lostReport.visualMetadata?.subtype ?? '',
      lostReport.visualMetadata?.material ?? '',
      lostReport.visualMetadata?.shape ?? '',
      ...(lostReport.visualMetadata?.distinctiveFeatures ?? []),
    ].join(' '),
  );
  const foundVisualTokens = tokenize(
    [
      foundReport.title,
      foundReport.color,
      foundReport.description,
      foundReport.visualMetadata?.subtype ?? '',
      foundReport.visualMetadata?.material ?? '',
      foundReport.visualMetadata?.shape ?? '',
      ...(foundReport.visualMetadata?.distinctiveFeatures ?? []),
      ...(foundReport.visualMetadata?.stickersOrMarkings ?? []),
    ].join(' '),
  );
  const rawVisualOverlap = jaccardSimilarity(lostVisualTokens, foundVisualTokens);
  const visualScore = Math.min(1, rawVisualOverlap * 1.9 + (categoryScore === 1 ? 0.2 : 0));
  if (foundReport.visualMetadata) {
    evidence.push({
      claim: `Visual AI subtype "${foundReport.visualMetadata.subtype}" (${foundReport.visualMetadata.material}) overlaps with lost item profile.`,
      source: `VisualIntelligenceAgent (${foundReport.visualMetadata.analysisMode})`,
      certainty: 'ai_inference',
      dimension: 'visual',
    });
  } else {
    missing.push('No found-item photograph visual metadata available.');
  }

  // 5. Physical characteristics (title, subtype, size/material tokens)
  const lostCharTokens = tokenize(`${lostReport.title} ${lostReport.publicDescription}`);
  const foundCharTokens = tokenize(`${foundReport.title} ${foundReport.description}`);
  const charOverlap = jaccardSimilarity(lostCharTokens, foundCharTokens);
  const characteristicsScore = Math.min(1, charOverlap * 2.1);
  if (characteristicsScore >= 0.55) {
    evidence.push({
      claim: 'Key physical characteristics (form factor, sizing, or material cues) align strongly.',
      source: 'Structured item descriptions',
      certainty: 'confirmed_fact',
      dimension: 'characteristics',
    });
  }

  // 6. Distinctive marks (compare public marks + unexposed visual marks cautiously WITHOUT revealing private traits!)
  const lostPublicMarkTokens = tokenize(
    `${lostReport.distinctivePublicSummary} ${lostReport.publicDescription}`,
  );
  const foundMarkTokens = tokenize(
    `${foundReport.distinctiveMarks} ${foundReport.description} ${(foundReport.visualMetadata?.distinctiveFeatures ?? []).join(' ')}`,
  );
  const publicMarkSim = jaccardSimilarity(lostPublicMarkTokens, foundMarkTokens);

  // Check if server-only private traits align with found unexposed details without exposing them
  const privateTokens = tokenize(lostReport.privateVerificationTraits.join(' '));
  const foundAllDetailTokens = tokenize(
    `${foundReport.unexposedVisualDetails.join(' ')} ${foundReport.distinctiveMarks} ${foundReport.description}`,
  );
  const privateCorroboration = jaccardSimilarity(privateTokens, foundAllDetailTokens);
  const distinctiveMarksScore = Math.min(1, Math.max(publicMarkSim * 2.2, privateCorroboration * 2.4));

  if (publicMarkSim >= 0.25) {
    evidence.push({
      claim: 'Publicly visible distinctive markings match between reports.',
      source: 'Distinctive marks comparison',
      certainty: 'confirmed_fact',
      dimension: 'distinctiveMarks',
    });
  } else if (privateCorroboration >= 0.15) {
    evidence.push({
      claim: 'Server-side comparison detected corroborating concealed details (redacted pending verification).',
      source: 'Protected trait cross-check',
      certainty: 'ai_inference',
      dimension: 'distinctiveMarks',
    });
  } else {
    missing.push('Distinctive markings require claimant verification to confirm.');
  }

  // 7. Description similarity
  const descScore = Math.min(
    1,
    jaccardSimilarity(tokenize(lostReport.publicDescription), tokenize(foundReport.description)) * 2.2,
  );
  if (descScore >= 0.45) {
    evidence.push({
      claim: 'Narrative descriptions share substantial item-specific terminology.',
      source: 'Description similarity',
      certainty: 'confirmed_fact',
      dimension: 'description',
    });
  }

  // 8. Time proximity
  const timeEval = scoreTimeProximity(lostReport.occurredAt, foundReport.foundAt);
  if (timeEval.evidence) {
    evidence.push({
      claim: timeEval.evidence,
      source: 'Reported timestamps',
      certainty: 'confirmed_fact',
      dimension: 'timeProximity',
    });
  }
  if (timeEval.conflict) conflicts.push(timeEval.conflict);

  // 9. Location proximity
  const locEval = scoreLocation(lostReport.locationName, foundReport.locationName);
  if (locEval.evidence) {
    evidence.push({
      claim: locEval.evidence,
      source: 'Reported locations',
      certainty: 'confirmed_fact',
      dimension: 'locationProximity',
    });
  }
  if (locEval.conflict) conflicts.push(locEval.conflict);

  const dimensionScores: DimensionScores = {
    visual: Math.round(visualScore * 100),
    category: Math.round(categoryScore * 100),
    color: Math.round(colorEval.score * 100),
    brand: Math.round(brandEval.score * 100),
    characteristics: Math.round(characteristicsScore * 100),
    distinctiveMarks: Math.round(distinctiveMarksScore * 100),
    description: Math.round(descScore * 100),
    timeProximity: Math.round(timeEval.score * 100),
    locationProximity: Math.round(locEval.score * 100),
  };

  const totalWeight =
    weights.visual +
    weights.category +
    weights.color +
    weights.brand +
    weights.characteristics +
    weights.distinctiveMarks +
    weights.description +
    weights.timeProximity +
    weights.locationProximity;

  const weightedSum =
    visualScore * weights.visual +
    categoryScore * weights.category +
    colorEval.score * weights.color +
    brandEval.score * weights.brand +
    characteristicsScore * weights.characteristics +
    distinctiveMarksScore * weights.distinctiveMarks +
    descScore * weights.description +
    timeEval.score * weights.timeProximity +
    locEval.score * weights.locationProximity;

  const normalizedScore = totalWeight > 0 ? Math.round((weightedSum / totalWeight) * 100) : 0;
  // Cap score if category is an outright mismatch
  const overallScore = categoryScore === 0 ? Math.min(normalizedScore, 34) : normalizedScore;
  const confidenceBand = classifyConfidenceBand(overallScore);

  const recommendedAction =
    confidenceBand === 'high' || confidenceBand === 'moderate'
      ? 'Notify claimant to initiate Ownership Verification. Do not assume ownership without passing challenge questions.'
      : confidenceBand === 'low'
        ? 'Keep as low-similarity candidate; require moderator review or additional identifying details before verification.'
        : 'Insufficient similarity for notification.';

  const now = new Date().toISOString();
  const id = `match_${crypto.createHash('sha1').update(`${lostReport.id}:${foundReport.id}`).digest('hex').slice(0, 12)}`;

  return {
    id,
    lostReportId: lostReport.id,
    foundReportId: foundReport.id,
    investigationId,
    overallScore,
    confidenceBand,
    dimensionScores,
    matchingEvidence: evidence,
    conflictingEvidence: conflicts,
    missingInformation: missing,
    recommendedAction,
    status: 'candidate',
    createdAt: now,
    updatedAt: now,
  };
}

export function runDetectiveMatchingAgent(params: {
  sourceType: 'lost' | 'found';
  lostReports: LostReportRecord[];
  foundReports: FoundReportRecord[];
  investigationId: string;
  weights: MatchingWeights;
}): MatchRecord[] {
  const candidates: MatchRecord[] = [];

  for (const lost of params.lostReports) {
    if (lost.status === 'recovered' || lost.status === 'closed') continue;
    for (const found of params.foundReports) {
      if (found.status === 'recovered' || found.status === 'closed') continue;
      const match = evaluateCandidatePair({
        lostReport: lost,
        foundReport: found,
        investigationId: params.investigationId,
        weights: params.weights,
      });
      candidates.push(match);
    }
  }

  return candidates.sort((a, b) => b.overallScore - a.overallScore);
}
