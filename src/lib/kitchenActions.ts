import type { Profile } from './appData';
import type { Recipe } from '../data/types';
import { DAY_NAMES, newPlan } from './planner';
import { canonicalId, shopCategory } from './grocery';
import { addToActiveList } from './scanner/groceryLink';
import type { ListItem } from './listModel';

/** The active plan, creating an empty one when the profile has none. */
function withPlan(profile: Profile, planName: string): Profile {
  if (profile.plans.some((p) => p.id === profile.activePlanId)) return profile;
  if (profile.plans.length) return { ...profile, activePlanId: profile.plans[0].id };
  const plan = newPlan(planName);
  return { ...profile, plans: [plan], activePlanId: plan.id };
}

export type PlanResult = { day: number } | { already: number } | 'full';

/**
 * Puts a recipe in the first free slot of its meal (breakfast, lunch, dinner or snack) in the active week.
 * Nothing is overwritten: a full week is reported instead.
 */
export function addRecipeToPlan(profile: Profile, recipe: Recipe, planName: string): { profile: Profile; result: PlanResult } {
  const p = withPlan(profile, planName);
  const plan = p.plans.find((x) => x.id === p.activePlanId)!;
  const already = plan.days.findIndex((d) => d[recipe.meal] === recipe.id);
  if (already >= 0) return { profile: p, result: { already } };
  const day = plan.days.findIndex((d) => !d[recipe.meal]);
  if (day < 0 || day >= DAY_NAMES.length) return { profile: p, result: 'full' };
  const days = plan.days.map((d, i) => (i === day ? { ...d, [recipe.meal]: recipe.id } : d));
  return { profile: { ...p, plans: p.plans.map((x) => (x.id === plan.id ? { ...x, days } : x)) }, result: { day } };
}

/** Adds a recipe's missing ingredients to the active grocery list, scaled to the household. Items already on the list are not repeated. */
export function addMissingToList(profile: Profile, recipe: Recipe, missingIds: string[], planName: string, now = Date.now()): { profile: Profile; added: number; existing: number } {
  let p = withPlan(profile, planName);
  let added = 0;
  let existing = 0;
  const people = Math.max(1, p.prefs.householdSize);
  for (const raw of missingIds) {
    const id = canonicalId(raw);
    const ing = recipe.ingredients.find((i) => i.id === raw);
    const item: ListItem = {
      id: `ing:${id}`,
      ingredientId: id,
      amounts: ing ? [{ unit: ing.unit, qty: ing.unit === 'to taste' ? 0 : (ing.qty * people) / recipe.servings }] : [],
      category: shopCategory(id),
      checked: false,
      recipes: [recipe.id],
      manual: true,
      updatedAt: now,
    };
    const r = addToActiveList(p, item, now);
    p = r.profile;
    if (r.result === 'added') added++;
    else if (r.result === 'exists') existing++;
  }
  return { profile: p, added, existing };
}
