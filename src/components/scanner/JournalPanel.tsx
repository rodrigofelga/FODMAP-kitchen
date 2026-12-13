import { useMemo, useState } from 'react';
import { useI18n } from '../../i18n/context';
import { associations } from '../../lib/scanner/journal';
import { logDb } from '../../lib/scanner/productDb';
import { SYMPTOMS, type LogEntry, type Symptom } from '../../lib/scanner/types';
import { localInput, newId, notifyScanner } from '../../lib/scanner/useScanner';

/**
 * Local-only symptom journal. Entries live in the scanner's IndexedDB on this
 * device and are never sent to product providers or the app's server.
 */
export function JournalPanel({ log }: { log: LogEntry[] }) {
  const { m, lang } = useI18n();
  const t = m.scanner.journal;
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(() => localInput(Date.now()));
  const [scores, setScores] = useState<Partial<Record<Symptom, number>>>({});
  const [stool, setStool] = useState('');
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);
  const assoc = useMemo(() => associations(log), [log]);
  const fmt = (ms: number) => new Date(ms).toLocaleString(lang === 'pt-BR' ? 'pt-BR' : undefined, { dateStyle: 'medium', timeStyle: 'short' });

  const save = async () => {
    const clean = Object.fromEntries(Object.entries(scores).filter(([, v]) => v !== undefined));
    await logDb.put({ id: newId('s'), kind: 'symptoms', at: new Date(at).getTime() || Date.now(), scores: clean, stool: stool ? Number(stool) : undefined, note: note.trim().slice(0, 500) || undefined });
    setScores({});
    setStool('');
    setNote('');
    setOpen(false);
    setSaved(true);
    notifyScanner();
  };

  const remove = async (id: string) => {
    if (!window.confirm(t.deleteConfirm)) return;
    await logDb.remove(id);
    notifyScanner();
  };

  return (
    <div className="scan-journal">
      <h2>{t.title}</h2>
      <p className="small muted">{t.privacy}</p>
      {saved && (
        <p className="notice info" role="status">
          {t.saved}
        </p>
      )}
      {!open ? (
        <button
          className="btn"
          onClick={() => {
            setAt(localInput(Date.now()));
            setSaved(false);
            setOpen(true);
          }}
        >
          {t.symptomsTitle}
        </button>
      ) : (
        <div className="card">
          <h3>{t.symptomsTitle}</h3>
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
          <div className="field">
            <label htmlFor="sym-stool">{t.stool}</label>
            <select id="sym-stool" value={stool} onChange={(e) => setStool(e.target.value)}>
              <option value="">–</option>
              {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="sym-note">{t.note}</label>
            <textarea id="sym-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="row">
            <button className="btn primary" onClick={() => void save()}>
              {m.scanner.act.save}
            </button>
            <button className="btn ghost" onClick={() => setOpen(false)}>
              {m.scanner.act.cancel}
            </button>
          </div>
        </div>
      )}

      {assoc.length > 0 && (
        <section className="section">
          <h3>{t.associationsTitle}</h3>
          <p className="small muted">{t.associationsIntro}</p>
          <ul className="small">
            {assoc.map((a) => (
              <li key={a.productId}>{t.association(a.productName, a.times, a.after, a.avgMax.toLocaleString(lang === 'pt-BR' ? 'pt-BR' : 'en'))}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="section">
        <h3>{t.entries}</h3>
        {!log.length ? (
          <p className="empty">{t.empty}</p>
        ) : (
          <ul className="scan-list">
            {log.slice(0, 200).map((e) => (
              <li key={e.id} className="scan-entry">
                <div>
                  <span className="small muted">{fmt(e.at)}</span>
                  <br />
                  {e.kind === 'consumption' ? (
                    t.ate(`${e.quantity} ${t.units[e.unit]}`, e.productName)
                  ) : (
                    <>
                      {t.felt}:{' '}
                      {Object.entries(e.scores)
                        .filter(([, v]) => (v ?? 0) > 0)
                        .map(([k, v]) => `${t.symptoms[k as Symptom]} ${v}/10`)
                        .join(', ') || '0'}
                      {e.stool ? ` · Bristol ${e.stool}` : ''}
                    </>
                  )}
                  {e.note && <span className="small muted"> — {e.note}</span>}
                </div>
                <button className="btn small ghost" aria-label={t.deleteEntry} onClick={() => void remove(e.id)}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
