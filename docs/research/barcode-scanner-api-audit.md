# Barcode scanner — repository and API audit (13 Dec 2026)

Verified against official documentation and live test calls on 13 Dec 2026. "Verified" below means the page or endpoint was read or called on that date; "not verified" means it could not be.

## Phase 0 — repository audit

| Area | Finding | Consequence for the scanner |
|---|---|---|
| Branch / tree | `main`, clean, last commit 21ef69a (Food Guide expansion, 913 records) | Work on `main` (existing convention: commit + `npm run deploy`). |
| Stack | React 19, TypeScript 6, Vite 8, vite-plugin-pwa (workbox), react-router 7, pdf-lib | Scanner pages are lazy routes; heavy libraries loaded with dynamic `import()`. |
| Classification engine | `src/data/foods.ts` (913 records, EAT/LIMIT/AVOID, `verification`, `sources`, `serve`, `triggers`, `warn`) + `src/lib/analysis.ts` (recipes) | The scanner reuses food records, verification levels, sources and trigger names; it adds an ingredient-label lexicon (`src/lib/scanner/lexicon.ts`) for label terms that are not foods (additives, syrups, polyols, starches). |
| Aliases / search | `aliases` + `FOOD_NAMES_PT`; `norm()` strips accents | Reused as a fallback matcher; label matching adds French, plurals, E/INS codes and context rules. |
| Localization | `src/i18n/en.ts` defines `Messages`; `pt-BR.ts` must match | New `scanner` message block in both files. French is recognised in ingredient text only (UI stays EN/PT). |
| Storage | IndexedDB `fodmap-kitchen` v1, single `kv` store holding the profile JSON; localStorage write-ahead "journal" (not a symptom journal) | Product data goes in a **separate** database `fodmap-kitchen-scanner` so the profile database is never version-bumped (a blocked upgrade there could make the app fall back to memory). |
| Symptom journal | **Does not exist** in the repository | A minimal, local-only consumption + symptom log is added inside the scanner section (no existing fields to preserve). |
| Worker | `worker/index.ts`, `run_worker_first: ["/api/*"]`, Durable Object `ShoppingList` (SQLite, Free plan), `preview_urls: false` | Adds `/api/products/upc/:gtin` (UPCitemdb fallback) and `/api/products/cosmos/:gtin` (disabled unless a secret exists). No new bindings, no new paid resources. |
| Service worker | workbox precache of the build; app-controlled "Update" prompt | OCR engine/language files are runtime-cached (CacheFirst) after first use; precache list unchanged in size except for lazily-split chunks. |
| Tests | Vitest (unit), Playwright (mobile + desktop projects, `wrangler dev` web server) | Provider calls mocked in unit tests and via `page.route` in e2e. |
| Design | `src/styles/app.css` tokens, `Icons.tsx`, `.card`, `.chip`, `.badge.suitable/check/excluded` | Scanner reuses these classes; one extra badge style for CHECK. |
| UI/UX skills | No frontend-design skill installed in this environment | Followed the app's own conventions. |

## Providers

### Open Food Facts — ENABLED (primary)
- **Docs:** https://openfoodfacts.github.io/openfoodfacts-server/api/ (read 13 Dec 2026, server v2.132.0).
- **Version:** API v3 (latest v3.6) is "current — recommended"; v2 is deprecated. The scanner uses `GET https://world.openfoodfacts.org/api/v3/product/{code}?fields=…`.
- **Auth:** none for reads; OFF asks for a custom User-Agent in the form `AppName/Version (ContactEmail)`. Browsers cannot set `User-Agent`, and OFF documents no read-side alternative (its `app_name`/`app_version`/`app_uuid` parameters are documented for write queries). Requests send `app_name=MyFODMAPKitchen&app_version=<build version>` anyway, and no personal contact details. **Re-checked 13 Dec 2026:** routing reads through the Worker so a custom User-Agent could be set was evaluated and rejected: OFF limits are per IP (15 product reads, 10 searches per minute) and apply per user when requests come from users' devices, whereas a Worker proxy would pool every user behind shared Cloudflare egress addresses and risk a ban. OFF also asks API users to fill in a short usage form; that is for the project owner to do (pending).
- **Rate limits:** 15 req/min/IP for product reads; 10 req/min/IP for searches ("don't use it for search-as-you-type"). Limits apply **per user** when requests come from users' devices. Global limits can also return HTTP 503.
- **Decision:** called **directly from the browser** (CORS works, verified), never through the Worker. Proxying would put every user behind Cloudflare's shared egress IPs and hit 15/min almost immediately. The client enforces ≤10 product reads/min and ≤6 searches/min per device, and search runs only on submit.
- **Search:** Search-a-licious `https://search.openfoodfacts.org/search?q=…` (verified 200 with CORS), with `cgi/search.pl` as a fallback (verified 200; `api/v2/search` returned 503 during testing).
- **Licence:** database ODbL; contents DbCL; images CC BY-SA (may contain third-party graphic rights). Reuse is allowed for any purpose with attribution, and derived databases are share-alike. Local caching on the user's device is a permitted use. Every product screen credits "Open Food Facts (ODbL)" and links to the product page.
- **Data quality:** crowd-sourced; the terms state it "must not be used for medical purposes" and give no accuracy or completeness guarantee. The scanner therefore treats OFF ingredients as unverified label text, shows the modification date, and never treats presence in OFF as evidence of FODMAP content.
- **Coverage:** worldwide; strong in France/EU, good in Canada (bilingual), variable in US and Brazil. Ingredient text is often only in one language.
- **Financial risk:** none. No account, key, quota purchase or billing exists.

### UPCitemdb — ENABLED (identification only, server-side)
- **Docs:** https://devs.upcitemdb.com/ and https://www.upcitemdb.com/api/explorer (read 13 Dec 2026).
- **Plan:** Explorer (free, no sign-up): `GET https://api.upcitemdb.com/prod/trial/lookup?upc=…`, **100 combined requests/day**, plus burst limits. Over the limit it returns HTTP 429 with `Retry-After`. The trial plan has no key and no payment method, so it **cannot incur overage charges**; overage pricing applies only to paid plans with an API key.
- **Content:** title, brand, category, images, offers. **No ingredient lists.** A product identified only through UPCitemdb is always CHECK/VERIFICAR (unverified), and the user is offered label OCR or manual entry.
- **Routing:** called through the Worker `/api/products/upc/:gtin`, only after Open Food Facts returns "not found". Safeguards:
  - only valid GTINs are accepted;
  - fixed upstream URL (no open proxy);
  - 4 s timeout;
  - successful and not-found answers stored in the Cloudflare Cache API (free) for 7 days (no caching terms are published, so retention is kept short);
  - a 429 opens a circuit breaker until `Retry-After` (cached so all isolates in the data centre respect it);
  - a quota shared across isolates in a reserved Durable Object instance: 80 calls/day and 5/minute (documented free limits, re-checked 13 Dec 2026: 100 combined requests/day, 6 lookups/minute, 429 with `EXCEED_LIMIT`/`TOO_FAST`), failing closed;
  - a per-isolate cap of 60 upstream calls/day as a secondary guard.
  - Global enforcement across all data centres is not possible without a paid or extra resource. Because the only consequence of exceeding the free quota is a 429 (no cost), the provider stays enabled and degrades gracefully.
- **Licence/caching:** the terms do not grant redistribution of offers data. Only title, brand and category are shown; images and offers are discarded, and nothing is persisted beyond the user's own scan history.

### Bluesoft Cosmos (Brazil) — DISABLED (not verified)
- https://cosmos.bluesoft.com.br/api returned a Cloudflare bot-verification page (HTTP 403) on 13 Dec 2026. Solving it is not permitted, so free-tier quotas, terms, caching rights, ingredient availability and whether a card is needed **could not be verified**.
- Code path `/api/products/cosmos/:gtin` exists but returns `{"found":false,"disabled":true}` unless a Worker secret `COSMOS_TOKEN` is configured. See `docs/setup/product-provider-configuration.md`. The request format (`GET https://api.cosmos.bluesoft.com.br/gtins/{gtin}.json`, header `X-Cosmos-Token`) is from public documentation as previously known and must be confirmed against the live docs before enabling.
- Cosmos is known as a product-identification (NCM/GTIN) catalogue; treat any result without ingredients as unverified.

### Optional providers — NOT INTEGRATED
| Provider | Status | Reason |
|---|---|---|
| BarcodeNest, Ecomsource.ai, EAN-DB | Not evaluated live | Commercial catalogue APIs with key sign-up and credit/plan models; ingredient coverage not documented as a core feature. Their pages were not checked to avoid account creation. |
| Brocade.io | Not integrated | Small open dataset; ingredient coverage is not material compared with Open Food Facts. |

None of these is required for the minimum release. Each would need a verified free tier **and** ingredient data to be worth adding.

## Compliance review (v1.1.2, 14 Dec 2026)

Checked against the code being released, not only the documentation.

| Requirement | Status | Evidence |
| --- | --- | --- |
| OFF: identify the app | Done, within browser limits | `app_name=MyFODMAPKitchen&app_version=<build version>` on every product read and search (`src/lib/scanner/providers.ts`). A custom User-Agent cannot be set from a browser. |
| OFF: stay under 15 product reads and 10 searches per minute per IP | Done | Client budgets of 10 product reads and 6 searches per minute per device (`BUDGETS`); search only on submit, not as you type. |
| OFF: attribution and licences | Done | Product screens credit Open Food Facts (ODbL), images credit contributors (CC BY-SA), and link to the product page. The validation fixture keeps the ODbL/DbCL note. |
| OFF: not for medical use, no accuracy guarantee | Done | OFF text is treated as unverified label text. The verdict comes from the app's own engine, and the screen asks users to check the package. |
| OFF: usage form | Pending, owner action | To be submitted by the project owner. No personal data is sent to OFF in the meantime. |
| UPCitemdb: free trial limits (100/day, 6/min) | Done | Shared Durable Object quota of 80/day and 5/minute, failing closed; per-isolate cap of 60/day; `Retry-After` circuit breaker. |
| UPCitemdb: no redistribution of offers or images | Done | The Worker returns only title, brand and category (`worker/products.ts`); offers and images are dropped. Cache: 7 days. |
| No open proxy | Done | Only valid GTINs reach fixed upstream URLs; other paths return 400. |
| No credentials in the repository | Done | UPCitemdb's trial plan has no key; the Cosmos token would be a Worker secret, and none is set. |
| No health data or photos sent to providers | Done | Requests carry only a barcode or a search phrase. OCR runs on the device; journal data never leaves IndexedDB unless the user exports it. |
| Cosmos | Disabled | Terms could not be verified (bot protection); not bypassed. |
| Cost | $0 | No keys, paid plans or new bindings. |

No compliance defect was found.

## Libraries (all free, open source, loaded on demand)
| Library | Version | Licence | Use |
|---|---|---|---|
| `@zxing/browser` / `@zxing/library` | 0.2.1 / 0.23.0 | MIT / Apache-2.0 | Camera + image barcode decoding fallback when `BarcodeDetector` is unavailable (iOS Safari, Firefox). |
| `tesseract.js` (+ core 7.0.0) | 7.0.0 (Dec 2025) | Apache-2.0 | On-device OCR. The WASM core, worker and `eng`/`por`/`fra` language data are downloaded from jsDelivr on first use and then cached by the service worker. Images never leave the device. |

## Cost summary
Additional API, hosting, database and OCR costs are $0. There are no new Cloudflare bindings and no paid plans. The Workers Free plan request quota (100k/day) is shared with the existing app; scanner Worker traffic is limited to UPCitemdb fallbacks, which are rare.
