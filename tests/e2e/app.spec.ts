import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import images from '../../src/data/images.json' with { type: 'json' };

const PAGES = ['/', '/guide', '/recipes', '/recipes/galinhada-acafrao', '/recipes/pudim-de-leite-sem-lactose', '/matcher', '/planner', '/settings', '/does-not-exist'];

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function noHorizontalOverflow(page: Page) {
  const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  expect(sw, `scrollWidth ${sw} > innerWidth ${iw}`).toBeLessThanOrEqual(iw);
}

test('every page renders without console errors or horizontal overflow', async ({ page }) => {
  const errors = trackErrors(page);
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.locator('main h1').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await noHorizontalOverflow(page);
  }
  expect(errors).toEqual([]);
});

test('main navigation works', async ({ page }) => {
  await page.goto('/');
  for (const [label, heading] of [
    ['Food Guide', 'Food Guide'],
    ['Recipes', 'Recipes'],
    ['Meal Planner', 'Meal Planner'],
    ['Settings', 'Settings'],
    ['Home', 'What’s cooking today?'],
  ]) {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: label }).click();
    await expect(page.locator('main h1').first()).toContainText(heading);
  }
});

test('food guide shows all 913 foods and searches Portuguese aliases', async ({ page }) => {
  await page.goto('/guide');
  await expect(page.getByText('Showing 913 of 913 foods')).toBeVisible();
  await expect(page.locator('li[data-food]')).toHaveCount(913);
  await page.getByPlaceholder(/Search in English or Portuguese/).fill('alho');
  await expect(page.locator('li[data-food="garlic"]')).toBeVisible();
  await expect(page.locator('.food-col.avoid li[data-food="garlic"]')).toBeVisible();
  await page.getByPlaceholder(/Search in English or Portuguese/).fill('café');
  await expect(page.locator('.food-col.eat li[data-food="black-coffee"]')).toBeVisible();
});

test('dietary audit corrections show in the guide and on recipe pages', async ({ page }) => {
  await page.goto('/guide');
  const search = page.getByPlaceholder(/Search in English or Portuguese/);
  await search.fill('moyashi');
  await expect(page.locator('.food-col.eat li[data-food="bean-sprouts"]')).toBeVisible();
  await expect(page.locator('li[data-food="mung-beans-regular"]')).toHaveCount(0);
  await search.fill('colorau');
  await expect(page.locator('.food-col.limit li[data-food="colorau"]')).toBeVisible();
  await expect(page.locator('li[data-food="paprika"]')).toHaveCount(0);
  await search.fill('mel');
  await expect(page.locator('.food-col.avoid li[data-food="honey"]')).toBeVisible();
  await page.goto('/recipes/smoothie-morango');
  await expect(page.getByText(/Strawberries: 140 g per serving — this amount has not been verified/)).toBeVisible();
  await expect(page.locator('main .badge.check').first()).toHaveText('LIMIT');
});

test('every recipe photo resolves', async ({ page, request }) => {
  await page.goto('/');
  for (const [id, m] of Object.entries(images as Record<string, { match: string; src480?: string; src960?: string }>)) {
    if (m.match === 'placeholder') continue;
    for (const src of [m.src480!, m.src960!]) {
      const res = await request.get(src);
      expect(res.status(), `${id} ${src}`).toBe(200);
      expect(res.headers()['content-type']).toContain('image/webp');
    }
  }
});

test('recipe page shows suitability, portions and photo credit', async ({ page }) => {
  await page.goto('/recipes/arroz-com-lentilha');
  await expect(page.getByRole('heading', { name: 'Dietary suitability' })).toBeVisible();
  await expect(page.getByText('Canned lentils (rinsed, small portions) — LIMIT: 40 g per serving.')).toBeVisible();
  await page.goto('/recipes/salmao-batata-verdes');
  await expect(page.getByText('Photo of this dish')).toBeVisible();
  const img = page.locator('.detail-hero img');
  await expect(img).toHaveAttribute('alt', /salmon/i);
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), { timeout: 15_000 }).toBe(true);
});

test('favourites and settings survive reloads and a cache/service-worker reset', async ({ page }) => {
  await page.goto('/recipes/quindim');
  await page.getByRole('button', { name: /Add Coconut egg custards to favourites/ }).click();
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Hide recipes using them' }).click();
  await page.waitForTimeout(400);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Hide recipes using them' })).toHaveAttribute('aria-pressed', 'true');
  // Simulate an app update: drop all caches and the service worker, then reload.
  await page.evaluate(async () => {
    for (const k of await caches.keys()) await caches.delete(k);
    for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
  });
  await page.goto('/recipes?fav=1&all=1');
  await expect(page.getByRole('heading', { name: 'Coconut egg custards' })).toBeVisible();
  await page.goto('/settings');
  await expect(page.getByRole('button', { name: 'Hide recipes using them' })).toHaveAttribute('aria-pressed', 'true');
});

test('meal planner generates a week and a grocery list', async ({ page }) => {
  await page.goto('/planner');
  await page.getByRole('button', { name: 'Generate a week' }).click();
  await expect(page.getByText('28 of 28 meals planned')).toBeVisible();
  await page.getByRole('button', { name: 'Grocery list', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Grocery list' })).toBeVisible();
  const first = page.locator('.grocery input[type=checkbox]').first();
  await first.check();
  await page.waitForTimeout(400);
  await page.reload();
  await expect(page.locator('.grocery input[type=checkbox]').first()).toBeChecked();
});

test('What Can I Cook? recommends from selected ingredients', async ({ page }) => {
  await page.goto('/matcher');
  await expect(page.getByRole('heading', { name: 'What Can I Cook?', level: 1 })).toBeVisible();
  await page.getByRole('textbox', { name: 'Ingredients you have' }).fill('Eggs, Butter, Spinach, Tomatoes');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  // No confirmation step: recognised ingredients go straight in and the recipes appear.
  await expect(page.getByRole('heading', { name: /Ready to cook/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Scrambled eggs with spinach and tomatoes' })).toBeVisible();
});

test('What Can I Cook?: the iPhone example, bulk entry, review, results, planner, grocery list and persistence', async ({ page, context }) => {
  await page.goto('/matcher');
  await expect(page.getByText('Start with what is in your fridge and cupboard')).toBeVisible();
  const input = page.getByRole('textbox', { name: 'Ingredients you have' });
  await input.fill('Chicken, salt, lime, paprika, rice, xyzzy');
  await input.press('Enter');
  await expect(input).toHaveValue('');
  // Everything recognised is in the kitchen at once and the recipes are already showing.
  const chips = page.getByRole('list', { name: /My kitchen \(5\)/ });
  for (const n of ['Chicken breast', 'Salt', 'Lime', 'Paprika', 'Rice (white)']) await expect(chips.getByRole('button', { name: `Remove ${n}`, exact: true })).toBeVisible();
  await expect(page.getByText('0 ready to cook · 3 ready with adaptations · 4 almost ready', { exact: false })).toBeVisible();
  // The confirmation names exactly what is in the kitchen.
  await expect(page.getByText('Added to your kitchen: Chicken breast, Salt, Lime, Paprika, Rice (white).')).toBeVisible();
  await expect(page.getByText('“Chicken” added as Chicken breast.', { exact: false })).toBeVisible();
  // Changing the defaulted cut swaps it, then back.
  await page.getByRole('button', { name: 'Change' }).click();
  await page.getByRole('status').getByRole('button', { name: /Chicken thighs/ }).click();
  await expect(chips.getByRole('button', { name: 'Remove Chicken thighs (plain)' })).toBeVisible();
  await page.getByRole('button', { name: 'Change' }).click();
  await page.getByRole('status').getByRole('button', { name: /Chicken breast/ }).click();
  await expect(chips.getByRole('button', { name: 'Remove Chicken breast', exact: true })).toBeVisible();
  // The unrecognised word is kept for correction, never dropped.
  const review = page.getByRole('region', { name: 'Needs your choice' });
  await expect(review.getByText('“xyzzy” was not recognised.')).toBeVisible();
  await review.getByRole('button', { name: 'Remove xyzzy' }).click();
  await expect(review).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^See \d+ recipes$/ })).toBeVisible();
  await expect(page.getByText('No recipe has every ingredient as written, but the adapted versions below can be cooked now.')).toBeVisible();
  const adaptedGroup = page.getByRole('region', { name: /Ready with adaptations \(3\)/ });
  const plate = adaptedGroup.locator('.kcard', { has: page.getByRole('link', { name: 'White rice, grilled chicken, carrots and spinach' }) });
  await expect(plate.getByText('Adapted', { exact: true })).toBeVisible();
  await expect(plate.getByText('8 of 8 essential ingredients', { exact: false })).toBeVisible();
  await expect(plate.getByText('Using lime instead of lemon.')).toBeVisible();
  await expect(plate.getByText('Left out: carrots, spinach.')).toBeVisible();
  await expect(plate.getByRole('button', { name: /missing to grocery list/ })).toHaveCount(0);
  await plate.getByRole('button', { name: 'Add to meal planner' }).click();
  await expect(plate.getByText('Added to Monday lunch.')).toBeVisible();
  // Almost ready: the missing essentials go to the grocery list, once.
  const steak = page.locator('.kcard', { has: page.getByRole('link', { name: 'Lean grilled steak with rice and tomato salad' }) });
  await expect(steak.getByText('Missing: Beef (plain, lean)')).toBeVisible();
  await steak.getByRole('button', { name: 'Add 1 missing to grocery list' }).click();
  await expect(steak.getByText('1 added to the grocery list.')).toBeVisible();
  await steak.getByRole('button', { name: 'Add 1 missing to grocery list' }).click();
  await expect(steak.getByText('0 added to the grocery list, 1 already there.')).toBeVisible();

  // Removing an ingredient updates the confirmation, count and results at once, and can be undone.
  await chips.getByRole('button', { name: 'Remove Rice (white)' }).click();
  await expect(page.getByRole('list', { name: /My kitchen \(4\)/ })).toBeVisible();
  await expect(page.getByText('Added to your kitchen: Chicken breast, Salt, Lime, Paprika.')).toBeVisible();
  await expect(page.getByText('Removed: Rice (white).')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('list', { name: /My kitchen \(5\)/ })).toBeVisible();
  await expect(page.getByText('Added to your kitchen: Chicken breast, Salt, Lime, Paprika, Rice (white).')).toBeVisible();

  // The adapted recipe page shows the changes and the adjusted method, and links to the original.
  await plate.getByRole('link', { name: 'View adapted recipe' }).click();
  await expect(page.getByText('Adapted recipe', { exact: false }).first()).toBeVisible();
  await expect(page.getByText('(use lime instead of lemon)', { exact: false })).toBeVisible();
  await expect(page.getByText('Meanwhile steam or boil the carrots', { exact: false })).toHaveCount(0);
  await page.goBack();

  // Rice search: one vinegar, rice varieties first.
  await input.fill('Rice');
  const picks = page.locator('.pick.suggest');
  await expect(picks.first()).toBeVisible();
  const names = await picks.allInnerTexts();
  expect(names.filter((n) => n.startsWith('Vinegar')).length).toBeLessThanOrEqual(1);
  expect(names.findIndex((n) => n.startsWith('Rice flour'))).toBeGreaterThan(names.findIndex((n) => n.startsWith('Jasmine rice')));
  await input.fill('');

  // Persists across reloads, offline and language switching.
  await page.reload();
  await expect(page.getByRole('list', { name: /My kitchen \(5\)/ })).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('list', { name: /My kitchen \(5\)/ })).toBeVisible();
  await context.setOffline(false);
  await page.goto('/planner');
  await expect(page.getByText('1 of 28 meals planned', { exact: false })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Monday Lunch' })).toHaveValue('prato-feito-frango-grelhado~a~carrots.spinach~lemon_lime');
  await expect(page.getByRole('combobox', { name: 'Monday Lunch' })).toContainText('adapted recipe');

  // Clear all asks first.
  await page.goto('/matcher');
  await page.getByRole('button', { name: 'Clear all' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('list', { name: /My kitchen \(5\)/ })).toBeVisible();
  await page.getByRole('button', { name: 'Clear all' }).click();
  await page.getByRole('button', { name: 'Yes, clear all' }).click();
  await expect(page.getByText('Nothing added yet.')).toBeVisible();
});

test('PWA manifest and icons are valid', async ({ request }) => {
  const res = await request.get('/manifest.webmanifest');
  expect(res.status()).toBe(200);
  const m = await res.json();
  expect(m.name).toBe('My FODMAP Kitchen');
  expect(m.display).toBe('standalone');
  expect(m.start_url).toBe('/');
  const sizes = m.icons.map((i: { sizes: string }) => i.sizes);
  expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
  expect(m.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
  for (const i of m.icons) expect((await request.get(i.src)).status()).toBe(200);
  expect((await request.get('/icons/apple-touch-icon.png')).status()).toBe(200);
  expect((await request.get('/sw.js')).status()).toBe(200);
});

test('works offline after the first visit', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // Let precaching finish.
  await expect
    .poll(async () => page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).length))).reduce((a, b) => a + b, 0)), { timeout: 30_000 })
    .toBeGreaterThan(60);
  await context.setOffline(true);
  await page.goto('/guide');
  await expect(page.getByText('Showing 913 of 913 foods')).toBeVisible();
  await page.goto('/recipes/omelete-tomate-folhas');
  await expect(page.locator('main h1')).toHaveText('Tomato and greens omelette');
  await page.goto('/recipes');
  const card = page.locator('.rcard img').first();
  await card.scrollIntoViewIfNeeded();
  await expect.poll(() => card.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  await context.setOffline(false);
});

// ---------- Brazilian Portuguese (pt-BR) ----------

const PT_NAV = ['Início', 'Guia de Alimentos', 'Receitas', 'Planejador', 'Ajustes'];

/** Opens the app with Portuguese already chosen on this device. */
async function usePortuguese(page: Page) {
  await page.addInitScript(() => localStorage.setItem('fodmap-kitchen:lang', 'pt-BR'));
}

test('language switch is immediate, saved per device, and English stays the default', async ({ page }) => {
  await page.goto('/settings');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
  const navigations: string[] = [];
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) navigations.push(f.url());
  });
  await page.getByRole('button', { name: 'Português (Brasil)' }).click();
  await expect(page.locator('main h1').first()).toHaveText('Ajustes');
  // No reload: the page switched in place.
  expect(navigations).toEqual([]);
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
  const nav = page.getByRole('navigation', { name: 'Principal' });
  for (const label of PT_NAV) await expect(nav.getByRole('link', { name: label })).toBeVisible();
  await page.reload();
  await expect(page.locator('main h1').first()).toHaveText('Ajustes');
  await expect(page.getByRole('button', { name: 'Português (Brasil)' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.locator('main h1').first()).toHaveText('Settings');
  await page.reload();
  await expect(page.locator('main h1').first()).toHaveText('Settings');
});

test('switching language keeps favourites, plans and dietary settings', async ({ page }) => {
  await page.goto('/recipes/quindim');
  await page.getByRole('button', { name: /Add Coconut egg custards to favourites/ }).click();
  await page.goto('/planner');
  await page.getByRole('button', { name: 'Generate a week' }).click();
  await expect(page.getByText('28 of 28 meals planned')).toBeVisible();
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Hide recipes using them' }).click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Português (Brasil)' }).click();
  await expect(page.getByRole('button', { name: 'Ocultar receitas que os usam' })).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/recipes?fav=1&all=1');
  await expect(page.getByRole('heading', { name: 'Quindim' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Remover Quindim dos favoritos/ })).toBeVisible();
  await page.goto('/planner');
  await expect(page.getByText('28 de 28 refeições planejadas')).toBeVisible();
  await page.goto('/settings');
  await page.getByRole('button', { name: 'English' }).click();
  await page.goto('/recipes?fav=1&all=1');
  await expect(page.getByRole('heading', { name: 'Coconut egg custards' })).toBeVisible();
  await page.goto('/settings');
  await expect(page.getByRole('button', { name: 'Hide recipes using them' })).toHaveAttribute('aria-pressed', 'true');
});

test('every page renders in Portuguese without errors, English leftovers or horizontal overflow', async ({ page }) => {
  await usePortuguese(page);
  const errors = trackErrors(page);
  const englishUi =
    /\b(Home|Food Guide|Meal Planner|Settings|Ingredients|Method|Substitutions|Grocery list|Breakfast|Lunch|Dinner|Snack|servings?|minutes|AVOID|LIMIT|EAT|Representative photo|pieces|Original guide|Not in guide)\b/;
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.locator('main h1').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await noHorizontalOverflow(page);
    // The brand name and the photo source are the only English allowed.
    const text = (await page.locator('body').innerText()).replaceAll('My FODMAP Kitchen', '').replaceAll('Foodiesfeed', '');
    expect(text, path).not.toMatch(englishUi);
  }
  expect(errors).toEqual([]);
});

test('Portuguese food guide, recipe page, planner and matcher', async ({ page }) => {
  await usePortuguese(page);
  await page.goto('/guide');
  await expect(page.getByText('Mostrando 913 de 913 alimentos')).toBeVisible();
  await expect(page.locator('.food-col.avoid li[data-food="garlic"]')).toContainText('Alho');
  await expect(page.locator('.food-col.avoid header').first()).toHaveText('EVITAR');
  await expect(page.locator('.food-col.eat header').first()).toHaveText('COMER');
  await expect(page.locator('.food-col.limit header').first()).toHaveText('LIMITAR');

  await page.goto('/recipes/arroz-com-lentilha');
  await expect(page.locator('main h1')).toHaveText('Arroz com lentilha');
  await expect(page.getByText('Adequação à dieta')).toBeVisible();
  await expect(page.getByText(/LIMITAR: 40 g por porção/)).toBeVisible();

  await page.goto('/planner');
  await page.getByRole('button', { name: 'Gerar uma semana' }).click();
  await expect(page.getByText('28 de 28 refeições planejadas')).toBeVisible();
  await page.getByRole('button', { name: 'Lista de compras', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Lista de compras' })).toBeVisible();

  await page.goto('/matcher');
  await expect(page.getByRole('heading', { name: 'O Que Posso Cozinhar?', level: 1 })).toBeVisible();
  await page.getByRole('textbox', { name: 'Ingredientes que você tem' }).fill('Frango, sal, limão, páprica, arroz');
  await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Prontas com adaptações \(3\)/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Quase lá \(4\)/ })).toBeVisible();
  await expect(page.getByText('Adicionado à sua cozinha: Peito de frango', { exact: false })).toBeVisible();
  await expect(page.getByText('“Frango” adicionado como Peito de frango.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Ver \d+ receitas$/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Arroz branco com frango grelhado e legumes' })).toBeVisible();
});

test('Portuguese search works with and without accents', async ({ page }) => {
  await usePortuguese(page);
  await page.goto('/guide');
  const search = page.getByPlaceholder(/Busque em português ou inglês/);
  await search.fill('feijão');
  const accented = await page.locator('li[data-food]').count();
  expect(accented).toBeGreaterThan(0);
  await search.fill('feijao');
  await expect(page.locator('li[data-food]')).toHaveCount(accented);
  await search.fill('berinjela');
  await expect(page.locator('li[data-food="eggplant"]')).toBeVisible();

  await page.goto('/recipes?q=salm%C3%A3o');
  await expect(page.locator('.rcard').first()).toBeVisible();
  const withAccent = await page.locator('.rcard').count();
  await page.goto('/recipes?q=salmao');
  await expect(page.locator('.rcard')).toHaveCount(withAccent);
  await expect(page.getByRole('heading', { name: 'Sushi caseiro de salmão' })).toBeVisible();
});

test('Portuguese works offline', async ({ page, context }) => {
  await usePortuguese(page);
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect
    .poll(async () => page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).length))).reduce((a, b) => a + b, 0)), { timeout: 30_000 })
    .toBeGreaterThan(60);
  await context.setOffline(true);
  await page.goto('/guide');
  await expect(page.getByText('Mostrando 913 de 913 alimentos')).toBeVisible();
  await page.goto('/recipes/omelete-tomate-folhas');
  await expect(page.locator('main h1')).toHaveText('Omelete de tomate e espinafre');
  await context.setOffline(false);
});

test('recipes can be filtered to EAT only', async ({ page }) => {
  await page.goto('/recipes');
  const cards = page.locator('.grid > *');
  await expect(page.getByText('81 recipes')).toBeVisible();
  const all = await cards.count();
  const chip = page.getByRole('button', { name: 'EAT only' });
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/elim=1/);
  const n = await cards.count();
  expect(n).toBeGreaterThan(0);
  expect(n).toBeLessThan(all);
  await expect(page.locator('.grid').getByText('LIMIT', { exact: true })).toHaveCount(0);
  await expect(page.locator('main p.small.muted').first()).toHaveText(`${n} ${n === 1 ? 'recipe' : 'recipes'}`);
  // Works together with the meal filter, and in Portuguese.
  await page.getByRole('button', { name: 'Lunch' }).click();
  expect(await cards.count()).toBeLessThanOrEqual(n);
  await page.evaluate(() => localStorage.setItem('fodmap-kitchen:lang', 'pt-BR'));
  await page.reload();
  await expect(page.getByRole('button', { name: 'Só COMER' })).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => localStorage.removeItem('fodmap-kitchen:lang'));
});

test('English pages show no Portuguese recipe names (one language at a time)', async ({ page }) => {
  const { RECIPES } = await import('../../src/data/recipes');
  const ptOnly = RECIPES.filter((r) => r.titlePt && r.titlePt.toLowerCase() !== r.title.toLowerCase()).map((r) => r.titlePt!);
  for (const path of ['/', '/recipes', '/recipes/batata-frita-airfryer', '/recipes/galinhada-acafrao', '/matcher']) {
    await page.goto(path);
    await expect(page.locator('main h1').first()).toBeVisible();
    const text = await page.locator('main').innerText();
    for (const name of ptOnly) expect(text, `${path} shows "${name}"`).not.toContain(name);
  }
});

test('food guide shows serves, triggers, verification and sources — and no photographs', async ({ page }) => {
  await page.goto('/guide');
  const search = page.getByPlaceholder(/Search in English or Portuguese/);
  await search.fill('red wine');
  const wine = page.locator('.food-col.limit li[data-food="red-wine"]');
  await expect(wine).toContainText('150 ml');
  await expect(wine).toContainText(/not a maximum/);
  await expect(wine).toContainText(/alcohol/);
  await search.fill('flocão');
  await expect(page.locator('li[data-food="flocao-milho"]')).toContainText(/No FODMAP data found/);
  await search.fill('picanha');
  await expect(page.locator('.food-col.eat li[data-food="beef-picanha"]')).toBeVisible();
  await search.fill('');
  await expect(page.locator('li[data-source]').first()).toBeVisible();
  await expect(page.locator('main img')).toHaveCount(0);
});

test('optional ingredients add a conditional warning without changing the verdict', async ({ page }) => {
  await page.goto('/recipes/omelete-tomate-folhas');
  await expect(page.locator('main .badge.suitable').first()).toHaveText('EAT');
  await expect(page.getByTestId('conditional')).toContainText(/Optional Mozzarella/);
});

test('Settings shows the version and checks for updates without changing saved data', async ({ page }) => {
  const version = (JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }).version;
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.goto('/settings');
  await expect(page.getByText(`Version ${version}`)).toBeVisible();
  await page.locator('#profile-name').fill('Update test');
  await page.getByRole('button', { name: 'Check for updates' }).click();
  await expect(page.getByText('You have the latest version.')).toBeVisible();
  await page.reload();
  await expect(page.locator('#profile-name')).toHaveValue('Update test');
});

test('photo labels stay on one line at iPhone width, in both languages (v1.1.5)', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const path of ['/recipes', '/matcher']) {
    await page.goto(path);
    if (path === '/matcher') {
      await page.getByRole('textbox', { name: 'Ingredients you have' }).fill('Chicken, salt, lime, paprika, rice');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(page.locator('.kcard').first()).toBeVisible();
    }
    const tags = page.locator('.rimg .photo-tag');
    await expect(tags.first()).toBeVisible();
    const bad = await tags.evaluateAll((els) =>
      els
        .filter((e) => (e as HTMLElement).offsetParent)
        .filter((e) => {
          const el = e as HTMLElement;
          const lh = parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.3;
          const host = el.parentElement!.getBoundingClientRect();
          const r = el.getBoundingClientRect();
          return el.clientHeight > lh * 1.6 || r.right > host.right + 1 || r.left < host.left - 1;
        })
        .map((e) => e.textContent),
    );
    expect(bad, path).toEqual([]);
  }
  // The replaced photo of the chicken-and-rice plate.
  await page.goto('/recipes/prato-feito-frango-grelhado');
  await expect(page.locator('img[src*="prato-feito-frango-grelhado"]').first()).toHaveAttribute('alt', /grilled chicken breast with seasoned rice/);
});

test('every recipe page has a Share button: share sheet, copy-link fallback, and the link opens the recipe (v1.1.6)', async ({ page, browser, baseURL }) => {
  // Share sheet available (iPhone, Home Screen app): it receives the recipe title and public link only.
  await page.addInitScript(() => {
    (window as unknown as { __shared: unknown[] }).__shared = [];
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (d: unknown) => void (window as unknown as { __shared: unknown[] }).__shared.push(d),
    });
  });
  await page.goto('/recipes/bolo-de-fuba');
  await page.getByRole('button', { name: 'Share the recipe Brazilian cornmeal cake' }).click();
  const shared = (await page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared)) as { title: string; text: string; url: string }[];
  expect(shared).toHaveLength(1);
  expect(shared[0].url).toBe(new URL('/recipes/bolo-de-fuba', page.url()).href);
  expect(shared[0].title).toBe('Brazilian cornmeal cake');
  expect(Object.keys(shared[0]).sort()).toEqual(['text', 'title', 'url']);
  expect(shared[0].text).toBe('Brazilian cornmeal cake — a recipe from My FODMAP Kitchen');
  await expect(page.getByTestId('share-msg')).toHaveCount(0);

  // No share sheet: the link is copied instead.
  const ctx = await browser.newContext({ baseURL });
  const p2 = await ctx.newPage();
  await p2.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (t: string) => void ((window as unknown as { __copied: string }).__copied = t) },
    });
  });
  await p2.goto('/recipes/prato-feito-frango-grelhado');
  await p2.getByRole('button', { name: /^Share the recipe/ }).click();
  await expect(p2.getByTestId('share-msg')).toContainText('Link copied');
  const copied = await p2.evaluate(() => (window as unknown as { __copied: string }).__copied);
  expect(copied).toBe(new URL('/recipes/prato-feito-frango-grelhado', p2.url()).href);

  // Someone opening the link lands straight on the recipe; Portuguese label too.
  const p3 = await ctx.newPage();
  await p3.goto(copied);
  await expect(p3.getByRole('heading', { level: 1 })).toBeVisible();
  await p3.evaluate(() => localStorage.setItem('fodmap-kitchen:lang', 'pt-BR'));
  await p3.reload();
  await expect(p3.getByRole('button', { name: /^Compartilhar a receita/ })).toBeVisible();
  await ctx.close();
});

test('shared recipe links carry that recipe\'s photo and title for link previews (v1.1.7)', async ({ request, page }) => {
  // What WhatsApp / Messages fetch: the raw page, without running the app.
  const res = await request.get('/recipes/bolo-de-fuba?l=pt-BR');
  expect(res.status()).toBe(200);
  const html = await res.text();
  const og = (p: string) => html.match(new RegExp(`<meta property="${p}" content="([^"]*)"`))?.[1];
  expect(og('og:title')).toBe('Bolo de fubá — My FODMAP Kitchen');
  expect(og('og:image')).toMatch(/\/images\/share\/bolo-de-fuba\.jpg$/);
  expect(html).toContain('<title>Bolo de fubá — My FODMAP Kitchen</title>');
  const img = await request.get(new URL(og('og:image')!).pathname);
  expect(img.status()).toBe(200);
  expect(img.headers()['content-type']).toBe('image/jpeg');
  expect((await request.get('/recipes/bolo-de-fuba')).ok()).toBe(true);
  expect(await (await request.get('/recipes/bolo-de-fuba')).text()).toContain('content="Brazilian cornmeal cake — My FODMAP Kitchen"');
  // Pages that are not recipes keep the plain app page.
  expect(await (await request.get('/recipes/not-a-recipe')).text()).not.toContain('og:image');
  expect(await (await request.get('/')).text()).not.toContain('og:image');

  // The app still opens the recipe, in the reader's own language (English by default), from a link with ?l=pt-BR.
  await page.goto('/recipes/bolo-de-fuba?l=pt-BR');
  await expect(page.getByRole('heading', { level: 1, name: 'Brazilian cornmeal cake' })).toBeVisible();
});
