import type {
  ReviewedWorldEvidence,
  WorldContradiction,
  WorldIntelligenceInput,
} from './contracts.ts';

const OPPOSITE_POLARITIES = new Set(['positive:negative', 'negative:positive']);

export function detectWorldContradictions(
  input: WorldIntelligenceInput['evidence'],
): readonly WorldContradiction[] {
  const grouped = new Map<string, ReviewedWorldEvidence[]>();
  for (const evidence of input) {
    const key = `${evidence.domain}\u0000${evidence.subject}\u0000${evidence.metric}\u0000${evidence.window}`;
    grouped.set(key, [...(grouped.get(key) ?? []), evidence]);
  }
  const contradictions: WorldContradiction[] = [];
  for (const [key, group] of grouped) {
    for (let left = 0; left < group.length; left++) {
      for (let right = left + 1; right < group.length; right++) {
        if (OPPOSITE_POLARITIES.has(`${group[left].polarity}:${group[right].polarity}`)) {
          contradictions.push({
            key: key.replaceAll('\u0000', '/'),
            evidenceIds: [group[left].id, group[right].id],
            reason: 'opposite_polarity_same_subject_metric_window',
          });
        }
      }
    }
  }
  return contradictions.sort((a, b) => a.evidenceIds.join(':').localeCompare(b.evidenceIds.join(':')));
}
