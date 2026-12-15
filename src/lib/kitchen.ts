import { FOOD_BY_ID, FOODS, LEGACY_IDS } from '../data/foods';
import { PANTRY } from '../data/pantry';
import { RECIPES } from '../data/recipes';
import { FOOD_NAMES_PT, PANTRY_PT } from '../i18n/data/foods.pt-BR';
import { ingredientName } from '../i18n/content';
import { compareText } from '../i18n/core';
import { normName } from './listModel';
import { RECIPE_ACCEPTS, roleOf, type IngredientRole } from '../data/recipeRoles';

/**
 * "What Can I Cook?" — the user's kitchen: recognising typed ingredients (English and Portuguese,
 * one or many at a time), ranked ingredient search, and which ingredients may stand in for others.
 */

// ---------- Canonical ids ----------

/** Duplicate records of the same food (legacy ids, duplicate guide lines) → one kitchen id. */
const CANONICAL: Record<string, string> = { ...LEGACY_IDS, potatoes: 'potatoes-white', evoo: 'olive-oil', 'tortilla-wraps-corn': 'corn-tortilla-wraps' };

export function kitchenId(id: string): string {
  return CANONICAL[id] ?? id;
}

// ---------- Equivalence ----------

/**
 * Approved variants: the same food in another variety. Any of them satisfies a recipe that asks for another
 * (a recipe calling for white rice works with basmati, jasmine or parboiled rice).
 */
const VARIANT_GROUPS: string[][] = [
  ['rice-white', 'rice-basmati', 'jasmine-rice', 'parboiled-rice'],
  ['mayonnaise-plain', 'hellmanns-mayo'],
];

/**
 * Substitutions: a different product that works in the recipe (another chicken cut, another neutral oil,
 * lemon for lime). Shown as "using X instead of Y". Never used when the substitute has a worse
 * Food Guide classification than the ingredient it replaces (see `allowed`).
 * Deliberately absent: rice flour, rice noodles, rice cakes or rice vinegar for rice; garlic-infused oil
 * for garlic; regular milk for lactose-free milk; any processed or seasoned chicken for plain chicken.
 */
/** Plain chicken pieces cook the same way (to 74 °C inside); a whole bird or a spring chicken does not stand in for pieces. */
const CHICKEN_PIECES = ['chicken-breast', 'chicken-thighs', 'chicken-legs', 'chicken-drumsticks'];
const pieceSubs = (id: string) => CHICKEN_PIECES.filter((c) => c !== id);

const SUBSTITUTES: Record<string, string[]> = {
  'rice-white': ['brown-rice', 'sushi-rice', 'arborio-rice'],
  'rice-basmati': ['brown-rice'],
  'chicken-breast': pieceSubs('chicken-breast'),
  'chicken-thighs': pieceSubs('chicken-thighs'),
  'chicken-legs': pieceSubs('chicken-legs'),
  'chicken-drumsticks': pieceSubs('chicken-drumsticks'),
  'canola-oil': ['sunflower-oil', 'olive-oil', 'avocado-oil', 'peanut-oil'],
  'olive-oil': ['canola-oil', 'sunflower-oil', 'avocado-oil'],
  lime: ['lemon'],
  lemon: ['lime'],
  'air-fried-fries': ['potatoes-white'],
};

/**
 * Substitutions that only make sense in one culinary role: butter used as frying fat can be replaced by a
 * neutral oil (not butter in a cake or a custard); one finishing herb can replace another.
 */
const ROLE_SUBSTITUTES: Record<string, { role: IngredientRole; subs: string[] }> = {
  butter: { role: 'fat', subs: ['canola-oil', 'olive-oil', 'sunflower-oil'] },
  parsley: { role: 'garnish', subs: ['cilantro'] },
  cilantro: { role: 'garnish', subs: ['parsley'] },
};

const STATUS_RANK: Record<string, number> = { eat: 0, limit: 1, unlisted: 2, avoid: 3 };
const rank = (id: string) => STATUS_RANK[FOOD_BY_ID.get(id)?.status ?? 'unlisted'];
/** A stand-in is never classified worse than what the recipe asks for, so it cannot change the recipe's verdict for the worse. */
const allowed = (need: string, have: string) => rank(have) <= rank(need);

export type MatchKind = 'exact' | 'variant' | 'substitute';

/** The recipe and the ingredient's role in it, for context-sensitive matching. */
export interface MatchContext {
  recipeId: string;
}

/**
 * How (and with which kitchen ingredient) a recipe ingredient is covered, or null when it is not.
 * With a recipe context, the recipe's own constraints apply (sushi needs sushi rice, not basmati) and
 * role-specific substitutions are considered (oil for butter only where butter is the cooking fat).
 */
export function coverFor(recipeIngredient: string, kitchen: ReadonlySet<string>, ctx?: MatchContext): { kind: MatchKind; via: string } | null {
  const need = kitchenId(recipeIngredient);
  const accepts = ctx ? RECIPE_ACCEPTS[ctx.recipeId]?.[need] : undefined;
  if (accepts) {
    for (const a of accepts) if (kitchen.has(a) && allowed(need, a)) return { kind: a === need ? 'exact' : 'variant', via: a };
    return null;
  }
  if (kitchen.has(need)) return { kind: 'exact', via: need };
  const group = VARIANT_GROUPS.find((g) => g.includes(need));
  for (const v of group ?? []) if (v !== need && kitchen.has(v) && allowed(need, v)) return { kind: 'variant', via: v };
  for (const s of SUBSTITUTES[need] ?? []) if (kitchen.has(s) && allowed(need, s)) return { kind: 'substitute', via: s };
  const rs = ROLE_SUBSTITUTES[need];
  if (rs && ctx && roleOf(ctx.recipeId, need) === rs.role) for (const s of rs.subs) if (kitchen.has(s) && allowed(need, s)) return { kind: 'substitute', via: s };
  return null;
}

/**
 * Pairs that look alike but are never interchangeable, shown to the user when the kitchen has the first and
 * a recipe needs the second ("Regular milk is not a substitute for lactose-free milk").
 */
const NOT_SUBSTITUTES: [have: string, need: string][] = [
  ['milk-regular', 'lactose-free-milk'],
  ['yogurt-regular', 'lactose-free-yogurt'],
  ['garlic-infused-oil', 'garlic'],
  ['garlic', 'garlic-infused-oil'],
  ['rice-flour', 'rice-white'],
  ['rice-noodles', 'rice-white'],
  ['plain-rice-cakes', 'rice-white'],
  ['wheat-flour', 'rice-flour'],
  ['onions-yellow', 'green-onion-tops'],
  ['onions-red', 'green-onion-tops'],
  ['breaded-chicken', 'chicken-breast'],
  ['chicken-marinated', 'chicken-breast'],
  ['chicken-nuggets', 'chicken-breast'],
  ['chicken-marinated', 'chicken-thighs'],
  ['apple-pear-juice', 'apples-gala'],
  ['orange-juice-small', 'oranges'],
  ['seasoning-mixes-garlic-onion', 'salt'],
];

/** Kitchen ingredients that look like a stand-in for `need` but are not one. */
export function notSubstitutesFor(need: string, kitchen: ReadonlySet<string>): string[] {
  const n = kitchenId(need);
  return NOT_SUBSTITUTES.filter(([h, x]) => x === n && kitchen.has(h)).map(([h]) => h);
}

/** Every kitchen id that could cover a recipe ingredient (itself, variants, substitutes). */
function coverers(recipeIngredient: string): string[] {
  const need = kitchenId(recipeIngredient);
  const group = VARIANT_GROUPS.find((g) => g.includes(need)) ?? [need];
  return [...new Set([need, ...group, ...(SUBSTITUTES[need] ?? [])])].filter((v) => v === need || allowed(need, v));
}

/** Number of recipes in which an ingredient covers a required ingredient (directly or as a variant/substitute). */
let helpCount: Map<string, number> | null = null;
export function recipesHelped(id: string): number {
  if (!helpCount) {
    helpCount = new Map();
    for (const r of RECIPES) {
      const ids = new Set<string>();
      for (const i of r.ingredients) if (!i.optional) for (const c of coverers(i.id)) ids.add(c);
      for (const c of ids) helpCount.set(c, (helpCount.get(c) ?? 0) + 1);
    }
  }
  return helpCount.get(kitchenId(id)) ?? 0;
}

// ---------- Names ----------

interface Entry {
  id: string;
  names: string[]; // normalised full names and aliases (EN + PT)
  short: string[]; // names without the bracketed part ("Rice (basmati)" → "rice")
}

let entries: Entry[] | null = null;
function allEntries(): Entry[] {
  if (entries) return entries;
  const strip = (s: string) => s.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  const byId = new Map<string, Entry>();
  const add = (rawId: string, names: string[]) => {
    const id = kitchenId(rawId);
    const e = byId.get(id) ?? { id, names: [], short: [] };
    for (const n of names.filter(Boolean)) {
      e.names.push(normName(n));
      e.short.push(normName(strip(n)));
      // "Rice (basmati)" is also typed as "basmati rice".
      const m = /^([^()]+?)\s*\(([^(),;/]+)\)$/.exec(n.trim());
      if (m && m[2].trim().split(/\s+/).length <= 2) e.names.push(normName(`${m[2]} ${m[1]}`));
    }
    byId.set(id, e);
  };
  for (const f of FOODS) add(f.id, [f.name, FOOD_NAMES_PT[f.id] ?? '', ...(f.aliases ?? [])]);
  for (const id of Object.keys(LEGACY_IDS)) {
    const f = FOOD_BY_ID.get(id);
    if (f) add(id, [f.name, FOOD_NAMES_PT[id] ?? '', ...(f.aliases ?? [])]);
  }
  for (const p of PANTRY) add(p.id, [p.name, PANTRY_PT[p.id]?.name ?? '', ...(p.aliases ?? [])]);
  entries = [...byId.values()].map((e) => ({ ...e, names: [...new Set(e.names)], short: [...new Set(e.short)] }));
  return entries;
}

export function isKnownIngredient(id: string): boolean {
  return allEntries().some((e) => e.id === id);
}

/**
 * Everyday words that name a family rather than one record. Some resolve to the usual product
 * ("rice"/"arroz" is white rice; in Brazil "limão" is the Tahiti lime); others must be chosen,
 * because the choice matters (regular milk is AVOID, lactose-free milk is EAT).
 */
const GENERIC: Record<string, string | string[]> = {
  rice: 'rice-white',
  arroz: 'rice-white',
  'white rice': 'rice-white',
  limao: 'lime',
  'limao taiti': 'lime',
  'lemon juice': 'lemon',
  'lime juice': 'lime',
  'suco de limao': 'lime',
  chicken: ['chicken-breast', 'chicken-thighs', 'chicken-legs', 'chicken-whole'],
  frango: ['chicken-breast', 'chicken-thighs', 'chicken-legs', 'chicken-whole'],
  galinha: ['chicken-whole', 'chicken-breast', 'chicken-thighs'],
  oil: ['olive-oil', 'canola-oil', 'sunflower-oil'],
  'cooking oil': ['canola-oil', 'olive-oil', 'sunflower-oil'],
  oleo: ['canola-oil', 'sunflower-oil', 'olive-oil'],
  milk: ['lactose-free-milk', 'milk-regular'],
  leite: ['lactose-free-milk', 'milk-regular'],
  beef: ['ground-beef', 'beef-lean'],
  carne: ['ground-beef', 'beef-lean'],
  'carne moida': 'ground-beef',
  'ground meat': 'ground-beef',
  pepper: ['black-pepper', 'bell-peppers-red', 'hot-pepper'],
  pimenta: ['black-pepper', 'hot-pepper'],
  'pimenta do reino': 'black-pepper',
  potato: 'potatoes-white',
  batata: 'potatoes-white',
  yogurt: ['lactose-free-yogurt', 'yogurt-regular'],
  iogurte: ['lactose-free-yogurt', 'yogurt-regular'],
  water: 'still-water',
  agua: 'still-water',
  'tap water': 'still-water',
  'agua da torneira': 'still-water',
  // Salt in any plain form is salt; seasoned salts (garlic salt, onion salt) are not listed here and stay separate.
  'sea salt': 'salt',
  'table salt': 'salt',
  'coarse salt': 'salt',
  'kosher salt': 'salt',
  'sal grosso': 'salt',
  'sal marinho': 'salt',
  'sal refinado': 'salt',
  'sal de cozinha': 'salt',
  // Tenderloins are part of the breast.
  'chicken tenderloin': 'chicken-breast',
  'chicken tender': 'chicken-breast',
  'chicken fillet': 'chicken-breast',
  'file de frango': 'chicken-breast',
  sassami: 'chicken-breast',
  'chicken drumstick': 'chicken-drumsticks',
  // Rice by its variety name alone.
  basmati: 'rice-basmati',
  'arroz basmati': 'rice-basmati',
  jasmine: 'jasmine-rice',
  'arroz jasmim': 'jasmine-rice',
  // Different foods that are often typed in short: each keeps its own identity.
  'marinated chicken': 'chicken-marinated',
  'frango marinado': 'chicken-marinated',
  'green onion': 'green-onion-tops',
  'green onions': 'green-onion-tops',
  'green onion tops': 'green-onion-tops',
  'spring onion greens': 'green-onion-tops',
  cebolinha: 'green-onion-tops',
  'rice vinegar': 'vinegar-plain',
  'vinagre de arroz': 'vinegar-plain',
  // Dried herbs are how these recipes use them; the herb is the same food.
  'dried oregano': 'oregano',
  'oregano seco': 'oregano',
  'unsweetened almond milk': 'almond-milk',
  'leite de amendoas sem acucar': 'almond-milk',
  // A seasoned salt is a blend (usually garlic and onion), never plain salt.
  'sal temperado': 'seasoning-mixes-garlic-onion',
  'seasoned salt': 'seasoning-mixes-garlic-onion',
  'garlic salt': 'seasoning-mixes-garlic-onion',
  'onion salt': 'seasoning-mixes-garlic-onion',
  egg: 'eggs',
  ovo: 'eggs',
  tomato: 'tomatoes',
  tomate: 'tomatoes',
};

/**
 * Family words whose options are interchangeable in this app's recipes (every plain chicken cut stands in for
 * another; the neutral cooking oils likewise). They go straight into the kitchen as the first option, which the
 * user can change, instead of blocking on a question. Only when every option has the same Food Guide rating.
 */
const DEFAULTED = new Set(['chicken', 'frango', 'galinha', 'oil', 'cooking oil', 'oleo']);

const keyOf = (s: string) =>
  normName(s)
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The word as typed plus singular/plural forms in English and Portuguese ("limões" → "limao", "eggs" → "egg"). */
function forms(n: string): string[] {
  const out = [n];
  const last = (from: string, to: string) => n.endsWith(from) && out.push(n.slice(0, -from.length) + to);
  last('ies', 'y');
  last('oes', 'ao');
  last('aes', 'ao');
  last('ais', 'al');
  last('eis', 'el');
  last('ns', 'm');
  last('es', '');
  last('s', '');
  out.push(`${n}s`, `${n}es`);
  return [...new Set(out)];
}

function known(id: string): boolean {
  return FOOD_BY_ID.has(id) || PANTRY.some((p) => p.id === id);
}

/** `prep`: preparation words that were set aside to recognise the food ("grilled", "cozido"). */
export type Recognised =
  | { input: string; kind: 'recognised'; id: string; alternatives?: string[]; prep?: string }
  | { input: string; kind: 'ambiguous'; options: string[]; prep?: string }
  | { input: string; kind: 'unknown'; suggestions: string[] };

/**
 * Preparation and cutting words (English and Portuguese, accents removed) that describe how a food is
 * prepared, not what it is: "grilled chicken" is chicken, "arroz cozido" is rice, "diced carrots" are carrots.
 * Words that change what a food is, how it was processed or how it is classified — lactose-free, gluten-free,
 * garlic-infused, fermented, pickled, dried, smoked, canned, sweetened, breaded, marinated, fried, concentrated —
 * are deliberately absent, so they are never set aside.
 */
const PREP_PHRASES = [
  'pan fried', 'stir fried', 'no vapor', 'a vapor', 'ao vapor', 'em cubos', 'em rodelas', 'em tiras', 'em fatias', 'sem pele', 'sem osso',
  'grilled', 'roasted', 'roast', 'boiled', 'steamed', 'sauteed', 'baked', 'cooked', 'uncooked', 'raw', 'chopped', 'sliced', 'diced', 'cubed',
  'grated', 'shredded', 'minced', 'crushed', 'peeled', 'fresh', 'ground', 'julienned', 'mashed', 'halved', 'trimmed', 'rinsed', 'skinless',
  'boneless', 'leftover', 'plain',
  'grelhado', 'grelhada', 'grelhados', 'grelhadas', 'assado', 'assada', 'assados', 'assadas', 'cozido', 'cozida', 'cozidos', 'cozidas',
  'refogado', 'refogada', 'cru', 'crua', 'crus', 'cruas', 'picado', 'picada', 'picados', 'picadas', 'fatiado', 'fatiada', 'fatiados',
  'fatiadas', 'ralado', 'ralada', 'ralados', 'raladas', 'moido', 'moida', 'amassado', 'amassada', 'descascado', 'descascada', 'descascados',
  'descascadas', 'fresco', 'fresca', 'frescos', 'frescas', 'desfiado', 'desfiada', 'triturado', 'triturada', 'cozinhado', 'cozinhada',
];
/** Mincing or grinding meat makes a different product (ground chicken is not chicken breast). */
const MEAT_PROCESS = new Set(['ground', 'minced', 'moido', 'moida', 'triturado', 'triturada']);
const MEATS = new Set(['chicken-breast', 'chicken-thighs', 'chicken-legs', 'chicken-drumsticks', 'chicken-whole', 'beef-lean', 'pork-plain', 'fish-plain', 'salmon', 'shrimp']);

function stripPrep(n: string): { rest: string; removed: string[] } {
  let rest = ` ${n} `;
  const removed: string[] = [];
  for (const p of PREP_PHRASES) {
    if (rest.includes(` ${p} `)) {
      rest = rest.split(` ${p} `).join(' ');
      removed.push(p);
    }
  }
  // "peito de frango grelhado" → "peito de frango"; drop a dangling "de"/"e".
  rest = rest.replace(/\s+/g, ' ').trim().replace(/^(de|e|and)\s+|\s+(de|e|and)$/g, '');
  return { rest, removed };
}

/** Recognises one typed ingredient. Never returns nothing: unknown words come back with suggestions. */
export function recognise(input: string): Recognised {
  const text = input.trim();
  const exact = recogniseExact(text);
  if (exact) return exact;
  // Set aside preparation words, then try again ("grilled chicken", "cenoura ralada", "ground black pepper").
  const { rest, removed } = stripPrep(keyOf(text));
  if (removed.length && rest) {
    const r = recogniseExact(rest);
    const ids = r ? (r.kind === 'recognised' ? [r.id] : r.options) : [];
    const meatProcessed = removed.some((w) => MEAT_PROCESS.has(w)) && ids.some((id) => MEATS.has(id));
    if (r && !meatProcessed) return { ...r, input: text, prep: removed.join(', ') };
  }
  const n = keyOf(text);
  return { input: text, kind: 'unknown', suggestions: n ? searchIngredients(text, 4).map((r) => r.id) : [] };
}

function recogniseExact(text: string): Exclude<Recognised, { kind: 'unknown' }> | null {
  const n = keyOf(text);
  const fs = forms(n);
  for (const f of fs) {
    const g = GENERIC[f];
    if (typeof g === 'string' && known(g)) return { input: text, kind: 'recognised', id: kitchenId(g) };
    if (Array.isArray(g)) {
      const options = g.filter(known).map(kitchenId);
      const sameRating = options.every((o) => rank(o) === rank(options[0]));
      if (options.length && DEFAULTED.has(f) && sameRating) return { input: text, kind: 'recognised', id: options[0], alternatives: options };
      if (options.length) return { input: text, kind: 'ambiguous', options };
    }
  }
  const all = allEntries();
  for (const pick of [(e: Entry) => e.names, (e: Entry) => e.short]) {
    for (const f of fs) {
      const ids = all.filter((e) => pick(e).some((x) => keyOf(x) === f)).map((e) => e.id);
      if (ids.length === 1) return { input: text, kind: 'recognised', id: ids[0] };
      if (ids.length > 1) return { input: text, kind: 'ambiguous', options: sortByUse(ids).slice(0, 6) };
    }
  }
  return null;
}

/** Splits pasted or typed text into separate ingredients: commas, semicolons, line breaks, bullets. */
export function splitIngredients(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of text.split(/[,;\n\r•·|]+/)) {
    const t = part.replace(/^\s*[-*\d.)]+\s+/, '').trim();
    const k = keyOf(t);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
}

export function recogniseAll(text: string): Recognised[] {
  return splitIngredients(text).map(recognise);
}

function sortByUse(ids: string[]): string[] {
  return [...ids].sort((a, b) => recipesHelped(b) - recipesHelped(a) || compareText(ingredientName(a), ingredientName(b)));
}

// ---------- Ranked search ----------

/** One typo (two for long words): "chiken" → "chicken", "papirka" → "paprika". */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  const max = b.length >= 7 ? 2 : 1;
  if (Math.abs(a.length - b.length) > max || a.length < 4) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length] <= max;
}

export interface SearchHit {
  id: string;
  /** 0 exact name, 1 exact alias / everyday word, 2 variety of it, 3 starts with it, 4 word match, 5 partial, 6 spelling suggestion. */
  tier: number;
  /** Tiers 3+ are related products, not interchangeable with what was typed. */
  related: boolean;
}

/**
 * Ranked ingredient search. "Rice" lists rice, white rice and the rice varieties first, then rice flour,
 * rice noodles, rice cakes and rice vinegar as related but distinct products. One result per food.
 */
export function searchIngredients(query: string, limit = 12): SearchHit[] {
  const q = keyOf(query);
  if (q.length < 2) return [];
  const qs = forms(q);
  const generic = qs.map((f) => GENERIC[f]).find(Boolean);
  const direct = new Set((generic ? (Array.isArray(generic) ? generic : [generic]) : []).map(kitchenId));
  const family = new Set<string>();
  for (const d of direct) for (const c of coverers(d)) family.add(c);
  const words = q.split(' ').filter((w) => w.length >= 3);
  if (!words.length) words.push(q);
  const fuzzy = q.length >= 4 && !q.includes(' ');
  const hits: SearchHit[] = [];
  for (const e of allEntries()) {
    const names = e.names.map(keyOf);
    const shorts = e.short.map(keyOf);
    let tier = 99;
    if (direct.has(e.id)) tier = 0;
    else if (shorts.some((s) => qs.includes(s))) tier = direct.size ? 1 : shorts[0] && qs.includes(shorts[0]) ? 0 : 1;
    else if (names.some((x) => qs.includes(x))) tier = 1;
    else if (family.has(e.id)) tier = 2;
    else if (names.some((x) => qs.some((f) => x.startsWith(`${f} `) || x === f))) tier = 3;
    else if (names.some((x) => qs.some((f) => new RegExp(`\\b${f}\\b`).test(x)))) tier = 4;
    else if (names.some((x) => x.includes(q) || words.every((w) => x.split(' ').some((y) => y.startsWith(w))))) tier = 5;
    else if (fuzzy && names.some((x) => x.split(' ').some((y) => near(y, q)))) tier = 6;
    if (tier < 99) hits.push({ id: e.id, tier, related: tier >= 3 });
  }
  // Varieties found by name ("Jasmine rice", "Brown rice") join the variety tier when they can stand in.
  for (const h of hits) if (h.tier >= 3 && [...direct].some((d) => coverers(d).includes(h.id))) h.tier = 2;
  for (const h of hits) h.related = h.tier >= 3;
  return hits
    .sort((a, b) => a.tier - b.tier || Number(recipesHelped(b.id) > 0) - Number(recipesHelped(a.id) > 0) || recipesHelped(b.id) - recipesHelped(a.id) || compareText(ingredientName(a.id), ingredientName(b.id)))
    .slice(0, limit);
}
