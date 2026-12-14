import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkDigit, createDetectionFilter, expandUpcE, lookupCodes, parseBarcode, validCheckDigit } from '../../src/lib/scanner/barcode';
import { analyzeProduct, normKey, parseIngredients, type ProductVerdict } from '../../src/lib/scanner/analyze';
import { CODE_INDEX, LEXICON, LEXICON_BY_ID } from '../../src/lib/scanner/lexicon';
import { prepareOcrText } from '../../src/lib/scanner/ocrText';
import { FOOD_BY_ID } from '../../src/data/foods';
import { SOURCE_BY_ID } from '../../src/data/sources';
import { associations } from '../../src/lib/scanner/journal';
import { addToActiveList, productItem } from '../../src/lib/scanner/groceryLink';
import { defaultData } from '../../src/lib/appData';
import { newPlan } from '../../src/lib/planner';
import { liveItems } from '../../src/lib/listModel';
import { effectiveDoc } from '../../src/lib/sync';
import type { LogEntry, ProductRecord } from '../../src/lib/scanner/types';
import {
  _resetProvidersForTests,
  cleanText,
  dedupe,
  lookupBarcode,
  mergeRefresh,
  offLookup,
  offRecord,
  offSearch,
  safeImageUrl,
  STALE_AFTER_MS,
} from '../../src/lib/scanner/providers';
import { handleProducts } from '../../worker/products';

const gtin = (s: string) => {
  const r = parseBarcode(s);
  if (!r.ok) throw new Error(`bad test barcode ${s}`);
  return r.gtin;
};

// ───────────────────────── Barcodes ─────────────────────────
describe('barcode validation', () => {
  it('computes GS1 check digits', () => {
    expect(checkDigit('400638133393')).toBe(1); // 4006381333931 — GS1 example
    expect(validCheckDigit('4006381333931')).toBe(true);
    expect(validCheckDigit('4006381333932')).toBe(false);
    expect(validCheckDigit('036000291452')).toBe(true); // UPC-A example from GS1 US
    expect(validCheckDigit('96385074')).toBe(true); // EAN-8 example
  });

  it('normalises EAN-13, UPC-A, EAN-8, UPC-E and GTIN-14', () => {
    expect(parseBarcode('4006381333931')).toMatchObject({ ok: true, gtin: { format: 'EAN-13', key: '4006381333931' } });
    expect(parseBarcode('0 36000 29145 2')).toMatchObject({ ok: true, gtin: { format: 'UPC-A', key: '0036000291452' } });
    expect(parseBarcode('96385074')).toMatchObject({ ok: true, gtin: { format: 'EAN-8', key: '96385074' } });
    expect(parseBarcode('04006381333931')).toMatchObject({ ok: true, gtin: { format: 'GTIN-14', key: '4006381333931' } });
    expect(expandUpcE('04252614')).toBe('042100005264');
    const upce = parseBarcode('04252614');
    expect(upce.ok && upce.gtin.format).toBe('UPC-E');
    expect(upce.ok && upce.gtin.key).toBe('0042100005264');
  });

  it('rejects empty, non-numeric, wrong-length and bad-check-digit input', () => {
    expect(parseBarcode('')).toEqual({ ok: false, error: 'empty' });
    expect(parseBarcode('40063813339A1')).toEqual({ ok: false, error: 'not_digits' });
    expect(parseBarcode('12345')).toEqual({ ok: false, error: 'length' });
    expect(parseBarcode('4006381333932')).toEqual({ ok: false, error: 'check_digit' });
  });

  it('looks up UPC-A products under both the 12- and 13-digit forms', () => {
    expect(lookupCodes(gtin('036000291452'))).toEqual(expect.arrayContaining(['0036000291452', '036000291452']));
  });

  it('requires repeated identical reads and suppresses duplicates during the cooldown', () => {
    let now = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const accept = createDetectionFilter(2, 4000);
    expect(accept('4006381333931')).toBe(false);
    expect(accept('4006381333931')).toBe(true);
    expect(accept('4006381333931')).toBe(false);
    now = 3000;
    expect(accept('4006381333931')).toBe(false);
    now = 5000;
    expect(accept('4006381333931')).toBe(true);
    expect(accept('5449000000996')).toBe(false);
    vi.restoreAllMocks();
  });
});

// ───────────────────────── Lexicon integrity ─────────────────────────
describe('ingredient lexicon', () => {
  it('has unique ids, EN and PT names, and terms', () => {
    expect(LEXICON.length).toBeGreaterThan(100);
    expect(LEXICON_BY_ID.size).toBe(LEXICON.length);
    for (const e of LEXICON) {
      expect(e.en && e.pt, e.id).toBeTruthy();
      expect(e.terms.length, e.id).toBeGreaterThan(0);
    }
  });

  it('links only to existing Food Guide records and sources', () => {
    for (const e of LEXICON) {
      if (e.food) expect(FOOD_BY_ID.has(e.food), `${e.id} → ${e.food}`).toBe(true);
      for (const s of e.sources ?? []) expect(SOURCE_BY_ID.has(s), `${e.id} → ${s}`).toBe(true);
    }
  });

  it('never marks an unverified ingredient as EAT', () => {
    for (const e of LEXICON) if (e.evidence === 'unverified') expect(e.status, e.id).not.toBe('eat');
  });

  it('maps polyol E/INS codes', () => {
    for (const c of ['420', '421', '953', '965', '966', '967']) expect(CODE_INDEX.get(c)?.status, c).toBe('avoid');
  });
});

// ───────────────────────── Analyzer ─────────────────────────
const verdict = (text: string, categories?: string[], complete = true) => analyzeProduct({ ingredientsText: text, categories, complete });
const statusOf = (text: string, ingredient: string) => {
  const a = verdict(text);
  return a.flat.find((n) => n.text.toLowerCase().includes(ingredient.toLowerCase()))?.status;
};

describe('product analysis — verdicts', () => {
  const cases: [string, string, ProductVerdict, string[]?][] = [
    ['garlic and onion powder', 'Tomatoes, water, garlic powder, onion powder, salt', 'avoid'],
    ['garlic-infused oil', 'Canola oil, garlic-infused olive oil, salt, citric acid', 'eat'],
    ['lactose-free milk', 'Milk (lactose-free), lactase enzyme, vitamin D3', 'eat'],
    ['regular milk powder', 'Sugar, palm oil, hazelnuts (13%), skimmed milk powder (8.7%), fat reduced cocoa (7.4%), emulsifier: lecithins (soya), vanillin', 'avoid'],
    ['Portuguese wheat flour', 'INGREDIENTES: Farinha de trigo enriquecida com ferro e ácido fólico, açúcar, gordura vegetal, sal. ALÉRGICOS: CONTÉM DERIVADOS DE TRIGO. PODE CONTER LEITE.', 'avoid'],
    ['French glucose-fructose syrup', 'Ingrédients : eau, sirop de glucose-fructose, arômes naturels, acide citrique, édulcorant (sucralose)', 'avoid'],
    ['polyols', 'Sweeteners (sorbitol, maltitol, xylitol), gum base, natural flavor, soy lecithin', 'avoid'],
    ['E420 code only', 'Sugar, glucose syrup (wheat), sweetener (E420), colour (E150d), potassium sorbate', 'avoid'],
    ['US HFCS', 'Water, high fructose corn syrup, contains 2% or less of: natural flavors, citric acid, sodium benzoate. Contains: soy', 'avoid'],
    ['plain rice', 'Rice, sunflower oil, salt', 'eat'],
    ['natural flavour is not assumed safe', 'Carbonated water, sugar, natural flavour, caffeine', 'check', ['en:sodas']],
    ['diet soda', 'Carbonated water, aspartame, acesulfame K, citric acid, caffeine', 'eat'],
    ['oat drink', 'Water, oats (10%), rapeseed oil, salt, calcium carbonate', 'limit'],
    ['soy protein isolate', 'Water, soy protein isolate, sugar, calcium phosphate', 'eat'],
    ['whole soybeans', 'Filtered water, whole soybeans, cane sugar', 'avoid'],
    ['chicory inulin', 'Chicory root fiber, rice flour, apple juice concentrate', 'avoid'],
    ['wheat starch', 'Wheat starch, sugar, salt', 'limit'],
    ['seasoning with declared contents', 'Potatoes, sunflower oil, seasoning (salt, paprika, sugar)', 'eat'],
    ['undeclared spices', 'Potatoes, sunflower oil, spices', 'check'],
    ['unknown ingredient', 'Rice, quillaja extract, salt', 'check'],
  ];
  for (const [name, text, expected, cats] of cases) {
    it(name, () => expect(verdict(text, cats).verdict).toBe(expected));
  }

  it('returns CHECK with no ingredient list, and never EAT', () => {
    const a = verdict('');
    expect(a.verdict).toBe('check');
    expect(a.reasons).toContain('noIngredients');
    expect(a.evidence).toBe('insufficient');
  });

  it('returns CHECK when the list may be incomplete, even if every ingredient is low', () => {
    const a = verdict('Rice, sunflower oil, salt', undefined, false);
    expect(a.verdict).toBe('check');
    expect(a.reasons).toContain('incomplete');
  });

  it('flags approximate (OCR) matches and keeps a high-FODMAP verdict', () => {
    const a = verdict('Rice, sunf1ower oil, sa1t, sorbitoi');
    expect(a.verdict).toBe('avoid');
    expect(a.flat.some((n) => n.fuzzy)).toBe(true);
  });

  it('a fuzzy-only match never produces EAT', () => {
    const a = verdict('Rice, salt, buttter');
    expect(a.flat.some((n) => n.fuzzy)).toBe(true);
    expect(a.verdict).not.toBe('eat');
  });

  it('ignores marketing claims, gluten-free statements and nutrition scores', () => {
    expect(verdict('Gluten free. Ingredients: rice flour, apple juice concentrate, salt').verdict).toBe('avoid');
  });

  it('keeps precautionary and allergen statements out of the ingredient analysis', () => {
    const a = verdict('Rice, salt. May contain: wheat, milk.');
    expect(a.verdict).toBe('eat');
    expect(a.precautions.join(' ')).toMatch(/may contain/i);
    expect(a.flat.some((n) => /wheat|milk/i.test(n.text))).toBe(false);
  });

  it('handles nested ingredients', () => {
    const { nodes } = parseIngredients('Chocolate chips (sugar, chocolate liquor, cocoa butter, milk fat, soy lecithin), corn flour, salt');
    expect(nodes[0].children.length).toBeGreaterThanOrEqual(4);
  });

  it('does not match substrings inside other words', () => {
    expect(statusOf('Rice, salt, peppermint oil', 'peppermint')).not.toBe('avoid');
    expect(statusOf('Rice, scallion greens', 'scallion')).not.toBe('avoid');
  });

  it('distinguishes vanilla bean and green beans from legumes', () => {
    expect(statusOf('Sugar, vanilla bean', 'vanilla')).not.toBe('avoid');
    expect(statusOf('Green beans, salt', 'green beans')).not.toBe('avoid');
  });

  it('handles negation ("no garlic", "sem lactose")', () => {
    expect(verdict('Rice, salt, no garlic').verdict).not.toBe('avoid');
  });

  it('normalises accents, punctuation, plurals and OCR digit swaps', () => {
    expect(normKey('Açúcar')).toBe(normKey('acucar'));
    expect(normKey('Tomatoes')).toBe(normKey('tomato'));
    expect(normKey('sa1t')).toBe('salt');
  });
});

describe('product analysis — regressions from real-product validation', () => {
  it('does not turn a comma-separated Food Guide name into a term ("White wine, dry" ≠ "dry")', () => {
    const a = verdict('Oat flour, Dry skim milk, Sunflower oil');
    expect(a.flat.find((n) => /skim milk/i.test(n.text))?.matches.map((m) => m.id)).not.toContain('white-wine');
    expect(a.triggers).not.toContain('alcohol');
  });

  it('never gives EAT to a drink whose only ingredient is "alcohol"', () => {
    expect(verdict('Alcool').verdict).toBe('check');
  });

  it('treats oils with declared plant sources as oils, not as those plants', () => {
    const a = verdict('Roasted Peanuts, Sugar, Fully Hydrogenated Vegetable Oils (Rapeseed, Cottonseed, Soybean), Salt.');
    expect(a.verdict).toBe('limit');
    expect(verdict('Chicken broth, vegetable oil (corn, canola and/or soybean), salt').flat.some((n) => n.status === 'avoid')).toBe(false);
  });

  it('ignores purpose notes such as "(added to maintain freshness)"', () => {
    expect(verdict('Water, erythorbic acid (preservative), sodium benzoate (added to maintain freshness)').verdict).toBe('eat');
  });

  it('ignores purpose notes such as "(preserves freshness)"', () => {
    const a = verdict('Carbonated water, sugar, citric acid, potassium sorbate (preserves freshness), stevia leaf extract');
    expect(a.flat.every((n) => n.status !== 'unknown')).toBe(true);
  });

  it('classifies a declared granola from its contents, and an undeclared one cautiously', () => {
    expect(statusOf('Granola (oats, sugar, canola oil, mixed tocopherols), salt', 'granola')).toBe('limit');
    expect(verdict('Granola, salt').verdict).toBe('avoid');
  });

  it('recognises bacterial cultures and phosphates', () => {
    expect(verdict('Rice, Bifidobacterium lactis, Dipotassium phosphate, trisodium phosphate, culture bactérienne').verdict).toBe('eat');
  });
});

describe('product analysis — drinks and triggers', () => {
  it('classifies regular beer from the Food Guide record, not its ingredient list', () => {
    const a = verdict('Water, barley malt, hops', ['en:beverages', 'en:alcoholic-beverages', 'en:beers']);
    expect(a.verdict).toBe('limit');
    expect(a.categoryFood).toBe('beer');
    expect(a.evidence).toBe('categoryRecord');
    expect(a.triggers).toEqual(expect.arrayContaining(['alcohol', 'carbonation']));
  });

  it('does not extend beer data to non-alcoholic or flavoured beers', () => {
    expect(verdict('Water, barley malt, hops', ['en:beers', 'en:non-alcoholic-beers']).verdict).toBe('check');
  });

  it('does not treat every carbonated or alcoholic drink as high-FODMAP', () => {
    expect(verdict('Grapes, sulphites', ['en:wines', 'en:red-wines']).verdict).toBe('limit');
    expect(verdict('Carbonated water, aspartame, citric acid').verdict).toBe('eat');
  });

  it('reports triggers separately from the FODMAP verdict', () => {
    const a = verdict('Carbonated water, aspartame, acesulfame K, citric acid, caffeine');
    expect(a.verdict).toBe('eat');
    expect(a.triggers).toEqual(expect.arrayContaining(['carbonation', 'caffeine']));
  });

  it('flags high fat only above the threshold', () => {
    expect(analyzeProduct({ ingredientsText: 'Rice, salt', fat100: 30 }).triggers).toContain('fat');
    expect(analyzeProduct({ ingredientsText: 'Rice, salt', fat100: 5 }).triggers).not.toContain('fat');
  });
});

// ───────────────────────── Providers (mocked network) ─────────────────────────
type Route = (url: string) => { status: number; body?: unknown; headers?: Record<string, string> } | 'network-error';

function mockFetch(route: Route) {
  const calls: string[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const r = route(url);
    if (r === 'network-error') throw new TypeError('Failed to fetch');
    return new Response(r.body === undefined ? '' : JSON.stringify(r.body), { status: r.status, headers: r.headers });
  });
  vi.stubGlobal('fetch', fn);
  return calls;
}

const OFF_PRODUCT = {
  code: '3017620422003',
  product_name: 'Hazelnut <b>spread</b>',
  brands: 'Example',
  categories_tags: ['en:spreads'],
  ingredients_text_en: 'Sugar, palm oil, hazelnuts, skimmed milk powder',
  lang: 'en',
  image_front_small_url: 'https://images.openfoodfacts.org/images/products/301/762/042/2003/front_en.small.jpg',
  states_tags: ['en:complete'],
  nutriments: { fat_100g: 30.9 },
  last_modified_t: 1700000000,
};

describe('product providers', () => {
  beforeEach(() => {
    _resetProvidersForTests();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('normalises and sanitises Open Food Facts data', () => {
    const r = offRecord(OFF_PRODUCT, gtin('3017620422003'), 'en', 1)!;
    expect(r.name).toBe('Hazelnut spread');
    expect(r.ingredientsText).toMatch(/milk powder/);
    expect(r.ingredientsComplete).toBe(true);
    expect(r.fat100).toBe(30.9);
    expect(r.provider).toBe('off');
    expect(r.sourceUrl).toBe('https://world.openfoodfacts.org/product/3017620422003');
  });

  it('marks lists flagged "to be completed" as incomplete', () => {
    const r = offRecord({ ...OFF_PRODUCT, states_tags: ['en:ingredients-to-be-completed'] }, null, 'en')!;
    expect(r.ingredientsComplete).toBe(false);
  });

  it('prefers the Portuguese ingredient list for Portuguese users', () => {
    const r = offRecord({ ...OFF_PRODUCT, ingredients_text_pt: 'Açúcar, óleo de palma' }, null, 'pt-BR')!;
    expect(r.ingredientsLang).toBe('pt');
  });

  it('accepts only https Open Food Facts image URLs and strips markup and control characters', () => {
    expect(safeImageUrl('https://images.openfoodfacts.org/x.jpg')).toBeTruthy();
    expect(safeImageUrl('http://images.openfoodfacts.org/x.jpg')).toBeUndefined();
    expect(safeImageUrl('https://evil.example/x.jpg')).toBeUndefined();
    expect(safeImageUrl('javascript:alert(1)')).toBeUndefined();
    expect(cleanText('<script>x</script>A\u0000B')).toBe('x AB');
  });

  it('identifies itself without personal data', async () => {
    const calls = mockFetch(() => ({ status: 200, body: { status: 'success', product: OFF_PRODUCT } }));
    await offLookup(gtin('3017620422003'), 'en');
    expect(calls[0]).toMatch(/^https:\/\/world\.openfoodfacts\.org\/api\/v3\/product\/3017620422003\?fields=.*&app_name=MyFODMAPKitchen&app_version=(\d+\.\d+\.\d+)$/);
    expect(calls[0].endsWith(`app_version=${(JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }).version}`)).toBe(true);
    expect(calls[0]).not.toMatch(/@|email/i);
  });

  it('serves a fresh cached product without any network request', async () => {
    const calls = mockFetch(() => ({ status: 500 }));
    const cached = { ...offRecord(OFF_PRODUCT, gtin('3017620422003'), 'en')!, retrievedAt: Date.now() };
    const res = await lookupBarcode(gtin('3017620422003'), { getCached: async () => cached, lang: 'en' });
    expect(res.fromCache).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('falls back to identification-only providers when Open Food Facts has no product', async () => {
    const calls = mockFetch((url) =>
      url.includes('openfoodfacts') ? { status: 404, body: { status: 'failure' } } : url.startsWith('/api/products/upc/') ? { status: 200, body: { found: true, name: 'Test crackers', brand: 'Brand' } } : { status: 200, body: { found: false, disabled: true } },
    );
    const res = await lookupBarcode(gtin('036000291452'), { getCached: async () => undefined, lang: 'en' });
    expect(res.product?.provider).toBe('upcitemdb');
    expect(res.product?.ingredientsText).toBe('');
    expect(calls.some((c) => c.startsWith('/api/products/upc/0036000291452'))).toBe(true);
    // Identification without ingredients never yields a classification.
    expect(analyzeProduct({ ingredientsText: res.product!.ingredientsText, complete: res.product!.ingredientsComplete }).verdict).toBe('check');
  });

  it('treats a disabled Cosmos provider as "not found"', async () => {
    mockFetch((url) => (url.includes('openfoodfacts') ? { status: 404, body: { status: 'failure' } } : { status: 200, body: { found: false, disabled: true } }));
    const res = await lookupBarcode(gtin('7891000100103'), { getCached: async () => undefined, lang: 'pt-BR' });
    expect(res.product).toBeNull();
  });

  it('opens the circuit on HTTP 429 and does not retry', async () => {
    const calls = mockFetch((url) => (url.includes('openfoodfacts') ? { status: 429, headers: { 'retry-after': '60' } } : { status: 200, body: { found: false } }));
    const res = await lookupBarcode(gtin('3017620422003'), { getCached: async () => undefined, lang: 'en' });
    expect(res.errors.map((e) => e.code)).toContain('rate_limited');
    expect(calls.filter((c) => c.includes('openfoodfacts'))).toHaveLength(1);
    // Breaker is open: the next lookup does not call Open Food Facts at all.
    const again = await lookupBarcode(gtin('4006381333931'), { getCached: async () => undefined, lang: 'en' });
    expect(again.errors.map((e) => e.code)).toContain('unavailable');
    expect(calls.filter((c) => c.includes('openfoodfacts'))).toHaveLength(1);
  });

  it('retries server errors with backoff, then reports the provider unavailable', async () => {
    const calls = mockFetch((url) => (url.includes('openfoodfacts') ? { status: 503 } : { status: 200, body: { found: false } }));
    const p = lookupBarcode(gtin('3017620422003'), { getCached: async () => undefined, lang: 'en' });
    await vi.runAllTimersAsync();
    const res = await p;
    expect(res.errors.map((e) => e.code)).toContain('unavailable');
    expect(calls.filter((c) => c.includes('openfoodfacts')).length).toBe(3);
  });

  it('times out a hanging request', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_u: string, init?: RequestInit) =>
          new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
      ),
    );
    const p = offLookup(gtin('3017620422003'), 'en').catch((e) => e);
    await vi.runAllTimersAsync();
    expect((await p).code).toBe('unavailable');
  });

  it('serves stale cached data when every provider fails', async () => {
    mockFetch(() => 'network-error');
    const old = { ...offRecord(OFF_PRODUCT, gtin('3017620422003'), 'en')!, retrievedAt: Date.now() - STALE_AFTER_MS - 1 };
    const p = lookupBarcode(gtin('3017620422003'), { getCached: async () => old, lang: 'en' });
    await vi.runAllTimersAsync();
    const res = await p;
    expect(res.product?.id).toBe(old.id);
    expect(res.stale).toBe(true);
  });

  it('serves cached data immediately when offline', async () => {
    const calls = mockFetch(() => ({ status: 200 }));
    vi.stubGlobal('navigator', { onLine: false });
    const old = { ...offRecord(OFF_PRODUCT, gtin('3017620422003'), 'en')!, retrievedAt: 0 };
    const res = await lookupBarcode(gtin('3017620422003'), { getCached: async () => old, lang: 'en' });
    expect(res.fromCache).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('deduplicates concurrent identical requests', async () => {
    let n = 0;
    const a = dedupe('k', async () => ++n);
    const b = dedupe('k', async () => ++n);
    expect(await a).toBe(1);
    expect(await b).toBe(1);
  });

  it('enforces the client-side search budget without calling the network', async () => {
    const calls = mockFetch(() => ({ status: 200, body: { hits: [] } }));
    for (let i = 0; i < 6; i++) await offSearch(`query ${i}`);
    await expect(offSearch('one more')).rejects.toMatchObject({ code: 'rate_limited' });
    expect(calls).toHaveLength(6);
  });

  it('keeps favourites and user corrections when a product is refreshed', () => {
    const fresh = offRecord(OFF_PRODUCT, gtin('3017620422003'), 'en')!;
    const old: ProductRecord = { ...fresh, favourite: true, userCorrected: true, ingredientsText: 'Corrected list', ingredientsSource: 'manual' };
    const merged = mergeRefresh(old, { ...fresh, ingredientsText: 'Provider list' });
    expect(merged.favourite).toBe(true);
    expect(merged.ingredientsText).toBe('Corrected list');
  });
});

// ───────────────────────── Worker gateway ─────────────────────────
describe('worker product gateway', () => {
  const store = new Map<string, Response>();
  const ctx = { waitUntil: (p: Promise<unknown>) => void p };
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('caches', {
      default: {
        match: async (r: Request) => store.get(r.url)?.clone(),
        put: async (r: Request, res: Response) => void store.set(r.url, res),
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  const call = (path: string, env: { COSMOS_TOKEN?: string } = {}, method = 'GET') => handleProducts(new Request(`https://app.test${path}`, { method }), env, ctx, new URL(`https://app.test${path}`));

  it('rejects invalid barcodes and other methods, so it is not an open proxy', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    expect((await call('/api/products/upc/4006381333932')).status).toBe(400);
    expect((await call('/api/products/upc/abc')).status).toBe(400);
    expect((await call('/api/products/upc/https%3A%2F%2Fevil.example')).status).toBe(400);
    expect((await call('/api/products/upc/4006381333931', {}, 'POST')).status).toBe(405);
    expect(f).not.toHaveBeenCalled();
  });

  it('keeps Cosmos disabled without a token', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    expect(await (await call('/api/products/cosmos/7891000100103')).json()).toEqual({ found: false, disabled: true });
    expect(f).not.toHaveBeenCalled();
  });

  it('returns only name, brand and category, and caches the answer', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ items: [{ title: 'Crackers <x>', brand: 'B', category: 'Food', offers: [{ price: 3 }], images: ['x'] }] }), { status: 200 }));
    vi.stubGlobal('fetch', f);
    const body = await (await call('/api/products/upc/0036000291452')).json();
    expect(body).toEqual({ found: true, name: 'Crackers x', brand: 'B', category: 'Food' });
    expect(String((f.mock.calls[0] as unknown[])[0])).toBe('https://api.upcitemdb.com/prod/trial/lookup?upc=0036000291452');
    await call('/api/products/upc/0036000291452');
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('stops calling the provider after a 429', async () => {
    const f = vi.fn(async () => new Response('', { status: 429, headers: { 'retry-after': '120' } }));
    vi.stubGlobal('fetch', f);
    expect((await call('/api/products/upc/0036000291452')).status).toBe(429);
    expect((await call('/api/products/upc/4006381333931')).status).toBe(429);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('enforces the shared daily quota before calling UPCitemdb, fails closed, and does not spend quota on cache hits', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ items: [{ title: 'Tea' }] }), { status: 200 }));
    vi.stubGlobal('fetch', f);
    const url = '/api/products/upc/0036000291452';
    const req = (q: (p: string, d: number, m: number) => Promise<boolean>) => handleProducts(new Request(`https://app.test${url}`), {}, ctx, new URL(`https://app.test${url}`), q);
    const denied = vi.fn(async () => false);
    expect((await req(denied)).status).toBe(429);
    expect(f).not.toHaveBeenCalled();
    expect((await req(async () => Promise.reject(new Error('down')))).status).toBe(429);
    expect(f).not.toHaveBeenCalled();
    const allowed = vi.fn(async (_p: string, perDay: number, perMinute: number) => perDay <= 100 && perMinute <= 6);
    expect((await req(allowed)).status).toBe(200);
    expect(allowed).toHaveBeenCalledWith('upcitemdb', 80, 5);
    await req(allowed);
    expect(allowed).toHaveBeenCalledTimes(1);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

// ───────────────────────── Journal and grocery ─────────────────────────
describe('symptom journal associations', () => {
  it('counts symptom entries within 24 hours, descriptively', () => {
    const h = 3600_000;
    const log: LogEntry[] = [
      { id: 'c1', kind: 'consumption', productId: 'p', productName: 'Bar', at: 0, quantity: 1, unit: 'unit', meal: 'snack' },
      { id: 'c2', kind: 'consumption', productId: 'p', productName: 'Bar', at: 100 * h, quantity: 1, unit: 'unit', meal: 'snack' },
      { id: 's1', kind: 'symptoms', at: 3 * h, scores: { bloating: 6, gas: 2 } },
      { id: 's2', kind: 'symptoms', at: 130 * h, scores: { pain: 8 } },
      { id: 's3', kind: 'symptoms', at: 101 * h, scores: { pain: 0 } },
    ];
    expect(associations(log)).toEqual([{ productId: 'p', productName: 'Bar', times: 2, after: 1, avgMax: 6 }]);
  });
});

describe('grocery list integration', () => {
  it('adds a scanned product to the active plan list once', () => {
    const data = defaultData();
    const plan = newPlan('Week');
    const profile = { ...data.profiles[0], plans: [plan], activePlanId: plan.id };
    const item = productItem('Crackers', 'Brand', 'CHECK', undefined, 1);
    const first = addToActiveList(profile, item, 1);
    expect(first.result).toBe('added');
    const doc = first.profile.plans[0].grocery!;
    expect(liveItems(doc).some((i) => i.name === 'Crackers — Brand (CHECK)')).toBe(true);
    expect(addToActiveList(first.profile, item, 2).result).toBe('exists');
  });

  it('queues the change for a shared list', () => {
    const data = defaultData();
    const plan = { ...newPlan('Week'), sharedListId: 'L'.repeat(22) };
    const shared = { listId: plan.sharedListId, invite: 'x'.repeat(16), status: 'active' as const, doc: { v: 1 as const, title: 'W', people: 2, items: [], updatedAt: 0 }, pending: [], rev: 0 };
    const profile = { ...data.profiles[0], plans: [plan], activePlanId: plan.id, sharedLists: [shared] } as unknown as typeof data.profiles[0];
    const r = addToActiveList(profile, productItem('Tea', undefined, 'EAT', undefined, 1), 1);
    expect(r.result).toBe('added');
    expect(liveItems(effectiveDoc(r.profile.sharedLists[0])).some((i) => i.name === 'Tea (EAT)')).toBe(true);
  });

  it('reports when there is no plan', () => {
    const data = defaultData();
    const profile = { ...data.profiles[0], plans: [] };
    expect(addToActiveList(profile, productItem('Tea', undefined, 'EAT', undefined, 1)).result).toBe('noPlan');
  });
});

describe('label OCR clean-up (real bilingual label photo, Dec 2026)', () => {
  // Text Tesseract returned for a photo of a Canadian bilingual label, as reported by the user.
  const OCR = [
    'E Protein /Protéines049 1',
    '| Sodium 5 mg 8',
    'M Calcium O mg 3',
    '4 Ng [ *5 % or less is a little, 15 % or more is a lot a',
    '+ | Ingredients: Enriched wheat flour e =',
    '| | Tapioca starch + Sugar ¢ Canola oil e',
    'k Sodium bicarbonate e Ammonium',
    'k e e Salt e Natural flavour e',
    '1 throsine e Sunset yellow',
    '* Rocou * Erythrosine e',
    '; PLACE. IF CUPS LOSE THEIR',
    'VEN TO 150°C (300°F), THEN TURN',
  ].join('\n');

  it('keeps only the ingredient section and turns misread bullets into commas', () => {
    const r = prepareOcrText(OCR);
    expect(r.trimmed).toBe(true);
    expect(r.text.startsWith('Enriched wheat flour, Tapioca starch, Sugar, Canola oil,')).toBe(true);
    expect(r.text).not.toMatch(/Protein|Sodium 5 mg|PLACE|150°C|\[/);
    const names = parseIngredients(r.text).nodes.map((n) => n.text);
    expect(names).toContain('Salt');
    expect(names).toContain('Natural flavour');
    expect(names).toContain('Erythrosine');
  });

  it('the unbalanced bracket from the nutrition table no longer swallows the list', () => {
    const nodes = parseIngredients(prepareOcrText(OCR).text).nodes;
    expect(nodes.length).toBeGreaterThan(8);
    expect(nodes[0].status).toBe('avoid');
    expect(analyzeProduct({ ingredientsText: prepareOcrText(OCR).text, complete: false, categories: [] }).verdict).toBe('avoid');
  });

  it('keeps Portuguese "e" as a word and keeps E-numbers', () => {
    const r = prepareOcrText('Informação nutricional\nIngredientes: farinha de trigo, mono e diglicerídeos,\ncorante e 160a.\nValidade: ver embalagem');
    expect(r.text).toBe('farinha de trigo, mono e diglicerídeos, corante e 160a.');
    expect(prepareOcrText('Ingredients: water • sugar, acid e 330').text).toBe('water, sugar, acid e 330');
  });

  it('keeps an allergen statement and stops after it; joins hyphenated line breaks', () => {
    const r = prepareOcrText('Ingredients: rice, pota-\ntoes, salt.\nContains: soy.\nDistributed by X');
    expect(r.text).toBe('rice, potatoes, salt.');
  });

  it('leaves text without an ingredient header for the user to edit', () => {
    const r = prepareOcrText('rice\nsalt');
    expect(r).toEqual({ text: 'rice\nsalt', trimmed: false });
  });

  it('recognises named synthetic colours', () => {
    for (const c of ['Erythrosine', 'Sunset yellow FCF', 'Allura red', 'Rouge allura', 'Tartrazine', 'Brilliant blue FCF', 'Amarelo crepúsculo']) {
      expect(parseIngredients(c).nodes[0].status, c).toBe('neutral');
    }
  });
});

describe('validation fixes (v1.1.1, real Open Food Facts lists)', () => {
  const v = (ingredientsText: string, categories: string[] = []) => analyzeProduct({ ingredientsText, categories, complete: true }).verdict;
  it('a word from a Food Guide synonym never stands for the whole food', () => {
    expect(v('Pure Organic Maple Syrup')).toBe('eat'); // not "Purê / compota de maçã" (applesauce)
    expect(v('Laranja')).not.toBe('limit'); // not "Pimentão amarelo/laranja"
    expect(v('Caranguejo')).toBe('eat'); // all-single-word synonyms still work
  });
  it('a list that starts with "Contains" is still a list', () => {
    expect(v('Contains pure filtered water, concentrated apple juice, less than 0.5% of: calcium citrate, vitamin c (ascorbic acid).')).toBe('avoid');
    expect(analyzeProduct({ ingredientsText: 'Rice, salt. Contains: milk.', complete: true }).precautions).toEqual(['Contains: milk']);
  });
  it('minerals, enzymes and antioxidants used in staples are recognised', () => {
    expect(v('Long grain rice enriched with niacin, Ferric phosphate, Thiamine mononitrate, Folic acid')).toBe('eat');
    expect(v('Rice flour, enzymes, L-cysteine hydrochloride, ascorbyl palmitate')).toBe('eat');
  });
  it('hops identify a beer without a category; barley and malt are not counted twice, other high-FODMAP ingredients are', () => {
    expect(v('Water, barley malt, hops')).toBe('limit');
    expect(v('Water, wheat malt, barley malt, hops')).toBe('avoid');
    expect(v('Water, barley malt, honey, hops')).toBe('avoid');
    expect(v('Water, barley malt, honey', ['en:beers'])).toBe('avoid');
    expect(v('Water, barley malt', ['en:beers'])).toBe('limit');
  });
  it('lactase in the list makes lactose-only dairy lactose-free; other FODMAPs still count', () => {
    expect(v('Milk, lactase enzyme, vitamin D3.')).toBe('eat');
    expect(v('Leite pasteurizado integral, enzima lactase, fermento lácteo')).toBe('eat');
    expect(v('Skim milk, cream, lactase, active bacterial cultures')).toBe('eat');
    expect(v('Skim milk, fructose, lactase')).toBe('avoid');
    expect(v('Milk, vitamin D3')).toBe('avoid');
  });
  it('a guessed match adds no trigger ("valor energético" is not an energy drink)', () => {
    expect(analyzeProduct({ ingredientsText: 'Polpa de goiaba, r energetico', complete: true }).triggers).toEqual([]);
  });
  it('OFF allergen markup is removed from ingredient texts', () => {
    expect(offRecord({ code: '0000000000017', ingredients_text_en: '_Whey_ protein isolate, _almonds_' }, null, 'en', 0)!.ingredientsText).toBe('Whey protein isolate, almonds');
  });
});

describe('allergen statements without a full stop (v1.1.1)', () => {
  it('do not carry the ingredient list away', () => {
    const a = analyzeProduct({ ingredientsText: 'Batata, Óleo Vegetal, Sal, Contém Glúten, Pode Conter Traços De Soja.', complete: true });
    expect(a.flat.map((n) => n.text)).toEqual(['Batata', 'Óleo Vegetal', 'Sal']);
    expect(a.precautions.length).toBe(2);
  });
});

describe('conjunctions between commas (v1.1.1)', () => {
  it('are not unknown ingredients', () => {
    expect(analyzeProduct({ ingredientsText: 'Rice, sugar, and less than 2% of: salt', complete: true }).verdict).toBe('eat');
  });
});

describe('lactase and beer corrections (v1.1.2, engine 1.0.3)', () => {
  const a = (ingredientsText: string, name?: string, categories: string[] = []) => analyzeProduct({ ingredientsText, name, categories, complete: true });
  it('lactase covers only the list it is declared in', () => {
    expect(a('Reduced fat milk (milk, lactase), cocoa').verdict).toBe('limit'); // parent milk and its sub-list
    expect(a('Whey, cookie pieces (rice flour, milk, lactase)').verdict).toBe('avoid'); // outer whey is untouched
    expect(a('Milk powder, filling (sugar, lactase)').verdict).toBe('avoid'); // lactase inside a component does not reach outer milk
    expect(a('Milk, lactase, whey').verdict).toBe('eat'); // same level
  });
  it('added lactose is never re-read as lactose-free', () => {
    expect(a('Milk, lactose, lactase').verdict).toBe('avoid');
  });
  it('a beer name together with barley or malt identifies a beer (Budweiser CA: "barley")', () => {
    const r = a('barley', 'Beer');
    expect(r.verdict).toBe('limit');
    expect(r.categoryFood).toBe('beer');
    expect(r.triggers).toEqual(expect.arrayContaining(['alcohol', 'carbonation']));
    expect(a('Água, malte de cevada, lúpulo', 'Cerveja Pilsen').verdict).toBe('limit');
    expect(a("malt d'orge, malt, amidon, eau", 'Bière').verdict).toBe('limit');
  });
  it('the name alone never decides', () => {
    expect(a('', 'Cerveja').verdict).toBe('check'); // no list
    expect(a('Water, sugar', 'Beer').verdict).toBe('eat'); // no brewing grain: ingredients decide
    expect(a('barley', 'Pearl barley').verdict).toBe('avoid'); // grain without a beer name
    expect(a('Carbonated water, sugar, caramel color, malt extract', 'Root beer').categoryFood).toBeUndefined(); // malt extract decides, not the beer rule
  });
  it('alcohol-free, wheat and other variety beers from the name stay CHECK, and wheat or honey still give AVOID', () => {
    expect(a('Água, malte, lúpulo', 'Cerveja sem álcool').verdict).toBe('check');
    expect(a('Water, barley malt, hops', 'Beer 0.0%').verdict).toBe('check');
    expect(a('Water, barley malt, hops', 'Wheat beer').verdict).toBe('check');
    expect(a('Water, barley malt, wheat, hops', 'Lager').verdict).toBe('avoid');
    const nonAlc = a('Água, malte, lúpulo', 'Cerveja sem álcool');
    expect(nonAlc.triggers).not.toContain('alcohol');
  });
});
