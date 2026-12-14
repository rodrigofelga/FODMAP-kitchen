import { lookupCodes, type Gtin } from './barcode';
import { ENGINE_VERSION } from './analyze';
import type { ProductRecord, ProviderId } from './types';

/**
 * Product providers and the lookup waterfall.
 *
 * Open Food Facts is called directly from the device: its rate limits are per
 * user (15 product reads and 10 searches per minute), and routing every user
 * through the Worker would share one limit across all users. UPCitemdb (no
 * ingredients) and Cosmos (disabled without a token) go through the Worker,
 * which holds credentials, caches answers and protects the free quota.
 */

export const OFF_BASE = 'https://world.openfoodfacts.org';
export const OFF_SEARCH = 'https://search.openfoodfacts.org/search';
const APP = 'MyFODMAPKitchen';
/** Browsers cannot set a custom User-Agent, so the app identifies itself with these parameters (no personal data). */
declare const __APP_VERSION__: string;
const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
/** Cached products are refreshed after this long when online. */
export const STALE_AFTER_MS = 30 * 24 * 3600 * 1000;

export type LookupError = 'offline' | 'not_found' | 'rate_limited' | 'unavailable' | 'invalid_response';

export class ProviderError extends Error {
  constructor(
    public code: LookupError,
    public provider: ProviderId,
  ) {
    super(`${provider}: ${code}`);
  }
}

// ---------- Resilience helpers ----------

interface Breaker {
  failures: number;
  openUntil: number;
}
const breakers = new Map<ProviderId, Breaker>();
const windows = new Map<string, number[]>();
const inflight = new Map<string, Promise<unknown>>();

/** Client-side budgets, below the providers' published limits. */
export const BUDGETS = { offProduct: 10, offSearch: 6 } as const;

function takeBudget(name: keyof typeof BUDGETS, now = Date.now()): boolean {
  const list = (windows.get(name) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= BUDGETS[name]) {
    windows.set(name, list);
    return false;
  }
  list.push(now);
  windows.set(name, list);
  return true;
}

function breakerOpen(p: ProviderId, now = Date.now()): boolean {
  const b = breakers.get(p);
  return !!b && b.openUntil > now;
}
function recordFailure(p: ProviderId, retryAfterMs = 0) {
  const b = breakers.get(p) ?? { failures: 0, openUntil: 0 };
  b.failures++;
  if (b.failures >= 3 || retryAfterMs) b.openUntil = Date.now() + Math.max(retryAfterMs, 60_000);
  breakers.set(p, b);
}
function recordSuccess(p: ProviderId) {
  breakers.delete(p);
}

export function _resetProvidersForTests() {
  breakers.clear();
  windows.clear();
  inflight.clear();
}

/** Deduplicates concurrent identical requests. */
export function dedupe<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const p = fn().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url: string, provider: ProviderId, opts: { timeoutMs?: number; retries?: number } = {}): Promise<{ status: number; body: unknown }> {
  const { timeoutMs = 8000, retries = 2 } = opts;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ProviderError('offline', provider);
  if (breakerOpen(provider)) throw new ProviderError('unavailable', provider);
  let attempt = 0;
  for (;;) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
      clearTimeout(timer);
      if (res.status === 429 || res.status >= 500) {
        const ra = Number(res.headers.get('retry-after')) * 1000 || 0;
        if (attempt < retries && res.status !== 429) {
          await sleep(Math.min(4000, 600 * 2 ** attempt + Math.random() * 300));
          attempt++;
          continue;
        }
        recordFailure(provider, res.status === 429 ? ra || 60_000 : 0);
        throw new ProviderError(res.status === 429 ? 'rate_limited' : 'unavailable', provider);
      }
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        if (res.status === 404) return { status: 404, body: null };
        recordFailure(provider);
        throw new ProviderError('invalid_response', provider);
      }
      recordSuccess(provider);
      return { status: res.status, body };
    } catch (e) {
      clearTimeout(timer);
      if (e instanceof ProviderError) throw e;
      if (attempt < retries) {
        await sleep(Math.min(4000, 600 * 2 ** attempt + Math.random() * 300));
        attempt++;
        continue;
      }
      recordFailure(provider);
      throw new ProviderError(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'unavailable', provider);
    }
  }
}

// ---------- Sanitising untrusted provider text ----------

/** Plain text only: control characters removed, length capped. React escapes it on render. */
export function cleanText(v: unknown, max = 300): string | undefined {
  if (typeof v !== 'string') return undefined;
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : undefined;
}

function cleanTags(v: unknown, max = 40): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && /^[a-z]{2}:[\w-]{1,80}$/.test(x)).slice(0, max) : [];
}

/** Only Open Food Facts image URLs over https are shown. */
export function safeImageUrl(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && (u.hostname === 'images.openfoodfacts.org' || u.hostname === 'static.openfoodfacts.org') ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

// ---------- Open Food Facts ----------

const OFF_FIELDS = [
  'code', 'product_name', 'product_name_en', 'product_name_fr', 'product_name_pt', 'generic_name', 'brands', 'categories_tags', 'quantity', 'serving_size',
  'ingredients_text', 'ingredients_text_en', 'ingredients_text_fr', 'ingredients_text_pt', 'lang', 'labels_tags', 'image_front_small_url', 'last_modified_t',
  'states_tags', 'nutriments',
].join(',');

export function offRecord(raw: unknown, gtin: Gtin | null, lang: string, now = Date.now()): ProductRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const code = typeof p.code === 'string' && /^\d{6,14}$/.test(p.code) ? p.code : gtin?.key;
  if (!code) return null;
  const want = lang.startsWith('pt') ? ['pt', 'en', 'fr'] : ['en', 'fr', 'pt'];
  let ingredients: string | undefined;
  let ingredientsLang: string | undefined;
  for (const l of want) {
    const t = cleanText(p[`ingredients_text_${l}`], 4000);
    if (t) {
      ingredients = t;
      ingredientsLang = l;
      break;
    }
  }
  if (!ingredients) {
    ingredients = cleanText(p.ingredients_text, 4000);
    ingredientsLang = cleanText(p.lang, 5);
  }
  // OFF marks allergens as _milk_ in ingredient texts.
  ingredients = ingredients?.replace(/_([^_]+)_/g, '$1');
  const name = want.map((l) => cleanText(p[`product_name_${l}`], 200)).find(Boolean) ?? cleanText(p.product_name, 200) ?? cleanText(p.generic_name, 200) ?? '';
  const states = cleanTags(p.states_tags, 60);
  const nutr = p.nutriments && typeof p.nutriments === 'object' ? (p.nutriments as Record<string, unknown>) : {};
  const fat = typeof nutr.fat_100g === 'number' && Number.isFinite(nutr.fat_100g) && nutr.fat_100g >= 0 && nutr.fat_100g <= 100 ? nutr.fat_100g : undefined;
  const modified = typeof p.last_modified_t === 'number' ? p.last_modified_t * 1000 : undefined;
  const key = gtin?.key ?? code;
  return {
    id: `gtin:${key}`,
    barcode: gtin?.raw ?? code,
    barcodeKey: key,
    barcodeFormat: gtin?.format,
    name,
    brand: cleanText(p.brands, 120),
    categories: cleanTags(p.categories_tags),
    quantity: cleanText(p.quantity, 60),
    servingSize: cleanText(p.serving_size, 60),
    ingredientsText: ingredients ?? '',
    providerIngredients: ingredients,
    ingredientsLang,
    ingredientsSource: ingredients ? 'provider' : 'none',
    ingredientsComplete: !!ingredients && !states.includes('en:ingredients-to-be-completed'),
    fat100: fat,
    imageUrl: safeImageUrl(p.image_front_small_url),
    labels: cleanTags(p.labels_tags),
    provider: 'off',
    sourceUrl: `${OFF_BASE}/product/${code}`,
    providerModified: modified,
    retrievedAt: now,
    analyzedAt: now,
    engineVersion: ENGINE_VERSION,
    favourite: false,
    inHistory: true,
    scannedAt: now,
    userCorrected: false,
  };
}

export async function offLookup(g: Gtin, lang: string): Promise<ProductRecord | null> {
  for (const code of lookupCodes(g).slice(0, 2)) {
    if (!takeBudget('offProduct')) throw new ProviderError('rate_limited', 'off');
    const { status, body } = await fetchJson(`${OFF_BASE}/api/v3/product/${code}?fields=${OFF_FIELDS}&app_name=${APP}&app_version=${APP_VERSION}`, 'off');
    const b = body as { status?: string; product?: unknown } | null;
    if (status === 404 || b?.status === 'failure' || !b?.product) continue;
    if (status !== 200) throw new ProviderError('invalid_response', 'off');
    const rec = offRecord(b.product, g, lang);
    if (!rec) throw new ProviderError('invalid_response', 'off');
    return rec;
  }
  return null;
}

export interface SearchHit {
  code: string;
  name: string;
  brand?: string;
}

export async function offSearch(q: string): Promise<SearchHit[]> {
  const query = q.trim().slice(0, 100);
  if (query.length < 2) return [];
  if (!takeBudget('offSearch')) throw new ProviderError('rate_limited', 'off');
  const parse = (items: unknown): SearchHit[] =>
    (Array.isArray(items) ? items : [])
      .map((h) => {
        const o = h as Record<string, unknown>;
        const brands = Array.isArray(o.brands) ? o.brands.map((b) => String(b).replace(/^[a-z]{2}:/, '')).join(', ') : o.brands;
        return { code: typeof o.code === 'string' && /^\d{6,14}$/.test(o.code) ? o.code : '', name: cleanText(o.product_name, 200) ?? '', brand: cleanText(brands, 120) };
      })
      .filter((h) => h.code && h.name)
      .slice(0, 20);
  try {
    const { body } = await fetchJson(`${OFF_SEARCH}?q=${encodeURIComponent(query)}&page_size=20&fields=code,product_name,brands`, 'off', { retries: 0 });
    return parse((body as { hits?: unknown })?.hits);
  } catch (e) {
    if (e instanceof ProviderError && e.code === 'offline') throw e;
    const { body } = await fetchJson(`${OFF_BASE}/cgi/search.pl?search_terms=${encodeURIComponent(query)}&search_simple=1&json=1&page_size=20&fields=code,product_name,brands&app_name=${APP}&app_version=${APP_VERSION}`, 'off', { retries: 0 });
    return parse((body as { products?: unknown })?.products);
  }
}

// ---------- Worker-backed providers (identification only) ----------

export async function workerLookup(provider: 'upcitemdb' | 'cosmos', g: Gtin): Promise<ProductRecord | null> {
  const path = provider === 'upcitemdb' ? 'upc' : 'cosmos';
  const { status, body } = await fetchJson(`/api/products/${path}/${g.key}`, provider, { retries: 0, timeoutMs: 6000 });
  const b = body as { found?: boolean; name?: unknown; brand?: unknown; category?: unknown; disabled?: boolean } | null;
  if (status === 404 || !b?.found) return null;
  const name = cleanText(b.name, 200);
  if (!name) return null;
  const now = Date.now();
  return {
    id: `gtin:${g.key}`,
    barcode: g.raw,
    barcodeKey: g.key,
    barcodeFormat: g.format,
    name,
    brand: cleanText(b.brand, 120),
    categories: [],
    ingredientsText: '',
    ingredientsSource: 'none',
    ingredientsComplete: false,
    labels: [],
    provider,
    sourceUrl: provider === 'upcitemdb' ? `https://www.upcitemdb.com/upc/${g.key.replace(/^0/, '')}` : undefined,
    retrievedAt: now,
    analyzedAt: now,
    engineVersion: ENGINE_VERSION,
    favourite: false,
    inHistory: true,
    scannedAt: now,
    userCorrected: false,
  };
}

// ---------- Waterfall ----------

export interface LookupResult {
  product: ProductRecord | null;
  /** Served from this device without a network request. */
  fromCache: boolean;
  /** Cached data older than STALE_AFTER_MS that could not be refreshed. */
  stale: boolean;
  /** Providers that failed (the result may still come from another). */
  errors: ProviderError[];
}

export interface LookupDeps {
  getCached: (id: string) => Promise<ProductRecord | undefined>;
  lang: string;
  now?: number;
  /** Provider order after Open Food Facts. */
  fallbacks?: ('upcitemdb' | 'cosmos')[];
}

/** Keeps the user's own data (favourite, corrections, notes) when a product is refreshed. */
export function mergeRefresh(old: ProductRecord | undefined, fresh: ProductRecord): ProductRecord {
  if (!old) return fresh;
  const keepUser = old.userCorrected;
  return {
    ...fresh,
    favourite: old.favourite,
    note: old.note,
    ingredientsText: keepUser ? old.ingredientsText : fresh.ingredientsText,
    ingredientsSource: keepUser ? old.ingredientsSource : fresh.ingredientsSource,
    ingredientsComplete: keepUser ? old.ingredientsComplete : fresh.ingredientsComplete,
    userCorrected: old.userCorrected,
  };
}

export function lookupBarcode(g: Gtin, deps: LookupDeps): Promise<LookupResult> {
  return dedupe(`gtin:${g.key}`, async () => {
    const now = deps.now ?? Date.now();
    const cached = await deps.getCached(`gtin:${g.key}`);
    const errors: ProviderError[] = [];
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (cached && (now - cached.retrievedAt < STALE_AFTER_MS || !online)) {
      return { product: cached, fromCache: true, stale: now - cached.retrievedAt >= STALE_AFTER_MS, errors };
    }
    let found: ProductRecord | null = null;
    try {
      found = await offLookup(g, deps.lang);
    } catch (e) {
      if (e instanceof ProviderError) errors.push(e);
      else throw e;
    }
    if (!found) {
      for (const p of deps.fallbacks ?? (deps.lang.startsWith('pt') ? ['cosmos', 'upcitemdb'] : ['upcitemdb', 'cosmos'])) {
        if (found) break;
        try {
          found = await workerLookup(p, g);
        } catch (e) {
          if (e instanceof ProviderError) errors.push(e);
          else throw e;
        }
      }
    }
    if (found) return { product: mergeRefresh(cached, found), fromCache: false, stale: false, errors };
    if (cached) return { product: cached, fromCache: true, stale: true, errors };
    return { product: null, fromCache: false, stale: false, errors };
  });
}
