/**
 * Product identification fallbacks for the barcode scanner.
 *
 * GET /api/products/upc/:gtin     UPCitemdb free "trial" plan (no key, 100 requests/day,
 *                                  no payment method, so it cannot incur charges)
 * GET /api/products/cosmos/:gtin  Bluesoft Cosmos; disabled unless the COSMOS_TOKEN
 *                                  Worker secret exists (terms not yet verified)
 *
 * Neither provider supplies ingredient lists: answers carry only name, brand
 * and category. Open Food Facts is called by the app directly (per-user limits).
 *
 * Safety: fixed upstream hosts (no open proxy), GTIN check-digit validation,
 * 4 s timeouts, answers cached in the free Cache API, a circuit breaker that
 * honours Retry-After (shared through the cache), and a daily and per-minute quota
 * shared by every isolate (kept in a reserved Durable Object instance; free plan).
 * The UPCitemdb trial allows 100 requests/day and 6/minute; the app stays below
 * both (UPC_PER_DAY, UPC_PER_MINUTE). Without the shared quota (e.g. tests) a
 * per-isolate cap applies.
 */

interface WaitCtx {
  waitUntil(p: Promise<unknown>): void;
}
interface EdgeCache {
  match(r: Request): Promise<Response | undefined>;
  put(r: Request, res: Response): Promise<void>;
}

interface ProductEnv {
  COSMOS_TOKEN?: string;
}

// UPCitemdb publishes no caching terms, so answers are kept for at most a week.
const FOUND_TTL = 7 * 24 * 3600;
const WEEK = 7 * 24 * 3600;
const ISOLATE_DAILY_CAP = 60;
export const UPC_PER_DAY = 80;
export const UPC_PER_MINUTE = 5;

export type QuotaFn = (provider: string, perDay: number, perMinute: number) => Promise<boolean>;
let usage = { day: '', n: 0 };

function json(body: unknown, status = 200, maxAge = 0): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

function validGtin(code: string): boolean {
  if (!/^\d{8}$|^\d{12,14}$/.test(code)) return false;
  let sum = 0;
  for (let i = code.length - 2, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) sum += Number(code[i]) * w;
  return (10 - (sum % 10)) % 10 === Number(code[code.length - 1]);
}

// eslint-disable-next-line no-control-regex
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : undefined);

function underCap(): boolean {
  const day = new Date().toISOString().slice(0, 10);
  if (usage.day !== day) usage = { day, n: 0 };
  if (usage.n >= ISOLATE_DAILY_CAP) return false;
  usage.n++;
  return true;
}

export async function handleProducts(req: Request, env: ProductEnv, ctx: WaitCtx, url: URL, quota?: QuotaFn): Promise<Response> {
  if (req.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const m = url.pathname.match(/^\/api\/products\/(upc|cosmos)\/(\d{8,14})\/?$/);
  if (!m || !validGtin(m[2])) return json({ error: 'invalid_barcode' }, 400);
  const [, provider, code] = m;
  if (provider === 'cosmos' && !env.COSMOS_TOKEN) return json({ found: false, disabled: true });

  const cache = (globalThis as unknown as { caches: { default: EdgeCache } }).caches.default;
  const key = new Request(`https://product-cache.invalid/${provider}/${code}`);
  const blockKey = new Request(`https://product-cache.invalid/${provider}/_blocked`);
  const hit = await cache.match(key);
  if (hit) return new Response(hit.body, hit);
  if (await cache.match(blockKey)) return json({ error: 'rate_limited' }, 429);
  if (!underCap()) return json({ error: 'rate_limited' }, 429);
  if (quota) {
    let ok: boolean;
    try {
      ok = provider === 'upc' ? await quota('upcitemdb', UPC_PER_DAY, UPC_PER_MINUTE) : await quota('cosmos', 25, 5);
    } catch {
      ok = false; // fail closed: never risk exceeding the provider's terms
    }
    if (!ok) return json({ error: 'rate_limited' }, 429);
  }

  let res: Response;
  try {
    res =
      provider === 'upc'
        ? await fetch(`https://api.upcitemdb.com/prod/trial/lookup?upc=${code}`, { headers: { accept: 'application/json', 'user-agent': 'MyFODMAPKitchen/1.1' }, signal: AbortSignal.timeout(4000) })
        : await fetch(`https://api.cosmos.bluesoft.com.br/gtins/${code}.json`, {
            headers: { accept: 'application/json', 'user-agent': 'Cosmos-API-Request', 'x-cosmos-token': env.COSMOS_TOKEN! },
            signal: AbortSignal.timeout(4000),
          });
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
  if (res.status === 429) {
    const ra = Math.min(Math.max(Number(res.headers.get('retry-after')) || 3600, 60), 86400);
    ctx.waitUntil(cache.put(blockKey, json({ blocked: true }, 200, ra)));
    return json({ error: 'rate_limited' }, 429);
  }
  let out: Response;
  if (res.status === 404) out = json({ found: false }, 200, WEEK);
  else if (!res.ok) return json({ error: 'unavailable' }, 503);
  else {
    let body: Record<string, unknown>;
    try {
      body = (await res.json()) as Record<string, unknown>;
    } catch {
      return json({ error: 'invalid_response' }, 502);
    }
    if (provider === 'upc') {
      const item = Array.isArray(body.items) ? (body.items[0] as Record<string, unknown> | undefined) : undefined;
      out = item ? json({ found: true, name: clean(item.title, 200), brand: clean(item.brand, 120), category: clean(item.category, 200) }, 200, FOUND_TTL) : json({ found: false }, 200, WEEK);
    } else {
      const brand = body.brand && typeof body.brand === 'object' ? (body.brand as Record<string, unknown>).name : undefined;
      out = body.description ? json({ found: true, name: clean(body.description, 200), brand: clean(brand, 120) }, 200, FOUND_TTL) : json({ found: false }, 200, WEEK);
    }
  }
  ctx.waitUntil(cache.put(key, out.clone()));
  return out;
}
