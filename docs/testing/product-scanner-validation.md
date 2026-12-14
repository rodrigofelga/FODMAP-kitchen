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

## 3. Expanded real-product validation (v1.1.1, engine 1.0.2; re-run for v1.1.2, engine 1.0.3)

**Source and method.** Real products from the live Open Food Facts search API (`search.openfoodfacts.org`), retrieved 13–14 Dec 2026 in two read-only runs (≤ 1 search every 7 s, custom User-Agent `MyFODMAPKitchen-validation/1.1.1`, no personal data). Run 1 used 49 everyday queries across the three markets (rice, rice cakes, maple syrup, tuna, chips, granola bars, crackers, yogurt, soup, bread, ketchup, cereal, beer, rice noodles, polenta, coffee, tea, honey, protein bars, sugar-free gum, dressings, garlic-infused oil, inulin, apple juice, hot sauce, soda, arroz, tapioca, pão de queijo, biscoito, leite zero lactose, requeijão, iogurte…). Run 2 added 36 queries filtered to products whose ingredient list Open Food Facts marks as completed (low-FODMAP candidates such as lactose-free milk, rice noodles, sparkling water and maple syrup, plus high-FODMAP categories: honey, chicory root, sugar alcohols, onion soup, garlic sauce, apple juice). Up to 3 products per query, no duplicates.

The raw records are saved unchanged in `tests/fixtures/off-validation-2026-12.json` (Open Food Facts, ODbL 1.0 / DbCL 1.0) and read through the app's own path: `offRecord` (language preference pt for Brazil, en otherwise) → `analyzeProduct`. `tests/unit/validation.test.ts` re-runs every product on each test run. **No product, barcode or ingredient list was invented or edited, and the engine was not tuned towards any target distribution.** Each change below was made because a specific product was read wrongly.

These are Open Food Facts records, not manufacturer labels or photographs. Some lists contain OCR noise from Open Food Facts' own label photos, which is kept as is.

### Summary: 229 products (Canada 69, US 67, Brazil 93)

| Market | Products | With ingredient list | EAT | LIMIT | CHECK | AVOID |
| --- | --- | --- | --- | --- | --- | --- |
| Canada | 69 | 41 | 14 | 3 | 31 | 21 |
| United States | 67 | 56 | 9 | 10 | 21 | 27 |
| Brazil | 93 | 55 | 12 | 3 | 48 | 30 |
| **Total** | **229** | **152** | **35** | **16** | **100** | **78** |

- **77 products have no ingredient list** on Open Food Facts; all 77 are CHECK (no verdict without a list).
- **Of the 152 with a list:** 35 EAT, 16 LIMIT, 23 CHECK, 78 AVOID.
- **Every EAT was reviewed by hand.** All are single foods or simple lists whose every item is low-FODMAP in the Food Guide or lexicon: plain rice, rice noodles, maple syrup, tuna in water, olive and palm oil, plain sparkling water, coffee, cornmeal, potato chips without seasoning, corn tortilla chips, potato sticks, and lactose-free milk or yogurt made with lactase. None was EAT because a barcode was found, because nothing high-FODMAP was found among unrecognised items, or because of a "gluten-free", "sugar-free" or "organic" claim.
- **Trigger tags** (kept apart from the FODMAP verdict): fat 32, caffeine 16, carbonation 12, alcohol 6, spicy 2, acidity 1.

**Compared with the original 32-product baseline** (16 CHECK, 14 AVOID, 2 LIMIT, 0 EAT): the baseline had no EAT because 14 of its 32 products lacked ingredient lists and its queries were mostly high-FODMAP categories. This set adds low-FODMAP candidates on purpose, so EAT now appears where a complete list supports it. CHECK stays the most common verdict, mostly because lists are missing.

### Errors found and fixed (engine 1.0.1 → 1.0.2)

| Product (barcode) | Before | After | Cause and fix |
| --- | --- | --- | --- |
| Maple Syrup, "Pure Organic Maple Syrup" (0096619679133) | AVOID | EAT | "Purê / compota de maçã" made the word "pure" mean applesauce. A one-word part of a Food Guide name now stands alone only when every part is one word, and colour or claim words are never terms. This also stopped "laranja" (orange) matching yellow bell pepper and "milho", "flour" or "tomato" matching unrelated records. |
| White Rice (0813546020483) | CHECK | EAT | "Ferric phosphate" (iron fortification) was not recognised. Iron salts were added to vitamins and minerals. |
| Apple Juice (02505901): "Contains pure filtered water, concentrated apple juice…" | CHECK (no ingredients) | AVOID | A list starting with "Contains" was treated as an allergen statement. It is now kept as the list. |
| ELMA CHIPS Batata Palha (7892840818241): "Batata, Óleo Vegetal, Sal, Contém Glúten, Pode Conter…" | CHECK (no ingredients) | EAT | An allergen statement without a full stop carried the whole list into the precautions. Such statements now start a new sentence. |
| Lactose-free milk and yogurt with lactase (0011110817525, 00601146, 0056800355741, 7891000393536, 7896051128441) | AVOID | EAT | "Milk, lactase enzyme" was read as regular milk. When lactase is listed, dairy whose only FODMAP is lactose is read as lactose-free dairy. Other FODMAPs still count (fructose in a lactose-free yogurt keeps it AVOID). |
| Leite sem lactose integral (7896294901993), Activia sans lactose (0056800091298) | AVOID | CHECK | Same lactase fix. These stay CHECK because of an unreadable OCR word and an undeclared natural flavour. |
| Lactose free chocolate milk (0043119028534) | AVOID | LIMIT | Same lactase fix, plus a stray "and" between commas that was read as an unknown ingredient. LIMIT comes from the cocoa. |
| Geleia de Goiaba | caffeine + carbonation tags | none | "valor energético" from a nutrition table matched the Food Guide alias "energético" (energy drinks). The alias is no longer used on labels, and guessed (fuzzy) matches no longer add triggers. |
| Beer lists with hops (e.g. "hop, malt, starch, water") | depends on category | LIMIT | Hops identify a beer even without an Open Food Facts category. Barley and malt are not counted twice (the Food Guide beer record already accounts for them), but wheat or honey still make it AVOID. This applies to category-identified beers as well. |
| Several | CHECK | — | Newly recognised: enzymes and flour-treatment agents, ascorbyl palmitate, Portuguese phosphate names, "processed with alkali", "fermento lático", and triticale (as a wheat–rye grain: AVOID). Open Food Facts' `_milk_` allergen markup is removed. |

### Corrections in engine 1.0.3 (v1.1.2)

The whole set was re-run with engine 1.0.3. One verdict changed (Budweiser, Canada); every other verdict is unchanged.

| Product (barcode) | Before | After | Cause and fix |
| --- | --- | --- | --- |
| Beer, Budweiser (0062067567353): "barley" | AVOID | LIMIT | No category and no hops, so the list alone could not show it was beer. A beer name on the product ("Beer", "Bière", "Cerveja", lager, pilsner, IPA, stout…) together with barley or malt in the list now identifies a beer, and the Food Guide beer record decides (LIMIT, with alcohol and carbonation tags). The name alone never decides: an empty list stays CHECK, a list without barley or malt is judged on its ingredients, root and ginger beer are excluded, and alcohol-free, wheat, fruit or honey beers stay CHECK. Wheat or honey in the list still gives AVOID. |
| Bière (88005362): "malt d'orge, malt, amidon, eau" | LIMIT | LIMIT | Same verdict; it now goes through the beer record and gains alcohol and carbonation tags. |
| Lactase scope (no product in the set changed) | — | — | Lactase now applies only to the list it is declared in and that list's sub-ingredients ("Reduced fat milk (milk, lactase)"). Lactase inside one component no longer turns whey or milk elsewhere in the product into lactose-free dairy. Added lactose ("Milk, lactose, lactase") is never re-read as lactose-free. Both make the rule more cautious, never less. |

### Remaining discrepancies (known, not changed)

- **Beer with no beer word in its name** (e.g. Stella Artois, whose list reads only "Alcool") stays CHECK. The brand name alone is not used.
- **Grape juice listed as "Uvas"** (grapes) gives EAT, while "Suco de uva" gives LIMIT. The engine reads ingredients, not product type.
- **Whey or milk powder in small amounts** (e.g. polvilho biscuits) gives AVOID. Labels give no quantities, so the amount cannot be judged.
- **Undeclared "natural flavour" and chicken broth** give CHECK by design, because they may contain onion or garlic.
- **Spanish and Japanese lists** (some imported products sold in Brazil and Canada) are not supported and stay CHECK.
- **Marketing claims inside the list** ("Vegano", "Fonte de Ômega 3", "Sem sabores artificiais") are unrecognised and keep the product at CHECK.
- **Glycerin and allulose** are unrecognised and stay CHECK, because no published FODMAP result was found for them.
- **Green tea** is LIMIT because the Food Guide record is LIMIT.

### Per-product results (engine 1.0.3)

"Deciding ingredients" lists the items that set the verdict, as printed by Open Food Facts.

| # | Mkt | Barcode | Product | Brand | List | Verdict | Deciding ingredients / reason | Triggers |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | CA | 0016655204090 | White Rice | Natures Emporium | no | CHECK | no ingredient list on OFF |  |
| 2 | CA | 0813546020483 | White Rice | nutristore | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 3 | CA | 0059749902373 | Riz blanc - grains longs | selection | no | CHECK | no ingredient list on OFF |  |
| 4 | CA | 0055577107874 | Rice Cakes | QUAKER | yes | AVOID | seasoning (cheddar cheese (cultured milk, salt, enzymes), salt, whey imilk buttermilk, mi… |  |
| 5 | CA | 0060383109837 | Rice Cake | PC | no | CHECK | no ingredient list on OFF | fat |
| 6 | CA | 0751488669257 | Rice cake | ilios | no | CHECK | no ingredient list on OFF |  |
| 7 | CA | 0059749973762 | Maple Syrup | life-smart | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 8 | CA | 0096619679133 | Maple Syrup | Kirkland | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 9 | CA | 0056183100686 | Maple Syrup | the-maple-treat | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 10 | CA | 0041736000053 | Olive Oil | Filippo Berio | no | CHECK | no ingredient list on OFF | fat |
| 11 | CA | 0061361545258 | Olive Oil | urban-gourmet | no | CHECK | no ingredient list on OFF | fat |
| 12 | CA | 0061736004515 | Olive Oil | Filippo Berio | no | CHECK | no ingredient list on OFF | fat |
| 13 | CA | 0065302006273 | Albacore Tuna Flaked in Water | Ocean's | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 14 | CA | 0066942112294 | Flaked Light Tuna in Water | Admiral | yes | AVOID | Vegetable broth (peas & carrots); peas & carrots |  |
| 15 | CA | 0055742501988 | Chunk light tuna in water | compliments | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 16 | CA | 0064100852617 | Potato Chips | pringles | yes | LIMIT | wheat starch | fat |
| 17 | CA | 0628678211216 | Potato Chips | humble | no | CHECK | no ingredient list on OFF | fat |
| 18 | CA | 0673879000602 | Potato Chips | Covered Bridge | yes | EAT | every ingredient recognised as low-FODMAP | fat |
| 19 | CA | 0066800106410 | Lactose Free Milk | neilson | no | CHECK | no ingredient list on OFF |  |
| 20 | CA | 0068200148403 | Lait sans lactose | Lactantia | no | CHECK | no ingredient list on OFF |  |
| 21 | CA | 0065244174221 | Lait sans lactose 2% | Nutrinor | no | CHECK | no ingredient list on OFF |  |
| 22 | CA | 0065633335000 | Granola Bar | nature-valley | no | CHECK | no ingredient list on OFF |  |
| 23 | CA | 0096619199778 | Granola Bars | Kirkland Signature | yes | AVOID | milk chocolate (sugar, cocoa butter, milk ingredients, chocolate liquor, soya lecithin, v… | caffeine |
| 24 | CA | 0064100123939 | Granola bar | special-k | no | CHECK | no ingredient list on OFF |  |
| 25 | CA | 0057000012460 | Pasta Sauce | classico | no | CHECK | no ingredient list on OFF |  |
| 26 | CA | 0058641006332 | Pasta Sauce | Paese Mio | no | CHECK | no ingredient list on OFF |  |
| 27 | CA | 0063211060362 | Pasta sauce | prego | no | CHECK | no ingredient list on OFF |  |
| 28 | CA | 0059749999021 | Crackers | irresistible | no | CHECK | no ingredient list on OFF |  |
| 29 | CA | 0061243710651 | crackers | Lesley Stowe Fine F… | yes | AVOID | Unbleached wheat flour; Sugars (sugar, brown sugar, honey) Pumpkin seeds; honey; Organic … |  |
| 30 | CA | 00008735 | Crackers | premium-plus | no | CHECK | no ingredient list on OFF |  |
| 31 | CA | 0059332354169 | Cones | bonbon-rio | no | CHECK | no ingredient list on OFF |  |
| 32 | CA | 0628915083330 | Ice cream cones | great-value | no | CHECK | no ingredient list on OFF |  |
| 33 | CA | 0060383202613 | Ice Cream Cones | unknown | no | CHECK | no ingredient list on OFF |  |
| 34 | CA | 0056920060211 | Yoplait source | Yoplait Source | no | CHECK | no ingredient list on OFF |  |
| 35 | CA | 0061483040105 | 3.25% Dahi Yogurt | Suraj | yes | AVOID | Lait écrémé; Crème; Poudre de lait écrémé |  |
| 36 | CA | 0068200357706 | Yogurt | dahi | yes | AVOID | SKIM MILK; CREAM |  |
| 37 | CA | 1064277838710 | soup |  | yes | AVOID | cream (milk); milk; onion powder; farine de blé; crème (lait); lait; poudre d'oignon |  |
| 38 | CA | 0063211102406 | Soup | campbells | no | CHECK | no ingredient list on OFF |  |
| 39 | CA | 0808912038742 | Soup | Farm Boy | no | CHECK | no ingredient list on OFF |  |
| 40 | CA | 0068788050013 | bread |  | yes | AVOID | enriched wheat flour |  |
| 41 | CA | 0064947130220 | Bread | Wonder | yes | AVOID | Enriched wheat flour; Defatted soy flour |  |
| 42 | CA | 0219354804992 | Bread | farm-boy | no | CHECK | no ingredient list on OFF |  |
| 43 | CA | 0062639324773 | Ketchup | Western Family | yes | AVOID | onion powder; garlic powder |  |
| 44 | CA | 05732401 | Ketchup | heinz | no | CHECK | no ingredient list on OFF |  |
| 45 | CA | 0055742545999 | Ketchup | compliments | no | CHECK | no ingredient list on OFF |  |
| 46 | CA | 0065633132849 | Cereal | Honey Nut Cheerios | yes | AVOID | sugars (sugar, honey, golden syrup); honey |  |
| 47 | CA | 0065000138207 | oat cereal | nestle | yes | AVOID | Dry skim milk |  |
| 48 | CA | 0800794110011 | Cereal Crackers | Watson | no | CHECK | no ingredient list on OFF | fat |
| 49 | CA | 0062067567353 | Beer | Budweiser | yes | LIMIT | beer (name + barley): Food Guide beer record | alcohol, carbonation |
| 50 | CA | 0062067382178 | Stella Artois | Stella Artois | yes | CHECK | uncertain: Alcool | alcohol |
| 51 | CA | 88005362 | Bière | Cass | yes | LIMIT | beer (name + malt): Food Guide beer record | alcohol, carbonation |
| 52 | US | 0081652086048 | Rice noodle |  | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 53 | US | 0085968009104 | Rice noodles |  | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 54 | US | 0634913000187 | Rice noodle | Woo kee | no | CHECK | no ingredient list on OFF |  |
| 55 | US | 4260042317221 | Polenta | Bio Company | no | CHECK | no ingredient list on OFF |  |
| 56 | US | 8005417020957 | Polenta | Fior Di Maiella | no | CHECK | no ingredient list on OFF |  |
| 57 | US | 0041224721500 | Polenta | Roland | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 58 | US | 0007203671737 | Sparkling water |  | yes | CHECK | uncertain: natural flavor | carbonation |
| 59 | US | 0012993112042 | Sparkling Water | Winter Brook Corpor… | yes | CHECK | uncertain: NATURAL FLAVOR | carbonation |
| 60 | US | 0012993221034 | Sparkling Water | La Croix | yes | CHECK | uncertain: NATURAL FLAVOR | carbonation |
| 61 | US | 0021130451333 | Ground coffee |  | no | CHECK | no ingredient list on OFF |  |
| 62 | US | 0025500304519 | Ground coffee |  | yes | EAT | every ingredient recognised as low-FODMAP | caffeine |
| 63 | US | 0043000083741 | Coffee - Ground | maxwell-house | no | CHECK | no ingredient list on OFF |  |
| 64 | US | 0072392339990 | Green tea, green |  | yes | CHECK | uncertain: natural flavors; guessed: aspartameâ€ | caffeine |
| 65 | US | 0000105000219 | Green Tea | Lagg's | yes | LIMIT | GREEN TEA | caffeine |
| 66 | US | 0007078439254 | Green Tea | Tops | yes | LIMIT | Green tea | caffeine |
| 67 | US | 0716286000350 | Honey | Champlain Valley Ap… | no | CHECK | no ingredient list on OFF |  |
| 68 | US | 0021273100167 | Pure Clover Honey | Gunter's | no | CHECK | no ingredient list on OFF |  |
| 69 | US | 0036800446427 | U.s. grade a honey | food-club | yes | AVOID | Honey |  |
| 70 | US | 0850087638074 | Protein Bar Reimagined™ Chocolate Brownie | Blood Sugar Friendly | yes | AVOID | Whey Protein Crisps (Whey Protein Isolate, Tapioca Starch, Salt) | caffeine |
| 71 | US | 0850087638081 | Protein Bar Reimagined™ Raspberry Shortcake | Blood Sugar Friendly | yes | AVOID | Whey Protein Crisps (Whey Protein Isolate, Tapioca Starch, Salt) |  |
| 72 | US | 0857970007016 | Uncoated Protein Bar Double Chocolate Chunk | AtLast! | yes | CHECK | unrecognised: glycerin; uncertain: soluble corn fiber; natural & artificial flavors |  |
| 73 | US | 0009800306060 | Sugar free gum |  | yes | AVOID | Xylitol; isomalt; sorbitol |  |
| 74 | US | 0012546674737 | Sugar free gum |  | yes | AVOID | Sorbitol; xylitol; mannitol |  |
| 75 | US | 0022000050151 | Sugar free gum |  | yes | AVOID | sorbitol; mannitol; xylitol |  |
| 76 | US | 0021000644254 | Zesty Italian Dressing | Kraft | yes | AVOID | Garlic; Onions |  |
| 77 | US | 0021000028207 | Honey Mustard Dressing | Kraft | yes | AVOID | HONEY; DRIED ONIONS | alcohol |
| 78 | US | 0021000642731 | Fat Free Thousand Island Dressing | Kraft | yes | AVOID | HIGH FRUCTOSE CORN SYRUP; DRIED ONIONS |  |
| 79 | US | 0049884040788 | Chicken broth | 1st-of | no | CHECK | no ingredient list on OFF |  |
| 80 | US | 0002114045023 | Boneless skinless chicken tenderloins | Winn Dixie | yes | CHECK | uncertain: chicken broth |  |
| 81 | US | 0210646006162 | Heritage farm, chicken thighs | Heritage Farm | yes | CHECK | uncertain: Chicken broth |  |
| 82 | US | 0850596004179 | Garlic Infused Olive Oil | seasons | no | CHECK | no ingredient list on OFF | fat |
| 83 | US | 0011110033338 | Garlic infused olive oil | Kroger | yes | AVOID | garlic; dried garlic | fat |
| 84 | US | 0085239987100 | Garlic Infused Olive Oil | good-gather | yes | AVOID | OLIVE OIL GARLIC; DEHYDRATED GARLIC; ROASTED GARLIC EXTRACT | fat |
| 85 | US | 02505901 | Apple Juice | minute-maid | yes | AVOID | concentrated apple juice |  |
| 86 | US | 0001110021243 | Apple Juice | Kroger | yes | AVOID | Apple juice from concentrate (water, apple juice concentrate); apple juice concentrate |  |
| 87 | US | 0007203640760 | Apple juice |  | yes | AVOID | Concentrated apple juice |  |
| 88 | US | 0077885882007 | Hot Sauce | Tapatío | yes | AVOID | garlic |  |
| 89 | US | 0816493010026 | Hot Sauce Chile Habanero | El Yucateco, El Yuc… | yes | AVOID | DRIED ONION POWDER | spicy |
| 90 | US | 0754496111220 | Hot sauce, hot | Bone Suckin' Sauce | yes | AVOID | honey; dried onion; dried garlic |  |
| 91 | US | 0078000023848 | Soda, soda |  | yes | AVOID | high fructose corn syrup | carbonation |
| 92 | US | 0012000215094 | Sierra mist, flavored soda, lemon-lime, lemo… | Sierra mist | yes | CHECK | uncertain: natural flavor | carbonation |
| 93 | US | 00120850 | Mtn Dew | mountain-dew, mtn-d… | yes | AVOID | high fructose | caffeine |
| 94 | US | 0689076131070 | Bacon Bacon | dogtown | no | CHECK | no ingredient list on OFF |  |
| 95 | US | 0025317100083 | Hickory smoked uncured bacon | Applegate, Applegat… | yes | LIMIT | celery powder | fat |
| 96 | US | 0741360608481 | Bacon mayonnaise, bacon |  | yes | LIMIT | heritage bacon salt; guar gum | fat |
| 97 | US | 0052901020304 | Sugar Crunch Green Seedless Table Grapes | Pandol | no | CHECK | no ingredient list on OFF |  |
| 98 | BR | 7896272700372 | Arroz Fino Gosto 5kg |  | no | CHECK | no ingredient list on OFF |  |
| 99 | BR | 32050394 | Arroz | nestle, nestum | yes | CHECK | unrecognised: Vitaminas (C, E, Niacina (PP), Pantotenato de calcio, B2 (Riboflavina), A, … |  |
| 100 | BR | 7896012300213 | Arroz | Emoções | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 101 | BR | 7896256050622 | Tapioca |  | no | CHECK | no ingredient list on OFF |  |
| 102 | BR | 7896280402329 | Tapioca |  | no | CHECK | no ingredient list on OFF |  |
| 103 | BR | 7896655400783 | Tapioca |  | no | CHECK | no ingredient list on OFF |  |
| 104 | BR | 7894904235698 | Pão de queijo |  | no | CHECK | no ingredient list on OFF |  |
| 105 | BR | 7896074605516 | Pão de Queijo | mania-de-minas | no | CHECK | no ingredient list on OFF |  |
| 106 | BR | 7896610909993 | Pão de queijo |  | no | CHECK | no ingredient list on OFF |  |
| 107 | BR | 7896003739473 | Biscoito | pit-stop | no | CHECK | no ingredient list on OFF |  |
| 108 | BR | 7896011105826 | Biscoito |  | no | CHECK | no ingredient list on OFF |  |
| 109 | BR | 7898301280596 | Biscoito | fer | no | CHECK | no ingredient list on OFF |  |
| 110 | BR | 7891164028299 | Leite zero lactose | aurora | no | CHECK | no ingredient list on OFF |  |
| 111 | BR | 7896263503142 | Leite zero lactose | dona-elza | no | CHECK | no ingredient list on OFF |  |
| 112 | BR | 7896504305313 | Leite zero lactose | Santa Clara | no | CHECK | no ingredient list on OFF |  |
| 113 | BR | 7898921831048 | Requeijão |  | no | CHECK | no ingredient list on OFF | fat |
| 114 | BR | 0595231513370 | Requeijão |  | no | CHECK | no ingredient list on OFF |  |
| 115 | BR | 7896077650155 | Requeijão | crioulo | no | CHECK | no ingredient list on OFF | fat |
| 116 | BR | 7898962781197 | Suco | Greenpeople | no | CHECK | no ingredient list on OFF |  |
| 117 | BR | 7896267780778 | Suco |  | no | CHECK | no ingredient list on OFF |  |
| 118 | BR | 5378660505810 | Suco | atelie | no | CHECK | no ingredient list on OFF |  |
| 119 | BR | 7894900951516 | Refrigerante | guarapan | yes | AVOID | Apple Juice | carbonation |
| 120 | BR | 7896436102226 | Refrigerante |  | no | CHECK | no ingredient list on OFF |  |
| 121 | BR | 7896263503661 | Refrigerante |  | no | CHECK | no ingredient list on OFF |  |
| 122 | BR | 7891991015462 | Cerveja | Stella | no | CHECK | no ingredient list on OFF |  |
| 123 | BR | 7898955187579 | Cerveja | furst | no | CHECK | no ingredient list on OFF |  |
| 124 | BR | 7896436101892 | Cerveja bellavista |  | no | CHECK | no ingredient list on OFF |  |
| 125 | BR | 7898996025717 | Café |  | no | CHECK | no ingredient list on OFF |  |
| 126 | BR | 7718080880155 | CAFÉ | OUTLET DEL CAFE | no | CHECK | no ingredient list on OFF |  |
| 127 | BR | 7896759900059 | Café | Café do Sitio | no | CHECK | no ingredient list on OFF |  |
| 128 | BR | 7891091048612 | Granola | sao-braz | no | CHECK | no ingredient list on OFF |  |
| 129 | BR | 7896437600011 | Granola | alquimia | no | CHECK | no ingredient list on OFF |  |
| 130 | BR | 7896496972005 | Granola | mae-terra | no | CHECK | no ingredient list on OFF |  |
| 131 | BR | 7896036098981 | Molho de Tomate | Cica | no | CHECK | no ingredient list on OFF |  |
| 132 | BR | 7896292311466 | (no name) |  | yes | CHECK | unrecognised: val; predilecta alimen via predilecta; 15999-800 - cnpi: 62; 546; sac@predi… |  |
| 133 | BR | 7896036099988 | Molho De Tomate Tradicional Pomarola Sachê 3… | Pomarola | yes | AVOID | cebola |  |
| 134 | BR | 7898051683005 | Achocolatado | la-terre | no | CHECK | no ingredient list on OFF |  |
| 135 | BR | 7896569405799 | Achocolatado em Pó Diet | Gold | yes | CHECK | uncertain: Aroma idêntico ao natural de baunilha | caffeine |
| 136 | BR | 7896292001480 | Achocolatado fit |  | no | CHECK | no ingredient list on OFF |  |
| 137 | BR | 7896101062787 | Farofa | combrasil | no | CHECK | no ingredient list on OFF |  |
| 138 | BR | 7891095911486 | Farofa De Mandioca Tradicional | yoki, golo | yes | AVOID | pasta de alho; cebola; cebolinha | spicy |
| 139 | BR | 7896602902025 | Farofa | pacha | no | CHECK | no ingredient list on OFF |  |
| 140 | BR | 7896275970970 | Iogurte | Frimesa | no | CHECK | no ingredient list on OFF |  |
| 141 | BR | 7896354817295 | Iogurte |  | no | CHECK | no ingredient list on OFF |  |
| 142 | BR | 7898037640343 | Iogurte |  | no | CHECK | no ingredient list on OFF |  |
| 143 | BR | 7896363800301 | Arroz branco | giassi | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 144 | BR | 7893500090403 | Arroz Branco Orgânico | tio-joao | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 145 | BR | 7896006711124 | Arroz Branco Tipo 1 | camil | yes | CHECK | unrecognised: Vegano |  |
| 146 | BR | 7898416780103 | Biscoito de Polvilho - Sabor Queijo 100g | cassini | yes | AVOID | soro de leite em pó e farinha integal de soja; LEITE E SOJA; milk whey powder and soy who… | fat |
| 147 | BR | 7895000318285 | Biscoito de Polvilho |  | yes | AVOID | soro de leite em pó |  |
| 148 | BR | 7898416780028 | Biscoito de polvilho Cassini | Cassini | yes | AVOID | soro de leite em pó e ovo em pó |  |
| 149 | BR | 7896294901993 | Leite sem lactose integral | Tirol | yes | CHECK | unrecognised: PUNCTIONS |  |
| 150 | BR | 7896051128441 | Leite Pó Instantâneo Integral Zero Lactose I… | itambe | yes | EAT | every ingredient recognised as low-FODMAP | fat |
| 151 | BR | 7896023014819 | Suco de uva integral | Salton | yes | LIMIT | Suco de uva |  |
| 152 | BR | 7896100501829 | Suco de Uva Integral | Nova Aliança | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 153 | BR | 7898942775321 | Suco de Uva Integral | OQ | yes | LIMIT | Suco de uva integral |  |
| 154 | BR | 7896263500141 | Roller refrigerante |  | yes | LIMIT | extrato de noz de cola | carbonation, caffeine |
| 155 | BR | 7894900010398 | Refrigerante de Cola | Coca-Cola | yes | CHECK | uncertain: CORANTE CARAMELO IV ACIDULANTE ÁCIDO FOSFORICO E AROMA NATURAL | carbonation, caffeine |
| 156 | BR | 7896002310246 | Pão de forma | Nutrella | yes | AVOID | farinha de trigo enriquecida com ferro e ácido fólico; farelo de trigo; farinha de trigo … | acidity |
| 157 | BR | 7897163500149 | Pão de Forma | Farias | yes | AVOID | Farinha de trigo enriquecida com ferro e acido folico; farinha de soja; derivados do leit… |  |
| 158 | BR | 7896066317595 | Wickbold Tradicional | Wickbold | yes | AVOID | Farinha de trigo enriquecida com ferro e ácido fólico |  |
| 159 | BR | 7898045270198 | (no name) |  | yes | AVOID | FARINHA DE TRIGO ENRIQUECIDA INS 100i) e URUCUM (INS 160b) |  |
| 160 | BR | 7896024740144 | Macarrão Espaguete | aldente | yes | AVOID | Semola de trigo enriquecida com ferro e ácido fólico |  |
| 161 | BR | 7896228100560 | Capeletti de Carne Massa Leve | massaleve, seara | yes | AVOID | farinha de trigo enriquecida com ferro e ácido fólico; sêmola de trigo durum; farinha de … |  |
| 162 | BR | 7898902299263 | Molho de Tomate Tradicional | stella-d-oro | yes | AVOID | cebola; alho em pó e conservador sorbato de potássio |  |
| 163 | BR | 7897517206086 | Molho de tomate tradicional | Fugini | yes | AVOID | cebola; salsa e alho |  |
| 164 | BR | 7896102503661 | Molho de Tomate Tradicional | Quero | yes | AVOID | cebola |  |
| 165 | BR | 7896079588531 | Requeijão | Elege | yes | AVOID | leite fluido pasteurizado; creme de leite; concentrado proteico de soro de leite e leite |  |
| 166 | BR | 07133844 | requeijão |  | yes | AVOID | leite pasteurizado integral |  |
| 167 | BR | 78906679 | Requeijão cremoso | Ibiacão | yes | AVOID | Leite pasteurizado; creme de leite | fat |
| 168 | BR | 0661787073887 | Chocolate | bri-snacks | yes | AVOID | Harina de trigo; maltitol; sorbitol |  |
| 169 | BR | 7804668281398 | Chocolate | Varsovienne | yes | AVOID | pasta de avellanas; pasta de pistacho; sorbitol | caffeine, fat |
| 170 | BR | 7802408001336 | chocolate | Serrano, Verona | yes | CHECK | unrecognised: MANTECA VEGETAL DE SEMILLA DE PALMA FRACCIONADA E HIDROGENADA; SUERO DE LEC… | caffeine, fat |
| 171 | BR | 7794520025638 | Café Torrado Molido | F3 | yes | EAT | every ingredient recognised as low-FODMAP | caffeine |
| 172 | BR | 7891000393536 | Iogurte natural zero lactose | nestle | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 173 | BR | 7898027121050 | Mel | natucentro | yes | AVOID | Mel |  |
| 174 | BR | 7891066008948 | Mel | natz | yes | AVOID | Mel |  |
| 175 | BR | 7898258950313 | BALDONI Mel Baldoni Chef | Baldoni | yes | AVOID | Mel |  |
| 176 | BR | 7895000283200 | Geleia de Goiaba |  | yes | AVOID | edulcorante natural sorbitol |  |
| 177 | BR | 7896214532504 | Geleia De Morango | Quernsberry | yes | CHECK | unrecognised: Sem sabores artificiais |  |
| 178 | BR | 7896104807163 | (no name) | ritter | yes | AVOID | edulcorante natural sorbitol |  |
| 179 | BR | 7898951500020 | Bolacha Rosca | HANSEN | yes | AVOID | farinha de trigo enriquecida com ferro e ácido fólico |  |
| 180 | BR | 7898209650675 | (no name) |  | yes | AVOID | Farinha de trigo enriquecida com ferro e ácido fólico açúcar cristal |  |
| 181 | BR | 7896024721433 | (no name) |  | yes | AVOID | wheat flour enriched with iron and fölic acid |  |
| 182 | BR | 7892840818241 | ELMA CHIPS Batata Palha 215g | elma-chips | yes | EAT | every ingredient recognised as low-FODMAP | fat |
| 183 | BR | 7891095031115 | YOKI Batata Palha Tradicional 105 g | yoki | yes | EAT | every ingredient recognised as low-FODMAP | fat |
| 184 | BR | 7892840814861 | batata palha | pepsico | yes | CHECK | uncertain: OLEO MISTO VEGETAL DE PALMA E SOJA E SAL |  |
| 185 | BR | 7898678662049 | Futuro Atum Vegetal | fazenda futuro | yes | AVOID | proteína de ervilha e farinha de grão de bico; cebola em pó |  |
| 186 | BR | 7896009301155 | Atum Sólido Em óleo Coqueiro Lata 120g | Coqueiro | yes | CHECK | unrecognised: Fonte de Ômega 3; uncertain: óleo vegetal de soja; sal e extrato vegetal em… |  |
| 187 | BR | 7891167011847 | Patê de Atum | gomes-da-costa | yes | AVOID | cebola; alho; cebolinha verde |  |
| 188 | BR | 7896025800106 | Azeite de Dendê | cepera | yes | EAT | every ingredient recognised as low-FODMAP | fat |
| 189 | BR | 7891167000001 | Azeite de oliva | Gomes da costa | yes | EAT | every ingredient recognised as low-FODMAP | fat |
| 190 | BR | 7891103204371 | Azeite de oliva extravirgem | carrefour-classic | yes | EAT | every ingredient recognised as low-FODMAP | fat |
| 191 | CA | 0005220400060 | Raw Organic Honey | Honey Bunny | yes | AVOID | Pure Peace River Honey |  |
| 192 | CA | 0826988202508 | Miel avec rayon de miel | Buram | yes | AVOID | Honey |  |
| 193 | CA | 0055013000127 | Honey | elias | yes | AVOID | Canadian Honey |  |
| 194 | CA | 0056800091298 | Activia sans lactose | activia, danone | yes | CHECK | uncertain: AROME NATUREL |  |
| 195 | CA | 0056800091281 | Danone Activia Sans Lactose Yogourt Probioti… | activia | yes | AVOID | FRUCTOSE |  |
| 196 | CA | 0056800355741 | Greek Yogurt Lactose Free Plain | Oikos | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 197 | CA | 0628774423858 | Garlic Sauce | Paramount | yes | AVOID | Ail; Garlic | fat |
| 198 | CA | 0055742380118 | Honey garlic sauce | Compliments | yes | AVOID | Sugars (sugar, fancy molasses, plucose, honey) Soy sauce (water, soybeans, salt, alcohol,… | alcohol |
| 199 | CA | 4904621014278 | Garlic BBQ Sauce | daisho | yes | CHECK | noIngredients |  |
| 200 | CA | 0672774106167 | Rice Noodles | Blue Dragon | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 201 | CA | 0628790000576 | Nouilles de riz pho | Kim phat | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 202 | CA | 0061483000451 | Thick Large Rice Noodles | ROOSTER | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 203 | CA | 5690351230376 | Sparkling water | icelandic-glacial | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 204 | CA | 0060383188337 | Sparkling water | president-s-choice | yes | EAT | every ingredient recognised as low-FODMAP | carbonation |
| 205 | CA | 0060383997076 | Sparkling Water | president-s-choice | yes | EAT | every ingredient recognised as low-FODMAP | carbonation |
| 206 | CA | 0059749985512 | Apple Juice | life-smart-mieux-et… | yes | AVOID | Organic concentrated apple juice; Apple essence |  |
| 207 | CA | 0059600048141 | Apple Juice | minute-maid | yes | AVOID | Concentrated apple juice |  |
| 208 | CA | 0060383013202 | Apple juice | president-s-choice | yes | AVOID | apple juice |  |
| 209 | US | 4751037281219 | Rudy's Kombucha Rhubarb | Rudy’s Kombucha | yes | AVOID | xylitol; fibre (plant-based fibre: soluble maize fibre, chicory fibre); chicory fibre | caffeine |
| 210 | US | 0818703012417 | Mini cupcakes |  | yes | AVOID | heavy cream (cream [milk]); cream [milk]; milk | caffeine, alcohol, fat |
| 211 | US | 0818703012486 | Coffee cake |  | yes | AVOID | unsalted butter (cream [milk]); cream [milk]; milk | fat |
| 212 | US | 0858982001733 | Erythritol | whole-earth | yes | LIMIT | Erythritol |  |
| 213 | US | 0858982001740 | Erythritol | whole-earth | yes | LIMIT | Erythritol |  |
| 214 | US | 0099482494452 | Erythritol | Whole Foods Market | yes | LIMIT | organic erythritol |  |
| 215 | US | 0011110817525 | Lactose Free Milk | King Soopers | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 216 | US | 0043119028534 | Lactose free milk |  | yes | LIMIT | cocoa (processed with alkali); natural vanilla | caffeine |
| 217 | US | 00601146 | Lactose Free Milk | trader-joe-s | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 218 | US | 0041190751761 | Onion soup | price-rite | yes | AVOID | DEHYDRATED ONION; SOY AND WHEAT PROTEIN; DEHYDRATED GARLIC |  |
| 219 | US | 0041190007745 | Onion Soup | Shoprite | yes | AVOID | ONIONS; ONION POWDER |  |
| 220 | US | 0018894141464 | Onion soup mix, onion |  | yes | AVOID | Dehydrated onion; soy and wheat protein; dehydrated garlic |  |
| 221 | US | 0024126017070 | Gluten Free Bread | Better Way | yes | LIMIT | WHOLE GRAIN AMARANTH SEED |  |
| 222 | US | 0628250179040 | Gluten-free bread | Unbun | yes | CHECK | unrecognised: Ground flax | fat |
| 223 | US | 00621465 | Gluten Free Multigrain Bread | trader-joe-s | yes | LIMIT | Starch And Flour Blend (Modified Tapioca Starch, Brown Rice Flour, Rice Starch, Modified … |  |
| 224 | US | 0018894834106 | Original Syrup | Big Y | yes | AVOID | high fructose corn syrup |  |
| 225 | US | 0003003402972 | Maple syrup | Market District | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 226 | US | 0008577004520 | Maple Syrup | Butternut Mountain … | yes | EAT | every ingredient recognised as low-FODMAP |  |
| 227 | US | 0028400091510 | Doritos Cool Ranch flavored | Doritos Tortilla Ch… | yes | AVOID | LACTOSE; WHEY; SKIM MILK; ONION POWDER; GARLIC POWDER; CHEDDAR CHEESE (MILK, CHEESE CULTU… | fat |
| 228 | US | 0038622906554 | Totopos | El Milagro | yes | EAT | every ingredient recognised as low-FODMAP | fat |
| 229 | US | 0781138713115 | Tortilla rounds chips, tortilla rounds | On the Border Mexic… | yes | CHECK | guessed: canola | fat |

## 4. Not tested

- **Physical devices:** the camera scanner has not been tested on a physical iPhone or Android phone. Browser tests ran in desktop Edge with no camera, so they covered the "no camera" path only. Live barcode reading from a camera image, torch and camera switching are untested.
- **OCR accuracy** on real label photographs has not been measured. The OCR flow (load, progress, review) is wired but was not run in automated tests, because the engine downloads ~15 MB from jsDelivr.
- **UPCitemdb live:** the Worker endpoint was tested with a mocked upstream only, to avoid using the free quota in tests.
- **Cosmos:** disabled, so not tested live.
