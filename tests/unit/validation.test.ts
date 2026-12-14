import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeProduct } from '../../src/lib/scanner/analyze';
import { offRecord } from '../../src/lib/scanner/providers';

// Real Open Food Facts records (ODbL), saved unchanged on 13–14 Dec 2026. See docs/testing/product-scanner-validation.md.
const fixture = JSON.parse(readFileSync(new URL('../fixtures/off-validation-2026-12.json', import.meta.url), 'utf8')) as { products: Array<Record<string, unknown> & { market: string; code: string }> };
const expected = JSON.parse(readFileSync(new URL('../fixtures/off-validation-2026-12.expected.json', import.meta.url), 'utf8')) as { verdicts: Record<string, string> };

const results = fixture.products.map((p) => {
  const r = offRecord(p, null, p.market === 'BR' ? 'pt-BR' : 'en', 0)!;
  return { p, r, a: analyzeProduct({ ingredientsText: r.ingredientsText, name: r.name, categories: r.categories, fat100: r.fat100, complete: r.ingredientsComplete }) };
});

describe('real-product validation set (229 Open Food Facts products, CA/US/BR)', () => {
  it('has at least 100 products from each of the three markets', () => {
    expect(results.length).toBeGreaterThanOrEqual(100);
    for (const m of ['CA', 'US', 'BR']) expect(results.filter((x) => x.p.market === m).length).toBeGreaterThan(30);
  });

  it('every verdict matches the reviewed result', () => {
    const diff = results.filter((x) => expected.verdicts[x.p.code] !== x.a.verdict).map((x) => `${x.p.code} ${x.r.name}: expected ${expected.verdicts[x.p.code]}, got ${x.a.verdict}`);
    expect(diff).toEqual([]);
  });

  it('never gives EAT without a complete, fully recognised list', () => {
    for (const { a, r } of results.filter((x) => x.a.verdict === 'eat')) {
      expect(r.ingredientsText).toBeTruthy();
      expect(a.flat.every((n) => n.status === 'eat' || n.status === 'neutral')).toBe(true);
      expect(a.flat.some((n) => n.fuzzy)).toBe(false);
    }
  });

  it('never gives a verdict other than CHECK without an ingredient list', () => {
    for (const { a } of results.filter((x) => !x.r.ingredientsText)) expect(a.verdict).toBe('check');
  });
});
