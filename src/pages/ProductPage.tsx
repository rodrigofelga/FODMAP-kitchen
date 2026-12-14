import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { FOOD_BY_ID } from '../data/foods';
import { SOURCE_BY_ID } from '../data/sources';
import { useI18n } from '../i18n/context';
import { ingredientName } from '../i18n/content';
import { serveText } from '../lib/analysis';
import { formatAmount } from '../lib/ingredients';
import { useStore } from '../lib/store';
import type { IngredientNode, MatchRef } from '../lib/scanner/analyze';
import { LEXICON_BY_ID } from '../lib/scanner/lexicon';
import { addToActiveList, productItem } from '../lib/scanner/groceryLink';
import { logDb, productDb } from '../lib/scanner/productDb';
import { lookupBarcode, ProviderError } from '../lib/scanner/providers';
import { parseBarcode } from '../lib/scanner/barcode';
import { MEALS, UNITS, type ConsumptionEntry, type ProductRecord } from '../lib/scanner/types';
import { analyse, localInput, newId, notifyScanner, saveProduct, tagLabel, useSaved, VERDICT_RANK } from '../lib/scanner/useScanner';
import { LabelOcr } from '../components/scanner/LabelOcr';
import { VerdictBadge } from '../components/scanner/VerdictBadge';

function matchName(r: MatchRef, pt: boolean): string {
  if (r.kind === 'food') return ingredientName(r.id);
  const e = LEXICON_BY_ID.get(r.id);
  return e ? (pt ? e.pt : e.en) : r.id;
}

function Ingredient({ node, depth = 0 }: { node: IngredientNode; depth?: number }) {
  const { m, lang } = useI18n();
  const t = m.scanner;
  const pt = lang === 'pt-BR';
  const main = node.matches[0];
  const statusClass = node.status === 'uncertain' || node.status === 'unknown' ? 'verify' : node.status === 'neutral' ? 'neutral' : node.status;
  return (
    <li className="scan-ing" style={depth ? { marginLeft: depth * 14 } : undefined}>
      <div className="scan-ing-head">
        <span className="scan-ing-text">{node.text}</span>
        <span className={`badge ${statusClass}`}>{t.itemStatus[node.status]}</span>
      </div>
      {main && (
        <p className="small muted" style={{ margin: '2px 0 0' }}>
          {node.matches.map((r) => matchName(r, pt)).join(' + ')} · {t.notes[main.note]}
          {main.groups.length > 0 && ` (${main.groups.map((g) => t.groups[g]).join(', ')})`} · {t.evidence[main.evidence]}
          {main.sources.length > 0 && ` · ${main.sources.map((s) => SOURCE_BY_ID.get(s)?.org ?? s).filter((v, i, a) => a.indexOf(v) === i).join(', ')}`}
        </p>
      )}
      {(node.fuzzy || node.sourceNote || node.claims.length > 0) && (
        <p className="small muted" style={{ margin: '2px 0 0' }}>
          {[node.fuzzy && t.fuzzy, node.sourceNote && t.declaredSource(node.sourceNote), node.claims.length > 0 && t.claims(node.claims.join(', '))].filter(Boolean).join(' · ')}
        </p>
      )}
      {node.children.length > 0 && (
        <ul className="scan-ings">
          {node.children.map((c, i) => (
            <Ingredient key={i} node={c} depth={1} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function ProductPage() {
  const { id = '' } = useParams();
  const loc = useLocation();
  const { m, lang } = useI18n();
  const t = m.scanner;
  const { profile, updateProfile } = useStore();
  const { products } = useSaved();
  const [p, setP] = useState<ProductRecord | null | undefined>(undefined);
  const [edit, setEdit] = useState<'none' | 'text' | 'ocr' | 'log'>('none');
  const [draft, setDraft] = useState('');
  const [draftComplete, setDraftComplete] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [qty, setQty] = useState('1');
  const [unit, setUnit] = useState<ConsumptionEntry['unit']>('serving');
  const [meal, setMeal] = useState<ConsumptionEntry['meal']>('snack');
  const [at, setAt] = useState(() => localInput(Date.now()));
  const [note, setNote] = useState('');
  const stale = (loc.state as { stale?: boolean } | null)?.stale;
  const dateFmt = (ms: number) => new Date(ms).toLocaleDateString(lang === 'pt-BR' ? 'pt-BR' : undefined, { day: 'numeric', month: 'short', year: 'numeric' });

  useEffect(() => {
    let live = true;
    productDb
      .get(id)
      .then((r) => live && setP(r ?? null))
      .catch(() => live && setP(null));
    return () => {
      live = false;
    };
  }, [id, products]);

  const a = useMemo(() => (p ? analyse(p) : null), [p]);

  if (p === undefined) return <p className="empty">{m.common.loading}</p>;
  if (!p || !a)
    return (
      <>
        <p className="small">
          <Link to="/scan">← {t.back}</Link>
        </p>
        <p className="empty">{t.result.notFound}</p>
      </>
    );

  const pt = lang === 'pt-BR';
  const categoryFood = a.categoryFood ? FOOD_BY_ID.get(a.categoryFood) : undefined;
  const lowFodmapLabel = p.labels.find((l) => /fodmap/.test(l));
  const alternatives = (products ?? [])
    .filter((o) => o.id !== p.id && p.categories.length > 0 && o.categories.includes(p.categories[p.categories.length - 1]))
    .map((o) => ({ o, v: analyse(o).verdict }))
    .filter(({ v }) => (v === 'eat' || v === 'limit') && VERDICT_RANK[v] < VERDICT_RANK[a.verdict])
    .slice(0, 5);

  const update = async (next: ProductRecord) => {
    await saveProduct(next);
    setP(next);
    notifyScanner();
  };

  const saveText = async (text: string, complete: boolean, source: 'manual' | 'ocr', labelInfo?: string[]) => {
    await update({ ...p, ingredientsText: text, ingredientsComplete: complete, ingredientsSource: source, userCorrected: true, ...(labelInfo?.length ? { labelInfo } : {}) });
    setEdit('none');
  };

  const addGrocery = () => {
    const item = productItem(p.name, p.brand, t.verdicts[a.verdict], undefined);
    const r = addToActiveList(profile, item);
    if (r.result === 'added') updateProfile((cur) => addToActiveList(cur, item).profile);
    setMsg(t.grocery[r.result]);
  };

  const saveLog = async () => {
    const quantity = Number(qty.replace(',', '.'));
    if (!(quantity > 0)) return;
    await logDb.put({ id: newId('c'), kind: 'consumption', productId: p.id, productName: p.name, source: 'product', at: new Date(at).getTime() || Date.now(), quantity, unit, meal, note: note.trim().slice(0, 500) || undefined });
    setEdit('none');
    setNote('');
    setMsg(t.journal.saved);
    notifyScanner();
  };

  const refresh = async () => {
    const g = p.barcode ? parseBarcode(p.barcode) : null;
    if (!g?.ok) return;
    setRefreshing(true);
    try {
      const res = await lookupBarcode(g.gtin, { getCached: async () => undefined, lang });
      if (res.product) {
        await update({ ...res.product, favourite: p.favourite, note: p.note, inHistory: p.inHistory, scannedAt: p.scannedAt, ...(p.userCorrected ? { ingredientsText: p.ingredientsText, ingredientsSource: p.ingredientsSource, ingredientsComplete: p.ingredientsComplete, userCorrected: true } : {}) });
      } else setMsg(res.errors.some((e) => e.code === 'rate_limited') ? t.lookup.rateLimited : t.lookup.unavailable);
    } catch (e) {
      setMsg(e instanceof ProviderError && e.code === 'rate_limited' ? t.lookup.rateLimited : t.lookup.unavailable);
    } finally {
      setRefreshing(false);
    }
  };

  const share = async () => {
    const lines = [
      `${p.name}${p.brand ? ` — ${p.brand}` : ''}${p.barcode ? ` (${p.barcode})` : ''}`,
      `${t.result.classification}: ${t.verdicts[a.verdict]}`,
      ...a.reasons.map((r) => `• ${t.reasons[r]}`),
      t.result.disclaimer,
    ];
    const text = lines.join('\n');
    try {
      if (navigator.share) await navigator.share({ title: p.name, text });
      else {
        await navigator.clipboard.writeText(text);
        setMsg(t.act.copied);
      }
    } catch {
      // share sheet dismissed
    }
  };

  const providerName = t.result.providers[p.provider];

  return (
    <>
      <p className="small">
        <Link to="/scan">← {t.back}</Link>
      </p>
      <article className="scan-product">
        <header className="card scan-hero">
          {p.imageUrl && p.provider === 'off' && (
            <figure className="scan-pack">
              <img src={p.imageUrl} alt={t.result.imageAlt(p.name)} loading="lazy" referrerPolicy="no-referrer" />
              <figcaption className="small muted">{t.result.imageCredit}</figcaption>
            </figure>
          )}
          <div>
            <h1>{p.name}</h1>
            {p.brand && <p className="muted">{p.brand}</p>}
            <div className={`scan-verdict ${a.verdict}`}>
              <span className="small">{t.result.classification}</span>
              <VerdictBadge verdict={a.verdict} large />
            </div>
            <p>{t.verdictText[a.verdict]}</p>
          </div>
        </header>

        {(stale || msg) && (
          <p className="notice info" role="status">
            {stale && t.lookup.stale(dateFmt(p.retrievedAt))} {msg}
          </p>
        )}

        <section className="section">
          <h2>{t.result.evidenceTitle}</h2>
          <ul>
            {a.reasons.map((r) => (
              <li key={r}>{t.reasons[r]}</li>
            ))}
          </ul>
          <p className="small muted">{t.evidenceProduct[a.evidence]}</p>
          {a.groups.length > 0 && (
            <p className="small">
              <strong>{t.groupsTitle}:</strong> {a.groups.map((g) => t.groups[g]).join(', ')}
            </p>
          )}
          {lowFodmapLabel && <p className="small muted">{t.result.certified}</p>}
        </section>

        <section className="section">
          <h2>{t.result.portionTitle}</h2>
          <p className="small">
            {categoryFood?.serve ? t.result.guideServe(serveText(categoryFood)) : categoryFood?.portion ? t.result.guidePortion(formatAmount(categoryFood.portion.amount, categoryFood.portion.unit)) : t.result.noServe}
          </p>
          {p.servingSize && <p className="small muted">{t.result.mfrServing(p.servingSize)}</p>}
        </section>

        {a.triggers.length > 0 && (
          <section className="section">
            <h2>{t.result.triggersTitle}</h2>
            <p className="small muted">{t.result.triggersIntro}</p>
            <p>{a.triggers.map((x) => t.result.triggers[x]).join(' · ')}</p>
          </section>
        )}

        <section className="section">
          <h2>{t.result.ingredientsTitle}</h2>
          <p className="small muted">
            {p.ingredientsSource === 'provider' ? t.result.from.provider(providerName) : t.result.from[p.ingredientsSource]} {p.userCorrected && t.result.corrected}
          </p>
          {p.ingredientsText ? (
            <ul className="scan-ings">
              {a.ingredients.map((n, i) => (
                <Ingredient key={i} node={n} />
              ))}
            </ul>
          ) : (
            <>
              {p.provider !== 'off' && <p className="small">{t.result.idOnly}</p>}
              <p>{t.result.addIngredients}</p>
            </>
          )}
          {a.precautions.length > 0 && (
            <>
              <h3 className="small">{t.result.precautionsTitle}</h3>
              <ul className="small muted">
                {a.precautions.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </>
          )}
          {!!p.labelInfo?.length && (
            <>
              <h3 className="small">{t.result.labelInfoTitle}</h3>
              <p className="small muted">{t.result.labelInfoHint}</p>
              <ul className="small muted">
                {p.labelInfo.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </>
          )}
        </section>

        <div className="row scan-buttons">
          <button className="btn" aria-pressed={p.favourite} onClick={() => void update({ ...p, favourite: !p.favourite })}>
            {p.favourite ? `★ ${t.act.unfavourite}` : `☆ ${t.act.favourite}`}
          </button>
          <button className="btn" onClick={addGrocery}>
            {t.act.grocery}
          </button>
          <button
            className="btn"
            onClick={() => {
              setAt(localInput(Date.now()));
              setEdit(edit === 'log' ? 'none' : 'log');
            }}
          >
            {t.act.log}
          </button>
          <button
            className="btn"
            onClick={() => {
              setDraft(p.ingredientsText);
              setDraftComplete(p.ingredientsComplete);
              setEdit(edit === 'text' ? 'none' : 'text');
            }}
          >
            {t.act.correct}
          </button>
          <button className="btn" onClick={() => setEdit(edit === 'ocr' ? 'none' : 'ocr')}>
            {t.act.rescan}
          </button>
          <button className="btn" onClick={() => void share()}>
            {t.act.share}
          </button>
          {p.barcode && p.provider !== 'user' && (
            <button className="btn ghost" disabled={refreshing} onClick={() => void refresh()}>
              {t.act.refresh}
            </button>
          )}
        </div>

        {edit === 'text' && (
          <section className="card">
            <div className="field">
              <label htmlFor="fix-text">{t.manual.textLabel}</label>
              <textarea id="fix-text" rows={7} maxLength={4000} value={draft} onChange={(e) => setDraft(e.target.value)} />
            </div>
            <label className="small">
              <input type="checkbox" checked={draftComplete} onChange={(e) => setDraftComplete(e.target.checked)} /> {t.manual.complete}
            </label>
            <div className="row">
              <button className="btn primary" disabled={!draft.trim()} onClick={() => void saveText(draft.trim(), draftComplete, 'manual')}>
                {t.act.save}
              </button>
              <button className="btn ghost" onClick={() => setEdit('none')}>
                {t.act.cancel}
              </button>
            </div>
          </section>
        )}
        {edit === 'ocr' && <LabelOcr onConfirm={(text, complete, info) => void saveText(text, complete, 'ocr', info)} onCancel={() => setEdit('none')} />}
        {edit === 'log' && (
          <section className="card">
            <h2>{t.journal.consumptionTitle}</h2>
            <p className="small muted">{t.journal.privacy}</p>
            <div className="row">
              <div className="field">
                <label htmlFor="log-qty">{t.journal.quantity}</label>
                <input id="log-qty" type="text" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} style={{ width: 90 }} />
              </div>
              <div className="field">
                <label htmlFor="log-unit">{t.journal.unit}</label>
                <select id="log-unit" value={unit} onChange={(e) => setUnit(e.target.value as ConsumptionEntry['unit'])}>
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {t.journal.units[u]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="log-meal">{t.journal.meal}</label>
                <select id="log-meal" value={meal} onChange={(e) => setMeal(e.target.value as ConsumptionEntry['meal'])}>
                  {MEALS.map((x) => (
                    <option key={x} value={x}>
                      {t.journal.meals[x]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="log-at">{t.journal.date}</label>
              <input id="log-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="log-note">{t.journal.note}</label>
              <input id="log-note" type="text" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <div className="row">
              <button className="btn primary" onClick={() => void saveLog()}>
                {t.act.save}
              </button>
              <button className="btn ghost" onClick={() => setEdit('none')}>
                {t.act.cancel}
              </button>
            </div>
          </section>
        )}

        <section className="section">
          <h2>{t.act.alternatives}</h2>
          {alternatives.length ? (
            <ul className="scan-list">
              {alternatives.map(({ o, v }) => (
                <li key={o.id}>
                  <Link className="scan-item" to={`/scan/p/${encodeURIComponent(o.id)}`}>
                    <span>
                      <strong>{o.name}</strong>
                      {o.brand && <span className="small muted"> · {o.brand}</span>}
                    </span>
                    <VerdictBadge verdict={v} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="small muted">{t.act.noAlternatives}</p>
          )}
        </section>

        <section className="section scan-details">
          <h2>{t.result.details}</h2>
          <dl>
            {p.barcode && (
              <>
                <dt>{t.result.barcode}</dt>
                <dd>
                  {p.barcode} {p.barcodeFormat && <span className="muted">({p.barcodeFormat})</span>}
                </dd>
              </>
            )}
            {p.quantity && (
              <>
                <dt>{t.result.quantity}</dt>
                <dd>{p.quantity}</dd>
              </>
            )}
            {p.categories.length > 0 && (
              <>
                <dt>{t.result.category}</dt>
                <dd>{tagLabel(p.categories[p.categories.length - 1])}</dd>
              </>
            )}
            <dt>{t.result.source}</dt>
            <dd>
              {providerName}
              {p.sourceUrl && (
                <>
                  {' · '}
                  <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer">
                    {t.result.viewSource}
                  </a>
                </>
              )}
              <br />
              <span className="small muted">
                {t.result.retrieved(dateFmt(p.retrievedAt))}
                {p.providerModified ? ` · ${t.result.modified(dateFmt(p.providerModified))}` : ''} · {t.result.analysed(a.engineVersion)}
              </span>
            </dd>
          </dl>
          {p.provider === 'off' && <p className="small muted">{t.result.offNote}</p>}
          {categoryFood && (
            <p className="small muted">
              {t.notes.guide} {pt ? ingredientName(categoryFood.id) : categoryFood.name}
              {categoryFood.sources?.length ? ` · ${categoryFood.sources.map((s) => SOURCE_BY_ID.get(s)?.org ?? s).join(', ')}` : ''}
            </p>
          )}
          <p className="small muted">{t.result.disclaimer}</p>
        </section>
      </article>
    </>
  );
}

export default ProductPage;
