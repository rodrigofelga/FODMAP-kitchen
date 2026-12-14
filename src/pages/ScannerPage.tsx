import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useI18n } from '../i18n/context';
import { compareText } from '../i18n/core';
import { parseBarcode, type Gtin } from '../lib/scanner/barcode';
import { ENGINE_VERSION } from '../lib/scanner/analyze';
import { productDb } from '../lib/scanner/productDb';
import { lookupBarcode, offSearch, ProviderError, type SearchHit } from '../lib/scanner/providers';
import type { ProductRecord } from '../lib/scanner/types';
import { analyse, isDrink, newId, notifyScanner, saveProduct, useSaved } from '../lib/scanner/useScanner';
import { BarcodeCamera } from '../components/scanner/BarcodeCamera';
import { decodeImage } from '../lib/scanner/detect';
import { LabelOcr } from '../components/scanner/LabelOcr';
import { JournalPanel } from '../components/scanner/JournalPanel';
import { VerdictBadge } from '../components/scanner/VerdictBadge';

type Mode = 'home' | 'camera' | 'search' | 'enter' | 'ocr';
type Tab = 'history' | 'favourites' | 'journal';

function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' || navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}

/** A product with no provider data, created from a barcode the databases do not know (or none at all). */
function userProduct(name: string, text: string, complete: boolean, source: 'ocr' | 'manual', gtin?: Gtin): ProductRecord {
  const now = Date.now();
  return {
    id: gtin ? `gtin:${gtin.key}` : newId('manual:'),
    barcode: gtin?.raw,
    barcodeKey: gtin?.key,
    barcodeFormat: gtin?.format,
    name,
    categories: [],
    ingredientsText: text,
    ingredientsSource: source,
    ingredientsComplete: complete,
    labels: [],
    provider: 'user',
    retrievedAt: now,
    analyzedAt: now,
    engineVersion: ENGINE_VERSION,
    favourite: false,
    inHistory: true,
    scannedAt: now,
    userCorrected: false,
  };
}

export function ScannerPage() {
  const { m, lang } = useI18n();
  const t = m.scanner;
  const nav = useNavigate();
  const online = useOnline();
  const { products, log } = useSaved();
  const [mode, setMode] = useState<Mode>('home');
  const [tab, setTab] = useState<Tab>('history');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lookupMsg, setLookupMsg] = useState<string | null>(null);
  /** A barcode no provider knows: the next OCR/manual entry is saved under it. */
  const [missing, setMissing] = useState<Gtin | null>(null);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [searchErr, setSearchErr] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [complete, setComplete] = useState(false);
  const [filter, setFilter] = useState<'all' | 'foods' | 'drinks'>('all');
  const [savedQ, setSavedQ] = useState('');

  const errText = (e: unknown) => {
    if (e instanceof ProviderError) return e.code === 'rate_limited' ? t.lookup.rateLimited : e.code === 'offline' ? t.lookup.offlineMiss : t.lookup.unavailable;
    return t.lookup.unavailable;
  };

  const lookup = async (g: Gtin) => {
    setMode('home');
    setBusy(true);
    setLookupMsg(t.lookup.searching);
    setMissing(null);
    try {
      const res = await lookupBarcode(g, { getCached: (id) => productDb.get(id), lang });
      if (res.product) {
        const p = { ...res.product, inHistory: true, scannedAt: Date.now() };
        await saveProduct(p);
        nav(`/scan/p/${encodeURIComponent(p.id)}`, { state: { stale: res.stale } });
        return;
      }
      setMissing(g);
      const offline = res.errors.some((e) => e.code === 'offline');
      const failed = res.errors.find((e) => e.provider === 'off');
      setLookupMsg(offline ? t.lookup.offlineMiss : failed ? errText(failed) : t.lookup.notFound(g.raw));
    } catch (e) {
      setMissing(g);
      setLookupMsg(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const submitCode = (e: FormEvent) => {
    e.preventDefault();
    const r = parseBarcode(code);
    if (!r.ok) return setCodeError(t.barcodeErrors[r.error]);
    setCodeError(null);
    void lookup(r.gtin);
  };

  const fromPhoto = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const raw = await decodeImage(file);
    setBusy(false);
    const r = raw ? parseBarcode(raw) : null;
    if (!r || !r.ok) return setCodeError(t.camera.noCodeInImage);
    setCodeError(null);
    setCode(r.gtin.raw);
    void lookup(r.gtin);
  };

  const search = async (e: FormEvent) => {
    e.preventDefault();
    setSearchErr(null);
    setHits(null);
    setBusy(true);
    try {
      setHits(await offSearch(q));
    } catch (err) {
      setSearchErr(errText(err));
    } finally {
      setBusy(false);
    }
  };

  const saveUser = async (txt: string, done: boolean, source: 'ocr' | 'manual', labelInfo?: string[]) => {
    const existing = missing ? await productDb.get(`gtin:${missing.key}`) : undefined;
    const base = userProduct(name.trim() || (missing ? `${t.manual.defaultName} (${missing.raw})` : t.manual.defaultName), txt, done, source, missing ?? undefined);
    const info = labelInfo?.length ? { labelInfo } : {};
    const p: ProductRecord = existing ? { ...existing, ingredientsText: txt, ingredientsSource: source, ingredientsComplete: done, userCorrected: true, inHistory: true, scannedAt: Date.now(), ...info } : { ...base, ...info };
    await saveProduct(p);
    setMissing(null);
    nav(`/scan/p/${encodeURIComponent(p.id)}`);
  };

  const shown = useMemo(() => {
    const list = (products ?? []).filter((p) => (tab === 'favourites' ? p.favourite : p.inHistory));
    const needle = savedQ.trim().toLowerCase();
    return list.filter((p) => (filter === 'all' || (filter === 'drinks') === isDrink(p)) && (!needle || `${p.name} ${p.brand ?? ''}`.toLowerCase().includes(needle)));
  }, [products, tab, filter, savedQ]);

  const clearHistory = async () => {
    if (!window.confirm(t.lists.clearConfirm)) return;
    await productDb.clearHistory();
    notifyScanner();
  };

  const actions: { id: Mode | 'barcode'; label: string; hint: string }[] = [
    { id: 'camera', label: t.actions.barcode, hint: t.actionHints.barcode },
    { id: 'ocr', label: t.actions.ingredients, hint: t.actionHints.ingredients },
    { id: 'search', label: t.actions.search, hint: t.actionHints.search },
    { id: 'enter', label: t.actions.enter, hint: t.actionHints.enter },
  ];

  return (
    <>
      <div className="page-head">
        <p className="small">
          <Link to="/guide">← {m.guide.title}</Link>
        </p>
        <h1>{t.title}</h1>
        <p>{t.intro}</p>
      </div>

      {!online && (
        <p className="notice warn" role="status">
          {t.offline}
        </p>
      )}

      <div className="scan-actions" role="group" aria-label={t.title}>
        {actions.map((a) => (
          <button key={a.id} className="scan-action card" aria-pressed={mode === a.id} onClick={() => setMode(mode === a.id ? 'home' : (a.id as Mode))}>
            <strong>{a.label}</strong>
            <span className="small muted">{a.hint}</span>
          </button>
        ))}
      </div>

      {mode === 'camera' && <BarcodeCamera onCode={(g) => void lookup(g)} onClose={() => setMode('home')} />}

      <form className="card scan-code" onSubmit={submitCode} noValidate>
        <div className="field">
          <label htmlFor="scan-code">{t.manualBarcode}</label>
          <div className="row">
            <input
              id="scan-code"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={code}
              placeholder={t.manualBarcodePlaceholder}
              onChange={(e) => setCode(e.target.value)}
              aria-invalid={!!codeError}
              aria-describedby={codeError ? 'scan-code-err' : undefined}
            />
            <button className="btn primary" disabled={busy}>
              {t.lookUp}
            </button>
          </div>
        </div>
        <label className="btn small ghost">
          {t.camera.upload}
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => void fromPhoto(e.target.files?.[0])} />
        </label>
        {codeError && (
          <p id="scan-code-err" className="small" role="alert" style={{ color: 'var(--avoid)' }}>
            {codeError}
          </p>
        )}
      </form>

      {lookupMsg && (
        <div className={busy ? 'notice info' : 'notice warn'} role="status" aria-live="polite">
          <p style={{ margin: 0 }}>{lookupMsg}</p>
          {!busy && missing && (
            <>
              <p className="small" style={{ margin: '6px 0' }}>
                {t.lookup.notFoundHelp}
              </p>
              <div className="row">
                <button className="btn small" onClick={() => setMode('ocr')}>
                  {t.actions.ingredients}
                </button>
                <button className="btn small" onClick={() => setMode('enter')}>
                  {t.actions.enter}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {mode === 'search' && (
        <section className="card">
          <form onSubmit={search} className="field">
            <label htmlFor="scan-search">{t.search.label}</label>
            <div className="row">
              <input id="scan-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.search.placeholder} />
              <button className="btn primary" disabled={busy || q.trim().length < 2}>
                {t.search.submit}
              </button>
            </div>
            <p className="small muted">{t.search.hint}</p>
          </form>
          {searchErr && <p className="notice warn">{searchErr}</p>}
          {hits && (
            <>
              <p className="small muted" role="status">
                {hits.length ? t.search.results(hits.length) : t.search.none}
              </p>
              <ul className="scan-list">
                {hits.map((h) => (
                  <li key={h.code}>
                    <button
                      className="scan-item"
                      onClick={() => {
                        const r = parseBarcode(h.code);
                        if (r.ok) void lookup(r.gtin);
                      }}
                    >
                      <span>
                        <strong>{h.name}</strong>
                        {h.brand && <span className="small muted"> · {h.brand}</span>}
                      </span>
                      <span className="small muted">{h.code}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {mode === 'enter' && (
        <section className="card">
          <h2>{t.manual.title}</h2>
          <div className="field">
            <label htmlFor="scan-name">{t.manual.nameLabel}</label>
            <input id="scan-name" type="text" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="scan-text">{t.manual.textLabel}</label>
            <textarea id="scan-text" rows={6} value={text} maxLength={4000} placeholder={t.manual.textPlaceholder} onChange={(e) => setText(e.target.value)} />
          </div>
          <label className="small">
            <input type="checkbox" checked={complete} onChange={(e) => setComplete(e.target.checked)} /> {t.manual.complete}
          </label>
          <p className="small muted">{t.manual.completeHint}</p>
          <div className="row">
            <button className="btn primary" disabled={!text.trim()} onClick={() => void saveUser(text.trim(), complete, 'manual')}>
              {t.manual.analyse}
            </button>
            <button className="btn ghost" onClick={() => setMode('home')}>
              {t.act.cancel}
            </button>
          </div>
        </section>
      )}

      {mode === 'ocr' && <LabelOcr onConfirm={(txt, done, info) => void saveUser(txt, done, 'ocr', info)} onCancel={() => setMode('home')} />}

      <section className="section">
        <div className="chips" role="tablist" aria-label={t.search.saved}>
          {(['history', 'favourites', 'journal'] as const).map((id) => (
            <button key={id} className="chip" role="tab" aria-selected={tab === id} aria-pressed={tab === id} onClick={() => setTab(id)}>
              {t.lists[id]}
            </button>
          ))}
        </div>

        {tab === 'journal' ? (
          <JournalPanel log={log} />
        ) : (
          <>
            <div className="row" style={{ marginBottom: 8 }}>
              <label className="search" style={{ flex: 1 }}>
                <span className="sr-only">{t.lists.search}</span>
                <input type="search" value={savedQ} onChange={(e) => setSavedQ(e.target.value)} placeholder={t.lists.search} />
              </label>
            </div>
            <div className="chips" role="group" aria-label={t.lists.filter}>
              {(['all', 'foods', 'drinks'] as const).map((f) => (
                <button key={f} className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {t.lists[f]}
                </button>
              ))}
            </div>
            {products && !shown.length ? (
              <p className="empty">{tab === 'history' ? t.lists.emptyHistory : t.lists.emptyFav}</p>
            ) : (
              <ul className="scan-list">
                {[...shown].sort((a, b) => (tab === 'favourites' ? compareText(a.name, b.name) : b.scannedAt - a.scannedAt)).map((p) => (
                  <li key={p.id}>
                    <Link className="scan-item" to={`/scan/p/${encodeURIComponent(p.id)}`}>
                      <span>
                        <strong>{p.name}</strong>
                        {p.brand && <span className="small muted"> · {p.brand}</span>}
                      </span>
                      <VerdictBadge verdict={analyse(p).verdict} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {tab === 'history' && !!shown.length && (
              <button className="btn small danger" onClick={() => void clearHistory()}>
                {t.lists.clear}
              </button>
            )}
          </>
        )}
      </section>
    </>
  );
}

export default ScannerPage;
