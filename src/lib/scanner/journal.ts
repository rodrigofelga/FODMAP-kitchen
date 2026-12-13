import type { ConsumptionEntry, LogEntry, SymptomEntry } from './types';

export const WINDOW_MS = 24 * 3600 * 1000;

export interface Association {
  productId: string;
  productName: string;
  /** Times the product was logged. */
  times: number;
  /** How many of those were followed (within 24 h) by a symptom entry with any score above 0. */
  after: number;
  /** Mean of the highest score in the first such symptom entry. */
  avgMax: number;
}

const maxScore = (s: SymptomEntry) => Math.max(0, ...Object.values(s.scores).map((v) => v ?? 0));

/**
 * Descriptive co-occurrence only: for each product, how often a symptom entry
 * followed within 24 hours. It does not, and must not, imply causation; other
 * foods, stress, sleep and the menstrual cycle all affect symptoms.
 */
export function associations(entries: LogEntry[]): Association[] {
  const symptoms = entries.filter((e): e is SymptomEntry => e.kind === 'symptoms' && maxScore(e) > 0).sort((a, b) => a.at - b.at);
  const by = new Map<string, Association & { sum: number }>();
  for (const c of entries.filter((e): e is ConsumptionEntry => e.kind === 'consumption')) {
    const a = by.get(c.productId) ?? { productId: c.productId, productName: c.productName, times: 0, after: 0, avgMax: 0, sum: 0 };
    a.times++;
    const next = symptoms.find((s) => s.at >= c.at && s.at - c.at <= WINDOW_MS);
    if (next) {
      a.after++;
      a.sum += maxScore(next);
    }
    by.set(c.productId, a);
  }
  return [...by.values()]
    .map(({ sum, ...a }) => ({ ...a, avgMax: a.after ? Math.round((sum / a.after) * 10) / 10 : 0 }))
    .sort((x, y) => y.times - x.times || x.productName.localeCompare(y.productName));
}
