# Product scanner — implementation progress

Resume from here if a session stops. The research is in `docs/research/barcode-scanner-api-audit.md`; the design is in `docs/architecture/product-scanner.md`.

## Decisions (fixed)
- Open Food Facts v3 is called from the browser (per-user rate limits). UPCitemdb goes through the Worker (identification only). Cosmos is disabled until `COSMOS_TOKEN` exists.
- Separate IndexedDB database `fodmap-kitchen-scanner`; the profile database is untouched.
- Verdicts: EAT / LIMIT / AVOID plus a neutral CHECK / VERIFICAR for missing or uncertain evidence. A product is EAT only when the ingredient list is complete, every ingredient is recognised, none is LIMIT/AVOID/uncertain, and nothing was fuzzy-matched.
- There was no symptom journal, so a local-only consumption and symptom log was added under the scanner.
- Entry point: "Scan product" card in the Food Guide, route `/scan`. No new bottom-navigation tab.
- Analysis is recomputed at render time with `ENGINE_VERSION`, so rule changes apply to saved products.

## Checklist
- [x] Phase 0 audit and provider verification
- [x] Barcode utilities (GTIN validation, normalisation, detection debounce)
- [x] Ingredient parser and lexicon (EN/PT/FR, E/INS codes, context rules)
- [x] Product classifier and triggers
- [x] Providers (OFF client, Worker UPCitemdb/Cosmos, waterfall, breaker, budgets, dedupe)
- [x] Scanner database (products, history, favourites, corrections, log)
- [x] UI: scanner home, camera, manual entry, search, OCR, result, history, favourites, journal
- [x] Grocery list integration (local and shared lists)
- [x] Unit tests (76) and e2e tests with mocked providers (14); full regression (364 unit, 72 e2e)
- [x] Engine 1.0.1: fixes from real-product validation (guide-name fragments, alcohol-only lists, oil sources, purpose notes, granola contents)
- [x] Real-product validation against live Open Food Facts — `docs/testing/product-scanner-validation.md`
- [x] Docs (architecture, evidence, setup, testing), README, CHANGELOG, version 1.1.0
- [ ] Commit, push, `npm run deploy`, production smoke test

## Not done / follow-ups
- Physical iPhone and Android camera testing has not been done (only desktop browsers with no camera, and mocked providers).
- Cosmos remains disabled until its free tier is verified and a token is stored as a Worker secret.
- The lexicon will need additions as real labels reveal unrecognised ingredients (they give CHECK, never EAT).
