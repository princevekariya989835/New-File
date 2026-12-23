# RIOTOUS Known Issues & Resolutions Log

> **Document Status**: Active Technical Problem Log  
> **Rule**: Document only verified issues with established root causes, code fixes, and remaining risks.

---

## 1. Resolved Issues

### ISSUE-001: Duplicate URLs & Trailing Slash Redirection in Google Search Console
- **Status**: **RESOLVED**
- **Symptoms**: Google Search Console reported non-indexed URLs due to "Page with redirect" and "Duplicate without user-selected canonical" for URLs ending with trailing slashes (`/shop/`) and legacy paths (`/products`, `/collections`).
- **Root Cause**: The edge router served content on both `/shop` and `/shop/`, while legacy navigation links pointed to `/products` and `/collections` without standard HTTP 301 normalization.
- **Affected Files**: `src/server.ts`
- **Fix Implemented**: Added explicit 301 permanent redirects in `src/server.ts` for apex domain normalization, trailing slash stripping, and legacy catalog path aliasing to `/shop`.
- **Verification**: Verified via `scripts/verify-seo-fixes.mjs` with automated curl checks returning HTTP 301 to `/shop`.
- **Remaining Risks**: None. GSC recrawling will clear historical non-indexed warnings over time.

---

### ISSUE-002: Incomplete Canonical Links on Public Storefront Routes
- **Status**: **RESOLVED**
- **Symptoms**: Google Search Console identified multiple pages where canonical tags were relative or omitted, causing indexing ambiguity.
- **Root Cause**: Route files relied on client-side meta tags without explicit server-rendered absolute `<link rel="canonical" href="https://riotous.store/..." />`.
- **Affected Files**: `src/routes/index.tsx`, `src/routes/shop.tsx`, `src/routes/product.$handle.tsx`, `src/routes/design.tsx`, `src/routes/about.tsx`, `src/routes/contact.tsx`, `src/routes/privacy.tsx`, `src/routes/terms.tsx`, `src/routes/shipping-policy.tsx`, `src/routes/refund-policy.tsx`.
- **Fix Implemented**: Injected absolute HTTPS canonical URLs and explicit `robots: "index, follow"` directives in the `head` configuration of all 10 public routes.
- **Verification**: Tested with `scripts/verify-seo-fixes.mjs` and verified SSR markup contains `<link rel="canonical" href="https://riotous.store/..." />`.
- **Remaining Risks**: None.

---

### ISSUE-003: Non-Canonical Query Parameter URLs Present in Sitemap
- **Status**: **RESOLVED**
- **Symptoms**: Filtered URLs with query parameters (`/shop?category=oversized&sort=price_asc`) appeared in sitemap submissions.
- **Root Cause**: Legacy sitemap generator iterated over category tags and appended query string parameters.
- **Affected Files**: `src/routes/sitemap[.]xml.ts`
- **Fix Implemented**: Rewrote sitemap generator to include only the 10 clean canonical routes and dynamic product handles, excluding all query parameters and attaching dynamic `<lastmod>` timestamps from the database.
- **Verification**: Verified XML output contains only canonical URLs.
- **Remaining Risks**: None.

---

### ISSUE-004: React Email `entities` Dependency Resolution Conflict
- **Status**: **RESOLVED**
- **Symptoms**: Build failure with `Cannot find module 'entities/lib/decode.js'` during `@react-email/render` bundling.
- **Root Cause**: `@react-email/render` requires legacy `entities` v4 deep imports, whereas newer transitive dependencies hoisted `entities` v5.
- **Affected Files**: `package.json`, `vite.config.ts`, `scripts/ensure-build-deps.mjs`.
- **Fix Implemented**: Pinned `entities: 4.5.0` in `package.json` overrides, added explicit Vite resolve aliases in `vite.config.ts`, and automated prebuild verification in `scripts/ensure-build-deps.mjs`.
- **Verification**: `npm run build` succeeds consistently with zero bundling errors.
- **Remaining Risks**: None.

---

### ISSUE-005: Zippyy Logistics OAuth Token Invalidation on HTTP 401
- **Status**: **RESOLVED**
- **Symptoms**: After 24 hours of uptime, courier dispatch requests failed with HTTP 401 Unauthorized until the worker was redeployed.
- **Root Cause**: The in-memory cached OAuth token expired, but the client did not automatically invalidate the token on receiving a 401 response from the Zippyy gateway.
- **Affected Files**: `src/lib/zippyy/client.ts`.
- **Fix Implemented**: Added interceptor logic in `src/lib/zippyy/client.ts` that catches HTTP 401, clears `cachedToken = null`, requests a fresh token, and transparently retries the failed operation once.
- **Verification**: Verified using `scripts/test-zippyy-live.mjs`.
- **Remaining Risks**: None.

### ISSUE-006: Render-Blocking External Typography & Mobile Hero Image Latency
- **Status**: **RESOLVED**
- **Symptoms**: Mobile PageSpeed Insights reported high LCP and render-blocking CSS warnings caused by remote Google Fonts stylesheets and large uncompressed desktop hero assets delivered to mobile screens.
- **Root Cause**: `src/routes/__root.tsx` loaded `Archivo Black` via external stylesheet from `fonts.googleapis.com` and universally preloaded a 105.5 KB desktop hero image across all routes.
- **Affected Files**: `src/routes/__root.tsx`, `src/routes/index.tsx`, `src/routes/product.$handle.tsx`, `src/components/ui/streetwear-hero.tsx`, `src/styles.css`.
- **Fix Implemented**:
  1. Self-hosted `Archivo Black` woff2 (9.7 KB) in `public/assets/fonts/` with `font-display: swap` in `src/styles.css`, eliminating remote CSS blocking.
  2. Removed global 105.5 KB hero preload from `__root.tsx`.
  3. Created `public/assets/hero-model-mobile.jpg` (45.3 KB vs 105.5 KB, 57% savings) and wired route-scoped responsive preload in `src/routes/index.tsx` and responsive `srcSet`/`sizes` in `src/components/ui/streetwear-hero.tsx`.
  4. Added dynamic LCP image preload in `src/routes/product.$handle.tsx`.
  5. Compressed homepage collection card images saving 715 KB.
- **Verification**: `npm run build` succeeded with zero errors; full asset byte reduction confirmed.
- **Remaining Risks**: None.

---

### ISSUE-008: System & Store Settings Missing Columns / Database Engine Detection
- **Status**: **RESOLVED**
- **Symptoms**: Saving or loading **System & Store Settings** (`/admin/settings`) and **System Health** (`/admin/health`) failed with missing column/table errors (`legal_business_name`, `is_gst_registered`, `event_type` on `email_logs`), integer boolean coercion bugs on Cloudflare D1 (`0 !== false`), non-persistent local mock fallback, or "Local mock engine" reporting when Cloudflare D1 (`DB`) was bound instead of `DATABASE_URL`.
- **Root Causes**:
  1. `migrations/0001_initial_d1_schema.sql` omitted 12 columns used by `updateStoreSettings` and `catalog.ts` (`legal_business_name`, `seller_pan`, `seller_state`, `seller_state_code`, `seller_pincode`, `is_gst_registered`, `default_hsn_code`, `default_gst_rate`, `authorized_signatory_name`, `invoice_prefix`, `invoice_notes`, `deleted_product_ids`).
  2. `ensureDbSchema()` skipped initialization on empty `products` tables and lacked `store_settings` provisioning/seeding.
  3. `adminGetEmailLogsServerFn` queried legacy column names (`event_type`, `recipient_email`, `subject`, `message_id`) instead of `email_logs` columns (`email_type`, `recipient`, `sender`, `provider_message_id`).
  4. `mapRowToSettings` did not coerce SQLite integer booleans (`0`/`1`), `updateStoreSettings` lacked Neon/D1 boolean-vs-integer fallback, and `adminGetSystemHealth` ignored `isD1Active()`.
- **Affected Files**: `src/env.d.ts`, `migrations/0014_store_settings_complete.sql`, `src/lib/db.ts`, `src/lib/admin-settings.functions.ts`, `src/lib/admin-health.functions.ts`, `src/lib/coupons.functions.ts`, `src/lib/amazon-export.functions.ts`, `src/lib/invoice/invoice.server.ts`, `src/routes/_authenticated/admin/settings.lazy.tsx`.
- **Fix Implemented**: Added Cloudflare `Env` type definitions (`src/env.d.ts`), idempotent migration `migrations/0014_store_settings_complete.sql`, runtime `ensureStoreSettingsSchema()` with auto-seeding and stateful `mockSql` support, resilient boolean/type handling on UPSERT/read, `email_logs` column fix, D1 health detection, and explicit UI error/hydration handling in Admin Settings.
- **Verification**: Validated via `scripts/test-store-settings.ts`, `npx tsc --noEmit`, and `npm run build`.
- **Remaining Risks**: Apply `migrations/0014_store_settings_complete.sql` to production D1 (`npx wrangler d1 migrations apply riotous-db --remote`), though `ensureStoreSettingsSchema()` also auto-heals missing columns/seed row on cold start.

---

### ISSUE-009: Cloudflare D1 `SQLITE_CONSTRAINT_UNIQUE` Crash on Coupon Save (`coupons.code`) & Precision Drift
- **Status**: **RESOLVED**
- **Symptoms**: Creating or editing coupons with existing, differently cased, whitespace-padded, or previously archived codes (e.g., `"rio20"`, `" RIO20 "`) or double-clicking Save triggered unhandled `D1_ERROR: UNIQUE constraint failed: coupons.code: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_UNIQUE)` 500 crashes; whole-rupee discount rounding caused paise mismatch (`₹139.80` -> `₹140`) vs checkout/Razorpay/admin displays.
- **Root Causes**:
  1. Pre-insert checks filtered `AND deleted_at IS NULL`, ignoring soft-deleted rows while `coupons.code` enforces uniqueness across the entire table.
  2. Lack of unified server normalization (`trim().toUpperCase().replace(/\s+/g, "")`), `client_request_id` idempotency, atomic catch of `SQLITE_CONSTRAINT_UNIQUE` / Postgres `23505`, and archived-coupon restore UX.
  3. Whole-rupee rounding (`Math.round`) in coupon discounts and `maximumFractionDigits: 0` in Admin `money()` helper instead of exact integer-paise arithmetic.
- **Affected Files**: `migrations/0016_coupon_tiers_customization_and_safety.sql`, `src/lib/coupon-engine.ts`, `src/lib/coupons.functions.ts`, `src/lib/orders.functions.ts`, `src/lib/promotions.ts`, `src/lib/db.ts`, `src/routes/api/razorpay.webhook.ts`, `src/components/admin/format.ts`, `src/routes/_authenticated/admin/coupons.lazy.tsx`.
- **Fix Implemented**: Added normalized uniqueness & archived-row checks excluding own `id` on updates, HTTP `409` structured JSON (`COUPON_ALREADY_EXISTS`, `COUPON_ARCHIVED`), `client_request_id` idempotency, atomic `claimCouponSlotIdempotently` slot consumption, and shared integer-paise calculation/formatting across PDP, Checkout, Razorpay, Orders, and Admin UI.
- **Verification**: Verified via `npx tsc --noEmit`, expanded `scripts/test-coupons-discovery.ts` (including concurrent creation & final-slot redemption tests), ESLint (0 errors), and `npm run build`.
- **Remaining Risks**: Before enforcing any stricter normalized unique index on legacy rows containing historical case/whitespace duplicates, resolve flagged items surfaced by `adminAuditDuplicateCouponCodes` in `/admin/coupons`, and apply `migrations/0016_coupon_tiers_customization_and_safety.sql` cleanly (`--remote` only when explicitly approved).

---

### ISSUE-010: Cloudflare Workers Zero-Row Visitor Analytics Ingestion Despite Healthy Admin Diagnostics
- **Status**: **RESOLVED**
- **Symptoms**: Main Worker (`new-file`) returned `HTTP 202 {"ok":true,"accepted":...}` to browsers and Admin `/admin/analytics -> Storage & Settings` reported `Worker Health = Connected`, `D1 Database = Connected`, and `HMAC bridge = Configured`, yet `visitor_sessions` and `visitor_events` stayed at `0 rows`.
- **Root Causes**:
  1. Nitro's compiled entrypoint (`.output/server/index.mjs`) invokes `services["ssr"].fetch(req)` with a single argument (`request` only, passing `env = undefined` and `ctx = undefined`) while attaching the Cloudflare runtime context to `request.runtime.cloudflare.context` and `request.waitUntil`.
  2. `src/server.ts` resolved `resolvedEnv` from those request fallbacks but passed raw `undefined` `ctx` to `setCloudflareExecutionCtx(ctx)`. Consequently `getCloudflareExecutionCtx()` returned `null` in `runAnalyticsInBackground()`, `POST /api/analytics/track` returned `HTTP 202` without registering `waitUntil`, and Cloudflare Workers immediately terminated outbound background `fetch()` calls to Account 2 (`riotous-analytics`).
  3. Contributing hardening gaps: short `1800ms` background ingest timeout, duplicate intra-batch `SELECT visitor_sessions` queries, unverified `navigator.sendBeacon` false return handling, stale initial product/bootstrap closure timing on direct `/product/*` arrivals, un-boundaried `bot` UA matching, and lack of persistent ingestion diagnostics or synthetic DB write verification in Account 2.
- **Affected Files**: `src/server.ts`, `src/lib/visitor-analytics.server.ts`, `src/routes/api/analytics.track.ts`, `src/lib/visitor-tracker.ts`, `src/routes/__root.tsx`, `src/routes/product.$handle.tsx`, `src/lib/visitor-analytics.functions.ts`, `src/components/admin/analytics/analytics-tables-and-storage.tsx`, `analytics-worker/migrations/0002_analytics_diagnostics.sql`, `analytics-worker/src/database.ts`, `analytics-worker/src/index.ts`, `analytics-worker/src/events.ts`, `analytics-worker/src/reports.ts`.
- **Fix Implemented**: Added request-scoped `ctx.waitUntil` resolution in `src/server.ts` and `runAnalyticsInBackground(..., request)` in `src/lib/visitor-analytics.server.ts`, raised ingest timeout to `8000ms` with safe retry, hardened frontend hydration/consent/beacon/product-context tracking, added persistent `analytics_diagnostics` telemetry + `diagnostic_test` DB write verification (`SELECT` readback + synthetic row cleanup) and Admin Tracking Pipeline Diagnostics + `"Send Test Event"` UI inside `/admin/analytics` → Storage & Settings.
- **Verification**: Verified via `analytics-worker` test suite (`node:sqlite`), Account 1 <-> Account 2 bridge test suite, `npx tsc --noEmit`, `npm run build`, and live headless Edge CDP testing against dual local `workerd` workers + local D1 databases.
- **Remaining Risks**: Apply `analytics-worker/migrations/0002_analytics_diagnostics.sql` to remote Account 2 D1 (`riotous-visitor-db`) before/when deploying (`database.ts` also auto-creates `analytics_diagnostics` on first hit).

---

### ISSUE-011: Admin Orders Cloudflare Cross-Request Promise Error & Slow Product Detail Page Loading
- **Status**: **RESOLVED**
- **Symptoms**:
  1. `/admin/orders` failed in Cloudflare Workers production with `"Failed to load orders from database"` and `handle_cross_request_promise_resolution` (`"This promise was created by a request that has since ended, so it can never settle"`).
  2. Opening a Product Detail Page (`/product/:handle`) blocked on sequential RPCs, duplicate/Base64 payload data, unindexed D1 scans, `81` cold `.js` script requests, and synchronous third-party Meta Pixel script fetching (`loadEventMs` `17,991 ms`).
- **Root Causes**:
  1. Module-level singleton promises (`_schemaPromise` in `src/lib/db.ts`, `_seedReviewsPromise` in `src/lib/reviews-seed.ts`, `_seedPromise` in `src/lib/catalog.ts`) plus module-global `_cfEnv`/`_cfCtx`/`_cachedSql` caused Cloudflare D1 I/O promises created in Request A to be awaited or hold D1 bindings across Request B.
  2. `ensureCouponsSchema()` ran Postgres-only `SELECT to_regclass(...)` on every cold D1 hit and ran dozens of DDL statements alongside `ensureDbSchema()`/`ensureStoreSettingsSchema()` on normal requests.
  3. Eager `fbevents.js` script loading in `src/routes/__root.tsx`, uncoalesced Vite client chunks, blocking dual-RPC `Route.loader` in `src/routes/product.$handle.tsx`, unbatched D1 queries with inline showcase Base64 strings, duplicate variant image arrays, and missing composite indexes in `migrations/0019_product_page_indexes.sql`.
- **Affected Files**: `src/lib/db.ts`, `src/server.ts`, `src/lib/reviews-seed.ts`, `src/lib/catalog.ts`, `src/lib/coupons.functions.ts`, `src/lib/recommendations.functions.ts`, `src/lib/admin.functions.ts`, `src/lib/reviews.functions.ts`, `src/lib/product-navigation.ts`, `src/lib/catalog-sync.ts`, `migrations/0019_product_page_indexes.sql`, `src/routes/api/public/product-image.tsx`, `src/routes/api/public/product.ts`, `src/routes/api/public/related-products.ts`, `src/routes/api/public/product-coupons.ts`, `src/routes/api/public/reviews.ts`, `src/routes/product.$handle.tsx`, `src/routes/__root.tsx`, `src/components/product/*`, `src/components/reviews/product-reviews.tsx`, `src/components/coupons/offers-drawer-modal.tsx`, `src/components/product-card.tsx`, `src/components/denim-product-card.tsx`, `src/components/search-dialog.tsx`, `src/components/site-header.tsx`, `src/components/bag/smart-bag-recommendations.tsx`, `vite.config.ts`.
- **Fix Implemented**:
  1. Isolated per-request Cloudflare `env`, `ctx`, and live `env.DB` access using `AsyncLocalStorage` (`runWithCloudflareContext`), eliminated cross-request Promise/SQL caches, and added fast `sqlite_master` + `pragma_table_info` schema probes so migrated D1 workers skip runtime DDL and hot review seeding.
  2. Created `migrations/0019_product_page_indexes.sql`, switched `getProductByHandleDirect` to `sql.batch()`, externalized `front`/`back` showcase Base64 assets to `/api/public/product-image`, deduplicated variant image clones, added short-TTL cacheable public GET endpoints, implemented hover/`touchstart` PDP prefetching + instant card-seeded optimistic rendering, deferred below-the-fold widgets and `fbevents.js`, preserved Back scroll restoration, and configured Vite `manualChunks`.
- **Verification**: Verified via `npm run build`, `npx tsc --noEmit`, targeted ESLint, existing `scripts/test-*.ts` suites (`test-auth-security.mjs` 38/38, coupon/order/store-settings/denim/featured-collections), local D1 `EXPLAIN QUERY PLAN`, and headless Microsoft Edge CDP benchmarks against persisted `wrangler dev --local`. Note: pre-existing `scripts/test-product-reviews-complete.mjs` fails at `TEST 6` (`test-product-reviews-complete.mjs:182`) under offline `mockSql` (`JOIN orders` not emulated).
- **Remaining Risks**: Apply `migrations/0019_product_page_indexes.sql` to remote production D1 (`npx wrangler d1 migrations apply riotous-db --remote`) before or with deployment.

---

## 2. Active Technical Considerations & Mitigations

### ISSUE-007: Dual-Engine SQL Dialect Variance (D1 SQLite vs Neon PostgreSQL)
- **Status**: **MITIGATED & MONITORED**
- **Symptoms**: Potential SQL syntax differences between Cloudflare D1 (SQLite) and Neon (PostgreSQL), such as boolean comparison (`1`/`0` vs `TRUE`/`FALSE`) and JSON aggregation functions.
- **Mitigation**:
  - `src/lib/db.ts` acts as a unified abstraction layer, normalizing query inputs and providing fallbacks.
  - Queries in `src/lib/catalog.ts` utilize single-table selects with application-level mapping rather than complex Postgres-only joins.
- **Action Required for Developers**: Always test new database queries against both engines or verify compatibility with SQLite 3 before merging migrations.

