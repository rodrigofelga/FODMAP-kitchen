import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { RECIPES } from '../data/recipes';
import { mustResolve, type ResolvedIngredient } from '../lib/ingredients';
import { isMinorIngredient, matchRecipes, PANTRY_BASICS, type MatchResult } from '../lib/matcher';
import { kitchenId, recipesHelped, recogniseAll, searchIngredients, splitIngredients, type Recognised } from '../lib/kitchen';
import { addMissingToList, addRecipeToPlan } from '../lib/kitchenActions';
import { useStore } from '../lib/store';
import { IconSearch } from '../components/Icons';
import { FavButton, RecipeImage, VerdictBadge } from '../components/RecipeBits';
import { useI18n } from '../i18n/context';
import { compareText, getLang, type Lang } from '../i18n/core';
import { recipeTitle } from '../i18n/content';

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
  const { recipe, evaluation: ev } = m;
  const { m: msg } = useI18n();
  const { updateProfile } = useStore();
  const t = msg.matcher;
  const [note, setNote] = useState<string | null>(null);
  const title = recipeTitle(recipe);
  const meal = msg.meals[recipe.meal].toLowerCase();
  const planName = msg.planner.defaultPlanName;
  const subs = m.covered.filter((c) => c.kind !== 'exact');

  const plan = () =>
    updateProfile((p) => {
      const r = addRecipeToPlan(p, recipe, planName);
      setNote(r.result === 'full' ? t.weekFull(meal) : 'day' in r.result ? t.plannedOn(msg.days[r.result.day], meal) : t.alreadyPlanned(msg.days[r.result.already], meal));
      return r.profile;
    });
  const shop = () =>
    updateProfile((p) => {
      const r = addMissingToList(p, recipe, m.missingIds, planName);
      setNote(t.addedToList(r.added, r.existing));
      return r.profile;
    });

  return (
    <article className="card kcard" style={{ display: 'grid', gap: 10, position: 'relative' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '104px 1fr', gap: 12, alignItems: 'start' }}>
        <Link to={`/recipes/${recipe.id}`} style={{ borderRadius: 10, overflow: 'hidden' }} tabIndex={-1} aria-hidden="true">
          <RecipeImage recipe={recipe} sizes="104px" />
        </Link>
        <div style={{ minWidth: 0, paddingRight: 36 }}>
          <span className="small muted">{msg.meals[recipe.meal]}</span>
          <h3 style={{ margin: '2px 0 4px' }}>
            <Link to={`/recipes/${recipe.id}`} style={{ color: 'inherit' }}>
              {title}
            </Link>
          </h3>
          <p className="small muted" style={{ margin: '0 0 6px' }}>
            {[t.prep(recipe.prepMinutes), recipe.cookMinutes ? t.cook(recipe.cookMinutes) : '', t.serves(recipe.servings)].filter(Boolean).join(' · ')}
          </p>
          <div className="row">
            <VerdictBadge verdict={ev.verdict} />
            <span className="small" title={t.matchNote}>
              <strong>{m.missing.length === 0 ? t.haveAll : t.missingCount(m.missing.length)}</strong> · {t.match(Math.round(m.coverage * 100))}
            </span>
          </div>
        </div>
      </div>
      <FavButton id={recipe.id} title={title} />
      <div className="meter" role="img" aria-label={`${t.match(Math.round(m.coverage * 100))}. ${t.matchNote}`}>
        <span style={{ width: `${Math.round(m.coverage * 100)}%` }} />
      </div>
      <div className="small" style={{ display: 'grid', gap: 4 }}>
        {m.covered.length > 0 && (
          <p style={{ margin: 0 }}>
            <strong>{t.youHave}</strong> {[...new Set(m.covered.map((c) => (c.kind === 'exact' ? c.name : c.viaName)))].join(', ')}
          </p>
        )}
        {m.missing.length > 0 && (
          <p style={{ margin: 0 }}>
            <strong>{t.missing}</strong> {m.missing.join(', ')}
          </p>
        )}
        {subs.map((c) => (
          <p key={c.id} style={{ margin: 0 }} className="muted">
            ↺ {c.kind === 'variant' ? t.variant(c.viaName, c.name) : t.using(c.viaName, c.name)}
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
          {[...ev.reasons, ...ev.qualifies, ...ev.checks, ...ev.conditional].map((x) => (
            <li key={x}>{x}</li>
          ))}
          {ev.omit.length > 0 && <li>{t.leaveOut(ev.omit.join(', '))}</li>}
        </ul>
      </details>
      {ev.verdict !== 'excluded' && (
        <div className="row">
          <Link to={`/recipes/${recipe.id}`} className="btn small">
            {t.view}
          </Link>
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
/** What the last Add put in the kitchen, for the confirmation line (and to change a defaulted choice). */
interface AddedNote {
  ids: string[];
  defaulted: { input: string; id: string; alternatives: string[] }[];
}

export function MatcherPage() {
  const { profile, updateProfile } = useStore();
  const { m: msg } = useI18n();
  const t = msg.matcher;
  const [text, setText] = useState('');
  const [pending, setPending] = useState<Pending[]>([]);
  const [confirmClear, setConfirmClear] = useState(false);
  const [showBrowse, setShowBrowse] = useState(false);
  const resultsRef = useRef<HTMLHeadingElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const assumeBasics = profile.kitchenBasics !== false;

  // One chip per food, whatever id an older version stored.
  const kitchen = useMemo(() => [...new Set(profile.pantrySelection.map(kitchenId))], [profile.pantrySelection]);
  const selected = useMemo(() => new Set(kitchen), [kitchen]);
  const groups = useMemo(() => matchRecipes(RECIPES, selected, profile.prefs, assumeBasics, profile.favourites), [selected, profile.prefs, assumeBasics, profile.favourites]);
  const total = groups.ready.length + groups.almost.length + groups.other.length;

  const addIds = (ids: string[]) =>
    updateProfile((p) => {
      const cur = p.pantrySelection.map(kitchenId);
      const next = [...cur, ...ids.map(kitchenId).filter((id) => !cur.includes(id))];
      return { ...p, pantrySelection: [...new Set(next)] };
    });
  const removeId = (id: string) => updateProfile((p) => ({ ...p, pantrySelection: p.pantrySelection.filter((x) => kitchenId(x) !== id) }));

  const single = text.trim() && splitIngredients(text).length === 1 && !/[,;\n]/.test(text) ? text.trim() : '';
  const hits = useMemo(() => (single.length >= 2 ? searchIngredients(single, 10) : []), [single]);

  const [addedNote, setAddedNote] = useState<AddedNote | null>(null);
  const [changing, setChanging] = useState<string | null>(null);

  const scrollToResults = () =>
    requestAnimationFrame(() => {
      resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      resultsRef.current?.focus({ preventScroll: true });
    });

  /** Recognised ingredients go straight into the kitchen; only real questions and unknown words wait for the user. */
  const process = (raw: string) => {
    const found = recogniseAll(raw);
    if (!found.length) return;
    const ok = found.filter((f): f is Extract<Recognised, { kind: 'recognised' }> => f.kind === 'recognised');
    const open = found.filter((f): f is Exclude<Recognised, { kind: 'recognised' }> => f.kind !== 'recognised');
    if (ok.length) {
      addIds(ok.map((f) => f.id));
      setAddedNote({
        ids: [...new Set(ok.map((f) => f.id))],
        defaulted: ok.filter((f) => f.alternatives).map((f) => ({ input: f.input, id: f.id, alternatives: f.alternatives! })),
      });
      setChanging(null);
    }
    setPending((prev) => [...prev.filter((x) => !found.some((f) => f.input.toLowerCase() === x.input.toLowerCase())), ...open.map((f) => ({ ...f, key: ++pendingKey }))]);
    setText('');
    if (!open.length && ok.length) scrollToResults();
  };

  const drop = (key: number) => setPending((prev) => prev.filter((p) => p.key !== key));
  const choose = (key: number, id: string) => {
    addIds([id]);
    drop(key);
  };
  const editPending = (p: Pending) => {
    drop(p.key);
    setText(p.input);
    inputRef.current?.focus();
  };
  /** Swaps a defaulted choice ("Chicken" → breast) for another option. */
  const swap = (from: string, to: string) => {
    if (from !== to)
      updateProfile((p) => {
        const cur = p.pantrySelection.map(kitchenId).filter((x) => x !== from);
        return { ...p, pantrySelection: [...new Set([...cur, to])] };
      });
    setAddedNote((n) => n && { ids: n.ids.map((x) => (x === from ? to : x)), defaulted: n.defaulted.map((d) => (d.id === from ? { ...d, id: to } : d)) });
    setChanging(null);
  };

  const find = () => {
    if (text.trim()) process(text);
    else if (!kitchen.length) inputRef.current?.focus();
    else scrollToResults();
  };

  const basicsNames = [...new Set(PANTRY_BASICS.map(name))].join(', ');
  const onlyMinor = kitchen.every(isMinorIngredient);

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

        {addedNote && (
          <div className="notice info" role="status" style={{ display: 'grid', gap: 6 }}>
            <span>
              <span aria-hidden="true">✓ </span>
              {t.added(addedNote.ids.map(name).join(', '))}
            </span>
            {addedNote.defaulted.map((d) => (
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
                updateProfile((p) => ({ ...p, pantrySelection: [] }));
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
        {kitchen.length ? (
          <ul className="kitchen-chips" aria-label={t.step2(kitchen.length)}>
            {kitchen.map((id) => (
              <li key={id}>
                <span className="kchip">
                  <Dot id={id} />
                  {name(id)}
                  <button type="button" aria-label={t.remove(name(id))} onClick={() => removeId(id)}>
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
            <small>{assumeBasics ? t.basicsList(basicsNames) : t.basicsOff}</small>
          </span>
        </label>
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
              <button
                type="button"
                className="btn small"
                onClick={() => process(t.exampleText)}
              >
                {t.tryExample}
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="small" role="status">
              {t.summary(groups.ready.length, groups.almost.length, groups.other.length)}
            </p>
            {total === 0 && (
              <p className="notice">{groups.excluded.length ? t.allExcluded(groups.excluded.length) : onlyMinor ? t.onlyBasics : t.noRelated}</p>
            )}
            {total > 0 && groups.ready.length === 0 && <p className="muted small">{t.noneReady}</p>}
            <Group id="ready-h" title={t.readyTitle(groups.ready.length)} body={t.readyBody} items={groups.ready} initial={12} />
            <Group id="almost-h" title={t.almostTitle(groups.almost.length)} body={t.almostBody} items={groups.almost} initial={8} />
            <Group id="other-h" title={t.otherTitle(groups.other.length)} body={t.otherBody} items={groups.other} initial={groups.ready.length + groups.almost.length ? 4 : 8} />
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
                      onClick={() => (selected.has(f.id) ? removeId(f.id) : addIds([f.id]))}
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
