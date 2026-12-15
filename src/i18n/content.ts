/**
 * Language-aware accessors for app content. Shared records (foods, pantry,
 * recipes) are never copied or modified: translations are looked up by id and
 * fall back to the English record when the language is English.
 */
import { CATEGORY_LABELS, FOOD_BY_ID, type FoodCategory, type FoodStatus } from '../data/foods';
import { PANTRY_BY_ID } from '../data/pantry';
import type { Meal, Recipe, RecipeIngredient } from '../data/types';
import { getLang, type Lang } from './core';
import { en, type Messages } from './en';
import { ptBR } from './pt-BR';
import { CATEGORY_LABELS_PT, FOOD_NAMES_PT, PANTRY_PT } from './data/foods.pt-BR';
import { BREAKFAST_PT } from './data/breakfast.pt-BR';
import { LUNCH_PT } from './data/lunch.pt-BR';
import { DINNER_PT } from './data/dinner.pt-BR';
import { SNACK_PT } from './data/snack.pt-BR';
import type { RecipeText } from './data/types';

export const RECIPE_TEXT_PT: Record<string, RecipeText> = { ...BREAKFAST_PT, ...LUNCH_PT, ...DINNER_PT, ...SNACK_PT };

const MESSAGES: Record<Lang, Messages> = { en, 'pt-BR': ptBR };

/** Interface strings for the current (or given) language. */
export function messages(l: Lang = getLang()): Messages {
  return MESSAGES[l];
}

const isPt = (l: Lang) => l === 'pt-BR';

/** Name of a food-guide or pantry item. */
export function ingredientName(id: string, l: Lang = getLang()): string {
  const food = FOOD_BY_ID.get(id);
  const pantry = food ? undefined : PANTRY_BY_ID.get(id);
  const english = food?.name ?? pantry?.name ?? id;
  if (!isPt(l)) return english;
  return (food ? FOOD_NAMES_PT[id] : PANTRY_PT[id]?.name) ?? english;
}

export function categoryLabel(c: FoodCategory, l: Lang = getLang()): string {
  return isPt(l) ? CATEGORY_LABELS_PT[c] : CATEGORY_LABELS[c];
}

export function statusLabel(s: FoodStatus | 'unlisted', l: Lang = getLang()): string {
  return messages(l).status[s === 'unlisted' ? 'unlisted' : s];
}

export function mealLabel(m: Meal, l: Lang = getLang()): string {
  return messages(l).meals[m];
}

export function dayName(i: number, l: Lang = getLang()): string {
  return messages(l).days[i] ?? '';
}

/** Adapted recipes use the text of the recipe they come from. */
function ptText(r: Recipe, l: Lang): RecipeText | undefined {
  return isPt(l) ? RECIPE_TEXT_PT[r.adaptation?.from ?? r.id] : undefined;
}

const listOf = (ids: string[], l: Lang) => ids.map((id) => ingredientName(id, l).toLowerCase()).join(', ');

/** Display title. */
export function recipeTitle(r: Recipe, l: Lang = getLang()): string {
  return ptText(r, l)?.title ?? r.title;
}

export function recipeDescription(r: Recipe, l: Lang = getLang()): string {
  return ptText(r, l)?.description ?? r.description;
}

/**
 * Method steps. For an adapted recipe: steps that only prepared a left-out side dish are removed, and every
 * step that mentions a left-out or replaced ingredient says what to do instead.
 */
export function recipeSteps(r: Recipe, l: Lang = getLang()): string[] {
  const steps = ptText(r, l)?.steps ?? r.steps;
  const a = r.adaptation;
  if (!a) return steps;
  const t = messages(l).adapt;
  return steps.flatMap((s, i) => {
    const plan = a.steps[i];
    if (!plan) return [s];
    if (plan.drop) return [];
    const notes = [
      ...plan.subs.map(([need, have]) => t.useInstead(ingredientName(have, l).toLowerCase(), ingredientName(need, l).toLowerCase())),
      ...(plan.omit.length ? [t.leaveOut(listOf(plan.omit, l))] : []),
    ];
    return [notes.length ? `${s} (${notes.join('; ')})` : s];
  });
}

/** Summary of how an adapted recipe differs from the original, including cooking adjustments. */
export function adaptationNotes(r: Recipe, l: Lang = getLang()): string[] {
  const a = r.adaptation;
  if (!a) return [];
  const t = messages(l).adapt;
  const chicken = /^chicken-(breast|thighs|legs|drumsticks)$/;
  const dropped = a.steps.filter((s) => s.drop).length;
  return [
    ...a.subs.map(([need, have]) => t.using(ingredientName(have, l).toLowerCase(), ingredientName(need, l).toLowerCase())),
    ...(a.omit.length ? [t.leftOut(listOf(a.omit, l))] : []),
    ...(dropped ? [t.droppedSteps(dropped)] : []),
    ...(a.subs.some(([n, h]) => chicken.test(n) && chicken.test(h)) ? [t.chickenCut] : []),
    ...(a.subs.some(([n]) => n === 'butter') ? [t.fatSwap] : []),
    ...(dropped || a.omit.length ? [t.times] : []),
  ];
}

export function recipeSubstitutions(r: Recipe, l: Lang = getLang()): string[] {
  return ptText(r, l)?.substitutions ?? r.substitutions;
}

export function recipeTips(r: Recipe, l: Lang = getLang()): string[] | undefined {
  const t = ptText(r, l);
  return t ? (t.tips ?? r.tips) : r.tips;
}

export function ingredientNote(r: Recipe, ing: RecipeIngredient, l: Lang = getLang()): string | undefined {
  if (!ing.note) return undefined;
  return ptText(r, l)?.notes?.[ing.replaces ?? ing.id] ?? ing.note;
}

/** Photo alt text; `english` is the alt stored with the image metadata. */
export function photoAlt(r: Recipe, english: string, l: Lang = getLang()): string {
  return ptText(r, l)?.alt ?? english;
}
