# Changelog

## 1.1.7 — 2026-12-17

### Shared recipe links show the recipe photo
From iPhone testing of 1.1.6: a recipe shared on WhatsApp showed the app logo and the app's general description instead of the dish.
- Recipe links now carry that recipe's link-preview (Open Graph) tags: its photo, its name and its description. The Worker adds them only for `/recipes/<id>` pages; every other page is served exactly as before, and the app itself is unchanged.
- Links shared from the Portuguese app end in `?l=pt-BR`, so the preview is in Portuguese. The app ignores it: whoever opens the link keeps their own language.
- Adapted recipes use their original recipe's photo. Recipes without a matching photo keep the app logo.
- Previews use a JPEG copy of each recipe photo (81 files, 960 × 720, uncropped, 164 KB at most; `npm run share-images`), because not every app shows WebP previews. They are not added to the offline cache.
- WhatsApp remembers a preview per link, so a link already sent before this update may keep showing the logo.
- Released: commit 43994ca, Cloudflare version ce276f93-e565-4e3f-8cba-e2f35c148924. Rollback to 1.1.6: `npx wrangler rollback d505f5e4-fac5-4f60-8fd8-30a1b02f57b3`.

## 1.1.6 — 2026-12-16

### Share a recipe
From iPhone use of 1.1.5: in the Home Screen app there is no address bar, so there was no way to send a recipe to someone.
- Every recipe page, including adapted recipes, has a **Share** button at the top (beside "All recipes"). It opens the phone's share sheet (Messages, WhatsApp, Mail…) with the recipe name and its link. Where there is no share sheet (most desktop browsers) the link is copied instead, with a confirmation.
- Only the recipe name and link are shared. Nothing from your kitchen, favourites, settings, scanner or symptom journal is included. Whoever opens the link sees the recipe in their own language and with their own settings.
- English and Brazilian Portuguese ("Compartilhar").
- Released: commit c9bffac, Cloudflare version d505f5e4-fac5-4f60-8fd8-30a1b02f57b3. Rollback to 1.1.5: `npx wrangler rollback 04e733bf-59cd-4d4a-8525-dd56253cb042`.

## 1.1.5 — 2026-12-15

### What Can I Cook? — reliable kitchen, adapted recipes, four groups
From physical iPhone testing of 1.1.4. Details, rules and real results: `docs/implementation/v1.1.5-adaptive-recipes.md`.
- **Kitchen accuracy.** The "Added to your kitchen" line is now built from what is actually stored in your kitchen. Before, it repeated what was typed and never changed afterwards, so it could name an ingredient (rice) after it had been removed (for example by tapping it again in "Browse all recipe ingredients"). Removing an ingredient now updates the line, the count and the recipes at once, and shows "Undo". Adding is one atomic update that always keeps what was already there; duplicates count once and are reported as already in your kitchen.
- **How it was prepared doesn't change the food.** "Grilled chicken", "cooked rice", "arroz cozido", "cenoura ralada", "sliced carrots" and "ground black pepper" are recognised as the plain food, with a note. Words that make a different food are kept: lactose-free, garlic-infused, breaded/empanado, marinated, seasoned salt (a garlic and onion blend, never plain salt), ground beef.
- **Ingredient families.** Plain chicken cuts stand in for one another, with a note to cook to 74 °C inside. Basmati and jasmine count as white rice. Rice flour, rice noodles, rice cakes and rice vinegar never do. Sea salt and coarse salt are salt. Recipe-specific rules: sushi rice for sushi and arborio for risotto.
- **Never interchangeable** (a warning is shown when you have one and the recipe needs the other): regular and lactose-free milk or yogurt; garlic and garlic-infused oil; wheat and rice flour; onion and green onion tops; fruit and fruit juice; plain, marinated and breaded chicken; seasoning blends and salt.
- **Ingredient roles.** Each recipe ingredient is a main, starch, component, side, garnish, herb, seasoning, cooking fat or liquid. Only sides, garnish and herbs can be left out. Mains, starches, components and seasonings are never silently skipped.
- **Adapted recipes.** When you have every essential ingredient but not a side or garnish, or you have an approved substitute, the app builds an adapted version from the catalogue recipe. It lists every change, removes steps that only prepared a left-out side, marks substitutions in the method ("use lime instead of lemon") and re-checks the adapted ingredient list against the Food Guide and your settings. It is labelled "Adapted recipe", links to the original and never changes it. Times are the original recipe's: no new times are invented.
- **Four groups:** Ready to cook, Ready with adaptations, Almost ready (1–2 essential ingredients missing) and Other suggestions (only with a real connection to your kitchen). Ranking weighs a missing main ingredient far above a missing spice. Each card shows "X of Y essential ingredients" (this is availability, not a FODMAP rating).
- **Kitchen basics** can be customised (salt, black pepper, water, olive oil, canola oil, sunflower oil, sugar). They are listed on every card where they are used and are never assumed when switched off. Flavoured oils and seasoning blends are never basics.
- Adapted recipes can be added to the meal planner and keep their adapted method and ingredients (and grocery list) after a restart.
- **Photos.** The chicken-and-rice plate ("White rice, grilled chicken, carrots and spinach") had a photo of a meal-prep box on a desk next to a laptop. It now shows sliced grilled chicken with rice (Foodiesfeed). All 81 recipe photos were reviewed; no other photo was changed. The photo label no longer wraps across words on small screens ("Similar dish" on cards).


## 1.1.4 — 2026-12-15

### What Can I Cook? — one step instead of three
From physical iPhone testing of 1.1.3: after tapping Add, nothing went into the kitchen until "Chicken" was answered and "Add N to my kitchen" was tapped, so no recipes appeared.
- Recognised ingredients go straight into your kitchen when you tap Add (or return), and the screen scrolls to the recipes. A line confirms what was added.
- "Chicken"/"Frango" and "oil"/"óleo" no longer stop to ask: they are added as chicken breast or olive oil, and any plain cut or neutral oil already counts in recipes. "Change" swaps the choice. This only happens when every option has the same Food Guide rating.
- Words whose options are different foods (milk, yogurt, pepper, beef) still ask under "Needs your choice", and tapping an option adds it at once. Unrecognised words stay there with suggestions, as before.
- The button below your kitchen shows how many recipes were found ("See 24 recipes"). "Try this example" now adds the example straight away.


## 1.1.3 — 2026-12-14

### What Can I Cook? (was Ingredient Matcher)
Fixes from physical iPhone testing of 1.1.2. Root causes and design: `docs/implementation/v1.1.3-what-can-i-cook.md`.
- Renamed "What Can I Cook?" / "O Que Posso Cozinhar?" with a step-by-step screen: type what you have, check what was recognised, review your kitchen, Find recipes.
- Type one ingredient or a whole list ("Chicken, salt, lime, paprika, rice" or "Frango, sal, limão, páprica, arroz"), separated by commas, semicolons or new lines. English and Portuguese, plurals, accents and capitals all work. Words that could mean different foods ask you to choose (chicken cut; regular or lactose-free milk). Unrecognised words are kept with spelling suggestions, never dropped.
- Search shows one entry per food: rice and its varieties first, rice flour, rice noodles, rice cakes and rice vinegar under "Related products (not interchangeable)". The duplicate vinegar entry is gone.
- Basmati, jasmine and parboiled rice count for recipes that use white rice. Other plain chicken cuts, neutral oils and lemon/lime are shown as substitutions. A substitute is never classified worse than the ingredient it replaces. Rice flour never counts as rice, garlic-infused oil never counts as garlic, and regular milk never counts as lactose-free milk.
- Results appear right below your kitchen, in three groups: Ready to cook, Almost ready (1–2 missing) and Other suggestions. One ingredient is enough to see suggestions. Seasonings alone never pull in unrelated recipes.
- Each card shows the photo, times, servings, Food Guide verdict, the share of ingredients you have (not a FODMAP rating), what is missing, substitutions and portion checks, with buttons to view the recipe, add it to the meal planner, add the missing ingredients to the grocery list, or save it as a favourite.
- Your kitchen and the "Assume I have the basics" choice are saved on the device and survive restarts, updates, offline use and language changes. The basics are listed.
- Recipes ruled out by your settings or the elimination phase are still never recommended; they are listed separately with the reason.


## 1.1.2 — 2026-12-14

### Ingredient analysis (engine 1.0.3)
- Beer is recognised from the product name together with barley or malt in the list (for example a Canadian Budweiser listing only "barley": AVOID → LIMIT, using the Food Guide beer record). The name alone never decides. Alcohol-free, wheat, fruit and honey beers stay CHECK, root and ginger beer are excluded, and wheat or honey in the list still gives AVOID.
- Beers identified from their list (hops, or name plus barley or malt) now get the alcohol and carbonation trigger tags.
- Lactase applies only to the list it is declared in and that list's sub-ingredients, so lactase in one component no longer makes whey or milk elsewhere in the product look lactose-free. Added lactose is never re-read as lactose-free. Both changes make the rule more cautious, never less.
- The 229-product validation set was re-run. Only Budweiser changed: 35 EAT, 16 LIMIT, 100 CHECK, 78 AVOID.

### App updates
- The installed app now also checks for a new version each time it comes back to the foreground. iPhone Home Screen apps are usually resumed rather than reopened, and iOS pauses the hourly check in the background.
- Settings has a "Check for updates" button under the version number. It can also install an update that was postponed with "Later". Saved data is kept.

### Product data sources
- Open Food Facts requests now send the app version from the build instead of a fixed number.
- Provider compliance review recorded in `docs/research/barcode-scanner-api-audit.md`.


## 1.1.1 — 2026-12-14

### Label OCR
- The original recognised text is kept and can be viewed at any time. The cleaned ingredient list is shown separately and can be edited.
- Ingredient sections are detected per language (English, French, Portuguese), including OCR-damaged headings and labels where a heading was cut off. On bilingual and trilingual labels you choose which list to analyse; the other list is never silently dropped.
- Text left out (nutrition table, preparation and packaging text, overlap between photos) is listed with the reason and can be added back.
- "Contains", "May contain", lactose-, sugar- and gluten-free claims, sweetener and laxative warnings, and serving size are kept as "Other label information" and saved with the product. They are never analysed as ingredients.
- Cut-off words are highlighted with a suggested completion ("throsine" → "erythrosine") that is applied only if you tap it. While one remains, the list cannot be marked complete, so the verdict cannot be EAT.
- Bullets and OCR misreadings of bullets (•, ●, +, ¢, a lone "e" in English or French) become separators. Portuguese "e", additive numbers (E330, INS 330), decimals and brackets are preserved.
- Up to 6 photos per label: add, replace, remove, and crop or rotate each one. Lines repeated between photos are detected.
- Drag-to-crop frame with corner and edge handles, reset, full-screen zoom, and photo tips in both languages. Everything still runs on the device.

### Ingredient analysis (engine 1.0.2)
- Checked against 229 real Open Food Facts products from Canada, the United States and Brazil. The saved records are a permanent regression test. See `docs/testing/product-scanner-validation.md`.
- Fixed: a word taken from a Food Guide synonym ("pure" from "Purê / compota de maçã") no longer stands for the whole food.
- Fixed: dairy in a product that lists lactase is read as lactose-free.
- Fixed: lists starting with "Contains", and lists followed by an allergen statement without a full stop, are no longer lost.
- Fixed: nutrition-table words no longer add trigger tags.
- Hops identify a beer even without a category. Wheat, honey and other high-FODMAP ingredients in a beer still count.
- More ingredients recognised: iron salts, enzymes and flour-treatment agents, ascorbyl palmitate, Portuguese phosphate names, food colours (tartrazine, sunset yellow, allura red, erythrosine and others), and triticale.

### Journal
- Log foods, drinks and meals without scanning a product.
- More symptoms (stomach and left-rib pain, trapped gas, reflux, burping, fullness, reduced appetite, anal discomfort), bowel movements, incomplete evacuation, body position, before/after eating, what gave relief, medications or supplements, and weight in kg or lb.
- Daily, weekly and monthly history with summaries and an 8-week trend.
- Backup to a file and restore it (existing entries are never overwritten), CSV export, and a Letter-size PDF report for your clinician.
- Diet phase gains "Personalization" and a start date. The phase never changes by itself.
- A notice explains that the journal exists only on this device.

### Product providers
- The UPCitemdb fallback now uses a daily and per-minute quota shared by every Worker instance (80/day, 5/minute, below the free plan's limits) and caches answers for 7 days.
- Open Food Facts requests also send the app version.

## 1.1.0 — 2026-12-13

### Added — Product scanner and ingredient analyzer
- **Scan product / Escanear produto** card in the Food Guide, opening `/scan`. No new navigation tab.
- Barcode scanning with the camera: native `BarcodeDetector` where available, ZXing otherwise (including iPhone Safari). Rear camera, camera switching, torch where supported, two-read confirmation, and camera release on close or when the app is hidden.
- Barcode entry by hand and from a photo. EAN-13, UPC-A, EAN-8, UPC-E and GTIN-14 are validated with the GS1 check digit.
- Product search by name or brand (Open Food Facts), run only when you press Search.
- Ingredient-label OCR on the device (Tesseract.js; English, Portuguese and French), with rotate, crop and contrast tools, low-confidence words highlighted, and mandatory review before analysis. Photos are never uploaded.
- Manual ingredient entry or paste, with a "complete list" confirmation.
- Ingredient-level FODMAP assessment for 137 ingredient concepts (about 1,700 EN/PT/FR terms) plus the 913 Food Guide records, with ingredient names recognised in English, Portuguese and French and E/INS codes. Context rules cover infused oils, lactose-free dairy, soy protein, wheat starch, glucose syrup and natural flavourings. Precautionary statements are kept apart from the analysis.
- Product verdicts **EAT / LIMIT / AVOID** and a neutral **CHECK / VERIFICAR** when evidence is missing, incomplete or uncertain. EAT requires a complete, fully recognised list and is worded as ingredient-based and not laboratory-tested.
- Beer, wine, cider and spirit categories use their Food Guide records. "Other potential digestive triggers" (caffeine, alcohol, carbonation, acidity, chilli, high fat) are shown separately from the FODMAP verdict.
- Portion guidance only when the Food Guide has a published serve.
- Result page with ingredient breakdown, FODMAP groups, evidence and sources, provenance (provider, retrieval date, source edit date, engine version) and Open Food Facts attribution. The package image appears on this screen only.
- Scan history (offline), favourites, ingredient corrections, refresh from source, alternatives among saved products, and share summary.
- Add a scanned product to the active meal plan's grocery list, including shared lists, without duplicates.
- Local-only food and symptom journal: consumption, nine symptoms scored 0–10, Bristol stool form, and a descriptive "patterns" summary that does not claim causation.
- Worker endpoints `/api/products/upc/:gtin` (UPCitemdb free plan, identification only) and `/api/products/cosmos/:gtin` (disabled until a `COSMOS_TOKEN` secret exists). Both validate GTINs, use fixed upstream hosts, cache answers and protect the free quota.
- Offline: saved products and analysis work without a connection; the OCR engine and product images are cached after first use.
- Documentation: architecture, classification evidence, API audit, provider setup, validation report, and a resumable implementation checklist.
- Real-product validation on 32 live Open Food Facts products from Canada, the US and Brazil found and fixed five analyzer errors before release (engine 1.0.1): a Food Guide name fragment ("dry") matched as white wine; a beer listing only "alcohol" was rated EAT; oils with declared plant sources were rated as those plants; purpose notes such as "(preserves freshness)" were unrecognised; and declared granola contents were ignored.
- Tests: 76 unit tests (barcodes, lexicon, analyzer in EN/PT/FR, real-label regressions, mocked providers, Worker gateway, journal, grocery) and 14 browser tests (7 scenarios on mobile and desktop) with every provider mocked.

### Not changed
- The Food Guide, recipes and photos, planner, grocery list and PDF, matcher, translations, PWA behaviour and navigation. The profile database is untouched; the scanner uses its own database.

## 1.0.x — November 2026
- `21ef69a` Use the singular for one-piece reference serves.
- `a77d9cd` Food Guide expansion to 913 records, serve evidence and EAT/LIMIT/AVOID terms.
- `d44b5df` Dietary accuracy update: audit corrections, 39 foods, stricter recipe labels.
- `065e9ea` Show recipe names in one language only.
- `241b088` "Elimination-friendly only" recipe filter.
- `57aa475` Smart, shareable grocery list (checklist, PDF, live sharing).
- `82d49f7` Brazilian Portuguese (pt-BR) language support.
- `ab312f3`…`85b35e6` Initial PWA, Cloudflare Worker deployment and recipe photography.
