import { afterEach, describe, expect, it } from 'vitest';
import { RECIPES, RECIPE_BY_ID } from '../../src/data/recipes';
import { ing, type Recipe } from '../../src/data/types';
import { DEFAULT_PREFERENCES, type Preferences } from '../../src/lib/analysis';
import { coverFor, kitchenId, recognise, recogniseAll, searchIngredients, splitIngredients } from '../../src/lib/kitchen';
import { addMissingToList, addRecipeToPlan } from '../../src/lib/kitchenActions';
import { matchRecipe, matchRecipes } from '../../src/lib/matcher';
import { defaultData, normalizeData } from '../../src/lib/appData';
import { liveItems } from '../../src/lib/listModel';
import { setLang } from '../../src/i18n/core';
import { recipeTitle } from '../../src/i18n/content';

// Regression tests for the physical iPhone findings in v1.1.2 (Ingredient Matcher → "What Can I Cook?").
const prefs = (over: Partial<Preferences> = {}): Preferences => ({ ...structuredClone(DEFAULT_PREFERENCES), ...over });
const ids = (rs: ReturnType<typeof recogniseAll>) => rs.map((r) => (r.kind === 'recognised' ? r.id : r.kind === 'ambiguous' ? `?${r.options[0]}` : `!${r.input}`));
const all = (g: ReturnType<typeof matchRecipes>) => [...g.ready, ...g.almost, ...g.other];

afterEach(() => setLang('en'));

describe('bulk ingredient entry', () => {
  it('"Chicken, salt, lime, paprika, rice" is five ingredients, all added at once (chicken as breast, changeable)', () => {
    const r = recogniseAll('Chicken, salt, lime, paprika, rice');
    expect(ids(r)).toEqual(['chicken-breast', 'salt', 'lime', 'paprika', 'rice-white']);
    const chicken = r[0];
    expect(chicken.kind === 'recognised' && chicken.alternatives).toEqual(['chicken-breast', 'chicken-thighs', 'chicken-legs', 'chicken-whole']);
  });
  it('"Frango, sal, limão, páprica, arroz" gives the same ingredients in Portuguese', () => {
    expect(ids(recogniseAll('Frango, sal, limão, páprica, arroz'))).toEqual(['chicken-breast', 'salt', 'lime', 'paprika', 'rice-white']);
  });
  it('only interchangeable families are defaulted; foods that differ still ask', () => {
    expect(recognise('oil').kind).toBe('recognised');
    for (const w of ['milk', 'yogurt', 'pepper', 'beef']) expect(recognise(w).kind).toBe('ambiguous');
  });
  it('mixed languages, semicolons, line breaks, case, accents and plurals', () => {
    expect(ids(recogniseAll('OVOS; Tomatoes\nbatatas\r\nlimões; Paprica; Basmati rice'))).toEqual(['eggs', 'tomatoes', 'potatoes-white', 'lime', 'paprika', 'rice-basmati']);
    expect(splitIngredients('• Rice\n- salt\n1. lime')).toEqual(['Rice', 'salt', 'lime']);
  });
  it('never silently drops an ingredient: unknown words come back with suggestions', () => {
    const r = recogniseAll('chiken, xyzzy, garlic oil');
    expect(r.map((x) => x.kind)).toEqual(['unknown', 'unknown', 'unknown']);
    expect(r[0].kind === 'unknown' && r[0].suggestions).toContain('chicken-breast');
    expect(r[1].kind === 'unknown' && r[1].suggestions).toEqual([]);
    expect(r[2].kind === 'unknown' && r[2].suggestions[0]).toBe('garlic-infused-oil');
  });
  it('the same ingredient typed twice is kept once', () => {
    expect(splitIngredients('rice, Rice, RICE , arroz')).toEqual(['rice', 'arroz']);
    expect(ids(recogniseAll('rice, arroz'))).toEqual(['rice-white', 'rice-white']); // one chip: the kitchen stores ids once
  });
  it('milk must be chosen: regular milk (AVOID) and lactose-free milk (EAT) are different foods', () => {
    const r = recognise('leite');
    expect(r.kind === 'ambiguous' && r.options).toEqual(['lactose-free-milk', 'milk-regular']);
  });
});

describe('ingredient search relevance and duplicates', () => {
  it('"Rice" lists rice and its varieties before rice flour, noodles, cakes and vinegar', () => {
    const hits = searchIngredients('Rice', 20);
    const order = hits.map((h) => h.id);
    for (const v of ['rice-white', 'rice-basmati', 'jasmine-rice', 'parboiled-rice', 'brown-rice']) expect(hits.find((h) => h.id === v)?.related).toBe(false);
    for (const r of ['rice-flour', 'rice-noodles', 'plain-rice-cakes', 'vinegar']) {
      expect(hits.find((h) => h.id === r)?.related).toBe(true);
      expect(order.indexOf(r)).toBeGreaterThan(order.indexOf('parboiled-rice'));
    }
    expect(order.slice(0, 2)).toEqual(['rice-white', 'rice-basmati']);
  });
  it('vinegar appears once (the legacy "vinegar-plain" record is the same food)', () => {
    for (const q of ['rice', 'vinegar', 'vinagre']) {
      const hits = searchIngredients(q, 40).map((h) => h.id);
      expect(new Set(hits).size).toBe(hits.length);
      expect(hits.filter((id) => id === 'vinegar' || id === 'vinegar-plain')).toEqual(['vinegar']);
    }
    expect(kitchenId('vinegar-plain')).toBe('vinegar');
    expect(coverFor('vinegar-plain', new Set(['vinegar']))?.kind).toBe('exact');
  });
});

describe('ingredient equivalence', () => {
  it('basmati rice covers a recipe asking for white rice (approved variant)', () => {
    expect(coverFor('rice-white', new Set(['rice-basmati']))).toEqual({ kind: 'variant', via: 'rice-basmati' });
    const m = matchRecipe(RECIPE_BY_ID.get('arroz-ovo-couve')!, new Set(['rice-basmati']), prefs(), true);
    expect(m.covered.map((c) => c.id)).toContain('rice-white');
  });
  it('rice flour, rice noodles, rice cakes and rice vinegar never stand in for rice', () => {
    for (const x of ['rice-flour', 'rice-noodles', 'plain-rice-cakes', 'vinegar', 'rice-milk']) expect(coverFor('rice-white', new Set([x]))).toBeNull();
  });
  it('chicken breast can stand in for another plain chicken cut; processed chicken cannot', () => {
    expect(coverFor('chicken-thighs', new Set(['chicken-breast']))).toEqual({ kind: 'substitute', via: 'chicken-breast' });
    for (const x of ['chicken-nuggets', 'breaded-chicken', 'chicken-marinated', 'rotisserie-chicken']) expect(coverFor('chicken-breast', new Set([x]))).toBeNull();
  });
  it('olive oil covers cooking oil; garlic-infused oil never covers garlic or oil', () => {
    expect(coverFor('canola-oil', new Set(['olive-oil']))?.kind).toBe('substitute');
    expect(coverFor('garlic', new Set(['garlic-infused-oil']))).toBeNull();
    expect(coverFor('canola-oil', new Set(['garlic-infused-oil']))).toBeNull();
  });
  it('regular milk never covers lactose-free milk', () => {
    expect(coverFor('lactose-free-milk', new Set(['milk-regular']))).toBeNull();
    expect(coverFor('lactose-free-yogurt', new Set(['yogurt-regular']))).toBeNull();
  });
  it('a stand-in is never classified worse than the ingredient it replaces (untested rice types are LIMIT)', () => {
    for (const x of ['wild-rice', 'black-rice', 'red-rice']) expect(coverFor('rice-white', new Set([x]))).toBeNull();
  });
});

describe('recipe recommendations from the real catalogue', () => {
  const kitchen = new Set(['chicken-breast', 'salt', 'lime', 'paprika', 'rice-white']);
  it('"Chicken, salt, lime, paprika, rice": the chicken-and-rice plate is ready with adaptations (sides left out, lime for lemon)', () => {
    const g = matchRecipes(RECIPES, kitchen, prefs(), true);
    expect(g.ready).toEqual([]);
    expect(g.adapted[0].recipe.id).toBe('prato-feito-frango-grelhado');
    const plate = g.adapted[0];
    expect(plate.missing).toEqual([]);
    expect(plate.omitted.map((o) => o.id)).toEqual(['carrots', 'spinach']);
    expect(plate.covered.find((c) => c.id === 'lemon')).toMatchObject({ kind: 'substitute', via: 'lime' });
    expect(plate.shown.adaptation).toBeTruthy();
    expect(g.other.length).toBeGreaterThan(5);
    // Every suggestion uses chicken or rice: lime, salt and paprika alone never make a recipe related.
    for (const m of all(g)) expect(m.covered.some((c) => ['chicken-breast', 'chicken-thighs', 'chicken-legs', 'rice-white', 'rice-basmati'].includes(c.id))).toBe(true);
  });
  it('a complete match is "ready" and listed first', () => {
    const g = matchRecipes(RECIPES, new Set(['eggs', 'butter', 'spinach', 'tomatoes']), prefs(), true);
    expect(g.ready[0].recipe.id).toBe('ovos-mexidos-espinafre-tomate');
    expect(g.ready[0].missing).toEqual([]);
  });
  it('a single ingredient (basmati rice) still gives suggestions, with what is missing', () => {
    const g = matchRecipes(RECIPES, new Set(['rice-basmati']), prefs(), true);
    expect(all(g).length).toBeGreaterThan(5);
    for (const m of all(g)) expect(m.missing.length).toBeGreaterThan(0);
  });
  it('seasonings alone give no suggestions', () => {
    expect(all(matchRecipes(RECIPES, new Set(['salt', 'paprika', 'lime']), prefs(), true))).toEqual([]);
  });
  it('optional ingredients are never counted as missing', () => {
    const r = RECIPES.find((x) => x.ingredients.some((i) => i.optional))!;
    const m = matchRecipe(r, new Set(r.ingredients.filter((i) => !i.optional).map((i) => i.id)), prefs(), false);
    expect(m.missing).toEqual([]);
    expect(m.optionalMissing.length).toBeGreaterThan(0);
  });
  it('the basics are assumed only when the option is on, and are listed as assumed', () => {
    const r = RECIPE_BY_ID.get('ovos-mexidos-espinafre-tomate')!;
    const sel = new Set(['eggs', 'butter', 'spinach', 'tomatoes']);
    expect(matchRecipe(r, sel, prefs(), true).assumed.length).toBeGreaterThan(0);
    expect(matchRecipe(r, sel, prefs(), false).missing.length).toBeGreaterThan(0);
  });
  it('recommendations are the same in both languages', () => {
    const run = () => {
      const g = matchRecipes(RECIPES, kitchen, prefs(), true);
      return [g.ready, g.almost, g.other].map((x) => x.map((m) => m.recipe.id));
    };
    const en = run();
    setLang('pt-BR');
    expect(run()).toEqual(en);
    expect(recipeTitle(RECIPE_BY_ID.get('prato-feito-frango-grelhado')!)).not.toBe('');
  });
});

describe('clinical safeguards in recommendations', () => {
  const garlicRice: Recipe = { id: 'test-garlic-rice', title: 'Garlic rice', meal: 'dinner', description: 't', servings: 2, prepMinutes: 1, cookMinutes: 1, brazilian: false, ingredients: [ing('rice-white', 200, 'g'), ing('garlic', 2, 'unit')], steps: ['x'], substitutions: [] };
  it('AVOID: a recipe with an AVOID food is never recommended during elimination, even when every ingredient is in the kitchen', () => {
    const g = matchRecipes([...RECIPES, garlicRice], new Set(['rice-white', 'garlic']), prefs(), true);
    expect(all(g).map((m) => m.recipe.id)).not.toContain('test-garlic-rice');
    expect(g.excluded.map((m) => m.recipe.id)).toContain('test-garlic-rice');
    expect(g.excluded.find((m) => m.recipe.id === 'test-garlic-rice')!.missing).toEqual([]);
  });
  it('LIMIT: portion restrictions stay attached to the recommendation', () => {
    const g = matchRecipes(RECIPES, new Set(['rice-white', 'lentils-canned']), prefs(), true);
    const m = all(g).find((x) => x.recipe.id === 'arroz-com-lentilha')!;
    expect(m.evaluation.verdict).toBe('check');
    expect(m.evaluation.checks.join(' ')).toMatch(/lentils/i);
  });
  it('LIMIT foods are hidden when the user chose to exclude them', () => {
    const g = matchRecipes(RECIPES, new Set(['rice-white', 'lentils-canned']), prefs({ limitHandling: 'exclude' }), true);
    expect(all(g).map((m) => m.recipe.id)).not.toContain('arroz-com-lentilha');
  });
  it('CHECK: recipes with unclassified items are never shown as suitable', () => {
    const g = matchRecipes(RECIPES, new Set(['rice-flour', 'eggs', 'baking-powder']), prefs(), true);
    for (const m of all(g).filter((x) => x.recipe.ingredients.some((i) => i.id === 'baking-powder' && !i.optional))) expect(m.evaluation.verdict).toBe('check');
  });
  it('user exclusions remove recipes from recommendations, with the reason', () => {
    const g = matchRecipes(RECIPES, new Set(['eggs', 'butter', 'spinach', 'tomatoes']), prefs({ excluded: ['eggs'] }), true);
    expect(all(g).some((m) => m.recipe.ingredients.some((i) => i.id === 'eggs' && !i.optional))).toBe(false);
    expect(g.excluded[0].evaluation.reasons[0]).toMatch(/excluded/);
  });
  it('suitable recipes rank before ones that need a portion or label check', () => {
    const g = matchRecipes(RECIPES, new Set(['rice-white']), prefs(), true);
    const v = g.other.map((m) => m.evaluation.verdict);
    expect(v.indexOf('check')).toBeGreaterThan(v.lastIndexOf('suitable'));
  });
});

describe('meal planner and grocery list from a recommendation', () => {
  it('adds a recipe to the first free slot of its meal, never overwriting', () => {
    let p = defaultData().profiles[0];
    const r = RECIPE_BY_ID.get('prato-feito-frango-grelhado')!;
    const a = addRecipeToPlan(p, r, 'My week');
    expect(a.result).toEqual({ day: 0 });
    p = a.profile;
    expect(p.plans[0].days[0][r.meal]).toBe(r.id);
    expect(addRecipeToPlan(p, r, 'My week').result).toEqual({ already: 0 });
  });
  it('adds only the missing ingredients to the grocery list, once', () => {
    const r = RECIPE_BY_ID.get('frango-assado-limao-alecrim')!;
    const m = matchRecipe(r, new Set(['chicken-breast']), prefs(), true);
    const first = addMissingToList(defaultData().profiles[0], r, m.missingIds, 'My week');
    expect(first.added).toBe(2);
    const items = liveItems(first.profile.plans[0].grocery!).filter((i) => i.manual);
    expect(items.map((i) => i.ingredientId).sort()).toEqual(['lemon', 'paprika']);
    expect(addMissingToList(first.profile, r, m.missingIds, 'My week')).toMatchObject({ added: 0, existing: 2 });
  });
});

describe('kitchen inventory persistence', () => {
  it('the kitchen and the basics choice survive saving, reloading and an app update (normalised stored data)', () => {
    const d = defaultData();
    d.profiles[0] = { ...d.profiles[0], pantrySelection: ['chicken-breast', 'rice-basmati', 'vinegar-plain'], kitchenBasics: false };
    const back = normalizeData(JSON.parse(JSON.stringify(d)));
    expect(back.profiles[0].pantrySelection).toEqual(['chicken-breast', 'rice-basmati', 'vinegar-plain']);
    expect(back.profiles[0].kitchenBasics).toBe(false);
    // Data saved by v1.1.2 (no kitchenBasics field) keeps the basics on.
    const old = normalizeData({ version: 1, activeProfileId: d.profiles[0].id, profiles: [{ ...d.profiles[0], kitchenBasics: undefined }] });
    expect(old.profiles[0].kitchenBasics).toBeUndefined();
    expect(old.profiles[0].pantrySelection.length).toBe(3);
  });
});
