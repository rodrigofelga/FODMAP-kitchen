import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeProduct, completionFor, parseIngredients } from '../../src/lib/scanner/analyze';
import { applySuggestion, balanceBrackets, canBeComplete, combinePhotos, declarationKind, findHeading, lineLanguage, processOcr, reviewList } from '../../src/lib/scanner/ocrText';

/**
 * Text-level regression tests for label OCR. These do not test photographic
 * recognition accuracy (Tesseract on real photos); they test what happens to
 * recognised text from the clean-up step to the classification.
 */

// Exact text Tesseract returned on the first physical iPhone test (13 Dec 2026).
const IPHONE = readFileSync(new URL('../fixtures/ocr-iphone-2026-12-13.txt', import.meta.url), 'utf8');

const names = (text: string) => parseIngredients(text).nodes.map((n) => n.text);
const verdict = (text: string, complete = false) => analyzeProduct({ ingredientsText: text, complete, categories: [] }).verdict;

describe('iPhone regression fixture', () => {
  const r = processOcr(IPHONE);

  it('keeps the original text unchanged', () => {
    expect(r.original).toBe(IPHONE);
  });

  it('separates the English and French lists and keeps nutrition and instructions out', () => {
    expect(r.sections.map((s) => s.lang)).toEqual(['en', 'fr']);
    expect(r.sections[0].heading).toBe('exact');
    expect(r.sections[1].boundaryUncertain).toBe(true);
    expect(r.sections[0].text).toBe(
      'Enriched wheat flour, Tapioca starch, Sugar, Canola oil, k Sodium bicarbonate, Ammonium k, Salt, Natural flavour, 1 throsine, Sunset yellow 1 : 2d, Brilliant blue FCF',
    );
    const reasons = new Set(r.removed.map((x) => x.reason));
    expect(reasons).toEqual(new Set(['beforeList', 'nutrition', 'instructions', 'afterList']));
    expect(r.removed.some((x) => x.text.includes('PLACE IN'))).toBe(true);
    expect(r.removed.some((x) => /Sodium 5 mg/.test(x.text))).toBe(true);
  });

  it('flags the cut-off colour with a suggestion, and does not apply it by itself', () => {
    const sus = reviewList(r.sections[0].text);
    expect(sus).toContainEqual({ text: 'throsine', kind: 'truncated', suggestion: 'erythrosine' });
    expect(r.sections[0].text).toContain('throsine');
    expect(canBeComplete(r.sections[0].text, true)).toBe(false);
    const fixed = applySuggestion(r.sections[0].text, sus.find((s) => s.kind === 'truncated')!);
    expect(fixed).toContain('1 erythrosine');
  });

  it('gives AVOID for the wheat flour, never EAT, and keeps unrecognised fragments visible', () => {
    expect(verdict(r.sections[0].text)).toBe('avoid');
    expect(reviewList(r.sections[0].text).map((s) => s.text)).toEqual(expect.arrayContaining(['Ammonium k', '2d']));
  });
});

describe('ingredient headings', () => {
  it.each([
    ['Ingredients: water', 'unknown', 'exact'],
    ['INGREDIENT LIST: water', 'en', 'exact'],
    ['List of ingredients: water', 'en', 'exact'],
    ['Ingrédients : eau', 'fr', 'exact'],
    ['Liste des ingrédients : eau', 'fr', 'exact'],
    ['INGREDIENTES: água', 'pt', 'exact'],
    ['Lista de ingredientes: água', 'pt', 'exact'],
    ['Composição: água', 'pt', 'exact'],
    ['lngredlents: water', 'unknown', 'fuzzy'],
    ['* | Ingredients: water', 'unknown', 'exact'],
  ])('%s', (line, lang, confidence) => {
    expect(findHeading(line)).toMatchObject({ lang, confidence });
  });

  it('ignores "ingredients" inside marketing text', () => {
    expect(findHeading('Made with simple ingredients you can trust')).toBeNull();
  });

  it('detects the language of a list line', () => {
    expect(lineLanguage('Sugar, wheat flour, salt')).toBe('en');
    expect(lineLanguage('Sucre, farine de blé, sel')).toBe('fr');
    expect(lineLanguage('Açúcar, farinha de trigo, sal')).toBe('pt');
    expect(lineLanguage('e e e Sugar')).toBe('unknown');
  });
});

describe('section detection', () => {
  it('bilingual label with both headings: two sections, translated items not merged', () => {
    const r = processOcr('Ingredients: sugar, wheat flour, salt.\nIngrédients : sucre, farine de blé, sel.');
    expect(r.sections.map((s) => [s.lang, s.items])).toEqual([
      ['en', 3],
      ['fr', 3],
    ]);
  });

  it('trilingual label (EN/FR/PT)', () => {
    const r = processOcr('Ingredients: rice, salt.\nIngrédients : riz, sel.\nIngredientes: arroz, sal.');
    expect(r.sections.map((s) => s.lang)).toEqual(['en', 'fr', 'pt']);
    expect(r.sections.map((s) => s.text)).toEqual(['rice, salt.', 'riz, sel.', 'arroz, sal.']);
  });

  it('missing heading: keeps the text as one uncertain section and cannot be complete', () => {
    const r = processOcr('Nutrition Facts\nCalories 120\nwater, sugar, citric acid');
    expect(r.sections).toHaveLength(1);
    expect(r.sections[0].heading).toBe('none');
    expect(r.sections[0].text).toContain('water, sugar, citric acid');
    expect(canBeComplete(r.sections[0].text, false)).toBe(false);
  });

  it('list spread over several lines, including a word split with a hyphen', () => {
    const r = processOcr('INGREDIENTS: WATER, CANE SUGAR,\nCARBONATED WATER, NATURAL FLA-\nVOUR, CITRIC ACID.');
    expect(r.sections[0].text).toBe('WATER, CANE SUGAR, CARBONATED WATER, NATURAL FLAVOUR, CITRIC ACID.');
  });

  it('multiple columns read side by side keep every ingredient visible', () => {
    // OCR of two columns often interleaves them; nothing is dropped.
    const r = processOcr('Ingredients: oats, honey, Nutrition Facts\nalmonds, inulin, Calories 190');
    const all = r.sections.map((s) => s.text).join(' ') + r.removed.map((x) => x.text).join(' ');
    for (const w of ['oats', 'honey', 'inulin']) expect(all).toContain(w);
  });

  it('a second section that is not a translation is kept as its own section, not discarded', () => {
    const r = processOcr('Ingredients: rice flour, sugar.\nIngredients: chicory root fibre, honey.');
    expect(r.sections.map((s) => s.text)).toEqual(['rice flour, sugar.', 'chicory root fibre, honey.']);
  });
});

describe('separators and recovery', () => {
  it('turns misread bullets into commas only where safe', () => {
    expect(processOcr('Ingredients: water • sugar ● salt').sections[0].text).toBe('water, sugar, salt');
    expect(processOcr('Ingredients: water ¢ sugar + salt * rice - corn').sections[0].text).toBe('water, sugar, salt, rice, corn');
    expect(processOcr('Ingredients: water e sugar e salt').sections[0].text).toBe('water, sugar, salt');
  });

  it('keeps Portuguese "e" and French "et" as words', () => {
    expect(processOcr('Ingredientes: mono e diglicerídeos, sal').sections[0].text).toBe('mono e diglicerídeos, sal');
    expect(processOcr('Ingrédients : mono- et diglycérides, sel').sections[0].text).toBe('mono- et diglycérides, sel');
  });

  it('keeps additive codes, decimals and percentages', () => {
    expect(processOcr('Ingredients: acid e 330, colour E150d, INS 330').sections[0].text).toBe('acid e 330, colour E150d, INS 330');
    expect(processOcr('Ingredientes: leite (0,5%), sal').sections[0].text).toBe('leite (0,5%), sal');
  });

  it('a malformed bracket cannot swallow the rest of the list', () => {
    const r = processOcr('Ingredients: sugar, cocoa [butter, garlic powder, onion, salt');
    expect(r.sections[0].bracketFixed).toBe(true);
    expect(names(r.sections[0].text)).toEqual(['sugar', 'cocoa butter', 'garlic powder', 'onion', 'salt']);
    expect(balanceBrackets('a (b) c)').text).toBe('a (b) c');
  });

  it('keeps nested compound ingredients', () => {
    const t = processOcr('Ingredients: chocolate (sugar, cocoa butter, milk), salt').sections[0].text;
    const n = parseIngredients(t).nodes;
    expect(n[0].children.map((c) => c.text)).toEqual(['sugar', 'cocoa butter', 'milk']);
  });
});

describe('declarations are kept separately and never become ingredients', () => {
  it.each([
    ['May contain milk and peanuts.', 'mayContain'],
    ['Peut contenir du lait.', 'mayContain'],
    ['Pode conter leite.', 'mayContain'],
    ['Lactose free', 'lactoseFree'],
    ['ZERO LACTOSE', 'lactoseFree'],
    ['Sugar-free', 'sugarFree'],
    ['NÃO CONTÉM GLÚTEN', 'glutenFree'],
    ['Phenylketonurics: contains phenylalanine', 'sweetener'],
    ['Excessive consumption may have a laxative effect.', 'warning'],
    ['Serving size 30 g', 'serving'],
    ['Contains: wheat, soy.', 'contains'],
  ])('%s → %s', (line, kind) => {
    expect(declarationKind(line)).toBe(kind);
  });

  it('a "may contain milk" statement does not add milk to the list', () => {
    const r = processOcr('Ingredients: rice, salt.\nMay contain milk.');
    expect(r.sections[0].text).toBe('rice, salt.');
    expect(r.declarations).toEqual([{ text: 'May contain milk.', kind: 'mayContain' }]);
  });

  it('an inline "Contains" sentence is moved out, but "contains 2% or less of" stays in the list', () => {
    const r = processOcr('Ingredients: wheat flour, water. Contains: wheat.');
    expect(r.sections[0].text).toBe('wheat flour, water.');
    expect(r.declarations[0].text).toBe('Contains: wheat.');
    const r2 = processOcr('Ingredients: water, sugar, contains 2% or less of garlic powder, salt');
    expect(r2.sections[0].text).toContain('garlic powder');
  });

  it('a sugar-free claim does not make a product EAT', () => {
    const r = processOcr('Ingredients: sorbitol, gum base, mint flavour.\nSugar free');
    expect(verdict(r.sections[0].text, true)).not.toBe('eat');
  });
});

describe('ingredient preservation: clean-up never drops clinically relevant ingredients', () => {
  const relevant = ['garlic', 'onion powder', 'wheat flour', 'inulin', 'chicory root', 'milk powder', 'honey', 'apple juice concentrate', 'sorbitol', 'sucralose'];
  it.each(relevant)('%s survives clean-up and is classified', (ing) => {
    const raw = `Nutrition Facts\nCalories 100\nIngredients: rice • ${ing} • salt\nKeep in a cool dry place.`;
    const text = processOcr(raw).sections[0].text;
    expect(text).toContain(ing);
    expect(parseIngredients(text).nodes.find((n) => n.text === ing)?.status).not.toBe('unknown');
  });

  it('text left out is still available to the user', () => {
    const r = processOcr('Ingredients: rice, salt\nGarlic seasoning packet: garlic, onion');
    // A line after the list without a stop marker continues the list rather than being dropped.
    expect(r.sections[0].text).toContain('garlic');
  });
});

describe('multiple photographs', () => {
  it('removes exact repeated lines between photos and reports them', () => {
    const c = combinePhotos(['Ingredients: rice flour, sugar,\ncorn starch, salt,', 'corn starch, salt,\nnatural flavour, honey.']);
    expect(c.text).toBe('Ingredients: rice flour, sugar,\ncorn starch, salt,\nnatural flavour, honey.');
    expect(c.removed).toEqual([{ text: 'corn starch, salt,', reason: 'overlap' }]);
  });

  it('only flags near-duplicate overlap, without removing text', () => {
    const c = combinePhotos(['Ingredients: rice flour, sugar,\ncorn starch, salt,', 'corn starcb, salt,\nhoney.']);
    expect(c.removed).toEqual([]);
    expect(c.possibleOverlap).toBe(true);
    expect(c.text).toContain('corn starcb');
  });

  it('does not invent anything between photos', () => {
    const r = processOcr('', ['Ingredients: rice,', 'honey.']);
    expect(r.sections[0].text).toBe('rice, honey.');
  });
});

describe('completeness safeguards', () => {
  it('a list ending in a comma or open bracket cannot be complete', () => {
    expect(canBeComplete('rice, salt,', true)).toBe(false);
    expect(canBeComplete('rice, salt (', true)).toBe(false);
    expect(canBeComplete('rice, salt.', true)).toBe(true);
  });

  it('incomplete OCR text never gives EAT, even if every ingredient is low-FODMAP', () => {
    expect(verdict('rice, salt.', false)).toBe('check');
    expect(verdict('rice, salt.', true)).toBe('eat');
  });

  it('suggests completions only for plausible fragments', () => {
    expect(completionFor('throsine')).toBe('erythrosine');
    expect(completionFor('salt')).toBeNull();
    expect(completionFor('ab')).toBeNull();
  });
});
