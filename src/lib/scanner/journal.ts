import { MEALS, POSITIONS, RELIEF, SYMPTOMS, TIMINGS, UNITS, type ConsumptionEntry, type LogEntry, type ProductRecord, type Symptom, type SymptomEntry } from './types';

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

// ---------- History periods and descriptive summaries ----------

export type Period = 'day' | 'week' | 'month';

/** Start (inclusive) and end (exclusive) of the local-time period containing `at`. Weeks start on Monday. */
export function periodRange(period: Period, at: number): { start: number; end: number } {
  const d = new Date(at);
  d.setHours(0, 0, 0, 0);
  if (period === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (period === 'month') d.setDate(1);
  const start = d.getTime();
  const e = new Date(start);
  if (period === 'day') e.setDate(e.getDate() + 1);
  else if (period === 'week') e.setDate(e.getDate() + 7);
  else e.setMonth(e.getMonth() + 1);
  return { start, end: e.getTime() };
}

/** Moves a period backwards (-1) or forwards (+1). */
export function shiftPeriod(period: Period, at: number, dir: -1 | 1): number {
  const { start } = periodRange(period, at);
  const d = new Date(start);
  if (period === 'day') d.setDate(d.getDate() + dir);
  else if (period === 'week') d.setDate(d.getDate() + 7 * dir);
  else d.setMonth(d.getMonth() + dir);
  return d.getTime();
}

export interface PeriodSummary {
  consumption: number;
  symptomEntries: number;
  /** Days in the period with at least one symptom entry. */
  daysWithSymptoms: number;
  /** Mean over symptom entries of each entry's highest score (0–10), or null. */
  avgMax: number | null;
  /** Symptoms recorded above 0, most frequent first: [symptom, times, mean score]. */
  topSymptoms: [Symptom, number, number][];
  /** Bristol types recorded and how often. */
  stool: Record<number, number>;
  bowelMovements: number;
  incomplete: number;
  /** First and last weight in the period, in kg. */
  weightKg: [number, number] | null;
  medications: number;
}

export const toKg = (w: { value: number; unit: 'kg' | 'lb' }) => (w.unit === 'kg' ? w.value : w.value * 0.45359237);

export function summarise(entries: LogEntry[]): PeriodSummary {
  const sym = entries.filter((e): e is SymptomEntry => e.kind === 'symptoms').sort((a, b) => a.at - b.at);
  const counts = new Map<Symptom, { n: number; sum: number }>();
  const stool: Record<number, number> = {};
  let bowel = 0;
  let incomplete = 0;
  let meds = 0;
  const days = new Set<string>();
  const weights: number[] = [];
  for (const s of sym) {
    if (maxScore(s) > 0) days.add(new Date(s.at).toDateString());
    for (const [k, v] of Object.entries(s.scores)) {
      if (!v) continue;
      const c = counts.get(k as Symptom) ?? { n: 0, sum: 0 };
      c.n++;
      c.sum += v;
      counts.set(k as Symptom, c);
    }
    if (s.stool) stool[s.stool] = (stool[s.stool] ?? 0) + 1;
    bowel += s.bowelMovements ?? 0;
    if (s.incomplete) incomplete++;
    if (s.medications) meds++;
    if (s.weight) weights.push(toKg(s.weight));
  }
  const withScores = sym.filter((s) => Object.keys(s.scores).length);
  return {
    consumption: entries.filter((e) => e.kind === 'consumption').length,
    symptomEntries: sym.length,
    daysWithSymptoms: days.size,
    avgMax: withScores.length ? Math.round((withScores.reduce((a, s) => a + maxScore(s), 0) / withScores.length) * 10) / 10 : null,
    topSymptoms: [...counts.entries()].map(([k, c]): [Symptom, number, number] => [k, c.n, Math.round((c.sum / c.n) * 10) / 10]).sort((a, b) => b[1] - a[1] || b[2] - a[2]),
    stool,
    bowelMovements: bowel,
    incomplete,
    weightKg: weights.length ? [Math.round(weights[0] * 10) / 10, Math.round(weights[weights.length - 1] * 10) / 10] : null,
    medications: meds,
  };
}

/** Weekly mean of the highest symptom score per entry, for the `weeks` weeks ending with the one containing `now`. */
export function weeklyTrend(entries: LogEntry[], now: number, weeks = 8): { start: number; avgMax: number | null; entries: number }[] {
  const out: { start: number; avgMax: number | null; entries: number }[] = [];
  let at = now;
  for (let i = 0; i < weeks; i++) {
    const { start, end } = periodRange('week', at);
    const s = summarise(entries.filter((e) => e.at >= start && e.at < end));
    out.unshift({ start, avgMax: s.avgMax, entries: s.symptomEntries });
    at = shiftPeriod('week', at, -1);
  }
  return out;
}

// ---------- Backup, restore and CSV ----------


export const BACKUP_APP = 'my-fodmap-kitchen-journal';

export interface JournalBackup {
  app: typeof BACKUP_APP;
  version: 1;
  exportedAt: string;
  entries: LogEntry[];
  products: ProductRecord[];
}

const str = (v: unknown, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const num = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined);
const oneOf = <T extends string>(v: unknown, list: readonly T[]) => (list.includes(v as T) ? (v as T) : undefined);

/** Validates one imported entry; returns null for anything malformed. */
export function sanitizeEntry(raw: unknown): LogEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = str(r.id, 80);
  const at = num(r.at, 0, 8.64e15);
  if (!id || at === undefined) return null;
  if (r.kind === 'consumption') {
    const productName = str(r.productName, 200);
    const quantity = num(r.quantity, 0, 1e6);
    if (!productName || quantity === undefined) return null;
    return {
      id,
      kind: 'consumption',
      at,
      productId: str(r.productId, 200) ?? `food:${id}`,
      productName,
      source: oneOf(r.source, ['product', 'food', 'meal'] as const),
      quantity,
      unit: oneOf(r.unit, UNITS) ?? 'serving',
      meal: oneOf(r.meal, MEALS) ?? 'other',
      note: str(r.note),
    };
  }
  if (r.kind === 'symptoms') {
    const scores: Partial<Record<Symptom, number>> = {};
    if (r.scores && typeof r.scores === 'object')
      for (const [k, v] of Object.entries(r.scores as Record<string, unknown>)) {
        const n = num(v, 0, 10);
        if ((SYMPTOMS as readonly string[]).includes(k) && n !== undefined) scores[k as Symptom] = Math.round(n);
      }
    const w = r.weight as { value?: unknown; unit?: unknown } | undefined;
    const weightValue = w ? num(w.value, 1, 1500) : undefined;
    return {
      id,
      kind: 'symptoms',
      at,
      scores,
      stool: num(r.stool, 1, 7),
      bowelMovements: num(r.bowelMovements, 0, 50),
      incomplete: r.incomplete === true ? true : undefined,
      position: oneOf(r.position, POSITIONS),
      timing: oneOf(r.timing, TIMINGS),
      relief: Array.isArray(r.relief) ? r.relief.filter((x): x is (typeof RELIEF)[number] => (RELIEF as readonly string[]).includes(x as string)) : undefined,
      medications: str(r.medications),
      weight: weightValue !== undefined && (w?.unit === 'kg' || w?.unit === 'lb') ? { value: weightValue, unit: w.unit } : undefined,
      note: str(r.note),
    };
  }
  return null;
}

/**
 * Merges imported entries into existing ones without overwriting: an entry whose
 * id already exists is kept as it is on this device and the import is skipped.
 */
export function mergeEntries(existing: LogEntry[], incoming: unknown[]): { add: LogEntry[]; skipped: number; invalid: number } {
  const have = new Set(existing.map((e) => e.id));
  const add: LogEntry[] = [];
  let skipped = 0;
  let invalid = 0;
  for (const raw of incoming) {
    const e = sanitizeEntry(raw);
    if (!e) invalid++;
    else if (have.has(e.id)) skipped++;
    else {
      have.add(e.id);
      add.push(e);
    }
  }
  return { add, skipped, invalid };
}

const csvCell = (v: unknown) => {
  const s = v === undefined || v === null ? '' : String(v);
  // Quote everything that could break a row; neutralise spreadsheet formulas.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

const pad = (n: number) => String(n).padStart(2, '0');
export const localDate = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const localTime = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** One row per entry; symptom scores in their own columns. */
export function toCsv(entries: LogEntry[]): string {
  const head = ['date', 'time', 'type', 'item', 'quantity', 'unit', 'meal', ...SYMPTOMS.map((s) => `symptom_${s}`), 'bristol', 'bowel_movements', 'incomplete_evacuation', 'position', 'timing', 'relief', 'medications', 'weight', 'weight_unit', 'note'];
  const rows = [...entries]
    .sort((a, b) => a.at - b.at)
    .map((e) =>
      e.kind === 'consumption'
        ? [localDate(e.at), localTime(e.at), e.source ?? 'product', e.productName, e.quantity, e.unit, e.meal, ...SYMPTOMS.map(() => ''), '', '', '', '', '', '', '', '', '', e.note]
        : [localDate(e.at), localTime(e.at), 'symptoms', '', '', '', '', ...SYMPTOMS.map((s) => e.scores[s] ?? ''), e.stool, e.bowelMovements, e.incomplete ? 'yes' : '', e.position, e.timing, e.relief?.join('|'), e.medications, e.weight?.value, e.weight?.unit, e.note],
    );
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
