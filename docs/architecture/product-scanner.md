# Product scanner — architecture

The product scanner identifies a packaged food or drink, gets its ingredient list, and checks that list against the Food Guide's FODMAP rules. **A barcode only identifies a product. It is never treated as evidence that the product is low-FODMAP.**

## Entry point and routes

| Route | Screen | Loaded |
| --- | --- | --- |
| `/guide` | Food Guide, with a **Scan product / Escanear produto** card at the top | main bundle |
| `/scan` | Scanner home: four actions (scan barcode, scan ingredients, search, enter ingredients), manual barcode field, History / Favourites / Journal tabs | lazy chunk |
| `/scan/p/:id` | Product result | lazy chunk |

No bottom-navigation tab was added. ZXing (~450 kB) and Tesseract.js load only when the camera or OCR is opened, so the main bundle does not grow with the scanner.

## Modules

```
src/lib/scanner/
  barcode.ts      GTIN parsing: EAN-13, UPC-A, EAN-8, UPC-E (expanded), GTIN-14; GS1 check digit; detection debounce
  lexicon.ts      137 ingredient concepts (~1,700 EN/PT/FR terms), E/INS codes, status, FODMAP groups, evidence and sources
  analyze.ts      label parser + product classifier (ENGINE_VERSION)
  providers.ts    Open Food Facts client, Worker-backed fallbacks, lookup waterfall, retries, breaker, budgets, dedupe
  productDb.ts    IndexedDB "fodmap-kitchen-scanner" (products, log)
  journal.ts      descriptive co-occurrence summary for the local journal
  groceryLink.ts  adds a product to the active meal plan's grocery list (local or shared)
  detect.ts       BarcodeDetector / ZXing helpers (camera and photo upload)
  useScanner.ts   React helpers; analysis is always re-run with the current engine
src/components/scanner/  BarcodeCamera, LabelOcr, JournalPanel, VerdictBadge
src/pages/ScannerPage.tsx, ProductPage.tsx
src/i18n/scanner.en.ts, scanner.pt-BR.ts
worker/products.ts       /api/products/upc/:gtin and /api/products/cosmos/:gtin
```

## Lookup waterfall

1. **Validate and normalise** the barcode (`parseBarcode`). Invalid check digits are rejected before any request.
2. **Device cache.** A saved product younger than 30 days, or any saved product while offline, is shown without a network request.
3. **Open Food Facts API v3**, called from the browser: `GET world.openfoodfacts.org/api/v3/product/{code}?fields=…&app_name=MyFODMAPKitchen`. UPC-A codes are tried as 13 and 12 digits. No personal data is sent.
4. If Open Food Facts has no product: **UPCitemdb** via the Worker (identification only), then **Cosmos** via the Worker (disabled unless `COSMOS_TOKEN` exists). Portuguese users try Cosmos first.
5. If no ingredient list is available, the product page offers **label OCR** or **manual entry**. The verdict stays CHECK until a list exists.

Why the browser calls Open Food Facts directly: its rate limits (15 product reads and 10 searches per minute) are per IP. Routing every user through one Worker would share a single budget across all users.

### Resilience

| Mechanism | Where | Setting |
| --- | --- | --- |
| Timeout | `fetchJson` | 8 s (OFF), 6 s (Worker), 4 s Worker→upstream |
| Retries | `fetchJson` | 2 retries with exponential backoff and jitter on 5xx and network errors; **no retry on 429** |
| Circuit breaker | per provider | opens after 3 failures, or immediately on 429 for `Retry-After` (minimum 60 s) |
| Client budgets | `takeBudget` | ≤ 10 OFF product reads and ≤ 6 searches per minute per device |
| Deduplication | `dedupe` | concurrent lookups of the same GTIN share one request |
| Stale fallback | `lookupBarcode` | expired cache is returned (marked stale) when every provider fails |
| Worker cache | Cache API | found: 30 days; not found: 7 days; 429 block shared via cache for `Retry-After` |
| Worker cap | per isolate | 60 upstream calls per day (UPCitemdb's free plan allows 100/day) |

Search runs only when the user presses **Search** (search-a-licious, with `cgi/search.pl` as the fallback), never on each keystroke.

### Worker gateway (no open proxy)

`worker/products.ts` accepts only `GET /api/products/(upc|cosmos)/<8–14 digits>` with a valid GS1 check digit. Upstream hosts are fixed in code. Responses are reduced to `{found, name, brand, category}`, so prices, offers and images from UPCitemdb are never passed on. Cosmos returns `{found:false, disabled:true}` without contacting anyone unless the `COSMOS_TOKEN` secret is set.

## Data model (IndexedDB `fodmap-kitchen-scanner`, v1)

The scanner database is separate from the profile database (`fodmap-kitchen`), so opening it never upgrades or blocks the database that holds recipes, plans and preferences.

- `products` (keyPath `id` = `gtin:<key>` or `manual:<random>`): the `ProductRecord` in `src/lib/scanner/types.ts`. It holds name, brand, categories, ingredient text (the user's correction when there is one) plus the provider's original text, the ingredient source (`provider` / `ocr` / `manual` / `none`), completeness, fat per 100 g, an OFF image URL, provenance (provider, source URL, provider last-modified, retrieval time, engine version), and favourite/history flags.
- `log` (keyPath `id`): consumption and symptom entries.

History is capped at 300 products; favourites are never evicted. **Clear history** keeps favourites. Analysis is not stored: it is recomputed on every render with the current `ENGINE_VERSION`, so improved rules apply to saved products immediately, and the version is shown on the result page.

When a product is refreshed from its provider, favourites, notes and user-corrected ingredient lists are kept (`mergeRefresh`).

## Classification

`analyzeProduct` in `src/lib/scanner/analyze.ts`. The evidence and rules are in `docs/research/ingredient-classification-evidence.md`.

1. Split the label into the ingredient list and **precautionary/allergen statements** ("may contain", "Contains:", "pode conter", "peut contenir"). Statements are shown but never analysed.
2. Parse nested ingredients `a (b, c)`, class prefixes (`emulsifier: lecithin`), "contains 2% or less of", percentages, and source declarations (`glucose syrup (wheat)`).
3. Match each ingredient against the lexicon and the Food Guide (913 records with EN/PT names and aliases). Matching is whole-word and longest-first on normalised text (accents, punctuation, plurals, OCR digit-for-letter swaps). E/INS codes are matched separately. Negations ("no garlic", "sem lactose", "sans lactose") and claims ("lactose-free") are respected. A fuzzy match (1–2 edits on long words) is flagged and blocks EAT.
4. Product verdict:
   - any **AVOID** ingredient → **AVOID**;
   - otherwise any unrecognised, composition-unknown (natural flavour, spices), fuzzy, or missing/partial list → **CHECK**;
   - otherwise any **LIMIT** ingredient → **LIMIT**;
   - otherwise → **EAT**, worded as "no FODMAP concern identified; quantities unknown, not laboratory-tested".
5. Some drink categories are classified from the Food Guide record instead of the ingredient list: beer (LIMIT), wine (LIMIT), sweet wine, cider and rum (AVOID), spirits (LIMIT), and non-alcoholic, flavoured or wheat beer and tequila (CHECK).
6. **Other potential digestive triggers** (caffeine, alcohol, carbonation, acidity, chilli, fat > 17.5 g/100 g) are shown separately and never change the FODMAP verdict.

No serve size is suggested unless the Food Guide has a published serve for the matched record. A manufacturer's serving size is shown only as information.

## Camera and OCR

- **Barcode**: native `BarcodeDetector` when it supports EAN-13 (Chrome on Android, some desktops); otherwise ZXing in the browser (iPhone Safari, Firefox). Rear camera preferred, camera switching, torch where supported, and two identical reads are required before a code is accepted. Every track is stopped on unmount, on close, and when the page is hidden. Denied, missing and failing cameras show a message and the manual field.
- **Photo upload**: barcode decoding from an image file uses the same decoders.
- **Ingredient OCR**: Tesseract.js 7 in a Web Worker on the device, with English, Portuguese and French models. The user can rotate, crop with four sliders, and apply grayscale plus contrast stretch. Progress is shown, low-confidence words are listed, and the text must be reviewed and confirmed before analysis. **The photo is never uploaded.** The first use downloads the engine and models (~15 MB) from jsDelivr. The service worker keeps the engine (`ocr-engine` cache) and Tesseract keeps the models in IndexedDB, so later use works offline.

## Grocery list and journal

- **Add to grocery list** adds `Name — Brand (VERDICT)` as a custom item to the active meal plan's list. On a shared list it is queued as a pending operation, exactly like an offline edit. Duplicates are detected by item id.
- **Journal** (local only): consumption entries (quantity, unit, meal, time, note) and symptom entries (nine symptoms scored 0–10, optional Bristol stool form, note). The "Patterns" summary counts symptom entries within 24 h after each product. It is explicitly descriptive and non-causal, and it never changes a classification. Journal data never leaves the device, and nothing in it is sent to product providers.

## Privacy and security

- No account, no analytics, no health data on any server.
- Requests to Open Food Facts carry only the barcode or search words plus `app_name`.
- Provider text is sanitised (control characters and markup removed, lengths capped) and rendered as text by React. Images are shown only from `https://images.openfoodfacts.org` / `static.openfoodfacts.org`, with `referrerPolicy="no-referrer"`, and only on the product screen. Food Guide entries have no photos.
- Credentials (`COSMOS_TOKEN`) can exist only as Worker secrets.

## Offline

Saved products, history, favourites, the journal and ingredient analysis (manual or OCR after first use) all work offline. New lookups and searches need a connection; the scanner says so.
