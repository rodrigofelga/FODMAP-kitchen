# Product providers — configuration

All providers are free, and none can create charges. See `docs/research/barcode-scanner-api-audit.md` for the terms and limits verified on 13 Dec 2026.

| Provider | Status | Needs configuration | Called from |
| --- | --- | --- | --- |
| Open Food Facts API v3 + search-a-licious | **Enabled** (primary; ingredients) | No | Browser |
| UPCitemdb free "trial" plan | **Enabled** (identification only; no ingredients) | No | Worker `/api/products/upc/:gtin` |
| Bluesoft Cosmos | **Disabled** | `COSMOS_TOKEN` secret | Worker `/api/products/cosmos/:gtin` |
| BarcodeNest, Ecomsource.ai, EAN-DB, Brocade.io | Evaluated, not integrated | — | — |

## Open Food Facts

No key. Requests send `app_name=MyFODMAPKitchen&app_version=<app version>` and never an email address or user data. (OFF asks clients for a custom User-Agent with a contact address; browsers cannot set that header, see the API audit.) Limits are per IP: 15 product reads and 10 searches per minute. The app keeps itself at 10 and 6 per minute per device.

Licence: database under ODbL, contents under DbCL, images under CC BY-SA. The result page attributes "Open Food Facts" and links to the product page. Open Food Facts' terms say the data must not be used for medical purposes. This app presents it as crowd-sourced product information and always tells the user to read the actual label; the FODMAP assessment is the app's own, and is educational.

## UPCitemdb

No key or account. The free plan allows 100 requests per day with burst limits, returns HTTP 429 when exceeded, and cannot bill. The documented free limits are 100 requests per day and 6 lookups per minute (checked 13 Dec 2026). The Worker keeps a quota shared by every isolate in a reserved instance of the existing Durable Object namespace (`quota:upcitemdb`): at most 80 upstream calls per UTC day and 5 per minute, failing closed if the quota cannot be checked. It also keeps a per-isolate cap of 60/day, caches every answer for 7 days (UPCitemdb publishes no caching terms, so retention is kept short), and stops calling for the `Retry-After` period after a 429. Only title, brand and category are returned to the app.

## Bluesoft Cosmos (Brazil)

Disabled because its current free-tier terms could not be verified: the site returned a bot challenge to automated requests. To enable it after confirming the plan is free:

1. Create a Cosmos account and copy the API token. Do not add a payment method.
2. Store it as a Worker secret. Never commit it or put it in `wrangler.jsonc`:

   ```bash
   npx wrangler secret put COSMOS_TOKEN
   ```

3. No deployment is needed: secrets apply to the running Worker. Check with:

   ```bash
   curl https://fodmap-kitchen.rodrigofelga.workers.dev/api/products/cosmos/7891000100103
   ```

   `{"found":false,"disabled":true}` means the secret is not set.

To disable it again: `npx wrangler secret delete COSMOS_TOKEN`.

Cosmos answers are reduced to name and brand, cached in the same way as UPCitemdb, and protected by the same 429 breaker and daily cap.

## Local development

`npx wrangler dev` serves the Worker with both endpoints. Without `COSMOS_TOKEN` in `.dev.vars` (git-ignored), Cosmos stays disabled. Automated tests mock every provider (`tests/unit/scanner.test.ts`, `tests/e2e/scanner.spec.ts`).

## Cost safeguards

- No provider has a payment method on file, and none is used through a paid plan.
- No Cloudflare paid features are used. The Worker's Cache API and request volume fit within the Workers Free plan.
- OCR runs on the device (no OCR service). No AI inference is used.
