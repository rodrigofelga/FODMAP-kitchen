# Changelog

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
