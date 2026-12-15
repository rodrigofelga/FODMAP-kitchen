import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { RECIPES } from '../data/recipes';
import { mustResolve, type ResolvedIngredient } from '../lib/ingredients';
import { assumedBasics, BASIC_CANDIDATES, isMinorIngredient, matchRecipes, type MatchResult } from '../lib/matcher';
import { kitchenId, recipesHelped, recogniseAll, searchIngredients, splitIngredients, type Recognised } from '../lib/kitchen';
import { addMissingToList, addRecipeToPlan, addToKitchen, kitchenOf, removeFromKitchen, swapInKitchen } from '../lib/kitchenActions';
import { baseId } from '../lib/adapt';
import { useStore } from '../lib/store';
import { IconSearch } from '../components/Icons';
import { FavButton, RecipeImage, VerdictBadge } from '../components/RecipeBits';
import { useI18n } from '../i18n/context';
import { compareText, getLang, type Lang } from '../i18n/core';
import { adaptationNotes, recipeTitle } from '../i18n/content';

/** Every ingredient used by at least one recipe (one entry per food), grouped for browsing in each language. */
const PICKABLE_IDS = [...new Set(RECIPES.flatMap((r) => r.ingredients.map((i) => kitchenId(i.id))))];
const pickableCache = new Map<Lang, ResolvedIngredient[]>();
function pickable(): ResolvedIngredient[] {
  const lang = getLang();
  let list = pickableCache.get(lang);
  if (!list) {
    list = PICKABLE_IDS.map(mustResolve).sort((a, b) => compareText(a.group, b.group) || compareText(a.name, b.name));
    pickableCache.set(lang, list);
  }
  return list;
}

function Dot({ id }: { id: string }) {
  const { m } = useI18n();
  const s = mustResolve(id).status;
  return (
    <>
      <span className={`dot ${s}`} aria-hidden="true" />
      {s === 'limit' && <span className="sr-only">{m.matcher.srLimit}</span>}
      {s === 'avoid' && <span className="sr-only">{m.matcher.srAvoid}</span>}
      {s === 'unlisted' && <span className="sr-only">{m.matcher.srUnlisted}</span>}
    </>
  );
}

const name = (id: string) => mustResolve(id).name;

// ---------- Result card ----------

function ResultCard({ m }: { m: MatchResult }) {
  const { recipe, shown, evaluation: ev } = m;
  const { m: msg } = useI18n();
  const { profile, updateProfile } = useStore();
  const t = msg.matcher;
  const [note, setNote] = useState<string | null>(null);
  const title = recipeTitle(recipe);
  const meal = msg.meals[recipe.meal].toLowerCase();
  const planName = msg.planner.defaultPlanName;
  const adapted = !!shown.adaptation;
  const changes = adaptationNotes(shown);
  const variants = m.covered.filter((c) => c.kind === 'variant' && !c.assumed);
  const fromKitchen = m.covered.filter((c) => !c.assumed);
  const basics = m.covered.filter((c) => c.assumed).length;

  // The message describes the change made to the current profile; the update itself is applied to the latest stored profile.
  const plan = () => {
    const r = addRecipeToPlan(profile, shown, planName).result;
    updateProfile((p) => addRecipeToPlan(p, shown, planName).profile);
    setNote(r === 'full' ? t.weekFull(meal) : 'day' in r ? t.plannedOn(msg.days[r.day], meal) : t.alreadyPlanned(msg.days[r.already], meal));
  };
  const shop = () => {
    const r = addMissingToList(profile, recipe, m.missingIds, planName);
    updateProfile((p) => addMissingToList(p, recipe, m.missingIds, planName).profile);
    setNote(t.addedToList(r.added, r.existing));
  };

  return (
    <article className="card kcard" style={{ display: 'grid', gap: 10, position: 'relative' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '104px 1fr', gap: 12, alignItems: 'start' }}>
        <Link to={`/recipes/${shown.id}`} style={{ borderRadius: 10, overflow: 'hidden' }} tabIndex={-1} aria-hidden="true">
          <RecipeImage recipe={recipe} sizes="104px" compact />
        </Link>
        <div style={{ minWidth: 0, paddingRight: 36 }}>
          <span className="small muted">{msg.meals[recipe.meal]}</span>
          <h3 style={{ margin: '2px 0 4px' }}>
            <Link to={`/recipes/${shown.id}`} style={{ color: 'inherit' }}>
              {title}
            </Link>
          </h3>
          <p className="small muted" style={{ margin: '0 0 6px' }}>
            {[t.prep(recipe.prepMinutes), recipe.cookMinutes ? t.cook(recipe.cookMinutes) : '', t.serves(recipe.servings)].filter(Boolean).join(' · ')}
          </p>
          <div className="row">
            {adapted && <span className="badge adapted">{t.adaptedBadge}</span>}
            <VerdictBadge verdict={ev.verdict} />
            {m.missing.length > 0 && <strong className="small">{t.missingCount(m.missing.length)}</strong>}
          </div>
        </div>
      </div>
      <FavButton id={baseId(recipe)} title={title} />
      <div className="small" title={t.matchNote}>
        <span>
          {t.essentials(m.essentialHave, m.essentialTotal)}
          {basics ? t.basicsCount(basics) : ''}
        </span>
        <div className="meter" role="img" aria-label={`${t.essentials(m.essentialHave, m.essentialTotal)}. ${t.matchNote}`} style={{ marginTop: 4 }}>
          <span style={{ width: `${Math.round(m.coverage * 100)}%` }} />
        </div>
      </div>
      <div className="small" style={{ display: 'grid', gap: 4 }}>
        {fromKitchen.length > 0 && (
          <p style={{ margin: 0 }}>
            <strong>{t.youHave}</strong> {[...new Set(fromKitchen.map((c) => c.viaName))].join(', ')}
          </p>
        )}
        {m.missing.length > 0 && (
          <p style={{ margin: 0 }}>
            <strong>{t.missing}</strong> {m.missing.join(', ')}
          </p>
        )}
        {adapted && changes.length > 0 && (
          <div className="notice info" style={{ margin: 0, padding: '6px 10px' }}>
            <strong>{t.changes}</strong>
            <ul style={{ margin: '2px 0 0', paddingLeft: '1.2em' }}>
              {changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        )}
        {!adapted && m.omitted.length > 0 && (
          <p style={{ margin: 0 }} className="muted">
            {t.leaveOut(m.omitted.map((o) => o.name).join(', '))}
          </p>
        )}
        {variants.map((c) => (
          <p key={c.id} style={{ margin: 0 }} className="muted">
            ↺ {t.variant(c.viaName, c.name)}
          </p>
        ))}
        {!adapted &&
          m.substitutions.map((c) => (
            <p key={c.id} style={{ margin: 0 }} className="muted">
              ↺ {t.using(c.viaName, c.name)}
            </p>
          ))}
        {m.notSubstitutes.map((n) => (
          <p key={n.have + n.need} style={{ margin: 0 }}>
            ⚠ {t.notSubstitute(n.have, n.need)}
          </p>
        ))}
        {m.assumed.length > 0 && (
          <p style={{ margin: 0 }} className="muted">
            {t.assumed} {m.assumed.join(', ')}
          </p>
        )}
        {m.optionalMissing.length > 0 && (
          <p style={{ margin: 0 }} className="muted">
            {t.optionalMissing} {m.optionalMissing.join(', ')}
          </p>
        )}
      </div>
      <details>
        <summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>
          {ev.verdict === 'excluded' ? t.whyExcluded : t.whyQualifies}
        </summary>
        <ul className="small" style={{ margin: '6px 0 0', paddingLeft: '1.2em' }}>
          {adapted && <li>{msg.adapt.reassessed}</li>}
          {[...ev.reasons, ...ev.qualifies, ...ev.checks, ...ev.conditional].map((x) => (
            <li key={x}>{x}</li>
          ))}
          {ev.omit.length > 0 && <li>{t.leaveOut(ev.omit.join(', '))}</li>}
        </ul>
      </details>
      {ev.verdict !== 'excluded' && (
        <div className="row">
          <Link to={`/recipes/${shown.id}`} className="btn small">
            {adapted ? t.viewAdapted : t.view}
          </Link>
          {adapted && (
            <Link to={`/recipes/${recipe.id}`} className="btn small ghost">
              {t.viewOriginal}
            </Link>
          )}
          <button type="button" className="btn small" onClick={plan}>
            {t.addPlan}
          </button>
          {m.missingIds.length > 0 && (
            <button type="button" className="btn small" onClick={shop}>
              {t.addMissing(m.missingIds.length)}
            </button>
          )}
        </div>
      )}
      {note && (
        <p className="small" role="status" style={{ margin: 0 }}>
          {note}{' '}
          <Link to="/planner">{t.openPlanner}</Link>
        </p>
      )}
    </article>
  );
}

function Group({ id, title, body, items, initial }: { id: string; title: string; body: string; items: MatchResult[]; initial: number }) {
  const { m } = useI18n();
  const [shown, setShown] = useState(initial);
  if (!items.length) return null;
  return (
    <section className="section" aria-labelledby={id}>
      <h3 id={id} style={{ marginBottom: 2 }}>
        {title}
      </h3>
      <p className="small muted" style={{ marginTop: 0 }}>
        {body}
      </p>
      <div className="grid">
        {items.slice(0, shown).map((r) => (
          <ResultCard key={r.recipe.id} m={r} />
        ))}
      </div>
      {items.length > shown && (
        <button type="button" className="btn small" style={{ marginTop: 12 }} onClick={() => setShown(items.length)}>
          {m.matcher.showMore(items.length - shown)}
        </button>
      )}
    </section>
  );
}

// ---------- Page ----------

type Pending = Exclude<Recognised, { kind: 'recognised' }> & { key: number };
let pendingKey = 0;

/**
 * What the last Add asked for. The confirmation is always rendered against the stored kitchen, so it can
 * only name ingredients that are in it right now: it never claims something that is not there.
 */
interface AddedNote {
  ids: string[];
  already: string[];
  defaulted: { input: string; id: string; alternatives: string[] }[];
  prepared: { input: string; id: string }[];
}

export function MatcherPage() {
  const { profile, updateProfile } = useStore();
  const { m: msg } = useI18n();
  const t = msg.matcher;
  const [text, setText] = useState('');
  const [pending, setPending] = useState<Pending[]>([]);
  const [confirmClear, setConfirmClear] = useState(false);
  const [showBrowse, setShowBrowse] = useState(false);
  const [addedNote, setAddedNote] = useState<AddedNote | null>(null);
  const [changing, setChanging] = useState<string | null>(null);
  const [removed, setRemoved] = useState<string[] | null>(null);
  const resultsRef = useRef<HTMLHeadingElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const assumeBasics = profile.kitchenBasics !== false;
  const basics = useMemo(() => assumedBasics(profile), [profile]);
  const basicsKey = basics.join(',');

  // One chip per food, whatever id an older version stored. This is the single source for the chips,
  // the count, the confirmation line and the recipe calculations.
  const kitchen = useMemo(() => kitchenOf(profile), [profile]);
  const selected = useMemo(() => new Set(kitchen), [kitchen]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const groups = useMemo(() => matchRecipes(RECIPES, selected, profile.prefs, basics, profile.favourites), [selected, profile.prefs, basicsKey, profile.favourites]);
  const total = groups.ready.length + groups.adapted.length + groups.almost.length + groups.other.length;

  const addIds = (ids: string[]) => updateProfile((p) => addToKitchen(p, ids).profile);
  const removeIds = (ids: string[]) => {
    updateProfile((p) => removeFromKitchen(p, ids));
    setRemoved(ids.map(kitchenId));
  };
  const undoRemove = () => {
    if (removed) addIds(removed);
    setRemoved(null);
  };

  const single = text.trim() && splitIngredients(text).length === 1 && !/[,;\n]/.test(text) ? text.trim() : '';
  const hits = useMemo(() => (single.length >= 2 ? searchIngredients(single, 10) : []), [single]);

  const scrollToResults = () =>
    requestAnimationFrame(() => {
      resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      resultsRef.current?.focus({ preventScroll: true });
    });

  /** Recognised ingredients go straight into the kitchen (one atomic update); only real questions and unknown words wait. */
  const process = (raw: string) => {
    const found = recogniseAll(raw);
    if (!found.length) return;
    const ok = found.filter((f): f is Extract<Recognised, { kind: 'recognised' }> => f.kind === 'recognised');
    const open = found.filter((f): f is Exclude<Recognised, { kind: 'recognised' }> => f.kind !== 'recognised');
    if (ok.length) {
      const ids = ok.map((f) => f.id);
      const preview = addToKitchen(profile, ids);
      addIds(ids);
      setAddedNote({
        ids: [...new Set(ids.map(kitchenId))],
        already: preview.already,
        defaulted: ok.filter((f) => f.alternatives).map((f) => ({ input: f.input, id: f.id, alternatives: f.alternatives! })),
        prepared: ok.filter((f) => f.prep).map((f) => ({ input: f.input, id: f.id })),
      });
      setChanging(null);
      setRemoved(null);
    }
    setPending((prev) => [...prev.filter((x) => !found.some((f) => f.input.toLowerCase() === x.input.toLowerCase())), ...open.map((f) => ({ ...f, key: ++pendingKey }))]);
    setText('');
    if (!open.length && ok.length) scrollToResults();
  };

  const drop = (key: number) => setPending((prev) => prev.filter((p) => p.key !== key));
  const choose = (key: number, id: string) => {
    addIds([id]);
    setAddedNote((n) => ({ ids: [...new Set([...(n?.ids ?? []), kitchenId(id)])], already: n?.already ?? [], defaulted: n?.defaulted ?? [], prepared: n?.prepared ?? [] }));
    drop(key);
  };
  const editPending = (p: Pending) => {
    drop(p.key);
    setText(p.input);
    inputRef.current?.focus();
  };
  /** Swaps a defaulted choice ("Chicken" → breast) for another option, in place. */
  const swap = (from: string, to: string) => {
    if (from !== to) updateProfile((p) => swapInKitchen(p, from, to));
    setAddedNote((n) => n && { ...n, ids: n.ids.map((x) => (x === from ? to : x)), defaulted: n.defaulted.map((d) => (d.id === from ? { ...d, id: to } : d)) });
    setChanging(null);
  };

  const find = () => {
    if (text.trim()) process(text);
    else if (!kitchen.length) inputRef.current?.focus();
    else scrollToResults();
  };

  const toggleBasic = (id: string) =>
    updateProfile((p) => {
      const cur = assumedBasics({ ...p, kitchenBasics: true });
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      return { ...p, kitchenBasicsList: BASIC_CANDIDATES.filter((x) => next.includes(x)) };
    });

  // The confirmation only names what is in the kitchen now.
  const committed = addedNote ? addedNote.ids.filter((id) => selected.has(id)) : [];
  const onlyMinor = kitchen.every(isMinorIngredient);
  const intro = groups.ready.length ? null : groups.adapted.length ? t.noneReadyAdapted : total ? t.noneReady : null;

  return (
    <>
      <div className="page-head">
        <h1>{t.title}</h1>
        <p>{t.intro}</p>
      </div>

      <section className="card" aria-labelledby="have-h" style={{ display: 'grid', gap: 10 }}>
        <h2 id="have-h" style={{ fontSize: '1.1rem', margin: 0 }}>
          {t.step1}
        </h2>
        <form
          className="row"
          style={{ alignItems: 'stretch', flexWrap: 'nowrap' }}
          onSubmit={(e) => {
            e.preventDefault();
            process(text);
          }}
        >
          <label className="search" style={{ boxShadow: 'none', flex: 1, alignItems: 'flex-start', paddingTop: 2 }}>
            <IconSearch />
            <span className="sr-only">{t.inputLabel}</span>
            <textarea
              ref={inputRef}
              className="kitchen-input"
              rows={1}
              value={text}
              placeholder={t.inputPlaceholder}
              enterKeyHint="done"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  process(text);
                }
              }}
            />
          </label>
          <button type="submit" className="btn primary" disabled={!text.trim()}>
            {t.add}
          </button>
        </form>
        <p className="small muted" style={{ margin: 0 }}>
          {t.inputHint}
        </p>

        {single.length >= 2 && (
          <div aria-label={t.suggestionsLabel(single)} role="group">
            {hits.length === 0 ? (
              <p className="small">{t.noSuggestions(single)}</p>
            ) : (
              <div className="pickgrid">
                {hits.map((h, i) => (
                  <span key={h.id} style={{ display: 'contents' }}>
                    {h.related && (i === 0 || !hits[i - 1].related) && (
                      <span className="small muted" style={{ flexBasis: '100%', fontWeight: 700, marginTop: 4 }}>
                        {t.related}
                      </span>
                    )}
                    <button
                      type="button"
                      className="pick suggest"
                      aria-pressed={selected.has(h.id)}
                      onClick={() => {
                        addIds([h.id]);
                        setAddedNote({ ids: [h.id], already: selected.has(h.id) ? [h.id] : [], defaulted: [], prepared: [] });
                        setText('');
                      }}
                    >
                      <Dot id={h.id} />
                      {name(h.id)}
                      <span className="small muted">· {selected.has(h.id) ? t.already : t.inRecipes(recipesHelped(h.id))}</span>
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {addedNote && (committed.length > 0 || addedNote.already.length > 0) && (
          <div className="notice info" role="status" style={{ display: 'grid', gap: 6 }}>
            {committed.filter((id) => !addedNote.already.includes(id)).length > 0 && (
              <span>
                <span aria-hidden="true">✓ </span>
                {t.added(committed.filter((id) => !addedNote.already.includes(id)).map(name).join(', '))}
              </span>
            )}
            {addedNote.already.filter((id) => selected.has(id)).length > 0 && <span className="small">{t.alreadyHad(addedNote.already.filter((id) => selected.has(id)).map(name).join(', '))}</span>}
            {addedNote.prepared
              .filter((p) => selected.has(p.id))
              .map((p) => (
                <span key={p.input} className="small">
                  {t.prepNote(p.input, name(p.id))}
                </span>
              ))}
            {addedNote.defaulted
              .filter((d) => selected.has(d.id))
              .map((d) => (
                <div key={d.input} style={{ display: 'grid', gap: 6 }}>
                  <span className="small">
                    {t.countedAs(d.input, name(d.id))}{' '}
                    <button type="button" className="btn small ghost" aria-expanded={changing === d.input} onClick={() => setChanging(changing === d.input ? null : d.input)}>
                      {t.change}
                    </button>
                  </span>
                  {changing === d.input && (
                    <div className="pickgrid">
                      {d.alternatives.map((id) => (
                        <button key={id} type="button" className="pick" aria-pressed={d.id === id} onClick={() => swap(d.id, id)}>
                          <Dot id={id} />
                          {name(id)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
          </div>
        )}

        {pending.length > 0 && (
          <div className="notice info" role="region" aria-labelledby="review-h" style={{ display: 'grid', gap: 8 }}>
            <strong id="review-h">{t.reviewTitle}</strong>
            <span className="small">{t.pendingNote}</span>
            <ul className="review" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
              {pending.map((p) => (
                <li key={p.key} className="review-row">
                  {p.kind === 'ambiguous' && (
                    <div style={{ display: 'grid', gap: 6 }}>
                      <div className="row">
                        <span aria-hidden="true">?</span>
                        <strong>{t.choose(p.input)}</strong>
                        <button type="button" className="btn small ghost" aria-label={t.remove(p.input)} onClick={() => drop(p.key)}>
                          ✕
                        </button>
                      </div>
                      <div className="pickgrid">
                        {p.options.map((id) => (
                          <button key={id} type="button" className="pick" onClick={() => choose(p.key, id)}>
                            <Dot id={id} />
                            {name(id)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {p.kind === 'unknown' && (
                    <div style={{ display: 'grid', gap: 6 }}>
                      <div className="row">
                        <span aria-hidden="true">!</span>
                        <strong>{t.unknown(p.input)}</strong>
                        <button type="button" className="btn small ghost" onClick={() => editPending(p)}>
                          {t.edit}
                        </button>
                        <button type="button" className="btn small ghost" aria-label={t.remove(p.input)} onClick={() => drop(p.key)}>
                          ✕
                        </button>
                      </div>
                      {p.suggestions.length ? (
                        <div className="pickgrid">
                          <span className="small muted">{t.didYouMean}</span>
                          {p.suggestions.map((id) => (
                            <button key={id} type="button" className="pick" onClick={() => choose(p.key, id)}>
                              <Dot id={id} />
                              {name(id)}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="small muted">{t.noIdea}</span>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="section-head" style={{ marginTop: 6, marginBottom: 0 }}>
          <h2 style={{ fontSize: '1.1rem' }}>{t.step2(kitchen.length)}</h2>
          {kitchen.length > 0 && !confirmClear && (
            <button type="button" className="btn small ghost" onClick={() => setConfirmClear(true)}>
              {t.clearAll}
            </button>
          )}
        </div>
        {confirmClear && (
          <div className="notice warn row" role="alertdialog" aria-label={t.clearConfirm(kitchen.length)}>
            <span>{t.clearConfirm(kitchen.length)}</span>
            <button
              type="button"
              className="btn small danger"
              onClick={() => {
                removeIds(kitchen);
                setConfirmClear(false);
              }}
            >
              {t.clearYes}
            </button>
            <button type="button" className="btn small ghost" onClick={() => setConfirmClear(false)}>
              {t.cancel}
            </button>
          </div>
        )}
        {removed && removed.length > 0 && (
          <div className="notice row" role="status">
            <span>{t.removed(removed.map(name).join(', '))}</span>
            <button type="button" className="btn small" onClick={undoRemove}>
              {t.undo}
            </button>
          </div>
        )}
        {kitchen.length ? (
          <ul className="kitchen-chips" aria-label={t.step2(kitchen.length)}>
            {kitchen.map((id) => (
              <li key={id}>
                <span className="kchip">
                  <Dot id={id} />
                  {name(id)}
                  <button type="button" aria-label={t.remove(name(id))} onClick={() => removeIds([id])}>
                    ✕
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>
            {t.emptyKitchen}
          </p>
        )}
        <label className="toggle" style={{ borderTop: 0 }}>
          <input type="checkbox" checked={assumeBasics} onChange={(e) => updateProfile((p) => ({ ...p, kitchenBasics: e.target.checked }))} />
          <span>
            {t.basics}
            <small>{assumeBasics ? t.basicsList(basics.map(name).join(', ') || '—') : t.basicsOff}</small>
          </span>
        </label>
        {assumeBasics && (
          <div className="pickgrid" role="group" aria-label={t.basicsChoose}>
            <span className="small muted">{t.basicsChoose}</span>
            {BASIC_CANDIDATES.map((id) => (
              <button key={id} type="button" className="pick" aria-pressed={basics.includes(id)} onClick={() => toggleBasic(id)}>
                {name(id)}
              </button>
            ))}
          </div>
        )}
        <button type="button" className="btn primary" style={{ width: '100%' }} onClick={find}>
          {kitchen.length && !text.trim() ? t.seeRecipes(total) : t.find}
        </button>
        <p className="small muted" style={{ margin: 0 }}>
          <span className="dot eat" style={{ display: 'inline-block' }} />
          {t.legendEat}
          <span className="dot limit" style={{ display: 'inline-block' }} />
          {t.legendLimit}
          <span className="dot avoid" style={{ display: 'inline-block' }} />
          {t.legendAvoid}
          <span className="dot unlisted" style={{ display: 'inline-block' }} />
          {t.legendUnlisted}
        </p>
      </section>

      <section className="section" aria-labelledby="results-h">
        <h2 id="results-h" ref={resultsRef} tabIndex={-1} style={{ scrollMarginTop: 72, outline: 'none' }}>
          {t.step3}
        </h2>
        {kitchen.length === 0 ? (
          <div className="card" style={{ display: 'grid', gap: 8 }}>
            <strong>{t.startTitle}</strong>
            <p className="small" style={{ margin: 0 }}>
              {t.startBody}
            </p>
            <div>
              <button type="button" className="btn small" onClick={() => process(t.exampleText)}>
                {t.tryExample}
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="small" role="status">
              {t.summary(groups.ready.length, groups.adapted.length, groups.almost.length, groups.other.length)}
            </p>
            {total === 0 && <p className="notice">{groups.excluded.length ? t.allExcluded(groups.excluded.length) : onlyMinor ? t.onlyBasics : t.noRelated}</p>}
            {intro && <p className="muted small">{intro}</p>}
            <Group id="ready-h" title={t.readyTitle(groups.ready.length)} body={t.readyBody} items={groups.ready} initial={8} />
            <Group id="adapted-h" title={t.adaptedTitle(groups.adapted.length)} body={t.adaptedBody} items={groups.adapted} initial={6} />
            <Group id="almost-h" title={t.almostTitle(groups.almost.length)} body={t.almostBody} items={groups.almost} initial={6} />
            <Group id="other-h" title={t.otherTitle(groups.other.length)} body={t.otherBody} items={groups.other} initial={groups.ready.length + groups.adapted.length + groups.almost.length ? 3 : 6} />
            {groups.excluded.length > 0 && (
              <details className="card section">
                <summary>{t.notRecommended(groups.excluded.length)}</summary>
                <p className="small muted">{t.notRecommendedBody}</p>
                <div className="grid">
                  {groups.excluded.map((r) => (
                    <ResultCard key={r.recipe.id} m={r} />
                  ))}
                </div>
              </details>
            )}
          </>
        )}
      </section>

      <details className="card section" open={showBrowse} onToggle={(e) => setShowBrowse((e.target as HTMLDetailsElement).open)}>
        <summary>{t.browse}</summary>
        {showBrowse &&
          [...new Set(pickable().map((f) => f.group))].map((g) => (
            <div key={g} style={{ margin: '10px 0' }}>
              <div className="small muted" style={{ fontWeight: 700, margin: '6px 0' }}>
                {g}
              </div>
              <div className="pickgrid">
                {pickable()
                  .filter((f) => f.group === g)
                  .map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className="pick"
                      aria-pressed={selected.has(f.id)}
                      onClick={() => (selected.has(f.id) ? removeIds([f.id]) : addIds([f.id]))}
                      title={f.status === 'limit' ? t.limitTitle : undefined}
                    >
                      <Dot id={f.id} />
                      {f.name}
                    </button>
                  ))}
              </div>
            </div>
          ))}
      </details>
    </>
  );
}

