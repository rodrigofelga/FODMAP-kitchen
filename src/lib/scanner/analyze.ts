import { FOODS, FOOD_BY_ID, type FoodStatus, type Trigger, type Verification } from '../../data/foods';
import type { SourceId } from '../../data/sources';
import { FOOD_NAMES_PT } from '../../i18n/data/foods.pt-BR';
import { CODE_INDEX, LEXICON, LEXICON_BY_ID, PRECAUTION_MARKERS, SOURCE_WORDS, type FodmapGroup, type LexEntry, type LexEvidence, type LexNote, type LexStatus } from './lexicon';

/**
 * Ingredient-list parser and product classifier.
 *
 * Pure and synchronous: results are recomputed from the stored ingredient text
 * whenever a product is shown, so cached products are re-analysed with the
 * current engine without any network request.
 */

/** Bump when classification rules change; shown with each result. */
export const ENGINE_VERSION = '1.0.3';

export type ProductVerdict = 'eat' | 'limit' | 'avoid' | 'check';
export type ItemStatus = LexStatus | 'unknown';

export interface MatchRef {
  kind: 'lex' | 'food';
  id: string;
  status: LexStatus;
  evidence: LexEvidence | Verification;
  groups: FodmapGroup[];
  note: LexNote;
  sources: SourceId[];
  trigger?: Trigger;
}

export interface IngredientNode {
  /** Text as printed (percentages removed). */
  text: string;
  status: ItemStatus;
  matches: MatchRef[];
  /** Matched by a 1–2 character difference (possible OCR/typing error). */
  fuzzy: boolean;
  /** Parenthesised source declaration, e.g. "wheat" in "glucose syrup (wheat)". */
  sourceNote?: string;
  /** Negative claims attached to it, e.g. "lactose-free". */
  claims: string[];
  children: IngredientNode[];
}

export type Reason =
  | 'noIngredients'
  | 'incomplete'
  | 'hasAvoid'
  | 'hasUnknown'
  | 'hasUncertain'
  | 'hasFuzzy'
  | 'hasLimit'
  | 'allClear'
  | 'beer'
  | 'beerVariety'
  | 'alcoholFree'
  | 'wine'
  | 'sweetWine'
  | 'cider'
  | 'rum'
  | 'spirit'
  | 'tequila';

export interface ProductAnalysis {
  verdict: ProductVerdict;
  reasons: Reason[];
  ingredients: IngredientNode[];
  /** Leaves (and parents with their own match) in printed order. */
  flat: IngredientNode[];
  precautions: string[];
  triggers: Trigger[];
  groups: FodmapGroup[];
  /** Food Guide record used for a category rule (beer, wine…), if any. */
  categoryFood?: string;
  evidence: 'categoryRecord' | 'ingredients' | 'insufficient';
  engineVersion: string;
}

export interface ProductInput {
  ingredientsText: string;
  /** Product name; only used to recognise a beer whose list shows brewing grains. */
  name?: string;
  /** Open Food Facts category tags, e.g. "en:beers". */
  categories?: string[];
  /** Fat per 100 g / 100 ml, when the provider gives it. */
  fat100?: number;
  /** False when the list is known to be partial (unconfirmed OCR, user-marked). */
  complete?: boolean;
}

// ---------- Normalisation ----------

function singular(w: string): string {
  if (w.length <= 3 || /\d/.test(w)) return w;
  if (w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.endsWith('oes')) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) return w.slice(0, -1);
  return w;
}

/** Lower-case, accent-free, punctuation-free, singular words; fixes common OCR digit/letter swaps. */
export function normKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/(?<=[a-z])0(?=[a-z])/g, 'o')
    .replace(/(?<=[a-z])1(?=[a-z])/g, 'l')
    .replace(/(?<=[a-z])5(?=[a-z])/g, 's')
    .replace(/(?<=[a-z])\|(?=[a-z])/g, 'l')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map(singular)
    .join(' ');
}

// ---------- Term index (lexicon + Food Guide) ----------

interface Term {
  words: string[];
  ref: MatchRef;
  /** 0 = lexicon (wins ties), 1 = Food Guide. */
  priority: number;
}

const RANK: Record<LexStatus, number> = { neutral: 0, eat: 1, limit: 2, uncertain: 3, avoid: 4 };
const worst = (a: LexStatus, b: LexStatus) => (RANK[a] >= RANK[b] ? a : b);

function lexRef(e: LexEntry): MatchRef {
  const food = e.food ? FOOD_BY_ID.get(e.food) : undefined;
  return {
    kind: 'lex',
    id: e.id,
    status: food ? (food.status as FoodStatus) : e.status,
    evidence: food ? food.verification : e.evidence,
    groups: e.groups,
    note: e.note,
    sources: e.sources ?? food?.sources ?? [],
    trigger: e.trigger,
  };
}

let index: Map<string, Term[]> | null = null;
let allTerms: Term[] = [];

function addTerm(map: Map<string, Term[]>, words: string[], ref: MatchRef, priority: number) {
  if (!words.length) return;
  const t: Term = { words, ref, priority };
  const list = map.get(words[0]);
  if (list) list.push(t);
  else map.set(words[0], [t]);
  allTerms.push(t);
}

/** Words that are never a food name on their own (colours, claims, forms). */
const FRAGMENT_STOP = new Set(['vermelho', 'vermelha', 'laranja', 'amarelo', 'amarela', 'verde', 'green', 'gold', 'diet', 'zero', 'light', 'pure', 'plain', 'simples']);

/** Guide aliases that mean something else on a label ("valor energético" in a nutrition table). */
const LABEL_AMBIGUOUS = new Set(['energetico']);

function cleanGuideName(s: string): string[] {
  const name = s.replace(/\([^)]*\)/g, ' ').split(',')[0]; // "White wine, dry" must not make "dry" a term.
  const whole = normKey(name);
  // "onion/garlic" (no spaces) is a variant inside one name, not a list of synonyms.
  const parts = name.split(/\s\/\s|;| or | ou /).map((x) => normKey(x)).filter(Boolean);
  // A one-word part only stands alone when every part is one word ("Caranguejo / siri"). Otherwise it is
  // part of a longer name ("Purê / compota de maçã" must not make "pure" mean applesauce).
  const allSingle = parts.every((x) => !x.includes(' '));
  const keep = parts.length > 1 ? parts.filter((x) => (allSingle || x.includes(' ')) && !FRAGMENT_STOP.has(x)) : parts;
  return [...new Set([whole, ...keep])].filter((x) => x.length >= 3 && !/^\d+$/.test(x) && !LABEL_AMBIGUOUS.has(x));
}

function getIndex(): Map<string, Term[]> {
  if (index) return index;
  const map = new Map<string, Term[]>();
  allTerms = [];
  for (const e of LEXICON) {
    const ref = lexRef(e);
    for (const term of e.terms) addTerm(map, normKey(term).split(' '), ref, 0);
  }
  // Food Guide names and aliases (EN + PT). A name shared by records with different
  // statuses takes the most cautious one.
  const guide = new Map<string, MatchRef>();
  for (const f of FOODS) {
    const names = [f.name, FOOD_NAMES_PT[f.id] ?? '', ...(f.aliases ?? [])];
    const ref: MatchRef = { kind: 'food', id: f.id, status: f.status, evidence: f.verification, groups: [], note: 'guide', sources: f.sources ?? [], trigger: f.triggers?.[0] };
    for (const n of names)
      for (const k of cleanGuideName(n)) {
        const prev = guide.get(k);
        if (!prev) guide.set(k, ref);
        else if (RANK[ref.status] > RANK[prev.status]) guide.set(k, ref);
      }
  }
  for (const [k, ref] of guide) addTerm(map, k.split(' '), ref, 1);
  index = map;
  return map;
}

interface Hit {
  start: number;
  end: number;
  term: Term;
}

const NEG_BEFORE = new Set(['sem', 'sans', 'without', 'no', 'zero', 'isento', 'livre', 'nao']);
const NEG_AFTER = new Set(['free']);

function findHits(words: string[]): Hit[] {
  const map = getIndex();
  const hits: Hit[] = [];
  for (let i = 0; i < words.length; i++) {
    for (const t of map.get(words[i]) ?? []) {
      if (i + t.words.length > words.length) continue;
      let ok = true;
      for (let j = 1; j < t.words.length; j++) if (words[i + j] !== t.words[j]) ok = false;
      if (ok) hits.push({ start: i, end: i + t.words.length, term: t });
    }
  }
  hits.sort((a, b) => b.end - b.start - (a.end - a.start) || a.term.priority - b.term.priority || RANK[b.term.ref.status] - RANK[a.term.ref.status]);
  const taken: Hit[] = [];
  for (const h of hits) if (!taken.some((x) => h.start < x.end && x.start < h.end)) taken.push(h);
  return taken.sort((a, b) => a.start - b.start);
}

function isNegated(words: string[], h: Hit): boolean {
  const before = words[h.start - 1];
  const before2 = words.slice(Math.max(0, h.start - 2), h.start).join(' ');
  return (before !== undefined && NEG_BEFORE.has(before)) || ['free from', 'free of', 'isento de', 'livre de'].includes(before2) || NEG_AFTER.has(words[h.end] ?? '');
}

function levenshtein(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

function fuzzyRef(key: string): MatchRef | null {
  if (key.length < 6) return null;
  getIndex();
  const max = key.length >= 10 ? 2 : 1;
  let best: { d: number; t: Term } | null = null;
  for (const t of allTerms) {
    const w = t.words.join(' ');
    if (w.length < 6) continue;
    const d = levenshtein(key, w, max);
    if (d <= max && (!best || d < best.d || (d === best.d && RANK[t.ref.status] > RANK[best.t.ref.status]))) best = { d, t };
  }
  return best?.t.ref ?? null;
}

// ---------- Parsing ----------

const CODE_RE = /\b(?:e|ins)\s?-?\s?(\d{3,4}[a-d]?)(?:\s?\(?[ivx]+\)?)?\b/gi;

function codesIn(text: string): MatchRef[] {
  const out: MatchRef[] = [];
  for (const m of text.matchAll(CODE_RE)) {
    const e = CODE_INDEX.get(m[1].toLowerCase());
    if (e) out.push(lexRef(e));
  }
  const bare = text.trim().match(/^(\d{3,4}[a-d]?)$/);
  if (bare) {
    const e = CODE_INDEX.get(bare[1].toLowerCase());
    if (e) out.push(lexRef(e));
  }
  return out;
}

/** Splits at commas/semicolons outside brackets. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth = Math.max(0, depth - 1);
    if ((ch === ',' || ch === ';') && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

const PCT = /\(?\s*\d+(?:[.,]\d+)?\s*%\s*\)?/g;

function stripHeaders(s: string): string {
  return s.replace(/(^|[\s.;:])(ingredients?|ingredientes?|ingr[ée]dients?|composi[çc][ãa]o)\s*[:：]/gi, '$1, ');
}

/** Separates allergen / precautionary statements from the ingredient list. */
export function splitStatements(raw: string): { list: string; precautions: string[] } {
  let text = stripHeaders(raw.replace(/\r/g, '\n'));
  text = text
    .replace(/\b(?:contains?\s+)?(?:\d+(?:[.,]\d+)?\s*%\s+or less of|less than\s+\d+(?:[.,]\d+)?\s*%\s+of)\s*[:]?/gi, ', ')
    .replace(/\b(?:cont[ée]m\s+)?menos de\s+\d+(?:[.,]\d+)?\s*%\s+de\s*[:]?/gi, ', ')
    .replace(/\b(?:contient\s+)?moins de\s+\d+(?:[.,]\d+)?\s*%\s+de\s*[:]?/gi, ', ')
    .replace(/\band\s*\/\s*or\b|\be\s*\/\s*ou\b|\bet\s*\/\s*ou\b/gi, ',');
  // An allergen or precaution statement that follows the list without a full stop ("Batata, Sal, Contém Glúten, Pode Conter Soja")
  // starts a new sentence, so it cannot carry the list away with it. "Contains 2% or less of" was handled above.
  text = text.replace(/(?<!\b(?:may|also|pode|podem|peut|n[aã]o))(?:[,;]\s*|\s+)(?=(?:pode(?:m)? conter|may (?:also )?contain|peut contenir|contains?|cont[eé]m|contient|n[aã]o cont[eé]m|al[eé]rgicos|al[eé]rg[eê]nicos|allergens?|allergy advice)(?![\p{L}\p{N}])(?!\s*(?:less|\d|menos|moins|one or more|um ou mais|un ou plusieurs)))/giu, '. ');
  // Sentences: periods outside brackets, or line breaks.
  const sentences: string[] = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth = Math.max(0, depth - 1);
    const isBreak = ch === '\n' || (ch === '.' && depth === 0 && !/\d/.test(text[i + 1] ?? '') && !/\d/.test(text[i - 1] ?? ''));
    if (isBreak) {
      sentences.push(cur);
      cur = '';
    } else cur += ch;
  }
  sentences.push(cur);
  const keep: string[] = [];
  const precautions: string[] = [];
  for (const s of sentences) {
    const t = s.trim();
    if (!t) continue;
    const k = normKey(t);
    const allergenStatement = /^(contain|contem|contient|allergen|allergy advice|alergico|alergenico|nao contem gluten|contem gluten|sem gluten|gluten free)\b/.test(k) && !/^(contain|contem|contient) (less|menos|moins)\b/.test(k);
    if (allergenStatement || PRECAUTION_MARKERS.some((m) => ` ${k} `.includes(` ${normKey(m)} `))) precautions.push(t);
    else keep.push(t);
  }
  // "Contains pure filtered water, concentrated apple juice, …" is the whole list, not an allergen statement.
  if (!keep.length && precautions.length) {
    const i = precautions.findIndex((p) => /^(contains?|contem|contient)\s*:?\s/i.test(normKey(p) + ' ') && (p.match(/,/g)?.length ?? 0) >= 2);
    if (i >= 0) keep.push(precautions.splice(i, 1)[0].replace(/^\s*(contains?|cont[eé]m|contient)\s*:?\s*/i, ''));
  }
  return { list: keep.join(', '), precautions };
}

/** "canola and/or soybean" → every part is a source word. */
function isSourceList(k: string): boolean {
  const parts = k.split(/ (?:and|or|e|ou|et)(?: (?:and|or|e|ou|et))* /).filter(Boolean);
  return parts.length > 0 && parts.every((p) => SOURCE_WORDS.has(p));
}

/** Parenthesised notes about purpose, e.g. "(preserves freshness)", "(for colour)", "(conservante)". */
const FUNCTIONAL = /^(?:(?:added|used|adicionado|ajoute) )?(?:to |para |pour )?(?:preserv|protect|maintain|retain|promote|keep|help|prevent|conserv|manter|manten|ajud|evit)|^(?:for|para|pour) |^(?:a |an |um |uma )?(?:colou?r|freshness|flavou?r|preservative|antioxidant|leavening|emulsifier|thickener|stabili[sz]er|conservante|antioxidante|corante|conservateur|colorant)$/;
export function isFunctionalNote(text: string): boolean {
  return FUNCTIONAL.test(normKey(text));
}

function isClaimOnly(text: string): boolean {
  const words = normKey(text).split(' ').filter(Boolean);
  if (!words.length) return false;
  const hits = findHits(words);
  return hits.length > 0 && hits.every((h) => isNegated(words, h)) && words.length <= hits.reduce((n, h) => n + (h.end - h.start), 0) + 3;
}

/** Lactase applies to the list it is declared in (and that list's sub-ingredients), never to an outer list. */
function parseToken(raw: string, depth: number): IngredientNode | null {
  const outer = lactaseInList;
  try {
    return parseTokenIn(raw, depth);
  } finally {
    lactaseInList = outer;
  }
}

function parseTokenIn(raw: string, depth: number): IngredientNode | null {
  let text = raw.replace(PCT, ' ').replace(/\s+/g, ' ').trim().replace(/^[\s,.:;*-]+|[\s,.:;*]+$/g, '');
  if (!text) return null;
  // A conjunction left between commas ("nonfat dry milk, and less than 0.5% of: …") is not an ingredient.
  if (/^(and|or|e|ou|et|y)$/i.test(text)) return null;
  // "Emulsifier: lecithins" — the part after a top-level colon is the ingredient.
  let d = 0;
  for (let i = 0; i < text.length; i++) {
    if ('([{'.includes(text[i])) d++;
    if (')]}'.includes(text[i])) d--;
    if (text[i] === ':' && d === 0) {
      const right = text.slice(i + 1).trim();
      if (right) text = right.includes(',') && depth < 3 ? `${text.slice(0, i)} (${right})` : right;
      break;
    }
  }
  // Brackets → children.
  const open = text.search(/[([{]/);
  let parentText = text;
  let inner = '';
  if (open >= 0) {
    let depthB = 0;
    let close = -1;
    for (let i = open; i < text.length; i++) {
      if ('([{'.includes(text[i])) depthB++;
      if (')]}'.includes(text[i])) {
        depthB--;
        if (depthB === 0) {
          close = i;
          break;
        }
      }
    }
    inner = close > 0 ? text.slice(open + 1, close) : text.slice(open + 1);
    parentText = `${text.slice(0, open)} ${close > 0 ? text.slice(close + 1) : ''}`.replace(/\s+/g, ' ').trim();
  }
  // "Reduced fat milk (milk, lactase)": the lactase covers this ingredient and its sub-ingredients.
  if (inner.trim() && hasLactase(inner)) lactaseInList = true;
  const node: IngredientNode = { text: text.replace(/\s+/g, ' '), status: 'unknown', matches: [], fuzzy: false, claims: [], children: [] };
  const parentWords = normKey(parentText).split(' ').filter(Boolean);
  const parentHits = findHits(parentWords);
  const parentRefined = parentHits.some((h) => h.term.ref.kind === 'lex' && LEXICON.find((e) => e.id === h.term.ref.id)?.refined);

  let mergedText = parentText;
  if (inner.trim()) {
    const parts = depth < 4 ? splitTop(inner) : [];
    for (const p of parts) {
      const k = normKey(p.replace(PCT, ''));
      if (!k) continue;
      if (parentRefined && (SOURCE_WORDS.has(k) || isSourceList(k))) {
        node.sourceNote = node.sourceNote ? `${node.sourceNote}, ${p.trim()}` : p.trim();
        continue;
      }
      if (isFunctionalNote(p)) continue;
      if (isClaimOnly(p)) {
        node.claims.push(p.trim());
        mergedText = `${mergedText} ${p}`;
        continue;
      }
      const codeOnly = codesIn(p);
      if (codeOnly.length && /^\s*(?:(?:e|ins)\s?-?\s?)?\d{3,4}[a-d]?\s*$/i.test(p)) {
        node.matches.push(...codeOnly);
        continue;
      }
      const child = parseToken(p, depth + 1);
      if (child) node.children.push(child);
    }
  }

  // Own matches (with claims merged so "milk (lactose-free)" reads as lactose-free milk).
  const words = normKey(mergedText).split(' ').filter(Boolean);
  const hits = findHits(words);
  const negated = hits.filter((h) => isNegated(words, h));
  for (const h of hits) if (!negated.includes(h)) node.matches.push(lactaseInList && isLactoseOnly(h.term.ref) ? lactoseFreeRef() : h.term.ref);
  for (const h of negated) node.claims.push(words.slice(Math.max(0, h.start - 1), h.end + 1).join(' '));
  node.matches.push(...codesIn(parentText));
  if (!node.matches.length && !node.children.length && words.length) {
    if (negated.length) return null; // a pure claim such as "gluten-free" is not an ingredient
    const fz = fuzzyRef(words.join(' '));
    if (fz) {
      node.matches.push(fz);
      node.fuzzy = true;
    }
  }
  if (!node.matches.length && !node.children.length && !words.length) return null;

  // Status: own matches; a container's "composition not declared" is resolved by its declared children.
  let own: LexStatus | null = null;
  for (const m of node.matches) {
    if (node.children.length && ((m.status === 'uncertain' && m.note === 'composite') || (m.kind === 'lex' && LEXICON_BY_ID.get(m.id)?.container))) continue;
    own = own ? worst(own, m.status) : m.status;
  }
  let status: ItemStatus = own ?? (node.children.length ? 'neutral' : 'unknown');
  for (const c of node.children) {
    if (c.status === 'unknown') status = status === 'avoid' ? 'avoid' : 'unknown';
    else if (status !== 'unknown') status = worst(status as LexStatus, c.status);
    else if (c.status === 'avoid') status = 'avoid';
  }
  node.status = status;
  return node;
}

/**
 * Lactase in the list means the manufacturer broke down the lactose (that is how lactose-free milk is made),
 * so dairy whose only FODMAP is lactose reads as lactose-free dairy. Other FODMAPs in the product still count.
 */
let lactaseInList = false;
// Added lactose itself is never re-read: only milk-based ingredients that the lactase acts on.
const isLactoseOnly = (r: MatchRef) => r.id !== 'lactose' && (r.status === 'avoid' || r.status === 'limit') && r.groups.length > 0 && r.groups.every((g) => g === 'lactose');
/** True when lactase is declared at this list's own level (text inside brackets belongs to a sub-ingredient). */
function hasLactase(list: string): boolean {
  let top = list;
  for (let prev = ''; prev !== top; ) {
    prev = top;
    top = top.replace(/\([^()]*\)|\[[^[\]]*\]|\{[^{}]*\}/g, ' ');
  }
  return findHits(normKey(top).split(' ').filter(Boolean)).some((h) => h.term.ref.id === 'lactase');
}
const lactoseFreeRef = () => lexRef(LEXICON_BY_ID.get('lactose-free-milk')!);

export function parseIngredients(raw: string): { nodes: IngredientNode[]; precautions: string[] } {
  const { list, precautions } = splitStatements(raw);
  lactaseInList = hasLactase(list);
  const nodes: IngredientNode[] = [];
  try {
    for (const tok of splitTop(list)) {
      const n = parseToken(tok, 0);
      if (n) nodes.push(n);
    }
  } finally {
    lactaseInList = false;
  }
  return { nodes, precautions };
}

function flatten(nodes: IngredientNode[], out: IngredientNode[] = []): IngredientNode[] {
  for (const n of nodes) {
    if (n.matches.length || !n.children.length) out.push(n);
    flatten(n.children, out);
  }
  return out;
}

// ---------- Product classification ----------

const has = (cats: string[], ...tags: string[]) => tags.some((t) => cats.includes(t));

/** Drink categories with a Food Guide record (beer, wine, spirits); the guide record decides. */
function categoryRule(cats: string[]): { food?: string; verdict: ProductVerdict; reason: Reason } | null {
  if (!cats.length) return null;
  if (has(cats, 'en:non-alcoholic-beers', 'en:alcohol-free-beers', 'en:low-alcohol-beers')) return { verdict: 'check', reason: 'alcoholFree' };
  if (has(cats, 'en:ciders')) return { food: 'cider', verdict: 'avoid', reason: 'cider' };
  if (has(cats, 'en:rums')) return { food: 'rum', verdict: 'avoid', reason: 'rum' };
  if (has(cats, 'en:tequilas')) return { verdict: 'check', reason: 'tequila' };
  if (has(cats, 'en:wheat-beers', 'en:fruit-beers', 'en:flavoured-beers')) return { verdict: 'check', reason: 'beerVariety' };
  if (has(cats, 'en:beers')) return { food: 'beer', verdict: 'limit', reason: 'beer' };
  if (has(cats, 'en:dessert-wines', 'en:sweet-wines', 'en:fortified-wines', 'en:ports', 'en:sherries')) return { food: 'sticky-wine', verdict: 'avoid', reason: 'sweetWine' };
  if (has(cats, 'en:red-wines')) return { food: 'red-wine', verdict: 'limit', reason: 'wine' };
  if (has(cats, 'en:white-wines', 'en:rose-wines', 'en:sparkling-wines', 'en:champagnes', 'en:wines')) return { food: 'white-wine', verdict: 'limit', reason: 'wine' };
  if (has(cats, 'en:vodkas', 'en:gins', 'en:whiskies', 'en:whiskeys', 'en:brandies', 'en:cognacs')) return { verdict: 'limit', reason: 'spirit' };
  return null;
}

/** Beer named on the label: "Beer", "Bière", "Cerveja", lager, pilsner, IPA, stout… (not root or ginger beer). */
const BEER_NAME = /\b(beer|biere|bier|cerveja|cerveza|lager|pilsner|pilsen|pils|ipa|stout|porter|ale)\b/;
const NOT_BEER_NAME = /\b(root|ginger|birch|butter)\s+(beer|ale)\b|\bbeer\s+(bread|batter|battered|cheese|mustard|sausage|jerky|nut)/;
const ALCOHOL_FREE_NAME = /\b(non ?alcoholic|alcohol ?free|sem alcool|sans alcool|zero alcool|0 0)\b/;
const BEER_VARIETY_NAME = /\b(wheat|weiss|weizen|witbier|blanche|trigo|fruit|fruta|honey|mel)\b/;

/**
 * Without an Open Food Facts category, a beer is recognised from its list: hops, or a beer name together with
 * barley or malt in the list (e.g. Budweiser CA: "barley"). The name alone never decides, and an empty list never does.
 */
function listBeerRule(name: string, flat: IngredientNode[]): { food?: string; verdict: ProductVerdict; reason: Reason } | null {
  const ids = (n: IngredientNode) => n.matches.map((m) => m.id);
  const hops = flat.some((n) => ids(n).includes('hops'));
  const grain = flat.some((n) => ids(n).some((id) => id === 'barley' || id === 'malt'));
  const key = normKey(name.replace(/0[.,]0/g, ' 0 0 '));
  const named = BEER_NAME.test(key) && !NOT_BEER_NAME.test(key);
  if (!hops && !(named && grain)) return null;
  if (ALCOHOL_FREE_NAME.test(key)) return { verdict: 'check', reason: 'alcoholFree' };
  if (named && BEER_VARIETY_NAME.test(key)) return { verdict: 'check', reason: 'beerVariety' };
  return { food: 'beer', verdict: 'limit', reason: 'beer' };
}

function categoryTriggers(cats: string[]): Trigger[] {
  const t: Trigger[] = [];
  if (has(cats, 'en:alcoholic-beverages', 'en:beers', 'en:wines', 'en:spirits', 'en:ciders') && !has(cats, 'en:non-alcoholic-beers', 'en:alcohol-free-beers')) t.push('alcohol');
  if (has(cats, 'en:carbonated-drinks', 'en:sodas', 'en:sparkling-waters', 'en:beers', 'en:sparkling-wines', 'en:energy-drinks')) t.push('carbonation');
  if (has(cats, 'en:coffees', 'en:coffee-drinks', 'en:energy-drinks', 'en:colas', 'en:teas', 'en:iced-teas')) t.push('caffeine');
  return t;
}

export function analyzeProduct(input: ProductInput): ProductAnalysis {
  const { nodes, precautions } = parseIngredients(input.ingredientsText ?? '');
  const flat = flatten(nodes);
  const cats = input.categories ?? [];
  const triggers = new Set<Trigger>(categoryTriggers(cats));
  const groups = new Set<FodmapGroup>();
  for (const n of flat)
    for (const m of n.matches) {
      // A guessed (fuzzy) match is not evidence of a trigger ("valor energético" is not an energy drink).
      if (!n.fuzzy) {
        if (m.trigger) triggers.add(m.trigger);
        // Every trigger of the linked Food Guide record (e.g. orange juice: acidity).
        const foodId = m.kind === 'food' ? m.id : LEXICON_BY_ID.get(m.id)?.food;
        for (const tr of (foodId && FOOD_BY_ID.get(foodId)?.triggers) || []) triggers.add(tr);
      }
      if (m.status === 'avoid' || m.status === 'limit' || m.status === 'uncertain') for (const g of m.groups) groups.add(g);
    }
  // NHS front-of-pack: "high" fat is more than 17.5 g per 100 g.
  if (input.fat100 !== undefined && input.fat100 > 17.5) triggers.add('fat');

  const base = { ingredients: nodes, flat, precautions, triggers: [...triggers], groups: [...groups], engineVersion: ENGINE_VERSION };
  // Without an OFF category, the list (hops, or a beer name with barley/malt) identifies a beer (wheat still counts).
  const catRule = categoryRule(cats);
  const listRule = catRule ? null : listBeerRule(input.name ?? '', flat);
  const rule = catRule ?? listRule;
  if (listRule) {
    if (listRule.reason !== 'alcoholFree') triggers.add('alcohol');
    triggers.add('carbonation');
    base.triggers = [...triggers];
  }
  if (rule) {
    // A category rule never makes a product look better than its ingredients. Beer is brewed from barley
    // and malt (the Food Guide beer record already accounts for them); any other high-FODMAP ingredient counts.
    const exempt = (n: IngredientNode) => (rule.reason === 'beer' ? n.matches.every((m) => m.id === 'barley' || m.id === 'malt') : rule.reason === 'wine' || rule.reason === 'spirit');
    const anyAvoid = flat.some((n) => n.status === 'avoid' && !exempt(n));
    const verdict = anyAvoid ? 'avoid' : rule.verdict;
    const reasons: Reason[] = [rule.reason];
    if (!nodes.length) reasons.push('noIngredients');
    return { ...base, verdict, reasons, categoryFood: rule.food, evidence: rule.food ? 'categoryRecord' : 'insufficient' };
  }

  if (!nodes.length) return { ...base, verdict: 'check', reasons: ['noIngredients'], evidence: 'insufficient' };
  const statuses = flat.map((n) => n.status);
  const reasons: Reason[] = [];
  if (statuses.includes('avoid')) reasons.push('hasAvoid');
  if (statuses.includes('unknown')) reasons.push('hasUnknown');
  if (statuses.includes('uncertain')) reasons.push('hasUncertain');
  if (flat.some((n) => n.fuzzy)) reasons.push('hasFuzzy');
  if (input.complete === false) reasons.push('incomplete');
  if (statuses.includes('limit')) reasons.push('hasLimit');

  let verdict: ProductVerdict;
  if (reasons.includes('hasAvoid')) verdict = 'avoid';
  else if (reasons.some((r) => r === 'hasUnknown' || r === 'hasUncertain' || r === 'hasFuzzy' || r === 'incomplete')) verdict = 'check';
  else if (reasons.includes('hasLimit')) verdict = 'limit';
  else {
    verdict = 'eat';
    reasons.push('allClear');
  }
  return { ...base, verdict, reasons, evidence: verdict === 'check' ? 'insufficient' : 'ingredients' };
}

// ---------- OCR support ----------

let vocab: string[] | null = null;

/**
 * Suggests the full word for a fragment that looks cut off at the edge of a
 * photo ("throsine" → "erythrosine", "bicarbo" → "bicarbonate"). Returns null
 * when there is no single plausible completion. A suggestion is only shown to
 * the user; it is never applied without their confirmation.
 */
export function completionFor(fragment: string): string | null {
  const f = normKey(fragment);
  if (f.length < 4 || f.includes(' ') || /\d/.test(f)) return null;
  if (getIndex().get(f)?.some((t) => t.words.length === 1)) return null; // already a whole known word
  if (!vocab) vocab = [...new Set(allTerms.flatMap((t) => t.words).filter((w) => w.length >= 6 && !/\d/.test(w)))];
  if (vocab.includes(f)) return null;
  const found = vocab.filter((w) => w.length >= f.length + 2 && (w.endsWith(f) || w.startsWith(f)));
  if (!found.length || found.length > 2) return null;
  return found.sort((a, b) => a.length - b.length)[0];
}

/** True when the words are a known ingredient term (or contain one). */
export function isKnownText(text: string): boolean {
  const words = normKey(text).split(' ').filter(Boolean);
  return words.length > 0 && (findHits(words).length > 0 || codesIn(text).length > 0);
}
