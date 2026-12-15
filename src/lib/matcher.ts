import type { Recipe } from '../data/types';
import { evaluateRecipe, type Evaluation, type Preferences } from './analysis';
import { mustResolve } from './ingredients';
import { coverFor, kitchenId, type MatchKind } from './kitchen';
import { compareText } from '../i18n/core';
import { recipeTitle } from '../i18n/content';

/** Basics most kitchens have; assumed only when the user leaves "Assume I have the basics" on. */
export const PANTRY_BASICS = ['salt', 'black-pepper', 'still-water', 'olive-oil', 'canola-oil'];

/** Seasonings, herbs, citrus, condiments and water: having them never makes a recipe "related" to the kitchen on its own. */
const MINOR = new Set([
  ...PANTRY_BASICS,
  // spices and dried seasonings
  'paprika', 'cumin', 'turmeric', 'cinnamon', 'bay-leaf', 'oregano', 'cloves', 'curry-powder',
  // fresh herbs, citrus and aromatics used for flavour
  'parsley', 'cilantro', 'rosemary', 'thyme', 'dill', 'mint', 'basil', 'ginger', 'lime', 'lemon', 'green-onion-tops',
  // condiments, sweeteners and baking basics
  'vinegar', 'soy-sauce', 'sugar', 'maple-syrup', 'butter', 'mayonnaise-plain', 'ketchup', 'mustard', 'baking-powder', 'vanilla-extract', 'cornstarch',
]);

/** Seasonings, water and basics: never a reason on their own to suggest a recipe. */
export function isMinorIngredient(id: string): boolean {
  return MINOR.has(kitchenId(id));
}

export interface CoveredIngredient {
  id: string;
  name: string;
  kind: MatchKind;
  /** The kitchen ingredient used (differs from `id` for variants and substitutes). */
  via: string;
  viaName: string;
}

export interface MatchResult {
  recipe: Recipe;
  /** Dietary suitability (Food Guide, phase, exclusions, diet) — a separate assessment from availability. */
  evaluation: Evaluation;
  /** Required ingredients covered by the kitchen. */
  covered: CoveredIngredient[];
  /** Required ingredients covered by the basics assumption. */
  assumed: string[];
  /** Names of required ingredients that are missing. */
  missing: string[];
  missingIds: string[];
  optionalHave: string[];
  optionalMissing: string[];
  /** Names (kept for older callers): covered, in recipe order. */
  have: string[];
  /** 0..1 share of required (non-assumed) ingredients covered, counting approved variants and substitutions. */
  coverage: number;
  /** Covered required ingredients that are not seasonings or water. */
  keyCount: number;
  exactCount: number;
}

/** Exact or approved variant (not a substitution): "already in the kitchen" for the grocery list. */
export function hasIngredient(id: string, selected: Set<string>): boolean {
  const c = coverFor(id, selected);
  return !!c && c.kind !== 'substitute';
}

export function matchRecipe(recipe: Recipe, selected: Set<string>, prefs: Preferences, assumeBasics: boolean): MatchResult {
  const kitchen = new Set([...selected].map(kitchenId));
  const evaluation = evaluateRecipe(recipe, prefs);
  const r: MatchResult = { recipe, evaluation, covered: [], assumed: [], missing: [], missingIds: [], optionalHave: [], optionalMissing: [], have: [], coverage: 0, keyCount: 0, exactCount: 0 };
  let required = 0;
  for (const i of recipe.ingredients) {
    const name = mustResolve(i.id).name;
    const c = coverFor(i.id, kitchen);
    if (i.optional) {
      (c ? r.optionalHave : r.optionalMissing).push(name);
      continue;
    }
    if (!c && assumeBasics && PANTRY_BASICS.includes(kitchenId(i.id))) {
      r.assumed.push(name);
      continue;
    }
    required++;
    if (c) {
      r.covered.push({ id: i.id, name, kind: c.kind, via: c.via, viaName: mustResolve(c.via).name });
      r.have.push(name);
      if (c.kind === 'exact') r.exactCount++;
      if (!MINOR.has(kitchenId(i.id))) r.keyCount++;
    } else {
      r.missing.push(name);
      r.missingIds.push(i.id);
    }
  }
  r.coverage = required ? r.covered.length / required : 1;
  return r;
}

export interface MatchGroups {
  /** All required ingredients available. */
  ready: MatchResult[];
  /** One or two required ingredients missing. */
  almost: MatchResult[];
  /** More missing, but using at least one main ingredient from the kitchen. */
  other: MatchResult[];
  /** Related recipes that conflict with the user's settings or the elimination rules (never recommended). */
  excluded: MatchResult[];
}

/**
 * Recipes for the kitchen. Only recipes that use at least one main ingredient the user has are related
 * (salt or paprika alone never are). Recipes excluded by the user's settings are kept apart, never ranked
 * with recommendations. Order: suitable before "check", fewest missing, highest match, most exact
 * matches, favourites, then shortest total time.
 */
export function matchRecipes(recipes: Recipe[], selected: Set<string>, prefs: Preferences, assumeBasics = true, favourites: string[] = []): MatchGroups {
  const fav = new Set(favourites);
  const related = recipes.map((r) => matchRecipe(r, selected, prefs, assumeBasics)).filter((m) => m.keyCount > 0);
  const by = (a: MatchResult, b: MatchResult) =>
    Number(a.evaluation.verdict === 'check') - Number(b.evaluation.verdict === 'check') ||
    a.missing.length - b.missing.length ||
    b.coverage - a.coverage ||
    b.exactCount - a.exactCount ||
    Number(fav.has(b.recipe.id)) - Number(fav.has(a.recipe.id)) ||
    a.recipe.prepMinutes + a.recipe.cookMinutes - (b.recipe.prepMinutes + b.recipe.cookMinutes) ||
    compareText(recipeTitle(a.recipe), recipeTitle(b.recipe));
  const ok = related.filter((m) => m.evaluation.verdict !== 'excluded').sort(by);
  return {
    ready: ok.filter((m) => m.missing.length === 0),
    almost: ok.filter((m) => m.missing.length > 0 && m.missing.length <= 2),
    other: ok.filter((m) => m.missing.length > 2),
    excluded: related.filter((m) => m.evaluation.verdict === 'excluded').sort(by),
  };
}
