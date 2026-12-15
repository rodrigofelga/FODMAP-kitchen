# My FODMAP Kitchen

A mobile-first, offline-capable Progressive Web App for following a low-FODMAP diet with Brazilian-style home cooking.

- **Food Guide** — all 251 foods from the supplied guide (`IBS_FODMAP_Five_Page_Refined.pdf`), in its three classifications (EAT · LIMIT / CHECK · AVOID FOR NOW), with Brazilian names kept, alphabetical order within each category, and search that understands Portuguese names.
- **Recipes** — 81 complete recipes (20 breakfast, 21 lunch, 20 dinner, 20 snacks), mostly Brazilian-style. Each has quantities, servings, timings, method, substitutions and an automatically computed dietary-suitability panel.
- **What Can I Cook?** — type what you have (one ingredient or a whole list, in English or Portuguese; "grilled chicken" or "arroz cozido" work too); get recipes that are ready to cook, ready with adaptations (a side left out or an approved substitute, with the method adjusted and re-checked against the Food Guide), almost ready, or worth a shopping trip. Missing items, substitutions and Food Guide checks are shown, with one-tap adding to the meal planner or grocery list and customisable kitchen basics.
- **Meal Planner** — 7 days × breakfast, lunch, dinner and snack. Auto-generate a week, edit slots, keep several saved plans, and get a grocery list scaled to your household.
- **Product scanner** (from the Food Guide) — scan a packaged product's barcode with the camera, type it, search by name, photograph the ingredient list (read on the device), or paste ingredients. Each ingredient is checked against the guide in English, Portuguese and French, and the product gets EAT, LIMIT, AVOID or a neutral CHECK when the evidence is insufficient. Other digestive triggers (caffeine, alcohol, carbonation, acidity, chilli, high fat) are listed separately. Label photos are read on the device, with separate language sections, the original text kept, and cut-off words flagged for review. Includes history, favourites and grocery-list integration. The local-only journal covers foods, meals and detailed symptoms, with day, week and month history, backup and restore, CSV export and a clinician PDF. Product data come from Open Food Facts. See `docs/architecture/product-scanner.md`.
- **Settings** — household profiles, elimination/reintroduction phase, strict LIMIT handling, tolerated foods, excluded ingredients, diet filters, offline status, install, backup/restore and the dietary disclaimer.

No accounts and no paid services. Everything runs in the browser, and data is kept in IndexedDB on the device. The only network requests are barcode lookups and product searches (Open Food Facts, plus free identification fallbacks through the app's Worker) and the optional shared grocery list. Journal entries and label photos never leave the device.

## Dietary rules the app enforces

| Rule | Where |
| --- | --- |
| Recipes containing AVOID FOR NOW foods are never recommended during elimination | `src/lib/analysis.ts` · tests in `tests/unit/logic.test.ts` |
| LIMIT / CHECK foods are never treated as safe: each one is shown with its per-serving amount | `evaluateRecipe` |
| The recipe library contains no AVOID foods | `tests/unit/data.test.ts` |
| LIMIT foods labelled "small portion" stay within conservative per-serving caps in our recipes (an editorial QA guard, not source data) | `tests/unit/data.test.ts` |
| A scanned product is EAT only when its complete ingredient list is fully recognised and free of LIMIT/AVOID, uncertain and approximate matches; missing data gives CHECK, never EAT | `src/lib/scanner/analyze.ts` · `tests/unit/scanner.test.ts` |
| Pantry items the guide does not classify (rice flour, tapioca starch, sugar…) are labelled "Not in guide" | `src/data/pantry.ts` |

## Food photography

Photos come from [Foodiesfeed](https://www.foodiesfeed.com/) under its [licence](https://www.foodiesfeed.com/license) (CC0-equivalent; commercial use allowed, no attribution required). `scripts/fetch-images.mjs` follows Foodiesfeed's robots.txt and photo sitemap, fetches one page per photo at one request per second, downloads only the photo's own asset (never the sponsored Shutterstock or affiliate images on the page), and writes 4:3 WebP files at 480 and 960 px plus metadata (`src/data/images.json`): source page, asset URL, author, an AI-generated flag, licence and retrieval date.

Every photo was reviewed by eye. All 81 recipes have a photo:

- **50** show the actual dish;
- **31** show a similar dish and are labelled "Representative photo".

27 photos were supplied by the app owner (originals in `assets/owner-photos/`, mapped with a `file` entry in `scripts/image-map.json`); the rest are from Foodiesfeed. Foodiesfeed candidates showing high-FODMAP foods such as honey, mango, watermelon, apple or red onion were rejected. A photo that shows ingredients the recipe leaves out (for example onion, mushrooms, peas or grapes) is labelled "Representative photo"; the recipe's ingredient list is always authoritative.

Rebuild the photos with `npm run images` (cached in `.image-cache/`).

## Development

```bash
npm ci
npm run dev          # http://localhost:5173
npm run check        # typecheck + lint + unit tests + production build
npm run test:e2e     # Playwright browser tests against `vite preview` (uses installed Edge; PW_CHANNEL=chrome to change)
```

## Deployment

Production is the Cloudflare **Worker** `fodmap-kitchen`, which serves `dist/` as static assets (`wrangler.jsonc`, SPA fallback enabled). It works two ways:

1. **Workers Builds (Git integration)** — a push to `main` triggers a build in Cloudflare. `wrangler.jsonc` sets `build.command = "npm run build"`, so `npx wrangler deploy` builds before uploading.
2. **Direct upload** — `npm run deploy` runs every check, then `wrangler deploy`.

Production URL: <https://fodmap-kitchen.rodrigofelga.workers.dev>

## Project layout

```
src/data/foods.ts         food guide (verbatim from the PDF)
src/data/pantry.ts        unclassified pantry staples
src/data/recipes/*.ts     recipes by meal
src/data/images.json      photo metadata (generated)
src/lib/                  analysis, matcher, planner, storage
src/lib/scanner/          barcode parsing, ingredient lexicon + analyzer, providers, scanner database
worker/                   Cloudflare Worker: assets, shared lists, product identification gateway
src/pages/                screens
scripts/                  image + icon generators
tests/unit, tests/e2e     Vitest and Playwright suites
```

## Documentation

- Product scanner: `docs/architecture/product-scanner.md`, `docs/research/ingredient-classification-evidence.md`, `docs/research/barcode-scanner-api-audit.md`, `docs/setup/product-provider-configuration.md`, `docs/testing/product-scanner-validation.md` (229 real products), `docs/testing/device-acceptance-checklist.md`
- Food Guide evidence: `docs/research/fodmap-evidence-notes.md`
- What Can I Cook? (ingredient matching, root causes of the v1.1.2 iPhone findings, equivalence rules, real recommendations): `docs/implementation/v1.1.3-what-can-i-cook.md`
- Adapted recipes, ingredient roles, the four recommendation groups and the v1.1.4 kitchen-confirmation fix (v1.1.5): `docs/implementation/v1.1.5-adaptive-recipes.md`
- Changes: `CHANGELOG.md`

## Disclaimer

This app organises a personal food guide. It is not medical advice. Product classifications are ingredient-based and educational; products are not laboratory-tested, and labels change, so always read the current package. Work with a doctor or registered dietitian on the elimination and reintroduction phases.
