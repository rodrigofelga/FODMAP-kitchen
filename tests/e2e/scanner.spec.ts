import { expect, test, type Page } from '@playwright/test';

// Every provider is mocked: these tests never contact Open Food Facts, UPCitemdb or Cosmos.
test.use({ serviceWorkers: 'block' });

const PRODUCT = {
  code: '3017620422003',
  product_name: 'Mock hazelnut spread',
  brands: 'Mock brand',
  categories_tags: ['en:spreads', 'en:sweet-spreads'],
  ingredients_text_en: 'Sugar, palm oil, hazelnuts (13%), skimmed milk powder (8.7%), cocoa (7.4%), emulsifier: lecithins (soya), vanillin. May contain traces of wheat.',
  lang: 'en',
  states_tags: ['en:complete'],
  nutriments: { fat_100g: 30.9 },
  last_modified_t: 1700000000,
};

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function mockProviders(page: Page, opts: { off?: 'found' | 'missing' } = {}) {
  const calls: string[] = [];
  await page.route('https://world.openfoodfacts.org/**', (route) => {
    calls.push(route.request().url());
    return opts.off === 'missing'
      ? route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ status: 'failure' }) })
      : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'success', product: PRODUCT }) });
  });
  await page.route('https://search.openfoodfacts.org/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ hits: [{ code: PRODUCT.code, product_name: PRODUCT.product_name, brands: [PRODUCT.brands] }] }) }),
  );
  await page.route('**/api/products/**', (route) => {
    calls.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ found: false }) });
  });
  return calls;
}

test('the Food Guide links to the scanner, which renders without errors or overflow', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/guide');
  await page.getByRole('link', { name: /Scan product/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Scan product' })).toBeVisible();
  await expect(page.getByText('never evidence that the product is low-FODMAP')).toBeVisible();
  const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  expect(sw).toBeLessThanOrEqual(iw);
  expect(errors).toEqual([]);
});

test('manual barcode lookup shows an ingredient-level result with provenance', async ({ page }) => {
  const errors = trackErrors(page);
  const calls = await mockProviders(page);
  await page.goto('/scan');
  await page.getByLabel('Barcode number').fill('3017620422003');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mock hazelnut spread' })).toBeVisible();
  await expect(page.locator('.scan-verdict .badge')).toHaveText('AVOID');
  await expect(page.getByText('Source of lactose.').first()).toBeVisible();
  // Precautionary statement is shown separately, not analysed.
  await expect(page.getByText(/May contain traces of wheat/)).toBeVisible();
  await expect(page.getByText('Other potential digestive triggers')).toBeVisible();
  await expect(page.getByText(/high fat/)).toBeVisible();
  await expect(page.getByText('There is no published low-FODMAP serve for this product. No amount is suggested.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'View source' })).toHaveAttribute('href', 'https://world.openfoodfacts.org/product/3017620422003');
  expect(calls.filter((c) => c.includes('openfoodfacts'))).toHaveLength(1);
  expect(calls[0]).toContain('app_name=MyFODMAPKitchen');

  // Favourite, then find it in history and favourites (offline-capable local storage).
  await page.getByRole('button', { name: /Add to favourites/ }).click();
  await expect(page.getByRole('button', { name: /Remove from favourites/ })).toBeVisible();
  await page.getByRole('link', { name: '← Scanner' }).click();
  await expect(page.getByRole('link', { name: /Mock hazelnut spread/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Favourites' }).click();
  await expect(page.getByRole('link', { name: /Mock hazelnut spread/ })).toBeVisible();

  // A second lookup is served from the device without a network request.
  await page.getByLabel('Barcode number').fill('3017620422003');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mock hazelnut spread' })).toBeVisible();
  expect(calls.filter((c) => c.includes('openfoodfacts'))).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('invalid barcodes are rejected before any request', async ({ page }) => {
  const calls = await mockProviders(page);
  await page.goto('/scan');
  await page.getByLabel('Barcode number').fill('3017620422004');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByRole('alert')).toContainText('check digit');
  expect(calls).toHaveLength(0);
});

test('an unknown product offers ingredient entry, and partial lists stay CHECK', async ({ page }) => {
  await mockProviders(page, { off: 'missing' });
  await page.goto('/scan');
  await page.getByLabel('Barcode number').fill('4006381333931');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByText('No product found for 4006381333931.')).toBeVisible();
  await page.locator('.notice').getByRole('button', { name: 'Enter ingredients' }).click();
  await page.getByRole('textbox', { name: 'Ingredient list' }).fill('Rice, sunflower oil, salt');
  await page.getByRole('button', { name: 'Analyse' }).click();
  await expect(page.locator('.scan-verdict .badge')).toHaveText('CHECK');
  await expect(page.getByText('The ingredient list may be incomplete.')).toBeVisible();

  await page.getByRole('button', { name: 'Correct ingredients' }).click();
  await page.getByLabel('This is the complete ingredient list').check();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.scan-verdict .badge')).toHaveText('EAT');
  await expect(page.getByText('You corrected this ingredient list.')).toBeVisible();
});

test('product search runs only on submit and opens the product', async ({ page }) => {
  const calls = await mockProviders(page);
  await page.goto('/scan');
  await page.getByRole('button', { name: /Search product/ }).click();
  await page.getByLabel('Product name or brand').fill('hazelnut');
  expect(calls).toHaveLength(0);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('button', { name: /Mock hazelnut spread/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mock hazelnut spread' })).toBeVisible();
});

test('consumption and symptoms are logged locally with a non-causal summary', async ({ page }) => {
  const calls = await mockProviders(page);
  await page.goto('/scan');
  await page.getByRole('button', { name: /Enter ingredients/ }).click();
  await page.getByLabel('Product name (optional)').fill('Test crackers');
  await page.getByRole('textbox', { name: 'Ingredient list' }).fill('Rice flour, salt');
  await page.getByRole('button', { name: 'Analyse' }).click();
  await page.getByRole('button', { name: 'Log consumption' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved to your journal.')).toBeVisible();
  await page.getByRole('link', { name: '← Scanner' }).click();
  await page.getByRole('tab', { name: 'Journal' }).click();
  await page.getByRole('button', { name: 'Log symptoms' }).click();
  await page.getByLabel(/^Bloating/).fill('5');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/Test crackers: logged 1×; symptoms recorded within 24 h after 1 of them/)).toBeVisible();
  await expect(page.getByText(/does not show that anything caused a symptom/)).toBeVisible();
  // Journal data never leaves the device.
  expect(calls).toHaveLength(0);
});

test('symptoms and meals can be logged without a product, then backed up and exported', async ({ page }) => {
  const calls = await mockProviders(page);
  await page.goto('/scan');
  await page.getByRole('tab', { name: 'Journal' }).click();
  await expect(page.getByText(/Your journal exists only in this browser/)).toBeVisible();
  await page.getByRole('button', { name: 'Log symptoms' }).click();
  await page.getByLabel(/^Pain under the left ribs/).fill('4');
  await page.getByLabel(/Stool form/).selectOption('6');
  await page.getByLabel(/Number of bowel movements/).fill('3');
  await page.getByLabel('Felt incomplete evacuation').check();
  await page.getByLabel(/Body position/).selectOption('lying');
  await page.getByLabel('Walking').check();
  await page.getByLabel(/Medications or supplements/).fill('Peppermint oil 1 capsule');
  await page.getByLabel('Weight (optional)').fill('150');
  await page.getByLabel('Weight unit').selectOption('lb');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Log food, drink or meal' }).click();
  await page.getByLabel('Type').selectOption('meal');
  await page.getByLabel('What did you have?').fill('Rice, grilled chicken and carrots');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Had 1 serving of Rice, grilled chicken and carrots')).toBeVisible();
  await expect(page.getByText(/Pain under the left ribs 4\/10; Bristol 6; Bowel movements: 3; Felt incomplete evacuation; Lying down; Got better after: Walking/)).toBeVisible();
  await page.getByRole('button', { name: 'Month' }).click();
  await expect(page.getByText(/1 food entry, 1 symptom entry/)).toBeVisible();
  const [backup] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup (JSON)' }).click()]);
  expect(backup.suggestedFilename()).toMatch(/^fodmap-kitchen-journal-\d{4}-\d{2}-\d{2}\.json$/);
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export spreadsheet (CSV)' }).click()]);
  expect(csv.suggestedFilename()).toMatch(/\.csv$/);
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Report for your clinician/ }).click()]);
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
  // Restoring the same backup adds nothing and overwrites nothing.
  const path = await backup.path();
  page.once('dialog', (d) => void d.accept());
  await page.locator('.scan-journal input[type=file]').setInputFiles(path!);
  await expect(page.getByText(/Restored 0 entries. 2 already on this device were kept unchanged/)).toBeVisible();
  expect(calls).toHaveLength(0);
});

test('the camera fails gracefully when no camera is available', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/scan');
  await page.getByRole('button', { name: /Scan barcode/ }).click();
  await expect(page.locator('.scan-camera [role="status"]')).toBeVisible();
  await page.getByRole('button', { name: 'Close camera' }).click();
  await expect(page.locator('.scan-camera')).toHaveCount(0);
  expect(errors).toEqual([]);
});
