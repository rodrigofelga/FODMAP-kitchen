import type { ScannerMessages } from '../../i18n/scanner.en';
import { localDate, localTime, summarise } from './journal';
import type { LogEntry } from './types';

type J = ScannerMessages['journal'];

/** Plain-text lines for one entry, shared by the PDF report. */
export function entryText(e: LogEntry, t: J): string {
  if (e.kind === 'consumption') {
    return `${t.report.ate}: ${e.productName} — ${e.quantity} ${t.units[e.unit]} (${t.meals[e.meal]})${e.note ? `. ${e.note}` : ''}`;
  }
  const parts: string[] = [];
  const scores = Object.entries(e.scores)
    .filter(([, v]) => (v ?? 0) > 0)
    .map(([k, v]) => `${t.symptoms[k as keyof J['symptoms']]} ${v}/10`);
  if (scores.length) parts.push(scores.join(', '));
  if (e.stool) parts.push(`Bristol ${e.stool}`);
  if (e.bowelMovements !== undefined) parts.push(`${t.bowelTitle}: ${e.bowelMovements}`);
  if (e.incomplete) parts.push(t.incomplete);
  if (e.position) parts.push(t.positions[e.position]);
  if (e.timing) parts.push(t.timings[e.timing]);
  if (e.relief?.length) parts.push(`${t.relief}: ${e.relief.map((r) => t.reliefs[r]).join(', ')}`);
  if (e.medications) parts.push(`${t.medications.split('(')[0].trim()}: ${e.medications}`);
  if (e.weight) parts.push(`${e.weight.value} ${e.weight.unit}`);
  if (e.note) parts.push(e.note);
  return `${t.report.symptoms}: ${parts.join('; ') || '0'}`;
}

const REPLACE: Record<string, string> = { '→': '->', '—': '-', '–': '-', '×': 'x', '≥': '>=', '≤': '<=' };

/**
 * A Letter-size (8.5 × 11 in) PDF of the journal for a date range, made on the
 * device with pdf-lib (already a dependency; loaded only when used).
 */
export async function buildJournalPdf(opts: { entries: LogEntry[]; from: number; to: number; t: J; lang: string; phase: string; phaseStart?: string }): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const { t } = opts;
  const pdf = await PDFDocument.create();
  pdf.setTitle(t.report.title);
  pdf.setLanguage(opts.lang);
  pdf.setCreator('My FODMAP Kitchen');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const charset = new Set(font.getCharacterSet());
  const clean = (s: string) =>
    [...s]
      .map((ch) => REPLACE[ch] ?? ch)
      .join('')
      .split('')
      .filter((ch) => charset.has(ch.codePointAt(0)!))
      .join('');

  const W = 612;
  const H = 792;
  const M = 48;
  const SIZE = 10;
  const ink = rgb(0.13, 0.15, 0.14);
  const muted = rgb(0.42, 0.45, 0.43);
  const accent = rgb(0.25, 0.49, 0.35);

  const wrap = (text: string, f = font, size = SIZE, width = W - 2 * M): string[] => {
    const out: string[] = [];
    let cur = '';
    for (const w of clean(text).split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${w}` : w;
      if (f.widthOfTextAtSize(next, size) <= width || !cur) cur = next;
      else {
        out.push(cur);
        cur = w;
      }
    }
    if (cur) out.push(cur);
    return out.length ? out : [''];
  };

  let page = pdf.addPage([W, H]);
  let y = H - M;
  const ensure = (h: number) => {
    if (y - h < M + 24) {
      page = pdf.addPage([W, H]);
      y = H - M;
    }
  };
  const write = (text: string, o: { f?: typeof font; size?: number; color?: typeof ink; indent?: number; gap?: number } = {}) => {
    const size = o.size ?? SIZE;
    const lines = wrap(text, o.f ?? font, size, W - 2 * M - (o.indent ?? 0));
    for (const l of lines) {
      ensure(size + 4);
      page.drawText(l, { x: M + (o.indent ?? 0), y: y - size, size, font: o.f ?? font, color: o.color ?? ink });
      y -= size + (size > SIZE ? 6 : 3.5);
    }
    y -= o.gap ?? 0;
  };

  const fmtDate = (ms: number) => new Date(ms).toLocaleDateString(opts.lang, { dateStyle: 'long' } as Intl.DateTimeFormatOptions);
  write(t.report.title, { f: bold, size: 20, gap: 2 });
  write(t.report.subtitle(fmtDate(opts.from), fmtDate(opts.to - 1)), { color: muted });
  write(t.report.phase(opts.phase, opts.phaseStart ?? ''), { color: muted, gap: 4 });
  write(t.report.disclaimer, { size: 9, color: muted, gap: 8 });

  const entries = opts.entries.filter((e) => e.at >= opts.from && e.at < opts.to).sort((a, b) => a.at - b.at);
  const s = summarise(entries);
  write(t.report.summaryTitle, { f: bold, size: 13, color: accent, gap: 2 });
  write(t.summary(s.consumption, s.symptomEntries, s.daysWithSymptoms));
  if (s.avgMax !== null) write(t.avgMax(s.avgMax.toLocaleString(opts.lang)));
  if (s.topSymptoms.length) write(`${t.topSymptoms}: ${s.topSymptoms.map(([k, n, avg]) => `${t.symptoms[k]} ${t.timesAvg(n, avg.toLocaleString(opts.lang))}`).join('; ')}`);
  const stool = Object.entries(s.stool);
  if (stool.length) write(`${t.stoolSummary}: ${stool.map(([k, n]) => `${k} (${n}×)`).join(', ')}`);
  if (s.bowelMovements || s.incomplete) write(t.bowelSummary(s.bowelMovements, s.incomplete));
  if (s.weightKg) write(t.weightSummary(s.weightKg[0].toLocaleString(opts.lang), s.weightKg[1].toLocaleString(opts.lang)));
  y -= 8;

  write(t.report.dailyTitle, { f: bold, size: 13, color: accent, gap: 2 });
  if (!entries.length) write(t.report.none, { color: muted });
  let day = '';
  for (const e of entries) {
    const d = localDate(e.at);
    if (d !== day) {
      day = d;
      y -= 4;
      ensure(40);
      write(new Date(e.at).toLocaleDateString(opts.lang, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }), { f: bold });
    }
    write(`${localTime(e.at)}  ${entryText(e, t)}`, { indent: 10 });
  }

  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const label = clean(t.report.page(i + 1, pages.length));
    p.drawText(label, { x: W - M - font.widthOfTextAtSize(label, 8), y: M - 10, size: 8, font, color: muted });
    p.drawText('My FODMAP Kitchen', { x: M, y: M - 10, size: 8, font, color: muted });
  });
  return pdf.save();
}
