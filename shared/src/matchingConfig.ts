import type { ConfidenceBand, DimensionScores, MatchingWeights } from './types.js';

export const DEFAULT_MATCHING_WEIGHTS: MatchingWeights = {
  visual: 0.20,
  category: 0.15,
  distinctiveMarks: 0.13,
  color: 0.12,
  brand: 0.10,
  characteristics: 0.10,
  description: 0.08,
  timeProximity: 0.06,
  locationProximity: 0.06,
};

export const DIMENSION_LABELS: Record<keyof DimensionScores, string> = {
  visual: 'Visual Similarity',
  category: 'Object Category',
  color: 'Colour Alignment',
  brand: 'Brand Match',
  characteristics: 'Physical Characteristics',
  distinctiveMarks: 'Distinctive Marks',
  description: 'Description Similarity',
  timeProximity: 'Time Proximity',
  locationProximity: 'Location Proximity',
};

export const MATCH_NOTIFICATION_THRESHOLD = 55;

export function classifyConfidenceBand(score: number): ConfidenceBand {
  if (score >= 76) return 'high';
  if (score >= 55) return 'moderate';
  if (score >= 35) return 'low';
  return 'insufficient';
}
