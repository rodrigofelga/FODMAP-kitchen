import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { SCANNER_EN } from '../../src/i18n/scanner.en';
import { SCANNER_PT } from '../../src/i18n/scanner.pt-BR';
import { normalizeData, defaultData } from '../../src/lib/appData';
import { BACKUP_APP, mergeEntries, periodRange, sanitizeEntry, shiftPeriod, summarise, toCsv, weeklyTrend } from '../../src/lib/scanner/journal';
import { buildJournalPdf, entryText } from '../../src/lib/scanner/journalReport';
import { logDb } from '../../src/lib/scanner/productDb';
import type { ConsumptionEntry, LogEntry, SymptomEntry } from '../../src/lib/scanner/types';

const at = (d: string) => new Date(d).getTime();
const sym = (id: string, when: string, extra: Partial<SymptomEntry> = {}): SymptomEntry => ({ id, kind: 'symptoms', at: at(when), scores: { bloating: 5 }, ...extra });
const food = (id: string, when: string, name = 'Rice'): ConsumptionEntry => ({ id, kind: 'consumption', productId: `food:${name}`, productName: name, source: 'food', at: at(when), quantity: 1, unit: 'serving', meal: 'lunch' });

describe('journal history periods', () => {
  it('day, week (Monday start) and month ranges', () => {
    const t = at('2026-12-10T15:00:00'); // Thursday
    expect(new Date(periodRange('day', t).start).getDate()).toBe(10);
    expect(new Date(periodRange('week', t).start).getDate()).toBe(7);
    expect(new Date(periodRange('week', t).end).getDate()).toBe(14);
    expect(new Date(periodRange('month', t).start).getDate()).toBe(1);
    expect(new Date(shiftPeriod('month', t, -1)).getMonth()).toBe(10);
  });

  it('summarises several entries per day, bowel data and weight in kg', () => {
    const entries: LogEntry[] = [
      food('c1', '2026-12-10T08:00:00'),
      food('c2', '2026-12-10T13:00:00', 'Banana'),
      sym('s1', '2026-12-10T09:00:00', { scores: { bloating: 6, pain: 2 }, stool: 4, bowelMovements: 1, weight: { value: 150, unit: 'lb' } }),
      sym('s2', '2026-12-10T20:00:00', { scores: { bloating: 4 }, incomplete: true, bowelMovements: 2, weight: { value: 68, unit: 'kg' }, medications: 'Simethicone' }),
      sym('s3', '2026-12-11T09:00:00', { scores: {} }),
    ];
    const s = summarise(entries);
    expect(s.consumption).toBe(2);
    expect(s.symptomEntries).toBe(3);
    expect(s.daysWithSymptoms).toBe(1);
    expect(s.avgMax).toBe(5);
    expect(s.topSymptoms[0]).toEqual(['bloating', 2, 5]);
    expect(s.stool).toEqual({ 4: 1 });
    expect(s.bowelMovements).toBe(3);
    expect(s.incomplete).toBe(1);
    expect(s.weightKg).toEqual([68, 68]);
    expect(s.medications).toBe(1);
  });

  it('weekly trend covers 8 weeks and leaves empty weeks empty', () => {
    const tr = weeklyTrend([sym('s1', '2026-12-10T09:00:00')], at('2026-12-13T12:00:00'));
    expect(tr).toHaveLength(8);
    expect(tr[7].avgMax).toBe(5);
    expect(tr[0].avgMax).toBeNull();
  });
});

describe('backup and restore', () => {
  it('sanitises imported entries and drops malformed ones', () => {
    expect(sanitizeEntry({ id: 'x', kind: 'symptoms', at: 1, scores: { bloating: 99, nope: 3, pain: 4 }, stool: 9, relief: ['walking', 'evil'] })).toEqual({
      id: 'x',
      kind: 'symptoms',
      at: 1,
      scores: { pain: 4 },
      stool: undefined,
      bowelMovements: undefined,
      incomplete: undefined,
      position: undefined,
      timing: undefined,
      relief: ['walking'],
      medications: undefined,
      weight: undefined,
      note: undefined,
    });
    expect(sanitizeEntry({ kind: 'symptoms', at: 1 })).toBeNull();
    expect(sanitizeEntry('<script>')).toBeNull();
  });

  it('never overwrites an existing entry with the same id', () => {
    const existing = [sym('s1', '2026-12-10T09:00:00', { note: 'mine' })];
    const r = mergeEntries(existing, [{ ...existing[0], note: 'imported' }, food('c1', '2026-12-10T08:00:00'), { junk: true }]);
    expect(r.add.map((e) => e.id)).toEqual(['c1']);
    expect(r.skipped).toBe(1);
    expect(r.invalid).toBe(1);
  });

  it('a backup round-trips through JSON with the same structure', () => {
    const entries: LogEntry[] = [food('c1', '2026-12-10T08:00:00'), sym('s1', '2026-12-10T09:00:00', { relief: ['burping'], position: 'lying', timing: 'afterEating' })];
    const file = JSON.parse(JSON.stringify({ app: BACKUP_APP, version: 1, exportedAt: 'x', entries, products: [] }));
    const r = mergeEntries([], file.entries);
    expect(r.add.map((e) => JSON.stringify(e, Object.keys(e).sort()))).toEqual(entries.map((e) => JSON.stringify(sanitizeEntry(e), Object.keys(e).sort())));
  });

  it('stores entries locally (IndexedDB) and deletes only the chosen one', async () => {
    await logDb.put(food('c-db', '2026-12-10T08:00:00'));
    await logDb.put(sym('s-db', '2026-12-10T09:00:00'));
    expect((await logDb.all()).map((e) => e.id)).toEqual(expect.arrayContaining(['c-db', 's-db']));
    await logDb.remove('c-db');
    expect((await logDb.all()).map((e) => e.id)).not.toContain('c-db');
  });
});

describe('CSV and PDF exports', () => {
  it('CSV has one row per entry, escapes quotes and neutralises formulas', () => {
    const csv = toCsv([food('c1', '2026-12-10T08:00:00', 'Rice, "white"'), food('c2', '2026-12-10T09:00:00', '=HYPERLINK("x")')]);
    const lines = csv.trim().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0].startsWith('date,time,type,item')).toBe(true);
    expect(lines[1]).toContain('"Rice, ""white"""');
    expect(lines[2]).toContain(`"'=HYPERLINK(""x"")"`);
  });

  it('the clinician report is a Letter-size (8.5 × 11 in) PDF in English and Portuguese', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const entries: LogEntry[] = [food('c1', '2026-12-10T08:00:00'), sym('s1', '2026-12-10T09:00:00', { medications: 'Simethicone 80 mg', weight: { value: 68, unit: 'kg' } })];
    for (const t of [SCANNER_EN.journal, SCANNER_PT.journal]) {
      const bytes = await buildJournalPdf({ entries, from: at('2026-12-01T00:00:00'), to: at('2026-12-14T00:00:00'), t, lang: 'en', phase: t.phases.elimination, phaseStart: '2026-12-01' });
      const doc = await PDFDocument.load(bytes);
      expect(doc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    }
    expect(entryText(entries[1], SCANNER_EN.journal)).toContain('Simethicone 80 mg');
  });
});

describe('diet phases', () => {
  it('keeps personalization and a valid start date; never changes the phase by itself', () => {
    const d = defaultData();
    const p = { ...d.profiles[0], prefs: { ...d.profiles[0].prefs, phase: 'personalization', phaseStart: '2026-11-02' } };
    const out = normalizeData({ ...d, profiles: [p] });
    expect(out.profiles[0].prefs.phase).toBe('personalization');
    expect(out.profiles[0].prefs.phaseStart).toBe('2026-11-02');
    const bad = normalizeData({ ...d, profiles: [{ ...p, prefs: { ...p.prefs, phase: 'x', phaseStart: 'yesterday' } }] });
    expect(bad.profiles[0].prefs.phase).toBe('elimination');
    expect(bad.profiles[0].prefs.phaseStart).toBeUndefined();
  });
});
