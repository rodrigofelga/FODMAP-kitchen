export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export const MEALS: Meal[] = ['breakfast', 'lunch', 'dinner', 'snack'];

export const MEAL_LABELS: Record<Meal, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snack',
};

export type Unit =
  | 'g'
  | 'ml'
  | 'unit'
  | 'tbsp'
  | 'tsp'
  | 'cup'
  | 'pinch'
  | 'slice'
  | 'sprig'
  | 'leaf'
  | 'sheet'
  | 'to taste';

export interface RecipeIngredient {
  /** A food-guide id (src/data/foods.ts) or a pantry id (src/data/pantry.ts). */
  id: string;
  qty: number;
  unit: Unit;
  /** Preparation note, e.g. "diced". */
  note?: string;
  /** Recipe still works without it; the matcher treats it as non-essential. */
  optional?: boolean;
  /** Adapted recipes only: the original recipe's ingredient this one stands in for. */
  replaces?: string;
}

/** How an adapted recipe differs from its original (see src/lib/adapt.ts). */
export interface Adaptation {
  /** Original recipe id. */
  from: string;
  /** Ingredients left out (sides, garnishes, herbs only). */
  omit: string[];
  /** Approved substitutions: [ingredient the recipe asks for, ingredient used instead]. */
  subs: [string, string][];
  /** One entry per original step: dropped (it only prepared a left-out side), or the changes it mentions. */
  steps: { drop: boolean; omit: string[]; subs: [string, string][] }[];
}

export interface Recipe {
  id: string;
  title: string;
  /** Original Brazilian Portuguese name, when the dish is Brazilian. */
  titlePt?: string;
  meal: Meal;
  description: string;
  servings: number;
  prepMinutes: number;
  cookMinutes: number;
  brazilian: boolean;
  ingredients: RecipeIngredient[];
  steps: string[];
  substitutions: string[];
  tips?: string[];
  /** Present only on adapted versions built by What Can I Cook?; the original recipe is never changed. */
  adaptation?: Adaptation;
}

export function ing(id: string, qty: number, unit: Unit, note?: string, optional?: boolean): RecipeIngredient {
  const r: RecipeIngredient = { id, qty, unit };
  if (note) r.note = note;
  if (optional) r.optional = true;
  return r;
}
