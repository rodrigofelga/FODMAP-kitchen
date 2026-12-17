import { afterEach, describe, expect, it, vi } from 'vitest';
import { recipeUrl, shareRecipe } from '../../src/lib/share';
import { en } from '../../src/i18n/en';
import { ptBR } from '../../src/i18n/pt-BR';

const ORIGIN = 'https://fodmap-kitchen.example';

function stubNavigator(nav: Partial<Navigator>) {
  vi.stubGlobal('location', { origin: ORIGIN });
  vi.stubGlobal('navigator', nav);
}

afterEach(() => vi.unstubAllGlobals());

describe('recipe sharing (v1.1.6)', () => {
  it('builds the public recipe link from the id only', () => {
    expect(recipeUrl('bolo-de-fuba', ORIGIN)).toBe(`${ORIGIN}/recipes/bolo-de-fuba`);
    expect(recipeUrl('prato-feito-frango-grelhado~a~carrots.spinach~lemon_lime', ORIGIN)).toBe(
      `${ORIGIN}/recipes/prato-feito-frango-grelhado~a~carrots.spinach~lemon_lime`,
    );
  });

  it('uses the system share sheet with title, text and link — nothing else', async () => {
    const share = vi.fn(async () => undefined);
    stubNavigator({ share });
    expect(await shareRecipe('bolo-de-fuba', 'Brazilian cornmeal cake', 'text')).toBe('shared');
    expect(share).toHaveBeenCalledWith({ title: 'Brazilian cornmeal cake', text: 'text', url: `${ORIGIN}/recipes/bolo-de-fuba` });
  });

  it('treats closing the share sheet as cancelled, without copying', async () => {
    const writeText = vi.fn(async () => undefined);
    stubNavigator({ share: async () => Promise.reject(new DOMException('x', 'AbortError')), clipboard: { writeText } as unknown as Clipboard });
    expect(await shareRecipe('bolo-de-fuba', 't', 'x')).toBe('cancelled');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('copies the link where there is no share sheet, or the sheet fails', async () => {
    const writeText = vi.fn(async () => undefined);
    stubNavigator({ clipboard: { writeText } as unknown as Clipboard });
    expect(await shareRecipe('bolo-de-fuba', 't', 'x')).toBe('copied');
    stubNavigator({ share: async () => Promise.reject(new DOMException('x', 'NotAllowedError')), clipboard: { writeText } as unknown as Clipboard });
    expect(await shareRecipe('bolo-de-fuba', 't', 'x')).toBe('copied');
    expect(writeText).toHaveBeenLastCalledWith(`${ORIGIN}/recipes/bolo-de-fuba`);
  });

  it('has English and Portuguese labels', () => {
    expect(en.detail.share).toBe('Share');
    expect(ptBR.detail.share).toBe('Compartilhar');
    expect(ptBR.detail.shareText('Bolo de fubá')).toContain('Bolo de fubá');
  });
});
