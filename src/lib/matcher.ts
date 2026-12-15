import type { Recipe } from '../data/types';
import { KEY_ROLES, OMITTABLE_ROLES, roleOf, type IngredientRole } from '../data/recipeRoles';
import { evaluateRecipe, type Evaluation, type Preferences } from './analysis';
import { mustResolve } from './ingredients';
import { coverFor, kitchenId, notSubstitutesFor, type MatchKind } from './kitchen';
import { buildAdapted } from './adapt';
import { compareText } from '../i18n/core';
import { recipeTitle } from '../i18n/content';

/** Basics assumed by default when "Assume I have the basics" is on. */
export const PANTRY_BASICS = ['salt', 'black-pepper', 'still-water', 'olive-oil', 'canola-oil'];
/** Basics the user may choose to assume. Plain staples only: no flavoured oils, no seasoning blends. */
export const BASIC_CANDIDATES = ['salt', 'black-pepper', 'still-water', 'olive-oil', 'canola-oil', 'sunflower-oil', 'sugar'];

/** The basics assumed for a profile: none when switched off, otherwise the user's choice (the default list until customised). */
export function assumedBasics(p: { kitchenBasics?: boolean; kitchenBasicsList?: string[] }): string[] {
  if (p.kitchenBasics === false) return [];
  return (p.kitchenBasicsList ?? PANTRY_BASICS).filter((id) => BASIC_CANDIDATES.includes(id));
}

/** Seasonings, herbs, citrus, condiments and water: having them never makes a recipe "related" to the kitchen on its own. */
const MINOR = new Set([
  ...BASIC_CANDIDATES,
  'paprika', 'cumin', 'turmeric', 'cinnamon', 'bay-leaf', 'oregano', 'cloves', 'curry-powder',
  'parsley', 'cilantro', 'rosemary', 'thyme', 'dill', 'mint', 'basil', 'ginger', 'lime', 'lemon', 'green-onion-tops',
  'vinegar', 'soy-sauce', 'maple-syrup', 'butter', 'mayonnaise-plain', 'ketchup', 'mustard', 'baking-powder', 'vanilla-extract', 'cornstarch',
]);

/** Seasonings, water and basics: never a reason on their own to suggest a recipe. */
export function isMinorIngredient(id: string): boolean {
  return MINOR.has(kitchenId(id));
}

/** How much each role counts when ranking: the main protein and the starch matter far more than salt or water. */
const WEIGHT: Record<IngredientRole, number> = { main: 4, base: 3, component: 2, side: 1, flavour: 1, herb: 0.5, garnish: 0.5, seasoning: 0.25, fat: 0.25, liquid: 0.1 };

export interface CoveredIngredient {
  id: string;
  name: string;
  kind: MatchKind;
  /** The kitchen ingredient used (differs from `id` for variants and substitutes). */
  via: string;
  viaName: string;
  role: IngredientRole;
  /** Covered by an assumed basic rather than by the kitchen. */
  assumed: boolean;
}

export type Category = 'ready' | 'adapted' | 'almost' | 'other';

export interface MatchResult {
  recipe: Recipe;
  /** The recipe to show and cook: the adapted version for "Ready with adaptations", otherwise the original. */
  shown: Recipe;
  /** Food Guide assessment of `shown` (re-evaluated for adapted versions) — separate from availability. */
  evaluation: Evaluation;
  category: Category | null;
  /** Required ingredients covered by the kitchen or the assumed basics. */
  covered: CoveredIngredient[];
  /** Names of required ingredients covered by assumed basics. */
  assumed: string[];
  /** Essential ingredients that are missing (never silently left out). */
  missing: string[];
  missingIds: string[];
  /** Side dishes, garnishes and herbs that are missing and are left out of the adapted version. */
  omitted: { id: string; name: string; role: IngredientRole }[];
  /** Approved substitutions used. */
  substitutions: CoveredIngredient[];
  /** Kitchen ingredients that look like a stand-in for a missing one but are not ("Regular milk" for lactose-free milk). */
  notSubstitutes: { have: string; need: string }[];
  optionalHave: string[];
  optionalMissing: string[];
  /** Names (kept for older callers): covered, in recipe order. */
  have: string[];
  /** Essential ingredients (required, not sides, garnishes or herbs) and how many are available (kitchen + assumed basics). */
  essentialTotal: number;
  essentialHave: number;
  /** essentialHave / essentialTotal. Availability only: never a FODMAP rating. */
  coverage: number;
  /** Weighted availability used for ranking (main and starch count most). */
  score: number;
  /** Weight of what is missing: a missing main protein counts far more than a missing spice. */
  missingWeight: number;
  /** Covered key ingredients (main, base, component) from the kitchen itself. */
  keyCount: number;
  /** A main ingredient or the starch is covered from the kitchen. */
  mainCovered: boolean;
  exactCount: number;
}

/** Exact or approved variant (not a substitution): "already in the kitchen" for the grocery list. */
export function hasIngredient(id: string, selected: Set<string>): boolean {
  const c = coverFor(id, selected);
  return !!c && c.kind !== 'substitute';
}

/**
 * Matches one recipe against the kitchen. Basics count only when assumed. Excluded foods never stand in for
 * anything (an exact excluded food still matches, so the recipe is listed as not recommended, with the reason).
 * Missing sides, garnishes and herbs can be left out of an adapted version; anything else missing is a real
 * missing ingredient.
 */
export function matchRecipe(recipe: Recipe, selected: Set<string>, prefs: Preferences, basics: boolean | string[]): MatchResult {
  const excluded = new Set(prefs.excluded.map(kitchenId));
  const kitchen = new Set([...selected].map(kitchenId));
  const clean = new Set([...kitchen].filter((id) => !excluded.has(id)));
  const basicIds = new Set((basics === true ? PANTRY_BASICS : basics === false ? [] : basics).filter((id) => !excluded.has(id)));
  const ctx = { recipeId: recipe.id };
  const r: MatchResult = {
    recipe, shown: recipe, evaluation: evaluateRecipe(recipe, prefs), category: null,
    covered: [], assumed: [], missing: [], missingIds: [], omitted: [], substitutions: [], notSubstitutes: [], optionalHave: [], optionalMissing: [], have: [],
    essentialTotal: 0, essentialHave: 0, coverage: 0, score: 0, missingWeight: 0, keyCount: 0, mainCovered: false, exactCount: 0,
  };
  let weight = 0;
  let got = 0;
  for (const i of recipe.ingredients) {
    const name = mustResolve(i.id).name;
    const role = roleOf(recipe.id, i.id);
    let own = coverFor(i.id, kitchen, ctx);
    if (own && own.kind !== 'exact' && excluded.has(own.via)) own = coverFor(i.id, clean, ctx);
    if (i.optional) {
      (own ? r.optionalHave : r.optionalMissing).push(name);
      continue;
    }
    const c = own ?? coverFor(i.id, basicIds, ctx);
    const omittable = OMITTABLE_ROLES.has(role);
    weight += WEIGHT[role];
    if (!omittable) r.essentialTotal++;
    if (c) {
      const cov: CoveredIngredient = { id: i.id, name, kind: c.kind, via: c.via, viaName: mustResolve(c.via).name, role, assumed: !own };
      r.covered.push(cov);
      r.have.push(name);
      got += WEIGHT[role];
      if (!omittable) r.essentialHave++;
      if (!own) r.assumed.push(name);
      if (c.kind === 'exact') r.exactCount++;
      if (c.kind === 'substitute') r.substitutions.push(cov);
      if (own && KEY_ROLES.has(role) && !MINOR.has(kitchenId(i.id))) r.keyCount++;
      if (own && (role === 'main' || role === 'base')) r.mainCovered = true;
    } else if (omittable) {
      r.omitted.push({ id: i.id, name, role });
    } else {
      r.missing.push(name);
      r.missingIds.push(i.id);
      r.missingWeight += WEIGHT[role];
      for (const h of notSubstitutesFor(i.id, kitchen)) r.notSubstitutes.push({ have: mustResolve(h).name, need: name });
    }
  }
  r.coverage = r.essentialTotal ? r.essentialHave / r.essentialTotal : 1;
  r.score = weight ? got / weight : 0;

  if (r.keyCount === 0) return r; // not related: only seasonings, basics or garnishes in common
  if (r.missing.length === 0) {
    if (!r.omitted.length && !r.substitutions.length) r.category = 'ready';
    else {
      const adapted = buildAdapted({ from: recipe.id, omit: r.omitted.map((o) => o.id), subs: r.substitutions.map((s) => [s.id, s.via]) });
      if (adapted) {
        r.category = 'adapted';
        r.shown = adapted;
        r.evaluation = evaluateRecipe(adapted, prefs);
      } else {
        // Leaving those out would leave nothing to cook: they are real missing ingredients.
        for (const o of r.omitted) {
          r.missing.push(o.name);
          r.missingIds.push(o.id);
          r.missingWeight += WEIGHT[o.role];
        }
        r.essentialTotal += r.omitted.length;
        r.coverage = r.essentialHave / r.essentialTotal;
        r.omitted = [];
      }
    }
  }
  if (!r.category) {
    if (r.missing.length <= 2) r.category = 'almost';
    else if (r.mainCovered || r.keyCount >= 2) r.category = 'other';
  }
  return r;
}

export interface MatchGroups {
  /** Every essential ingredient available, nothing left out or replaced. */
  ready: MatchResult[];
  /** Cookable now by leaving out sides, garnishes or herbs and/or using approved substitutions. */
  adapted: MatchResult[];
  /** One or two essential ingredients missing. */
  almost: MatchResult[];
  /** More missing, but built on a main ingredient or the starch the user has. */
  other: MatchResult[];
  /** Related recipes that conflict with the user's settings or the elimination rules (never recommended). */
  excluded: MatchResult[];
}

/**
 * Recipes for the kitchen, in four groups. Ranking: suitable before "check", least important missing
 * ingredients (a missing main protein weighs more than two missing spices), fewest missing, fewest changes, highest weighted availability (main protein and starch count most), simplest
 * (fewest essential ingredients), favourites, then shortest total time. Percentages are never used alone.
 */
export function matchRecipes(recipes: Recipe[], selected: Set<string>, prefs: Preferences, basics: boolean | string[] = true, favourites: string[] = []): MatchGroups {
  const fav = new Set(favourites);
  const related = recipes.map((r) => matchRecipe(r, selected, prefs, basics)).filter((m) => m.category);
  const by = (a: MatchResult, b: MatchResult) =>
    Number(a.evaluation.verdict === 'check') - Number(b.evaluation.verdict === 'check') ||
    a.missingWeight - b.missingWeight ||
    a.missing.length - b.missing.length ||
    a.omitted.length + a.substitutions.length - (b.omitted.length + b.substitutions.length) ||
    b.score - a.score ||
    a.essentialTotal - b.essentialTotal ||
    Number(fav.has(b.recipe.id)) - Number(fav.has(a.recipe.id)) ||
    a.recipe.prepMinutes + a.recipe.cookMinutes - (b.recipe.prepMinutes + b.recipe.cookMinutes) ||
    compareText(recipeTitle(a.recipe), recipeTitle(b.recipe));
  const ok = related.filter((m) => m.evaluation.verdict !== 'excluded').sort(by);
  return {
    ready: ok.filter((m) => m.category === 'ready'),
    adapted: ok.filter((m) => m.category === 'adapted'),
    almost: ok.filter((m) => m.category === 'almost'),
    other: ok.filter((m) => m.category === 'other'),
    excluded: related.filter((m) => m.evaluation.verdict === 'excluded').sort(by),
  };
}
