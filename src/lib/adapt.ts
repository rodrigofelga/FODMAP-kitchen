import { FOOD_BY_ID } from '../data/foods';
import { PANTRY_BY_ID } from '../data/pantry';
import { RECIPE_BY_ID } from '../data/recipes';
import { OMITTABLE_ROLES, roleOf } from '../data/recipeRoles';
import type { Adaptation, Recipe } from '../data/types';
import { coverFor, kitchenId } from './kitchen';

/**
 * Adapted recipes: a catalogue recipe made with what the user has, by leaving out side dishes, garnishes or
 * herbs and/or using an approved substitution. Deterministic and rule-based (no AI, no network). The original
 * recipe is never changed; the adapted version is rebuilt from its id, so it can be planned, shopped for and
 * opened offline, and it is re-evaluated by the Food Guide engine like any other recipe.
 *
 * Id format: `<original id>~a~<omitted ids joined by ".">~<need_have pairs joined by ".">`. Food ids only use
 * [a-z0-9-], so the separators are unambiguous. An id that does not describe a valid adaptation resolves to nothing.
 */

export interface AdaptSpec {
  from: string;
  omit: string[];
  subs: [string, string][];
}

const SEP = '~a~';

export function adaptedId(spec: AdaptSpec): string {
  const omit = [...spec.omit].sort();
  const subs = [...spec.subs].sort((a, b) => a[0].localeCompare(b[0]));
  return `${spec.from}${SEP}${omit.join('.')}~${subs.map(([n, h]) => `${n}_${h}`).join('.')}`;
}

export function parseAdaptedId(id: string): AdaptSpec | null {
  const i = id.indexOf(SEP);
  if (i < 0) return null;
  const from = id.slice(0, i);
  const [omitPart = '', subPart = ''] = id.slice(i + SEP.length).split('~');
  const omit = omitPart ? omitPart.split('.') : [];
  const subs = subPart ? subPart.split('.').map((p) => p.split('_') as [string, string]) : [];
  if (subs.some((s) => s.length !== 2 || !s[0] || !s[1])) return null;
  return { from, omit, subs };
}

export function isAdaptedId(id: string): boolean {
  return id.includes(SEP);
}

// ---------- Which ingredients a step mentions ----------

/** Words used for an ingredient in the English steps, beyond its own name. */
const STEP_WORDS: Record<string, string[]> = {
  'still-water': ['water'],
  'black-pepper': ['pepper'],
  'olive-oil': ['olive oil', 'oil'],
  'canola-oil': ['oil'],
  'rice-white': ['rice'],
  'rice-basmati': ['rice', 'basmati'],
  'chicken-breast': ['chicken'],
  'chicken-thighs': ['chicken', 'thighs'],
  'chicken-legs': ['chicken', 'legs'],
  'chicken-drumsticks': ['chicken', 'drumsticks'],
  'potatoes-white': ['potato', 'potatoes', 'wedges'],
  'sweet-potatoes': ['sweet potato', 'sweet potatoes'],
  'green-onion-tops': ['green onion', 'green parts', 'spring onion', 'onion tops'],
  'vinegar-plain': ['vinegar'],
  'mayonnaise-plain': ['mayonnaise', 'mayo'],
  'farinha-de-mandioca': ['farinha', 'farofa', 'cassava flour'],
  'fish-plain': ['fish', 'fillets', 'tilapia'],
  'beef-lean': ['beef', 'steak', 'steaks', 'meat'],
  'green-beans': ['beans', 'green beans'],
  tomatoes: ['tomato', 'tomatoes', 'vinaigrette', 'salsa'],
  cucumber: ['cucumber', 'cucumbers'],
  lettuce: ['lettuce', 'salad leaves'],
  carrots: ['carrot', 'carrots'],
  lemon: ['lemon'],
  lime: ['lime'],
  'potato-chips-plain': ['batata palha', 'potato sticks', 'chips'],
  // Main foods, so that a step cooking them is never mistaken for a side-dish step.
  'pork-plain': ['pork', 'ribs', 'chops', 'chop'],
  salmon: ['salmon', 'fillets', 'fish'],
  shrimp: ['shrimp', 'prawns'],
  eggs: ['egg', 'eggs', 'yolks'],
  'firm-tofu': ['tofu'],
  'ground-beef': ['beef', 'meat', 'meatballs', 'patties', 'burgers'],
  linguica: ['sausage', 'linguica', 'linguiça'],
};

function stepWords(id: string): string[] {
  const name = (FOOD_BY_ID.get(id)?.name ?? PANTRY_BY_ID.get(id)?.name ?? id).replace(/\s*\(.*?\)\s*/g, ' ').trim().toLowerCase();
  return [...new Set([name, ...(STEP_WORDS[id] ?? [])])].filter(Boolean);
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function mentions(step: string, id: string): boolean {
  const s = step.toLowerCase();
  return stepWords(id).some((w) => new RegExp(`\\b${esc(w)}\\b`).test(s));
}

// ---------- Building ----------

/**
 * Builds the adapted recipe, or null when the description is not a valid adaptation of that recipe:
 * only sides, garnishes and herbs may be left out, and only approved substitutions (never one with a worse
 * Food Guide classification) may be used.
 */
export function buildAdapted(spec: AdaptSpec): Recipe | null {
  const base = RECIPE_BY_ID.get(spec.from);
  if (!base || (!spec.omit.length && !spec.subs.length)) return null;
  const ids = new Set(base.ingredients.map((i) => i.id));
  for (const o of spec.omit) {
    const ing = base.ingredients.find((i) => i.id === o);
    if (!ing || ing.optional || !OMITTABLE_ROLES.has(roleOf(base.id, o))) return null;
  }
  for (const [need, have] of spec.subs) {
    if (!ids.has(need) || spec.omit.includes(need)) return null;
    const c = coverFor(need, new Set([kitchenId(have)]), { recipeId: base.id });
    if (!c || c.kind === 'exact') return null;
  }
  const omit = new Set(spec.omit);
  const subOf = new Map(spec.subs);
  // A step is dropped only when it prepares nothing but left-out side dishes (and their garnish): oil, salt,
  // water and seasonings do not count. Steps that also handle other food keep every cooking instruction.
  const minor = (id: string) => ['seasoning', 'fat', 'liquid', 'flavour'].includes(roleOf(base.id, id));
  const steps: Adaptation['steps'] = base.steps.map((s) => {
    const used = base.ingredients.map((i) => i.id).filter((id) => mentions(s, id));
    const left = used.filter((id) => omit.has(id));
    const subs = spec.subs.filter(([need]) => used.includes(need));
    const others = used.filter((id) => !omit.has(id) && !minor(id));
    const drop = others.length === 0 && left.some((id) => roleOf(base.id, id) === 'side') && left.every((id) => ['side', 'garnish'].includes(roleOf(base.id, id)));
    return { drop, omit: drop ? [] : left, subs: drop ? [] : subs };
  });
  if (steps.every((s) => s.drop)) return null;
  return {
    ...base,
    id: adaptedId(spec),
    ingredients: base.ingredients
      .filter((i) => !omit.has(i.id))
      .map((i) => {
        const have = subOf.get(i.id);
        return have ? { ...i, id: have, replaces: i.id } : i;
      }),
    adaptation: { from: base.id, omit: [...spec.omit], subs: spec.subs.map(([n, h]) => [n, h]), steps },
  };
}

const cache = new Map<string, Recipe | null>();

/** Any recipe by id: a catalogue recipe, or an adapted version rebuilt from its id. */
export function getRecipe(id: string): Recipe | undefined {
  const r = RECIPE_BY_ID.get(id);
  if (r) return r;
  if (!isAdaptedId(id)) return undefined;
  if (!cache.has(id)) {
    const spec = parseAdaptedId(id);
    const built = spec ? buildAdapted(spec) : null;
    cache.set(id, built && built.id === id ? built : null);
  }
  return cache.get(id) ?? undefined;
}

/** The catalogue recipe an (adapted) recipe comes from: photos, translations and favourites use it. */
export function baseId(r: Recipe): string {
  return r.adaptation?.from ?? r.id;
}

export function hasRecipe(id: string): boolean {
  return !!getRecipe(id);
}
