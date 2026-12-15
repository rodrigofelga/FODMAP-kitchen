/**
 * v1.1.5 permanent regression tests: kitchen inventory integrity, ingredient identity and preparation,
 * families and curated substitutions, recipe roles, adapted recipes, the four recommendation groups,
 * ranking, kitchen basics and clinical safeguards. Everything runs against the real catalogue.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { RECIPES, RECIPE_BY_ID } from '../../src/data/recipes';
import { OMITTABLE_ROLES, roleOf } from '../../src/data/recipeRoles';
import { DEFAULT_PREFERENCES, evaluateRecipe, type Preferences } from '../../src/lib/analysis';
import { coverFor, kitchenId, notSubstitutesFor, recognise, recogniseAll } from '../../src/lib/kitchen';
import { addMissingToList, addRecipeToPlan, addToKitchen, kitchenOf, removeFromKitchen, swapInKitchen } from '../../src/lib/kitchenActions';
import { assumedBasics, matchRecipe, matchRecipes, type MatchGroups, type MatchResult } from '../../src/lib/matcher';
import { adaptedId, buildAdapted, getRecipe, hasRecipe, parseAdaptedId } from '../../src/lib/adapt';
import { resolveIngredient } from '../../src/lib/ingredients';
import { defaultData, normalizeData, type Profile } from '../../src/lib/appData';
import { liveItems } from '../../src/lib/listModel';
import { generateList } from '../../src/lib/grocery';
import { imageFor } from '../../src/lib/images';
import { setLang } from '../../src/i18n/core';
import { adaptationNotes, recipeSteps } from '../../src/i18n/content';

afterEach(() => setLang('en'));

const prefs = (over: Partial<Preferences> = {}): Preferences => ({ ...structuredClone(DEFAULT_PREFERENCES), ...over });
const profile = (): Profile => defaultData().profiles[0];
const all = (g: MatchGroups) => [...g.ready, ...g.adapted, ...g.almost, ...g.other];
const ids = (list: MatchResult[]) => list.map((m) => m.recipe.id);

/** What the page does on Add: recognise, then commit every recognised ingredient in one update. */
function submit(p: Profile, text: string) {
  const found = recogniseAll(text);
  const ok = found.filter((f) => f.kind === 'recognised').map((f) => (f as { id: string }).id);
  return { ...addToKitchen(p, ok), found };
}

const FIVE_EN = 'Chicken, salt, lime, paprika, rice';
const FIVE_PT = 'Frango, sal, limão, páprica, arroz';
const FIVE_IDS = ['chicken-breast', 'salt', 'lime', 'paprika', 'rice-white'];

// ---------- 1–5: the kitchen keeps everything that was added ----------

describe('kitchen inventory integrity (tests 1–5)', () => {
  it('1. several ingredients in one submission are all retained', () => {
    const r = submit(profile(), 'Rice, chicken, carrots, spinach');
    expect(kitchenOf(r.profile)).toEqual(['rice-white', 'chicken-breast', 'carrots', 'spinach']);
  });

  it('2. the confirmation lists exactly what was committed, and the count matches the stored kitchen', () => {
    for (const text of ['Rice, chicken', 'Chicken, rice', FIVE_EN, FIVE_PT]) {
      const r = submit(profile(), text);
      const stored = normalizeData(JSON.parse(JSON.stringify({ ...defaultData(), profiles: [r.profile] }))).profiles[0];
      expect(r.added).toEqual(kitchenOf(stored));
      expect(kitchenOf(stored).length).toBe(r.added.length);
    }
  });

  it('3. rice and chicken are both kept, in either order, across separate and repeated submissions', () => {
    expect(kitchenOf(submit(profile(), 'Rice, chicken').profile)).toEqual(['rice-white', 'chicken-breast']);
    expect(kitchenOf(submit(profile(), 'Chicken, rice').profile)).toEqual(['chicken-breast', 'rice-white']);
    // Two submissions one after the other, as on the iPhone.
    let p = submit(profile(), 'Rice').profile;
    p = submit(p, 'Chicken').profile;
    expect(kitchenOf(p)).toEqual(['rice-white', 'chicken-breast']);
    // Submitting the same list again changes nothing and reports the items as already there.
    const again = submit(p, 'Rice, chicken');
    expect(again.added).toEqual([]);
    expect(again.already).toEqual(['rice-white', 'chicken-breast']);
    expect(kitchenOf(again.profile)).toEqual(['rice-white', 'chicken-breast']);
  });

  it('4. all five ingredients of the iPhone list are kept; duplicates in one list collapse', () => {
    expect(kitchenOf(submit(profile(), FIVE_EN).profile)).toEqual(FIVE_IDS);
    expect(kitchenOf(submit(profile(), 'rice, Rice, arroz, chicken').profile)).toEqual(['rice-white', 'chicken-breast']);
  });

  it('5. English and Portuguese give the same kitchen; a mixed list keeps the recognised items and asks about the rest', () => {
    setLang('pt-BR');
    const pt = submit(profile(), FIVE_PT);
    setLang('en');
    const en = submit(profile(), FIVE_EN);
    expect(kitchenOf(pt.profile)).toEqual(kitchenOf(en.profile));
    const mixed = submit(profile(), 'rice, milk, chicken, blorptastic');
    expect(kitchenOf(mixed.profile)).toEqual(['rice-white', 'chicken-breast']);
    expect(mixed.found.map((f) => f.kind)).toEqual(['recognised', 'ambiguous', 'recognised', 'unknown']);
  });

  it('rapid additions applied as functional updates never lose an earlier item', () => {
    // Each update is a function of the latest stored profile (what the store does), not of a stale copy.
    const updates = ['rice', 'chicken', 'salt', 'lime', 'paprika'].map((t) => (p: Profile) => submit(p, t).profile);
    expect(kitchenOf(updates.reduce((p, f) => f(p), profile()))).toEqual(['rice-white', 'chicken-breast', 'salt', 'lime', 'paprika']);
  });

  it('removal, undo and changing a defaulted choice keep the kitchen consistent', () => {
    let p = submit(profile(), FIVE_EN).profile;
    p = removeFromKitchen(p, ['rice-white']);
    expect(kitchenOf(p)).not.toContain('rice-white');
    p = addToKitchen(p, ['rice-white']).profile; // Undo
    expect(new Set(kitchenOf(p))).toEqual(new Set(FIVE_IDS));
    p = swapInKitchen(p, 'chicken-breast', 'chicken-thighs');
    expect(kitchenOf(p)[0]).toBe('chicken-thighs');
    expect(kitchenOf(p)).not.toContain('chicken-breast');
    expect(kitchenOf(p).length).toBe(5);
  });
});

// ---------- 6–10: identity, preparation and families ----------

describe('ingredient identity, preparation and families (tests 6–10)', () => {
  it('6. generic chicken matches the chicken cuts used in recipes', () => {
    const k = new Set(['chicken-breast']);
    for (const cut of ['chicken-thighs', 'chicken-legs', 'chicken-drumsticks']) expect(coverFor(cut, k)?.kind).toBe('substitute');
    expect(recognise('chicken')).toMatchObject({ kind: 'recognised', id: 'chicken-breast' });
  });

  it('7. chicken breast satisfies a grilled-chicken recipe; "grilled chicken" is chicken breast', () => {
    expect(recognise('grilled chicken')).toMatchObject({ kind: 'recognised', id: 'chicken-breast', prep: 'grilled' });
    const m = matchRecipe(RECIPE_BY_ID.get('prato-feito-frango-grelhado')!, new Set(['chicken-breast']), prefs(), true);
    expect(m.covered.find((c) => c.id === 'chicken-breast')?.kind).toBe('exact');
  });

  it('8. preparation words never block matching, in English and Portuguese; identity words are kept', () => {
    const cases: [string, string][] = [
      ['cooked rice', 'rice-white'], ['steamed rice', 'rice-white'], ['arroz cozido', 'rice-white'], ['frango grelhado', 'chicken-breast'],
      ['sliced carrots', 'carrots'], ['cenoura ralada', 'carrots'], ['peeled potatoes', 'potatoes-white'], ['ground black pepper', 'black-pepper'],
      ['pimenta-do-reino moída', 'black-pepper'], ['sea salt', 'salt'], ['sal grosso', 'salt'],
    ];
    for (const [text, id] of cases) expect(recognise(text), text).toMatchObject({ kind: 'recognised', id });
    // Identity: these are different foods, never the plain one.
    expect(recognise('lactose-free milk')).toMatchObject({ id: 'lactose-free-milk' });
    expect(recognise('garlic-infused oil')).toMatchObject({ id: 'garlic-infused-oil' });
    expect(recognise('breaded chicken')).toMatchObject({ id: 'breaded-chicken' });
    expect(recognise('frango empanado')).toMatchObject({ id: 'breaded-chicken' });
    expect(recognise('marinated chicken')).toMatchObject({ id: 'chicken-marinated' });
    expect(recognise('ground beef')).toMatchObject({ id: 'ground-beef' });
    expect(recognise('sal temperado')).toMatchObject({ id: 'seasoning-mixes-garlic-onion' });
  });

  it('9. basmati and jasmine rice satisfy white rice', () => {
    expect(coverFor('rice-white', new Set(['rice-basmati']))?.kind).toBe('variant');
    expect(coverFor('rice-white', new Set(['jasmine-rice']))?.kind).toBe('variant');
    expect(recognise('basmati')).toMatchObject({ id: 'rice-basmati' });
  });

  it('10. rice flour, rice noodles, rice cakes and rice vinegar never count as rice', () => {
    for (const x of ['rice-flour', 'rice-noodles', 'plain-rice-cakes', 'vinegar-plain']) expect(coverFor('rice-white', new Set([x])), x).toBeNull();
    expect(notSubstitutesFor('rice-white', new Set(['rice-flour']))).toEqual(['rice-flour']);
  });

  it('curated non-equivalents are never interchangeable, and every id in that list exists', () => {
    const never: [string, string][] = [
      ['milk-regular', 'lactose-free-milk'], ['garlic-infused-oil', 'garlic'], ['garlic', 'garlic-infused-oil'], ['wheat-flour', 'rice-flour'],
      ['onions-yellow', 'green-onion-tops'], ['apple-pear-juice', 'apples-gala'], ['breaded-chicken', 'chicken-breast'], ['chicken-marinated', 'chicken-breast'],
      ['seasoning-mixes-garlic-onion', 'salt'], ['salt', 'black-pepper'],
    ];
    for (const [have, need] of never) {
      expect(resolveIngredient(have), have).toBeTruthy();
      expect(resolveIngredient(need), need).toBeTruthy();
      expect(coverFor(need, new Set([have])), `${have} for ${need}`).toBeNull();
    }
  });
});

// ---------- 11–15: substitutions, roles and adapted recipes ----------

describe('substitutions, roles and adapted recipes (tests 11–15)', () => {
  const plate = RECIPE_BY_ID.get('prato-feito-frango-grelhado')!;

  it('11. lime is an approved substitute for lemon, disclosed as a substitution', () => {
    expect(coverFor('lemon', new Set(['lime']))).toEqual({ kind: 'substitute', via: 'lime' });
    const m = matchRecipe(plate, new Set(FIVE_IDS), prefs(), true);
    expect(m.substitutions.map((s) => [s.id, s.via])).toEqual([['lemon', 'lime']]);
  });

  it('12. optional ingredients, herbs and garnish never block a recipe', () => {
    const r = RECIPE_BY_ID.get('frango-assado-limao-alecrim')!;
    const m = matchRecipe(r, new Set(['chicken-legs', 'lemon', 'paprika']), prefs(), true);
    expect(m.missing).toEqual([]);
    expect(m.omitted.map((o) => o.id).sort()).toEqual(['potatoes-white', 'rosemary']);
    expect(m.category).toBe('adapted');
  });

  it('13. essential ingredients are never silently omitted: mains, starches, components and seasonings stay required', () => {
    for (const r of RECIPES)
      for (const i of r.ingredients) {
        if (i.optional) continue;
        const role = roleOf(r.id, i.id);
        if (['main', 'base', 'component', 'flavour'].includes(role)) expect(OMITTABLE_ROLES.has(role)).toBe(false);
      }
    // Without paprika (a flavour) the plate is not cookable: it is missing, not left out.
    const m = matchRecipe(plate, new Set(['chicken-breast', 'rice-white', 'lemon']), prefs(), true);
    expect(m.missing).toContain('Paprika');
    expect(m.category).not.toBe('ready');
    expect(m.category).not.toBe('adapted');
    // An adaptation can never leave out a main ingredient.
    expect(buildAdapted({ from: plate.id, omit: ['chicken-breast'], subs: [] })).toBeNull();
  });

  it('14. adapted recipes are generated, labelled, linked to the original and never overwrite it', () => {
    const m = matchRecipe(plate, new Set(FIVE_IDS), prefs(), true);
    const a = m.shown;
    expect(a.id).not.toBe(plate.id);
    expect(a.adaptation).toEqual(expect.objectContaining({ from: plate.id, omit: ['carrots', 'spinach'], subs: [['lemon', 'lime']] }));
    expect(getRecipe(a.id)).toEqual(a);
    expect(parseAdaptedId(a.id)).toEqual({ from: plate.id, omit: ['carrots', 'spinach'], subs: [['lemon', 'lime']] });
    expect(a.ingredients.map((i) => i.id)).not.toContain('carrots');
    expect(a.ingredients.find((i) => i.id === 'lime')?.replaces).toBe('lemon');
    // The catalogue recipe is untouched.
    expect(RECIPE_BY_ID.get(plate.id)!.ingredients.map((i) => i.id)).toContain('carrots');
    expect(RECIPE_BY_ID.get(plate.id)!.adaptation).toBeUndefined();
    expect(adaptedId({ from: plate.id, omit: ['spinach', 'carrots'], subs: [['lemon', 'lime']] })).toBe(a.id);
  });

  it('15. adapted instructions reflect substitutions and omissions, in both languages', () => {
    const a = matchRecipe(plate, new Set(FIVE_IDS), prefs(), true).shown;
    const steps = recipeSteps(a);
    expect(steps.length).toBe(plate.steps.length - 2); // the carrot and spinach steps are removed
    expect(steps.join(' ')).toMatch(/use lime instead of lemon/);
    expect(steps.join(' ')).not.toMatch(/steam or boil the carrots/i);
    expect(adaptationNotes(a).join(' ')).toMatch(/Left out: carrots, spinach/);
    setLang('pt-BR');
    const pt = recipeSteps(a);
    expect(pt.length).toBe(steps.length);
    expect(pt.join(' ')).toMatch(/limão|lima/i);
    // Chicken-cut substitutions carry the safe internal temperature.
    const roast = matchRecipe(RECIPE_BY_ID.get('frango-assado-limao-alecrim')!, new Set(FIVE_IDS), prefs(), true).shown;
    setLang('en');
    expect(adaptationNotes(roast).join(' ')).toMatch(/74 °C/);
  });

  it('every catalogue recipe still has a valid method when all its omittable sides are left out', () => {
    for (const r of RECIPES) {
      const omit = r.ingredients.filter((i) => !i.optional && OMITTABLE_ROLES.has(roleOf(r.id, i.id))).map((i) => i.id);
      if (!omit.length) continue;
      const a = buildAdapted({ from: r.id, omit, subs: [] });
      if (!a) continue;
      expect(recipeSteps(a).length, r.id).toBeGreaterThan(0);
      // Steps that cook a main ingredient are never dropped.
      a.adaptation!.steps.forEach((s, i) => {
        if (s.drop) expect(r.steps[i], r.id).not.toMatch(/\b(chicken|beef|steak|fish|salmon|shrimp|pork|ribs|chops|tofu|eggs?)\b/i);
      });
    }
  });
});

// ---------- 16–21: safety, basics, percentages, ranking, planner and grocery ----------

describe('clinical safeguards, basics, ranking, planner and grocery (tests 16–21)', () => {
  it('16. clinical restrictions are enforced, and adapted recipes are re-evaluated', () => {
    // An excluded food can never stand in for another.
    const m = matchRecipe(RECIPE_BY_ID.get('prato-feito-frango-grelhado')!, new Set(FIVE_IDS), prefs({ excluded: ['lime'] }), true);
    expect(m.substitutions).toEqual([]);
    expect(m.missing).toContain('Lemon');
    // Excluded recipes stay excluded.
    const g = matchRecipes(RECIPES, new Set(FIVE_IDS), prefs({ excluded: ['chicken-breast'] }), true);
    for (const r of all(g)) expect(r.recipe.ingredients.some((i) => i.id === 'chicken-breast' && !i.optional)).toBe(false);
    // Every adapted verdict is computed from the adapted ingredient list.
    for (const r of matchRecipes(RECIPES, new Set(FIVE_IDS), prefs(), true).adapted) expect(r.evaluation).toEqual(evaluateRecipe(r.shown, prefs()));
  });

  it('17. kitchen basics: customisable, never assumed when off, never a flavoured oil or blend', () => {
    expect(assumedBasics({})).toEqual(['salt', 'black-pepper', 'still-water', 'olive-oil', 'canola-oil']);
    expect(assumedBasics({ kitchenBasics: false })).toEqual([]);
    expect(assumedBasics({ kitchenBasicsList: ['salt', 'garlic-infused-oil', 'seasoning-mixes-garlic-onion'] })).toEqual(['salt']);
    const r = RECIPE_BY_ID.get('prato-feito-frango-grelhado')!;
    const sel = new Set(['chicken-breast', 'rice-white', 'lime', 'paprika']);
    expect(matchRecipe(r, sel, prefs(), true).assumed.length).toBeGreaterThan(0);
    expect(matchRecipe(r, sel, prefs(), false).assumed).toEqual([]);
    expect(matchRecipe(r, sel, prefs(), false).missing).toContain('Salt');
    expect(matchRecipe(r, sel, prefs(), ['salt', 'black-pepper', 'olive-oil']).missing).toContain('Still water');
    // The basics list survives a reload.
    const d = defaultData();
    d.profiles[0] = { ...d.profiles[0], kitchenBasicsList: ['salt', 'black-pepper', 'not-a-basic'] };
    expect(normalizeData(JSON.parse(JSON.stringify(d))).profiles[0].kitchenBasicsList).toEqual(['salt', 'black-pepper']);
  });

  it('18. the essential-ingredient share is computed exactly: sides, garnish, herbs and optional items are not essentials', () => {
    for (const k of [FIVE_IDS, ['chicken-breast'], ['chicken-breast', 'rice-white', 'carrots', 'spinach'], ['eggs', 'butter', 'spinach', 'tomatoes']])
      for (const m of all(matchRecipes(RECIPES, new Set(k), prefs(), true))) {
        const essential = m.recipe.ingredients.filter((i) => !i.optional && !OMITTABLE_ROLES.has(roleOf(m.recipe.id, i.id))).length;
        expect(m.essentialTotal, m.recipe.id).toBe(essential + (m.category === 'adapted' ? 0 : m.missingIds.filter((id) => OMITTABLE_ROLES.has(roleOf(m.recipe.id, id))).length));
        expect(m.essentialHave + m.missing.length, m.recipe.id).toBe(m.essentialTotal);
        expect(m.coverage).toBeCloseTo(m.essentialHave / m.essentialTotal, 10);
        expect(m.coverage).toBeLessThanOrEqual(1);
      }
  });

  it('19. ranking weighs main ingredients above seasonings', () => {
    const g = matchRecipes(RECIPES, new Set(['chicken-breast', 'rice-white']), prefs(), true);
    // Missing only lemon and paprika ranks above missing the main protein (beef).
    expect(ids(g.almost).indexOf('prato-feito-frango-grelhado')).toBeLessThan(ids(g.almost).indexOf('bife-grelhado-arroz-salada'));
    // Practical groups come first and every recipe in "other" has a real connection to the kitchen.
    for (const m of g.other) expect(m.mainCovered || m.keyCount >= 2).toBe(true);
  });

  it('20. an adapted recipe can be planned, keeps its adapted method, and survives a reload', () => {
    const a = matchRecipe(RECIPE_BY_ID.get('prato-feito-frango-grelhado')!, new Set(FIVE_IDS), prefs(), true).shown;
    const r = addRecipeToPlan(profile(), a, 'My week');
    expect(r.result).toEqual({ day: 0 });
    const planned = r.profile.plans[0].days[0].lunch!;
    expect(planned).toBe(a.id);
    const back = normalizeData(JSON.parse(JSON.stringify({ ...defaultData(), profiles: [r.profile], activeProfileId: r.profile.id })));
    expect(back.profiles[0].plans[0].days[0].lunch).toBe(a.id);
    expect(hasRecipe(planned)).toBe(true);
    expect(recipeSteps(getRecipe(planned)!)).toEqual(recipeSteps(a));
    // The grocery list for the plan uses the adapted ingredients (lime, no carrots).
    const items = liveItems(generateList(back.profiles[0].plans[0], 2)).map((i) => i.ingredientId);
    expect(items).toContain('lime');
    expect(items).not.toContain('carrots');
    expect(items).not.toContain('lemon');
  });

  it('21. missing essentials go to the grocery list once', () => {
    const r = RECIPE_BY_ID.get('frango-assado-limao-alecrim')!;
    const m = matchRecipe(r, new Set(['chicken-breast']), prefs(), true);
    const first = addMissingToList(profile(), r, m.missingIds, 'My week');
    expect(liveItems(first.profile.plans[0].grocery!).filter((i) => i.manual).map((i) => i.ingredientId).sort()).toEqual(['lemon', 'paprika']);
    expect(addMissingToList(first.profile, r, m.missingIds, 'My week')).toMatchObject({ added: 0, existing: 2 });
  });
});

// ---------- 22–23: persistence and photos (24–25 run in the browser suite) ----------

describe('persistence and photos (tests 22–23)', () => {
  it('22. the kitchen survives a restart and an app update (stored data is normalised, old ids kept as one food)', () => {
    const d = defaultData();
    d.profiles[0] = { ...d.profiles[0], pantrySelection: [...FIVE_IDS, 'rice-white'] };
    const back = normalizeData(JSON.parse(JSON.stringify(d)));
    expect(kitchenOf(back.profiles[0])).toEqual(FIVE_IDS);
    expect(FIVE_IDS.map(kitchenId)).toEqual(FIVE_IDS);
  });

  it('23. the chicken-and-rice plate no longer uses the laptop/desk photo', () => {
    const img = imageFor('prato-feito-frango-grelhado');
    expect('photoPage' in img && img.photoPage).toBe('https://www.foodiesfeed.com/free-food-photo/delicious-grilled-chicken-with-yellow-rice');
    expect('alt' in img ? img.alt : '').not.toMatch(/desk|laptop|work/i);
  });
});

// ---------- Required scenario results (documented in docs/implementation) ----------

describe('documented scenarios', () => {
  it('chicken only: nothing ready or adapted; roast chicken and skewers are almost ready (missing lemon/lime and paprika)', () => {
    const g = matchRecipes(RECIPES, new Set(['chicken-breast']), prefs(), true);
    expect(g.ready).toEqual([]);
    expect(g.adapted).toEqual([]);
    expect(ids(g.almost)).toEqual(['frango-assado-limao-alecrim', 'espetinho-de-frango']);
    expect(g.other.length).toBeGreaterThan(3);
  });

  it('chicken and rice: the chicken-and-rice plate leads "almost ready", missing only lemon and paprika', () => {
    const g = matchRecipes(RECIPES, new Set(['chicken-breast', 'rice-white']), prefs(), true);
    expect(g.almost[0].recipe.id).toBe('prato-feito-frango-grelhado');
    expect(g.almost[0].missing).toEqual(['Lemon', 'Paprika']);
  });

  it('the five-item list in English and Portuguese: three recipes ready with adaptations, same results in both languages', () => {
    const run = (text: string) => {
      const k = new Set(kitchenOf(submit(profile(), text).profile));
      const g = matchRecipes(RECIPES, k, prefs(), true);
      return { adapted: ids(g.adapted), almost: ids(g.almost), other: ids(g.other) };
    };
    const en = run(FIVE_EN);
    setLang('pt-BR');
    const pt = run(FIVE_PT);
    expect(pt).toEqual(en);
    expect(en.adapted).toEqual(['prato-feito-frango-grelhado', 'frango-assado-limao-alecrim', 'espetinho-de-frango']);
    expect(en.almost.slice(0, 2)).toEqual(['bife-grelhado-arroz-salada', 'tilapia-grelhada-vinagrete']);
  });
});
