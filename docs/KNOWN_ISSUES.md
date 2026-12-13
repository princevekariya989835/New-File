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

## 2. Active Technical Considerations & Mitigations

### ISSUE-007: Dual-Engine SQL Dialect Variance (D1 SQLite vs Neon PostgreSQL)
- **Status**: **MITIGATED & MONITORED**
- **Symptoms**: Potential SQL syntax differences between Cloudflare D1 (SQLite) and Neon (PostgreSQL), such as boolean comparison (`1`/`0` vs `TRUE`/`FALSE`) and JSON aggregation functions.
- **Mitigation**:
  - `src/lib/db.ts` acts as a unified abstraction layer, normalizing query inputs and providing fallbacks.
  - Queries in `src/lib/catalog.ts` utilize single-table selects with application-level mapping rather than complex Postgres-only joins.
- **Action Required for Developers**: Always test new database queries against both engines or verify compatibility with SQLite 3 before merging migrations.

