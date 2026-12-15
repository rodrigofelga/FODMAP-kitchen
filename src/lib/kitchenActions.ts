import type { Profile } from './appData';
import type { Recipe } from '../data/types';
import { DAY_NAMES, newPlan } from './planner';
import { canonicalId, shopCategory } from './grocery';
import { addToActiveList } from './scanner/groceryLink';
import type { ListItem } from './listModel';
import { kitchenId } from './kitchen';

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

// ---------- The kitchen (inventory) ----------

/** The kitchen as stored: one canonical id per food, in the order added. */
export function kitchenOf(profile: Profile): string[] {
  return [...new Set(profile.pantrySelection.map(kitchenId))];
}

export interface KitchenChange {
  profile: Profile;
  /** Ids newly committed to the kitchen by this change. */
  added: string[];
  /** Ids that were already there. */
  already: string[];
}

/**
 * Adds several ingredients in one atomic update of the stored kitchen. Earlier contents are always kept
 * (an update is built from the latest stored profile, never from a copy captured earlier), duplicates and
 * older ids for the same food collapse to one entry, and the result reports exactly what was committed.
 */
export function addToKitchen(profile: Profile, ids: string[]): KitchenChange {
  const cur = kitchenOf(profile);
  const have = new Set(cur);
  const added: string[] = [];
  const already: string[] = [];
  for (const raw of ids) {
    const id = kitchenId(raw);
    if (have.has(id)) {
      if (!added.includes(id) && !already.includes(id)) already.push(id);
      continue;
    }
    have.add(id);
    added.push(id);
  }
  return { profile: added.length || cur.length !== profile.pantrySelection.length ? { ...profile, pantrySelection: [...cur, ...added] } : profile, added, already };
}

/** Removes ingredients (and any older id for the same food). */
export function removeFromKitchen(profile: Profile, ids: string[]): Profile {
  const drop = new Set(ids.map(kitchenId));
  return { ...profile, pantrySelection: profile.pantrySelection.filter((x) => !drop.has(kitchenId(x))) };
}

/** Replaces one ingredient by another in place (changing a defaulted choice such as the chicken cut). */
export function swapInKitchen(profile: Profile, from: string, to: string): Profile {
  const cur = kitchenOf(profile);
  const t = kitchenId(to);
  const next = cur.includes(kitchenId(from)) ? cur.map((x) => (x === kitchenId(from) ? t : x)) : [...cur, t];
  return { ...profile, pantrySelection: [...new Set(next)] };
}
