# Product scanner — validation

Two kinds of testing are kept strictly apart:

1. **Automated tests with mocked providers.** These never contact a real service, and their product data are invented test fixtures.
2. **Real-product validation** against the live Open Food Facts API. Every barcode, name and ingredient list below came from Open Food Facts on the date shown. Nothing was invented or edited.

## 1. Automated tests (mocked)

| Suite | File | Count | Covers |
| --- | --- | --- | --- |
| Unit | `tests/unit/scanner.test.ts` | 76 | GS1 check digits; EAN-13/UPC-A/EAN-8/UPC-E/GTIN-14 normalisation; detection debounce; lexicon integrity (unique ids, valid Food Guide links and sources, no unverified EAT, polyol E-codes); analyzer verdicts in EN/PT/FR; context rules; precautionary statements; nesting; whole-word matching; negation; OCR typos; fuzzy matches never giving EAT; drinks and triggers; regressions from real labels; OFF normalisation and sanitising; no personal data in requests; cache-first; fallbacks; disabled Cosmos; 429 breaker; 5xx retries; timeout; stale and offline cache; dedupe; search budget; refresh keeping user corrections; Worker gateway (invalid input, no open proxy, disabled Cosmos, field reduction, caching, 429 block); journal associations; grocery list (local, shared, no plan) |
| Unit | `tests/unit/i18n.test.ts` | — | the `scanner` strings exist in EN and pt-BR with identical keys and parameters, and none is left in English |
| Browser | `tests/e2e/scanner.spec.ts` | 7 scenarios × mobile and desktop = 14 | Food Guide entry; manual lookup with provenance; favourites and history; second lookup served from the device; invalid barcodes rejected before any request; unknown product → manual entry → incomplete list stays CHECK → correction → EAT; search on submit; journal with non-causal summary and no network requests; camera failure handled gracefully |
| Regression | all suites | 364 unit, 72 browser | the existing Food Guide, recipes, planner, grocery list and PDF, sharing, i18n and offline tests still pass |

Run with `npm run test` and `npm run test:e2e`.

## 2. Real-product validation (live Open Food Facts)

**Method.** `search.openfoodfacts.org` was searched with `countries:"en:canada" | "en:united-states" | "en:brazil"` and 16 everyday queries (yogurt, crackers, soup, beer, cereal, peanut butter, salsa, soda, bread, granola bar, biscoito, iogurte, refrigerante, molho de tomate, cerveja, leite sem lactose). The first two valid results per query were taken. Each was then read through the app's own path: API v3 → `offRecord` → `analyzeProduct`. Requests were read-only and spaced below Open Food Facts' limits (one search every 7 s, one product every 5 s), sending `app_name=MyFODMAPKitchen` and no personal data.

**Dates.** 13 Dec 2026, 22:10–22:13 UTC (engine 1.0.1). A first run at 22:03–22:06 UTC with engine 1.0.0 found the errors described below.

**Summary.** 32 products (Canada 10, US 10, Brazil 12), all found:

- 16 CHECK. 14 had no ingredient list on Open Food Facts, 1 listed only "Alcool", and 1 had only an undeclared "natural flavor".
- 14 AVOID, each with a named high-FODMAP ingredient.
- 2 LIMIT.
- 0 EAT.

No product was rated EAT on incomplete evidence.

### Results

| # | Country | Barcode | Product (brand) | List | Verdict | Main reasons | Flagged ingredients | Triggers |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | CA | 0056920060211 | Yogurt (Yoplait Source) | none | **CHECK** | noIngredients | — | — |
| 2 | CA | 0061483040105 | Yogurt (Suraj) | fr | **AVOID** | hasAvoid | Lait écrémé=avoid; Crème=avoid; Poudre de lait écrémé=avoid | — |
| 3 | CA | 0059749999021 | Crackers (Irresistible) | none | **CHECK** | noIngredients | — | — |
| 4 | CA | 0061243710651 | crackers (Lesley Stowe Fine Foods) | en | **AVOID** | hasAvoid, hasFuzzy, hasLimit | Unbleached wheat flour=avoid; Sugars (sugar, brown sugar, honey) Pumpkin seeds=avoid; honey=avoid; Cranberries=limit; Hazelnuts=limit; Orga… | — |
| 5 | CA | 1064277838710 | soup | en | **AVOID** | hasAvoid, hasUnknown, hasUncertain, hasLimit | cream (milk)=avoid; milk=avoid; onion powder=avoid; flavour (contains celery)=limit; contains celery=limit; bouillon de poulet (eau, fond d… | — |
| 6 | CA | 0063211102406 | Soup (Campbells) | none | **CHECK** | noIngredients | — | — |
| 7 | CA | 0062067567353 | Beer (Budweiser) | en | **LIMIT** | beer | barley=avoid | alcohol, carbonation |
| 8 | CA | 0062067382178 | Beer (Stella Artois) | fr | **CHECK** | hasUncertain | Alcool=uncertain | alcohol |
| 9 | CA | 0065633132849 | Cereal (Honey Nut Cheerios) | en | **AVOID** | hasAvoid, hasUncertain, hasLimit | Whole grain oats=limit; sugars (sugar, honey, golden syrup)=avoid; honey=avoid; golden syrup=limit; natural almond flavor=uncertain | — |
| 10 | CA | 0065000138207 | oat cereal (Nestlé) | en | **AVOID** | hasAvoid, hasUnknown, hasFuzzy, hasLimit | Oat flour=limit; Dry skim milk=avoid; Amylaset=unknown | — |
| 11 | US | 0401080154018 | Peanut Proud Peanut Butter (Peanut Proud) | en | **LIMIT** | hasLimit | Roasted Peanuts=limit; Molasses=limit | fat |
| 12 | US | 0011225114526 | Peanut butter cookies, peanut butter | en | **AVOID** | hasAvoid, hasUnknown, hasUncertain, hasLimit | Enriched bleached wheat flour (flour, niacin, reduced iron, thiamine mononitrate, riboflavin, folic acid)=avoid; flour=limit; peanut butter… | fat |
| 13 | US | 0047502197180 | Salsa and tortilla chips | en | **CHECK** | noIngredients | — | — |
| 14 | US | 0076606294594 | Salsa! Salsa! (Tropical Pepper Co) | en | **AVOID** | hasAvoid, hasUnknown, hasUncertain, hasLimit | onions=avoid; tomato paste=limit; garlic powder=avoid; natural flavors=uncertain; sodium benzoate and potassium sorbate (added to maintain … | spicy |
| 15 | US | 0078000023848 | Soda, soda | en | **AVOID** | hasAvoid, hasUncertain | high fructose corn syrup=avoid; natural and artificial flavors=uncertain | carbonation |
| 16 | US | 0012000215094 | Sierra mist, flavored soda, lemon-lime, lemon-lime (Sierra mist) | en | **CHECK** | hasUncertain | natural flavor=uncertain | carbonation |
| 17 | US | 0036800467071 | Breaded mushrooms, breaded | en | **AVOID** | hasAvoid, hasUnknown, hasUncertain, hasLimit | Mushrooms=avoid; bleached wheat flour=avoid; enriched wheat flour (wheat flour, niacin, reduced iron, thiamine mononitrate, riboflavin, fol… | — |
| 18 | US | 0812177030182 | Breaded Mushrooms, Breaded (Mattfield farms) | en | **AVOID** | hasAvoid, hasUnknown, hasUncertain, hasLimit | Mushrooms=avoid; Wheat=avoid; Flour Water Potato Starch=limit; Erythorbic Acid (Preservative)=unknown; Natural Flavor=uncertain; Spice=unce… | — |
| 19 | US | 0016000507258 | Oats 'N Dark Chocolate Granola Bars (Nature Valley Crunchy) | en | **AVOID** | hasAvoid, hasUncertain, hasLimit | Whole grain oats=limit; dark chocolate pieces (sugar, chocolate liquor, cocoa butter, soy lecithin, natural flavor, salt)=uncertain; chocol… | caffeine |
| 20 | US | 0036800427280 | Food Club Chewy Granola Bars Variety Pack (Food Club) | en | **AVOID** | hasAvoid, hasUnknown, hasUncertain, hasLimit | Granola (oats, sugar, canola oil, mixed tocopherols)=limit; oats=limit; semisweet chocolate chips (sugar, chocolate liquor, cocoa butter, s… | caffeine |
| 21 | BR | 7896003739473 | Biscoito (Pit Stop) | none | **CHECK** | noIngredients | — | — |
| 22 | BR | 7896011105826 | Biscoito | none | **CHECK** | noIngredients | — | — |
| 23 | BR | 7896275970970 | Iogurte (Frimesa) | none | **CHECK** | noIngredients | — | — |
| 24 | BR | 7896354817295 | Iogurte | none | **CHECK** | noIngredients | — | — |
| 25 | BR | 7894900951516 | Guarapan (Guarapan) | en | **AVOID** | hasAvoid, hasUncertain | Apple Juice=avoid; Artificial Synthetic Flavoring and Preserver Ins 211=uncertain | carbonation |
| 26 | BR | 7896436102226 | Refrigerante | none | **CHECK** | noIngredients | — | — |
| 27 | BR | 7896036098981 | Molho de Tomate (Cica) | none | **CHECK** | noIngredients | — | — |
| 28 | BR | 7896036099988 | Molho De Tomate Tradicional Pomarola Sachê 300g (Pomarola) | pt | **AVOID** | hasAvoid, hasUncertain, hasLimit | cebola=avoid; salsa=limit; aipo e aromatizante=uncertain | — |
| 29 | BR | 7891991015462 | CERV STELLA ARTOIS SHRINK LN 330ML (Stella) | none | **CHECK** | noIngredients | — | — |
| 30 | BR | 7898955187579 | Cerveja (Furst) | none | **CHECK** | noIngredients | — | — |
| 31 | BR | 7897951610418 | Leite Sem Lactose (Serramar) | none | **CHECK** | noIngredients | — | — |
| 32 | BR | 7898962937082 | Leite sem lactose (Trevisan) | none | **CHECK** | noIngredients | — | — |

"Flagged ingredients" lists only ingredients that are not EAT or neutral; `~` marks an approximate (possible typo) match. Some cells are shortened.

### Errors found in the first run and fixed (engine 1.0.0 → 1.0.1)

| # | Product | Engine 1.0.0 result | Cause | Fix |
| --- | --- | --- | --- | --- |
| 8 | Stella Artois (CA), list "Alcool", no category | **EAT** (false reassurance) | "alcohol" was treated as a neutral ingredient | Alcohol alone is now *uncertain* → CHECK unless the category identifies the drink |
| 10 | Nestlé oat cereal | "Dry skim milk" matched **white wine**; false "alcohol" trigger | The Food Guide name "White wine, dry" was split on the comma, making "dry" a term | Only the part of a Food Guide name before the first comma is used |
| 5, 11 | Soup; Peanut Proud peanut butter | "vegetable oil (corn, canola, soybean)" rated AVOID; peanut butter AVOID | Plant sources in brackets after an oil were classified as whole soybeans | Oils are refined ingredients; their bracketed sources (including "and/or" lists) are source declarations |
| 16 | Sierra Mist | "potassium sorbate (preserves freshness)" unrecognised | Purpose notes were parsed as ingredients | Purpose notes ("preserves freshness", "for colour", "added to maintain freshness", "preservative") are ignored |
| 20 | Food Club granola bars | "Granola (oats, sugar, canola oil…)" AVOID | The generic Food Guide record overrode the declared contents | Declared contents decide; undeclared granola stays AVOID |
| 2, 10 | yogurt, oat cereal | bacterial cultures and phosphates unrecognised | Missing lexicon entries | Added (neutral: no carbohydrate) |

Each fix has a regression test in `tests/unit/scanner.test.ts` ("regressions from real-product validation").

### Observations

- **Coverage of ingredient lists is the main limitation, especially in Brazil.** 9 of 12 Brazilian products and 5 of 20 North American products had no ingredient list on Open Food Facts. The app shows CHECK and offers label OCR or manual entry, as intended.
- "Salsa" is both a Food Guide alias for parsley (EAT, the Brazilian meaning) and the name of the "Salsa (without garlic/onion)" record (LIMIT). When names are shared, the more cautious status wins, so it gives LIMIT. That is cautious, not reassuring, but it is a known ambiguity.
- Crowd-sourced lists contain typos and merged items ("Amylaset", "Sugars (…) Pumpkin seeds"). Approximate matches are flagged and block EAT.
- The beer category rule worked for Budweiser (LIMIT, from the Food Guide record) and correctly did not apply when Open Food Facts had no category.

## 3. Not tested

- **Physical devices:** the camera scanner has not been tested on a physical iPhone or Android phone. Browser tests ran in desktop Edge with no camera, so they covered the "no camera" path only. Live barcode reading from a camera image, torch and camera switching are untested.
- **OCR accuracy** on real label photographs has not been measured. The OCR flow (load, progress, review) is wired but was not run in automated tests, because the engine downloads ~15 MB from jsDelivr.
- **UPCitemdb live:** the Worker endpoint was tested with a mocked upstream only, to avoid using the free quota in tests.
- **Cosmos:** disabled, so not tested live.
