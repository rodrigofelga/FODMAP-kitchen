import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RECIPES } from '../../src/data/recipes';
import images from '../../src/data/images.json';
import { recipeUrl } from '../../src/lib/share';
import { previewTags, recipePreview } from '../../worker/recipePreview';

const O = 'https://fodmap-kitchen.example';
const IMAGES = images as Record<string, { match: string; src960?: string }>;

describe('shared-link previews (v1.1.7)', () => {
  it('shows the recipe photo, title and description, not the app logo', () => {
    const p = recipePreview(new URL(`${O}/recipes/bolo-de-fuba`))!;
    expect(p.title).toBe('Brazilian cornmeal cake — My FODMAP Kitchen');
    expect(p.image).toBe(`${O}/images/share/bolo-de-fuba.jpg`);
    expect(p.description).toMatch(/bolo de fubá/);
    expect([p.width, p.height]).toEqual([960, 720]);
    expect(p.imageAlt).toMatch(/cornmeal ring cake/);
  });

  it('is in Portuguese when shared from the Portuguese app', () => {
    expect(recipeUrl('bolo-de-fuba', O, 'pt-BR')).toBe(`${O}/recipes/bolo-de-fuba?l=pt-BR`);
    expect(recipeUrl('bolo-de-fuba', O, 'en')).toBe(`${O}/recipes/bolo-de-fuba`);
    const p = recipePreview(new URL(recipeUrl('bolo-de-fuba', O, 'pt-BR')))!;
    expect(p.title).toBe('Bolo de fubá — My FODMAP Kitchen');
    expect(p.locale).toBe('pt_BR');
    expect(p.url).toBe(`${O}/recipes/bolo-de-fuba`);
  });

  it('uses the original recipe for adapted recipes, and nothing for unknown paths', () => {
    const p = recipePreview(new URL(`${O}/recipes/prato-feito-frango-grelhado~a~carrots.spinach~lemon_lime`))!;
    expect(p.image).toBe(`${O}/images/share/prato-feito-frango-grelhado.jpg`);
    expect(p.url).toContain('~a~carrots.spinach~lemon_lime');
    expect(recipePreview(new URL(`${O}/recipes/not-a-recipe`))).toBeNull();
    expect(recipePreview(new URL(`${O}/recipes/%E0%A4%A`))).toBeNull();
    expect(recipePreview(new URL(`${O}/recipes`))).toBeNull();
    expect(recipePreview(new URL(`${O}/recipes/bolo-de-fuba/extra`))).toBeNull();
  });

  it('escapes text in the tags', () => {
    const tags = previewTags({ ...recipePreview(new URL(`${O}/recipes/bolo-de-fuba`))!, description: 'a "quote" <b>&' });
    expect(tags).toContain('content="a &quot;quote&quot; &lt;b&gt;&amp;"');
    expect(tags).toContain('<meta property="og:image" content="https://fodmap-kitchen.example/images/share/bolo-de-fuba.jpg" />');
    expect(tags).toContain('<meta property="og:image:type" content="image/jpeg" />');
  });

  it('every recipe photo has a JPEG preview image small enough for WhatsApp', () => {
    for (const r of RECIPES) {
      const img = IMAGES[r.id];
      if (!img || img.match === 'placeholder') continue;
      const f = `public/images/share/${r.id}.jpg`;
      expect(existsSync(f), f).toBe(true);
      const b = readFileSync(f);
      expect(b[0] === 0xff && b[1] === 0xd8, `${f} is a JPEG`).toBe(true);
      expect(statSync(f).size, f).toBeLessThan(300 * 1024);
    }
  });
});
