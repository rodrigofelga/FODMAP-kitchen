import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { FOODS } from '../../data/foods';
import { FOOD_NAMES_PT } from '../../i18n/data/foods.pt-BR';
import { useI18n } from '../../i18n/context';
import { useStore } from '../../lib/store';
import { associations, BACKUP_APP, mergeEntries, periodRange, shiftPeriod, summarise, toCsv, weeklyTrend, type JournalBackup, type Period } from '../../lib/scanner/journal';
import { buildJournalPdf, entryText } from '../../lib/scanner/journalReport';
import { logDb, productDb } from '../../lib/scanner/productDb';
import { MEALS, POSITIONS, RELIEF, SYMPTOMS, TIMINGS, UNITS, type LogEntry, type Meal, type Symptom, type SymptomEntry, type Unit } from '../../lib/scanner/types';
import { localInput, newId, notifyScanner } from '../../lib/scanner/useScanner';

const DAY = 24 * 3600 * 1000;

function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Asks the browser to keep this site's storage (no prompt on most browsers); ignored where unsupported. */
function requestPersistence() {
  void navigator.storage?.persist?.().catch(() => undefined);
}

/**
 * Local-only food and symptom journal. Entries live in the scanner's IndexedDB
 * on this device and are never sent to product providers or the app's server.
 * Summaries are descriptive and never claim a food caused a symptom.
 */
export function JournalPanel({ log }: { log: LogEntry[] }) {
  const { m, lang } = useI18n();
  const t = m.scanner.journal;
  const { profile } = useStore();
  const prefs = profile.prefs;
  const [form, setForm] = useState<'none' | 'symptoms' | 'food'>('none');
  const [msg, setMsg] = useState('');
  const locale = lang === 'pt-BR' ? 'pt-BR' : 'en';
  const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString(locale, { timeStyle: 'short' });
  const fmtDay = (ms: number) => new Date(ms).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
  const num = (v: number) => v.toLocaleString(locale);

  // ---- symptom form ----
  const [at, setAt] = useState(() => localInput(Date.now()));
  const [scores, setScores] = useState<Partial<Record<Symptom, number>>>({});
  const [stool, setStool] = useState('');
  const [bowel, setBowel] = useState('');
  const [incomplete, setIncomplete] = useState(false);
  const [position, setPosition] = useState('');
  const [timing, setTiming] = useState('');
  const [relief, setRelief] = useState<SymptomEntry['relief']>([]);
  const [meds, setMeds] = useState('');
  const [weight, setWeight] = useState('');
  const [weightUnit, setWeightUnit] = useState<'kg' | 'lb'>('kg');
  const [note, setNote] = useState('');

  // ---- food form ----
  const [foodName, setFoodName] = useState('');
  const [foodKind, setFoodKind] = useState<'food' | 'meal'>('food');
  const [qty, setQty] = useState('1');
  const [unit, setUnit] = useState<Unit>('serving');
  const [meal, setMeal] = useState<Meal>('snack');

  const open = (f: 'symptoms' | 'food') => {
    setAt(localInput(Date.now()));
    setMsg('');
    setForm(f);
  };

  const reset = () => {
    setScores({});
    setStool('');
    setBowel('');
    setIncomplete(false);
    setPosition('');
    setTiming('');
    setRelief([]);
    setMeds('');
    setWeight('');
    setNote('');
    setFoodName('');
    setQty('1');
  };

  const saved = () => {
    reset();
    setForm('none');
    setMsg(t.saved);
    requestPersistence();
    notifyScanner();
  };

  const saveSymptoms = async () => {
    const clean = Object.fromEntries(Object.entries(scores).filter(([, v]) => v !== undefined && v > 0));
    const w = Number(weight.replace(',', '.'));
    const b = Number(bowel);
    await logDb.put({
      id: newId('s'),
      kind: 'symptoms',
      at: new Date(at).getTime() || Date.now(),
      scores: clean,
      stool: stool ? Number(stool) : undefined,
      bowelMovements: bowel !== '' && Number.isFinite(b) && b >= 0 ? Math.round(b) : undefined,
      incomplete: incomplete || undefined,
      position: (position || undefined) as SymptomEntry['position'],
      timing: (timing || undefined) as SymptomEntry['timing'],
      relief: relief?.length ? relief : undefined,
      medications: meds.trim().slice(0, 500) || undefined,
      weight: w > 0 ? { value: Math.round(w * 10) / 10, unit: weightUnit } : undefined,
      note: note.trim().slice(0, 500) || undefined,
    });
    saved();
  };

  const saveFood = async () => {
    const q = Number(qty.replace(',', '.'));
    if (!foodName.trim() || !(q > 0)) return;
    const name = foodName.trim().slice(0, 200);
    await logDb.put({
      id: newId('c'),
      kind: 'consumption',
      productId: `food:${name.toLowerCase().replace(/\s+/g, '-').slice(0, 80)}`,
      productName: name,
      source: foodKind,
      at: new Date(at).getTime() || Date.now(),
      quantity: q,
      unit,
      meal,
      note: note.trim().slice(0, 500) || undefined,
    });
    saved();
  };

  const remove = async (id: string) => {
    if (!window.confirm(t.deleteConfirm)) return;
    await logDb.remove(id);
    notifyScanner();
  };

  // ---- history ----
  const [period, setPeriod] = useState<Period>('week');
  const [cursor, setCursor] = useState(() => Date.now());
  const range = periodRange(period, cursor);
  const inPeriod = useMemo(() => log.filter((e) => e.at >= range.start && e.at < range.end).sort((a, b) => b.at - a.at), [log, range.start, range.end]);
  const summary = useMemo(() => summarise(inPeriod), [inPeriod]);
  const [trendNow] = useState(() => Date.now());
  const trend = useMemo(() => weeklyTrend(log, trendNow), [log, trendNow]);
  const assoc = useMemo(() => associations(log), [log]);
  const periodLabel =
    period === 'day'
      ? new Date(range.start).toLocaleDateString(locale, { dateStyle: 'full' })
      : period === 'month'
        ? new Date(range.start).toLocaleDateString(locale, { month: 'long', year: 'numeric' })
        : `${new Date(range.start).toLocaleDateString(locale, { day: 'numeric', month: 'short' })} – ${new Date(range.end - 1).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}`;

  // ---- phase ----
  const [today] = useState(() => Date.now());
  const phaseDays = prefs.phaseStart ? Math.floor((today - new Date(`${prefs.phaseStart}T00:00:00`).getTime()) / DAY) + 1 : null;
  const phaseName = t.phases[prefs.phase];

  // ---- data ----
  const fileRef = useRef<HTMLInputElement>(null);
  const [pdfDays, setPdfDays] = useState(30);
  const [busy, setBusy] = useState(false);
  const stamp = () => new Date().toISOString().slice(0, 10);

  const backup = async () => {
    const data: JournalBackup = { app: BACKUP_APP, version: 1, exportedAt: new Date().toISOString(), entries: await logDb.all(), products: await productDb.all() };
    download(`fodmap-kitchen-journal-${stamp()}.json`, JSON.stringify(data, null, 2), 'application/json');
  };

  const restore = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as Partial<JournalBackup>;
      if (parsed?.app !== BACKUP_APP || !Array.isArray(parsed.entries)) throw new Error('not a journal backup');
      const r = mergeEntries(await logDb.all(), parsed.entries);
      for (const x of r.add) await logDb.put(x);
      if (Array.isArray(parsed.products)) {
        const have = new Set((await productDb.all()).map((p) => p.id));
        for (const p of parsed.products) if (p && typeof p.id === 'string' && typeof p.name === 'string' && typeof p.ingredientsText === 'string' && !have.has(p.id)) await productDb.put(p);
      }
      setMsg(t.restoreDone(r.add.length, r.skipped, r.invalid));
      notifyScanner();
    } catch {
      setMsg(t.restoreFailed);
    }
  };

  const csv = () => download(`fodmap-kitchen-journal-${stamp()}.csv`, '﻿' + toCsv(log), 'text/csv;charset=utf-8');

  const pdf = async () => {
    setBusy(true);
    try {
      const to = periodRange('day', Date.now()).end;
      const bytes = await buildJournalPdf({ entries: log, from: to - pdfDays * DAY, to, t, lang: locale, phase: phaseName, phaseStart: prefs.phaseStart });
      download(`fodmap-kitchen-journal-report-${stamp()}.pdf`, bytes as BlobPart, 'application/pdf');
    } finally {
      setBusy(false);
    }
  };

  const foodNames = useMemo(() => [...new Set(FOODS.map((f) => (lang === 'pt-BR' ? (FOOD_NAMES_PT[f.id] ?? f.name) : f.name)))].sort(), [lang]);

  return (
    <div className="scan-journal">
      <h2>{t.title}</h2>
      <p className="small muted">{t.privacy}</p>
      <p className="small notice warn">{t.storageWarning}</p>
      <p className="small">
        {t.phaseNow(phaseName, phaseDays !== null && phaseDays > 0 ? phaseDays : null)} {prefs.phase === 'elimination' && phaseDays !== null && phaseDays > 42 ? t.phaseLong : ''} <span className="muted">{t.phaseSettings}</span>
      </p>
      {msg && (
        <p className="notice info" role="status">
          {msg}
        </p>
      )}
      {form === 'none' && (
        <div className="row">
          <button className="btn" onClick={() => open('symptoms')}>
            {t.symptomsTitle}
          </button>
          <button className="btn" onClick={() => open('food')}>
            {t.foodTitle}
          </button>
        </div>
      )}

      {form === 'food' && (
        <div className="card">
          <h3>{t.foodTitle}</h3>
          <div className="field">
            <label htmlFor="food-kind">{t.foodKind}</label>
            <select id="food-kind" value={foodKind} onChange={(e) => setFoodKind(e.target.value as 'food' | 'meal')}>
              <option value="food">{t.kinds.food}</option>
              <option value="meal">{t.kinds.meal}</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="food-name">{t.foodName}</label>
            {foodKind === 'meal' ? (
              <textarea id="food-name" rows={2} maxLength={200} value={foodName} onChange={(e) => setFoodName(e.target.value)} />
            ) : (
              <>
                <input id="food-name" list="food-names" maxLength={200} value={foodName} onChange={(e) => setFoodName(e.target.value)} />
                <datalist id="food-names">
                  {foodNames.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
              </>
            )}
          </div>
          <div className="row">
            <div className="field">
              <label htmlFor="food-qty">{t.quantity}</label>
              <input id="food-qty" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="food-unit">{t.unit}</label>
              <select id="food-unit" value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {t.units[u]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="food-meal">{t.meal}</label>
              <select id="food-meal" value={meal} onChange={(e) => setMeal(e.target.value as Meal)}>
                {MEALS.map((x) => (
                  <option key={x} value={x}>
                    {t.meals[x]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="food-at">{t.date}</label>
            <input id="food-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="food-note">{t.note}</label>
            <textarea id="food-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="row">
            <button className="btn primary" disabled={!foodName.trim() || !(Number(qty.replace(',', '.')) > 0)} onClick={() => void saveFood()}>
              {m.scanner.act.save}
            </button>
            <button className="btn ghost" onClick={() => setForm('none')}>
              {m.scanner.act.cancel}
            </button>
          </div>
        </div>
      )}

      {form === 'symptoms' && (
        <div className="card">
          <h3>{t.symptomsTitle}</h3>
          <p className="small muted">{t.symptomsHint}</p>
          <div className="field">
            <label htmlFor="sym-at">{t.date}</label>
            <input id="sym-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
          </div>
          <p className="small muted">{t.severityHint}</p>
          {SYMPTOMS.map((s) => (
            <div key={s} className="field sym-row">
              <label htmlFor={`sym-${s}`}>
                {t.symptoms[s]} <output htmlFor={`sym-${s}`}>{scores[s] ?? '–'}</output>
              </label>
              <input id={`sym-${s}`} type="range" min={0} max={10} step={1} value={scores[s] ?? 0} onChange={(e) => setScores({ ...scores, [s]: Number(e.target.value) })} />
            </div>
          ))}
          <h4>{t.bowelTitle}</h4>
          <div className="field">
            <label htmlFor="sym-stool">{t.stool}</label>
            <select id="sym-stool" value={stool} onChange={(e) => setStool(e.target.value)}>
              <option value="">–</option>
              {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                <option key={n} value={n}>
                  {t.bristol[n]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="sym-bowel">{t.bowelMovements}</label>
            <input id="sym-bowel" type="number" min={0} max={50} inputMode="numeric" value={bowel} onChange={(e) => setBowel(e.target.value)} />
          </div>
          <label className="small">
            <input type="checkbox" checked={incomplete} onChange={(e) => setIncomplete(e.target.checked)} /> {t.incomplete}
          </label>
          <h4>{t.contextTitle}</h4>
          <div className="field">
            <label htmlFor="sym-timing">{t.timing}</label>
            <select id="sym-timing" value={timing} onChange={(e) => setTiming(e.target.value)}>
              <option value="">–</option>
              {TIMINGS.map((x) => (
                <option key={x} value={x}>
                  {t.timings[x]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="sym-position">{t.position}</label>
            <select id="sym-position" value={position} onChange={(e) => setPosition(e.target.value)}>
              <option value="">–</option>
              {POSITIONS.map((x) => (
                <option key={x} value={x}>
                  {t.positions[x]}
                </option>
              ))}
            </select>
          </div>
          <fieldset className="field sym-relief">
            <legend className="label">{t.relief}</legend>
            {RELIEF.map((r) => (
              <label key={r} className="small">
                <input type="checkbox" checked={!!relief?.includes(r)} onChange={(e) => setRelief(e.target.checked ? [...(relief ?? []), r] : (relief ?? []).filter((x) => x !== r))} /> {t.reliefs[r]}
              </label>
            ))}
          </fieldset>
          <div className="field">
            <label htmlFor="sym-meds">{t.medications}</label>
            <textarea id="sym-meds" rows={2} maxLength={500} value={meds} onChange={(e) => setMeds(e.target.value)} />
          </div>
          <div className="row">
            <div className="field">
              <label htmlFor="sym-weight">{t.weight}</label>
              <input id="sym-weight" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="sym-wunit">{t.weightUnit}</label>
              <select id="sym-wunit" value={weightUnit} onChange={(e) => setWeightUnit(e.target.value as 'kg' | 'lb')}>
                <option value="kg">kg</option>
                <option value="lb">lb</option>
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="sym-note">{t.note}</label>
            <textarea id="sym-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="row">
            <button className="btn primary" onClick={() => void saveSymptoms()}>
              {m.scanner.act.save}
            </button>
            <button className="btn ghost" onClick={() => setForm('none')}>
              {m.scanner.act.cancel}
            </button>
          </div>
        </div>
      )}

      <section className="section">
        <h3>{t.historyTitle}</h3>
        <div className="seg" role="group" aria-label={t.historyTitle}>
          {(['day', 'week', 'month'] as const).map((p) => (
            <button key={p} aria-pressed={period === p} onClick={() => setPeriod(p)}>
              {t.periods[p]}
            </button>
          ))}
        </div>
        <div className="row journal-nav">
          <button className="btn small ghost" aria-label={t.prev} onClick={() => setCursor(shiftPeriod(period, cursor, -1))}>
            ‹
          </button>
          <strong className="small">{periodLabel}</strong>
          <button className="btn small ghost" aria-label={t.next} onClick={() => setCursor(shiftPeriod(period, cursor, 1))}>
            ›
          </button>
        </div>
        {!inPeriod.length ? (
          <p className="empty">{log.length ? t.periodEmpty : t.empty}</p>
        ) : (
          <>
            <div className="small journal-summary">
              <p>{t.summary(summary.consumption, summary.symptomEntries, summary.daysWithSymptoms)}</p>
              {summary.avgMax !== null && <p>{t.avgMax(num(summary.avgMax))}</p>}
              {summary.topSymptoms.length > 0 && (
                <p>
                  {t.topSymptoms}:{' '}
                  {summary.topSymptoms
                    .slice(0, 5)
                    .map(([k, n, avg]) => `${t.symptoms[k]} ${t.timesAvg(n, num(avg))}`)
                    .join('; ')}
                </p>
              )}
              {Object.keys(summary.stool).length > 0 && (
                <p>
                  {t.stoolSummary}:{' '}
                  {Object.entries(summary.stool)
                    .map(([k, n]) => `${k} (${n}×)`)
                    .join(', ')}
                </p>
              )}
              {(summary.bowelMovements > 0 || summary.incomplete > 0) && <p>{t.bowelSummary(summary.bowelMovements, summary.incomplete)}</p>}
              {summary.weightKg && <p>{t.weightSummary(num(summary.weightKg[0]), num(summary.weightKg[1]))}</p>}
            </div>
            <ul className="scan-list">
              {inPeriod.slice(0, 300).map((e) => (
                <li key={e.id} className="scan-entry">
                  <div>
                    <span className="small muted">
                      {period === 'day' ? '' : `${fmtDay(e.at)} · `}
                      {fmtTime(e.at)}
                    </span>
                    <br />
                    {e.kind === 'consumption' ? t.ate(`${num(e.quantity)} ${t.units[e.unit]}`, e.productName) : entryText(e, t)}
                    {e.kind === 'consumption' && e.note && <span className="small muted"> — {e.note}</span>}
                  </div>
                  <button className="btn small ghost" aria-label={t.deleteEntry} onClick={() => void remove(e.id)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {log.some((e) => e.kind === 'symptoms') && (
        <section className="section">
          <h3>{t.trendTitle}</h3>
          <ul className="small journal-trend">
            {trend.map((w) => (
              <li key={w.start}>
                <span className="muted">{new Date(w.start).toLocaleDateString(locale, { day: 'numeric', month: 'short' })}</span>{' '}
                {w.avgMax === null ? (
                  <span className="muted">{t.trendNone}</span>
                ) : (
                  <>
                    <span className="trend-bar" style={{ width: `${w.avgMax * 10}%` }} aria-hidden="true" /> {num(w.avgMax)}/10 ({w.entries})
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {assoc.length > 0 && (
        <section className="section">
          <h3>{t.associationsTitle}</h3>
          <p className="small muted">{t.associationsIntro}</p>
          <ul className="small">
            {assoc.map((a) => (
              <li key={a.productId}>{t.association(a.productName, a.times, a.after, num(a.avgMax))}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="section">
        <h3>{t.dataTitle}</h3>
        <div className="row">
          <button className="btn" disabled={!log.length} onClick={() => void backup()}>
            {t.backup}
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            {t.restore}
          </button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => void restore(e)} />
          <button className="btn" disabled={!log.length} onClick={csv}>
            {t.csv}
          </button>
        </div>
        <p className="small muted">{t.restoreHint}</p>
        <div className="row">
          <label className="small" htmlFor="pdf-range">
            {t.pdfRange}
          </label>
          <select id="pdf-range" value={pdfDays} onChange={(e) => setPdfDays(Number(e.target.value))}>
            {[7, 30, 90].map((d) => (
              <option key={d} value={d}>
                {t.ranges[d]}
              </option>
            ))}
          </select>
          <button className="btn" disabled={!log.length || busy} onClick={() => void pdf()}>
            {t.pdf}
          </button>
        </div>
      </section>
    </div>
  );
}
