import { completionFor, parseIngredients, type IngredientNode } from './analyze';

/**
 * Turns text recognised from label photos into something the user can review.
 *
 * A label photo usually also captures the nutrition table, a second-language
 * copy of the list, preparation instructions and marketing text, and OCR reads
 * the round bullets between ingredients as "e", "+", "¢" or "*". This module
 * finds the ingredient section(s) per language, cleans separators, keeps
 * every removed line (with the reason) and every label declaration
 * ("contains", "may contain", "lactose-free", serving size…) separately, and
 * flags words that look cut off. Nothing here is applied silently: the UI
 * shows the original text, the cleaned list, the removed text and the
 * suggestions, and the user confirms the final list.
 */

export type OcrLang = 'en' | 'fr' | 'pt' | 'unknown';
export type RemovedReason = 'beforeList' | 'nutrition' | 'instructions' | 'afterList' | 'overlap';
export type DeclarationKind = 'contains' | 'mayContain' | 'lactoseFree' | 'sugarFree' | 'glutenFree' | 'sweetener' | 'serving' | 'warning';

export interface OcrSection {
  lang: OcrLang;
  /** How the start of the list was found. */
  heading: 'exact' | 'fuzzy' | 'none';
  /** Cleaned ingredient list. */
  text: string;
  /** Approximate number of top-level ingredients. */
  items: number;
  /** An unmatched bracket was removed. */
  bracketFixed: boolean;
  /** The section started at a language change rather than a heading. */
  boundaryUncertain: boolean;
}

export interface OcrRemoved {
  text: string;
  reason: RemovedReason;
}

export interface OcrDeclaration {
  text: string;
  kind: DeclarationKind;
}

export interface OcrResult {
  original: string;
  sections: OcrSection[];
  removed: OcrRemoved[];
  declarations: OcrDeclaration[];
  /** A photo seems to repeat lines of the previous one, but not exactly enough to remove them. */
  possibleOverlap: boolean;
}

export interface OcrSuspect {
  text: string;
  kind: 'truncated' | 'unknown';
  suggestion?: string;
}

// ---------- Line classification ----------

const strip = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const HEAD_WORDS: { re: RegExp; lang: OcrLang | 'enfr' }[] = [
  { re: /\b(list of ingredients|ingredient list|ingredients list)\b/, lang: 'en' },
  { re: /\bliste des ingredients\b/, lang: 'fr' },
  { re: /\b(lista de ingredientes|ingredientes|composicao)\b/, lang: 'pt' },
  { re: /\bingredients?\b/, lang: 'enfr' },
];
const HEAD_TARGETS = ['ingredients', 'ingredient', 'ingredientes'];

function lev(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

interface Heading {
  /** Index in the original line where the list text starts. */
  rest: number;
  lang: OcrLang;
  confidence: 'exact' | 'fuzzy';
}

/** Finds an ingredient heading at the start of a line (after OCR junk) or followed by a colon. */
export function findHeading(line: string): Heading | null {
  const s = strip(line);
  if (s.length !== line.length) return null; // unexpected normalisation length change; skip rather than mis-slice
  for (const h of HEAD_WORDS) {
    const m = h.re.exec(s);
    if (!m) continue;
    const before = s.slice(0, m.index);
    const after = s.slice(m.index + m[0].length);
    const atStart = !/[a-z]{3,}/.test(before);
    const colon = /^\s*[:：;.]/.test(after);
    if (!atStart && !colon) continue;
    let lang: OcrLang = h.lang === 'enfr' ? 'unknown' : h.lang;
    if (h.lang === 'enfr' && /[éÉ]/.test(line.slice(m.index, m.index + m[0].length))) lang = 'fr';
    const colonLen = after.match(/^\s*[:：;.]?/)?.[0].length ?? 0;
    return { rest: m.index + m[0].length + colonLen, lang, confidence: 'exact' };
  }
  // OCR-damaged headings: "lngredients:", "Ingredlents", "INGREDIENTES".
  const tokens = [...s.matchAll(/[a-z0-9|]+/g)].slice(0, 3);
  for (const t of tokens) {
    const w = t[0].replace(/[1|]/g, 'i').replace(/0/g, 'o');
    if (w.length < 9 || w.length > 13) continue;
    const near = HEAD_TARGETS.find((x) => lev(w, x) <= 2);
    if (!near) continue;
    const after = s.slice((t.index ?? 0) + t[0].length);
    const colonLen = after.match(/^\s*[:：;.]?/)?.[0].length ?? 0;
    return { rest: (t.index ?? 0) + t[0].length + colonLen, lang: near === 'ingredientes' ? 'pt' : 'unknown', confidence: 'fuzzy' };
  }
  return null;
}

const NUTRITION =
  /\b(nutrition|nutritive|nutritional|nutricional|valeur nutritive|amount per|per serving|daily value|valeur quotidienne|% vd|%vd|valor energetico|calories|kcal|kj|protein|proteines?|proteinas?|total fat|lipides|gorduras?|carbohydrate|glucides|carboidratos?|fibre|fiber|fibres|fibra|cholesterol|sodium|sodio|potassium|potassio|calcium|calcio|iron|fer|ferro|sugars|sucres|acucares|saturated|satures|saturadas|trans)\b/;
const NUM_UNIT = /(\d|\bo)\s*(mg|g|kcal|kj|%)(\b|$)/;
const INSTRUCTIONS =
  /\b(preheat|oven|place in|store in|keep in|refrigerate|best before|directions|instructions|four|conserver|refrigerer|mode d.emploi|meilleur avant|modo de (preparo|usar|conservar)|validade|lote|bake|baking|cuire|cuisson|cozinhar|microwave|micro.?ondes|aquecer|chauffer|distributed by|distribue par|fabricado por|made in|produit du|produto do|www|http)\b|\d\s*°\s*[cf]\b/;

function isNutritionLine(s: string): boolean {
  return NUTRITION.test(s) && (NUM_UNIT.test(s) || /\b(nutrition|nutritive|nutricional|daily value|valeur)\b/.test(s));
}

// Declarations (kept separately; never treated as ingredients).
const DECLARATIONS: { kind: DeclarationKind; re: RegExp }[] = [
  { kind: 'mayContain', re: /\b(may contain|peut contenir|pode conter|traces? (of|de)|tracos de|made in a facility|fabrique dans|produced in a facility)\b/ },
  { kind: 'lactoseFree', re: /\b(lactose[- ]free|sans lactose|zero lactose|sem lactose|isento de lactose|baixo teor de lactose|low lactose)\b/ },
  { kind: 'sugarFree', re: /\b(sugar[- ]free|no sugar added|no added sugar|sans sucre|sem acucar|zero acucar|sem adicao de acucar|unsweetened|non sucre)\b/ },
  { kind: 'glutenFree', re: /\b(gluten[- ]free|sans gluten|sem gluten|nao contem gluten|contem gluten)\b/ },
  { kind: 'sweetener', re: /\b(sweetener|sweeteners|sweetened with|edulcorant|edulcorants|edulcorante|edulcorantes|phenylketonurics|phenylalanine|fenilalanina)\b/ },
  { kind: 'warning', re: /\b(laxative|laxatif|laxativo)\b/ },
  { kind: 'serving', re: /\b(serving size|per serving|portion|porcao)\b/ },
  { kind: 'contains', re: /^\W*(contains?|contient|contem|alergicos|allergens?)\b(?!\s*(\d|less|moins|menos))/ },
];

export function declarationKind(line: string): DeclarationKind | null {
  const s = strip(line);
  for (const d of DECLARATIONS) if (d.re.test(s)) return d.kind;
  return null;
}

// Language markers (accent-free). Words shared by two languages are left out, and so is
// Portuguese "e", because OCR reads bullets as "e".
const MARKERS: Record<Exclude<OcrLang, 'unknown'>, Set<string>> = {
  en: new Set('and of with sugar flour wheat oil salt milk water starch flavour flavor colour color enriched modified corn syrup powder dried yellow blue red citric acid vegetable whole skim cream cheese butter egg eggs rice soy natural spices onion garlic honey'.split(' ')),
  fr: new Set('et du des avec sucre farine ble huile sel lait eau amidon saveur arome aromes naturel naturelle colorant enrichie mais sirop poudre jaune bleu rouge acide vegetale entier creme fromage beurre oeufs riz epices oignon ail miel la le les'.split(' ')),
  pt: new Set('do da dos das com acucar farinha trigo oleo sal leite agua amido aroma aromatizante corante enriquecida milho xarope po amarelo azul vermelho acido vegetal integral queijo manteiga ovo ovos arroz soja especiarias cebola alho mel'.split(' ')),
};

export function lineLanguage(line: string): OcrLang {
  const words = strip(line).split(/[^a-z]+/).filter(Boolean);
  const score = { en: 0, fr: 0, pt: 0 };
  for (const w of words) for (const l of ['en', 'fr', 'pt'] as const) if (MARKERS[l].has(w)) score[l]++;
  const sorted = (Object.entries(score) as [Exclude<OcrLang, 'unknown'>, number][]).sort((a, b) => b[1] - a[1]);
  return sorted[0][1] >= 2 && sorted[0][1] > sorted[1][1] ? sorted[0][0] : 'unknown';
}

// ---------- Cleaning ----------

const BULLET_CHARS = /[•·●∙◆▪■◦]/g;
/** Stand-alone symbols that OCR produces from a bullet. */
const BULLET_TOKENS = /(^|\s)[+¢©*«»®°#~\-–—](?=\s|$)/g;
/** A lone lowercase "e" is a misread bullet in English and French (it is a word in Portuguese). Not before an additive number ("e 330"). */
const BULLET_E = /(^|\s)e(?=\s+(?!\d{3})|\s*$)/g;

export function balanceBrackets(s: string): { text: string; fixed: boolean } {
  const out: string[] = [];
  const stack: number[] = [];
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  let fixed = false;
  for (const ch of s) {
    if ('([{'.includes(ch)) {
      stack.push(out.length);
      out.push(ch);
    } else if (ch in pairs) {
      const top = stack.length ? out[stack[stack.length - 1]] : '';
      if (top === pairs[ch]) {
        stack.pop();
        out.push(ch);
      } else fixed = true;
    } else out.push(ch);
  }
  for (const i of stack) {
    out[i] = ' ';
    fixed = true;
  }
  return { text: out.join(''), fixed };
}

/** Normalises commas without breaking decimals ("0,5 %"). */
function tidy(s: string): string {
  return s
    .replace(/\s+/g, ' ')
    .replace(/\s*,(?:\s*,)*\s*/g, (m: string, off: number, all: string) => (m === ',' && /\d/.test(all[off - 1] ?? '') && /\d/.test(all[off + 1] ?? '') ? ',' : ', '))
    .replace(/^[\s,.:;]+|[\s,:;]+$/g, '')
    .trim();
}

function joinLines(lines: string[]): string {
  let text = '';
  for (const l of lines) {
    const prev = text.slice(-2, -1);
    const sameCase = (/[a-zà-ÿ]/.test(prev) && /^[a-zà-ÿ]/.test(l)) || (/[A-ZÀ-Ý]/.test(prev) && /^[A-ZÀ-Ý]{2}/.test(l));
    if (text.endsWith('-') && sameCase) text = text.slice(0, -1) + l;
    else text = text ? `${text} ${l}` : l;
  }
  return text;
}

const INLINE_DECL = /(^|[.;]\s*)((?:contains?|contient|cont[ée]m|may contain|peut contenir|pode conter|al[ée]rgicos)\b(?!\s*(?:\d|less|moins|menos)).*)$/i;

function cleanSection(lines: string[], lang: OcrLang, declarations: OcrDeclaration[]): { text: string; fixed: boolean } {
  let text = joinLines(lines);
  const decl = text.match(INLINE_DECL);
  if (decl && decl.index !== undefined) {
    const d = decl[2].trim();
    declarations.push({ text: d, kind: declarationKind(d) ?? 'contains' });
    text = text.slice(0, decl.index + decl[1].length);
  }
  text = text.replace(BULLET_CHARS, ',').replace(BULLET_TOKENS, '$1,');
  if (lang === 'en' || lang === 'fr') text = text.replace(BULLET_E, '$1,');
  const b = balanceBrackets(text.replace(/\s=\s*/g, ' '));
  return { text: tidy(b.text), fixed: b.fixed };
}

const countItems = (s: string) => (s ? s.split(/,(?![^()[\]]*[)\]])/).filter((x) => x.trim()).length : 0);

// ---------- Multiple photographs ----------

const lineKey = (s: string) => strip(s).replace(/[^a-z0-9]+/g, '');

/**
 * Joins the text of several photos. Lines at the start of a photo that exactly
 * repeat the end of the previous one (the overlap between shots) are removed and
 * reported; near-matches are only flagged.
 */
export function combinePhotos(texts: string[]): { text: string; removed: OcrRemoved[]; possibleOverlap: boolean } {
  const removed: OcrRemoved[] = [];
  let possibleOverlap = false;
  const out: string[] = [];
  texts.forEach((t, idx) => {
    const lines = t.replace(/\r/g, '').split('\n').filter((l) => l.trim());
    if (idx > 0 && out.length) {
      const tail = out.slice(-6).map(lineKey);
      let drop = 0;
      for (let k = Math.min(6, lines.length, tail.length); k >= 1; k--) {
        const head = lines.slice(0, k).map(lineKey);
        const end = tail.slice(-k);
        if (head.join('').length >= 12 && head.every((h, i) => h === end[i])) {
          drop = k;
          break;
        }
      }
      if (drop) lines.splice(0, drop).forEach((l) => removed.push({ text: l, reason: 'overlap' }));
      else {
        const a = tail[tail.length - 1] ?? '';
        const b = lineKey(lines[0] ?? '');
        if (a.length >= 10 && b.length >= 10 && lev(a.slice(-30), b.slice(0, 30)) <= Math.floor(Math.min(a.length, b.length, 30) * 0.3)) possibleOverlap = true;
      }
    }
    out.push(...lines);
  });
  return { text: out.join('\n'), removed, possibleOverlap };
}

// ---------- Main ----------

const CONTAINS_LINE = /^\W*(contains?|contient|cont[ée]m|may contain|peut contenir|pode conter|al[ée]rgicos)\b(?!\s*(\d|less|moins|menos))/i;

/** Analyses recognised text: one photo (`raw`), or several (`photos`, joined with overlap detection). */
export function processOcr(raw: string, photos?: string[]): OcrResult {
  const multi = !!photos && photos.length > 1;
  const combined = multi ? combinePhotos(photos) : { text: raw, removed: [] as OcrRemoved[], possibleOverlap: false };
  const original = multi ? photos.join('\n\n') : raw;
  const lines = combined.text
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.replace(/[|¦]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const removed: OcrRemoved[] = [...combined.removed];
  const declarations: OcrDeclaration[] = [];
  type Sec = { lang: OcrLang; heading: OcrSection['heading']; lines: string[]; boundaryUncertain: boolean };
  const sections: Sec[] = [];
  const anyHeading = lines.some((l) => findHeading(l));
  let cur: Sec | null = null;
  let done = false;
  const addDecl = (l: string) => {
    const k = declarationKind(l);
    if (k && !declarations.some((d) => d.text === l)) declarations.push({ text: l, kind: k });
    return k;
  };

  for (const l of lines) {
    const s = strip(l);
    const h = findHeading(l);
    if (h) {
      cur = { lang: h.lang, heading: h.confidence, lines: [], boundaryUncertain: false };
      sections.push(cur);
      done = false;
      const rest = l.slice(h.rest).trim();
      if (rest) cur.lines.push(rest);
      continue;
    }
    if (isNutritionLine(s)) {
      if (/\b(serving size|per serving|portion|porcao)\b/.test(s)) addDecl(l);
      removed.push({ text: l, reason: 'nutrition' });
      if (cur) done = true;
      continue;
    }
    if (INSTRUCTIONS.test(s)) {
      addDecl(l);
      removed.push({ text: l, reason: 'instructions' });
      if (cur) done = true;
      continue;
    }
    if (cur && !done) {
      // Instructions printed in capitals after a mixed-case list.
      const mixed = cur.lines.some((x) => /[a-zà-ÿ]{3}/.test(x));
      if (mixed && /[A-Z]{3,}.*[A-Z]{3,}/.test(l) && !/[a-zà-ÿ]{2}/.test(l)) {
        removed.push({ text: l, reason: 'instructions' });
        done = true;
        continue;
      }
      if (CONTAINS_LINE.test(l)) {
        addDecl(l);
        done = true;
        continue;
      }
      // A change of language without a heading (the heading was cut off or missing).
      const ll = lineLanguage(l);
      const secLang = cur.lang !== 'unknown' ? cur.lang : lineLanguage(cur.lines.join(' '));
      if (ll !== 'unknown' && secLang !== 'unknown' && ll !== secLang && cur.lines.length) {
        if (cur.lang === 'unknown') cur.lang = secLang;
        cur = { lang: ll, heading: 'none', lines: [l], boundaryUncertain: true };
        sections.push(cur);
        continue;
      }
      cur.lines.push(l);
      continue;
    }
    if (!anyHeading && !done) {
      // No heading anywhere: every line that is not nutrition or instructions may be the list.
      if (!cur) {
        cur = { lang: 'unknown', heading: 'none', lines: [], boundaryUncertain: true };
        sections.push(cur);
      }
      if (CONTAINS_LINE.test(l)) {
        addDecl(l);
        continue;
      }
      cur.lines.push(l);
      continue;
    }
    addDecl(l);
    removed.push({ text: l, reason: cur ? 'afterList' : 'beforeList' });
  }

  // A section without a heading that continues the previous section's language is the same list.
  for (let i = sections.length - 1; i > 0; i--) {
    const a = sections[i - 1];
    const b = sections[i];
    if (b.heading === 'none' && a.lang !== 'unknown' && a.lang === b.lang) {
      a.lines.push(...b.lines);
      sections.splice(i, 1);
    }
  }
  const out: OcrSection[] = sections
    .map((sec) => {
      const lang = sec.lang !== 'unknown' ? sec.lang : lineLanguage(sec.lines.join(' '));
      const c = cleanSection(sec.lines, lang, declarations);
      return { lang, heading: sec.heading, text: c.text, items: countItems(c.text), bracketFixed: c.fixed, boundaryUncertain: sec.boundaryUncertain };
    })
    .filter((x) => x.text);
  return { original, sections: out, removed, declarations, possibleOverlap: combined.possibleOverlap };
}

function leaves(nodes: IngredientNode[], out: IngredientNode[] = []): IngredientNode[] {
  for (const n of nodes) {
    if (!n.children.length) out.push(n);
    else leaves(n.children, out);
  }
  return out;
}

/**
 * Words in the (possibly edited) list that are not recognised, and fragments
 * that look cut off with a suggested completion. Recomputed on every edit.
 */
export function reviewList(text: string): OcrSuspect[] {
  const out: OcrSuspect[] = [];
  const seen = new Set<string>();
  for (const n of leaves(parseIngredients(text).nodes)) {
    if (n.status !== 'unknown') continue;
    const words = n.text.split(/\s+/).filter((w) => /[a-zà-ÿ]{3}/i.test(w));
    let truncated = false;
    for (const w of new Set([words[0], words[words.length - 1]])) {
      if (!w) continue;
      const sug = completionFor(w.replace(/[^\p{L}]/gu, ''));
      if (sug && !seen.has(w)) {
        seen.add(w);
        out.push({ text: w, kind: 'truncated', suggestion: sug });
        truncated = true;
      }
    }
    if (!truncated && !seen.has(n.text)) {
      seen.add(n.text);
      out.push({ text: n.text, kind: 'unknown' });
    }
  }
  return out;
}

/** A list may only be marked complete when its start was found and nothing looks cut off. */
export function canBeComplete(text: string, headingFound: boolean): boolean {
  const t = text.trim();
  if (!headingFound || !t) return false;
  if (/[,(\-–]$/.test(t)) return false;
  return !reviewList(t).some((s) => s.kind === 'truncated');
}

/** Applies a suggestion the user accepted: replaces that fragment once. */
export function applySuggestion(text: string, s: OcrSuspect): string {
  if (!s.suggestion) return text;
  const i = text.indexOf(s.text);
  return i < 0 ? text : text.slice(0, i) + s.suggestion + text.slice(i + s.text.length);
}

/** The best single list (first section with a heading), for simple callers and tests. */
export function prepareOcrText(raw: string): { text: string; trimmed: boolean } {
  const r = processOcr(raw);
  const headed = r.sections.find((s) => s.heading !== 'none');
  if (!headed) return { text: raw.replace(/[|¦]/g, ' ').replace(BULLET_CHARS, ', ').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim(), trimmed: false };
  return { text: headed.text, trimmed: true };
}
