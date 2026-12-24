# RIOTOUS Architecture & Release Changelog

All notable architecture, database, and system modifications are recorded in this document.

---

## [Current Release] — 2026-12-24

### Consent-Gated Meta Pixel Audit, Repair & Full Standard E-Commerce Event Integration (`1254035627085424`)
- **Audit & Repair (`src/lib/meta-pixel.ts`, `src/routes/__root.tsx`)**:
  - Removed the unconditional inline `fbevents.js` loader (`<head>`) and unconsented SSR `<noscript>` tracking pixel from `src/routes/__root.tsx` that previously fired even on `/admin*` routes and before marketing consent (`riotous_cookie_consent=all`).
  - Added single-initialization singleton module `src/lib/meta-pixel.ts` (`window.__riotousMetaPixelState`) enforcing consent gating, `fbq('consent', 'revoke')` on consent withdrawal, strict exclusion of admin/private management routes (`/admin*`, `/_authenticated/admin*`, `/staff*`, `/api*`, `/reset-password*`), silent failure isolation, and `INR` dynamic payloads without PII.
- **Standard Events Wired Across Storefront & Checkout**:
  - `PageView`: Global initial hydration + TanStack Router SPA `location.pathname` transitions in `src/routes/__root.tsx` with duplicate suppression.
  - `ViewContent`: Triggered on `/product/:handle` (`src/routes/product.$handle.tsx`) with dynamic product ID, title, category, selling price, and `INR` currency; deduped across preview-to-full hydration on the same route.
  - `AddToCart`: Triggered inside `useCartStore.addItem` (`src/stores/cart-store.ts`) only after cart addition validation, passing category metadata from PDP, Quick Shop/Denim cards, Pair & Save modals, Smart Bag Recommendations, and Design Studio.
  - `AddToWishlist`: Triggered inside `useFavorites.toggle` (`src/hooks/use-favorites.ts`) only after `addFavorite` backend persistence succeeds (`newFav.id`), enriched with product ID/category from `src/components/product-card.tsx` and `src/components/product/product-gallery.tsx`.
  - `Search`: Triggered cleanly from `src/components/search-dialog.tsx` and debounced search filtering in `src/routes/shop.tsx` with PII/credential/address scrubbing (`sanitizeMetaSearchQuery`).
  - `InitiateCheckout`: Triggered once per cart signature in `src/routes/checkout.tsx` with real cart value and line items.
  - `Purchase`: Triggered in `src/routes/checkout.tsx` **only after backend confirmation** for both COD (`placeOrderFn`) and Online Razorpay (`verifyOnlineOrderPayment`), distinguishing COD (`payment_method: "cod"`, `payment_status: "cod_confirmed"`, `is_paid: false`) from paid online orders (`payment_method: "online"`, `payment_status: "paid"`, `is_paid: true`), and deduplicated permanently across refreshes via `localStorage`/`sessionStorage` + `eventID`.

## [Previous Release] — 2026-12-23

### Oversized T-Shirt Size Chart Data & Admin Integration (`XS–XXL` Inches, `migrations/0020`)
- **Scoped Oversized Size Chart Data (`src/lib/fallback-products.ts`, `src/lib/catalog.ts`, `src/routes/product.$handle.tsx`, `src/routes/api/public/product.ts`)**:
  - Defined `OVERSIZED_TEE_SIZE_CHART` covering `XS`–`XXL` (`Chest` 40–50, `Length` 27–29.5, `Shoulder` 19–24, `Sleeve Length` 8–10.5 inches), `isOversizedTeeProduct`, `isLegacyStandardOversizedMeasurements`, and `resolveProductSizeMeasurements` so oversized T-shirts (`240 GSM`, `210 GSM`, `Acid Wash`, Men's/Women's Oversized) use the updated chart without altering denim, regular/classic-fit tees, hoodies, or custom product charts.
  - Updated `/api/public/product` ETag namespace (`prod-sc2-...`) to prevent stale cached measurements on existing handles.
- **Preserved Existing Storefront Tables (`src/components/product/product-size-guide-modal.tsx`, `src/components/product/product-info-sections.tsx`)**:
  - Kept the existing design, layout, animations, fonts, colors, and Inches/CM toggle intact; added `Sleeve Length` column support, exact decimal preservation (`1 inch = 2.54 cm` without rounding), `XS`–`XXL` size ordering, and the tolerance note (`"All measurements are in inches. Actual measurements may vary by ±1 inch."`).
- **Admin Integration & D1 Migration (`src/components/admin/product-details-editor.tsx`, `src/components/admin/product-ui.tsx`, `src/lib/admin-utils.ts`, `src/lib/admin.functions.ts`, `migrations/0020_update_tee_size_chart.sql`)**:
  - Added `XS` support in Admin size suggestions (without auto-enabling XS stock for purchase), set `OVERSIZED_TEE_SIZE_CHART` defaults on new oversized products, fixed D1 JSON string parsing in `getAdminProductsServerFn` (`sizeMeasurements`, `sizes`, `colors`, `tags`, `features`, `careInstructions`), and added non-destructive D1 migration `migrations/0020_update_tee_size_chart.sql`.

## [Previous Release] — 2026-12-18

### Admin Orders Cloudflare Cross-Request Promise Fix & Product Detail Page Performance Optimization (`migrations/0019`, `db.ts`, `product.$handle.tsx`, `/api/public/*`)
- **Per-Request Cloudflare Context Isolation & Schema Probe (`src/lib/db.ts`, `src/server.ts`, `src/lib/reviews-seed.ts`, `src/lib/catalog.ts`, `src/lib/coupons.functions.ts`, `src/lib/recommendations.functions.ts`, `src/lib/admin.functions.ts`)**:
  - Eliminated module-level singleton promises (`_schemaPromise`, `_seedReviewsPromise`, `_seedPromise`) and mutable shared `_cfEnv`/`_cfCtx`/`_cachedSql` closures; wrapped `src/server.ts` request execution in `AsyncLocalStorage` (`runWithCloudflareContext`) so every D1 query resolves its own request's live `env.DB` binding cleanly (`handle_cross_request_promise_resolution` fixed permanently).
  - Replaced SQLite-incompatible `to_regclass` probes and repeated runtime DDL with single-batch `sqlite_master` + `pragma_table_info` checks, moved sample review seeding off hot requests, cleared failed `serverEntryPromise` imports safely, and enriched `adminListOrders` server error logs while preserving soft-delete, restore, stats, and RBAC checks.
- **D1 Batching, Composite Indexes & Payload Slimming (`migrations/0019_product_page_indexes.sql`, `src/lib/catalog.ts`, `src/lib/reviews.functions.ts`, `src/routes/api/public/product-image.tsx`)**:
  - Added 5 composite indexes for PDP child queries, approved reviews, and soft-deleted/active orders; batched `getProductByHandleDirect` child queries via `sql.batch()`; moved Base64 `front_showcase_image`/`back_showcase_image` blobs to `/api/public/product-image?id=...&type=front|back`; eliminated duplicate variant image arrays.
- **Edge-Cacheable Public GET APIs, Instant Optimistic Navigation & Bundle/Pixel Optimization (`src/routes/api/public/{product,related-products,product-coupons,reviews}.ts`, `src/lib/product-navigation.ts`, `src/lib/catalog-sync.ts`, `src/routes/product.$handle.tsx`, `src/routes/__root.tsx`, `src/components/*`, `vite.config.ts`)**:
  - Added short-TTL public GET endpoints (`stale-while-revalidate`, `ETag`/`304` on `/api/public/product`) without caching private data; scoped Vite `immutable` headers to image routes and coalesced client vendor chunks (`manualChunks`).
  - Implemented non-blocking PDP loader + skeleton, card-preview cache seeding + hover/`touchstart` prefetching (`saveData`/`2g`-aware), Back-navigation scroll preservation, lazy-loaded below-the-fold widgets (`ProductReviews`, `ProductRecommendations`, `ProductPairCrossSell`, modals), semantic heading fix in `offers-drawer-modal.tsx`, and idle/interaction-deferred Meta Pixel `fbevents.js` loading.

## [Previous Release] — 2026-12-17

### Complete Zippy Removal, Upgraded Premium Coupon Popup & Smart Shopping Bag Recommendations (`migrations/0018`, `/bag`, `/admin/recommendations`)
- **Complete Zippy Removal (`src/lib/zippyy/*` deleted, `/api/zippyy/*` deleted, `shipping.functions.ts`, `orders.functions.ts`, `razorpay.webhook.ts`, `admin.functions.ts`, `admin-shipping.functions.ts`, `orders.lazy.tsx`, `checkout.tsx`, `product-info-sections.tsx`, `tracking.webhook.ts`, `server.ts`, `env.d.ts`, `wrangler.json`, `.env.example`, `.env`)**:
  - Removed all Zippyy logistics integrations, API clients, webhook/auth-test routes, auto-dispatch hooks, CSP origins, `ZIPPYY_*` configuration keys, and admin/storefront Zippyy UI references.
  - Replaced checkout serviceability estimation with internal zone + weight + `store_settings` calculation (`calculateInternalShippingQuote` / `getShippingEstimate`), preserving Razorpay checkout, generic `/tracking/webhook` (`TRACKING_WEBHOOK_SECRET`), and internal shipment tracking.
- **Upgraded Premium Coupon Code Popup (`migrations/0018`, `coupons.functions.ts`, `auto-coupon-popup.tsx`, `coupon-popup-settings-panel.tsx`, `marketing.lazy.tsx`, `coupons.tsx`)**:
  - Upgraded popup to a minimalist fashion editorial card putting the discount amount as hero focal point with dashed coupon box, customizable copy/button/success toast, optional promotional image upload (`/api/media/upload`), custom background/typography/button/box colors, 5 positioning modes, toggleable countdown progress bar, configurable show delay, 4 display frequencies (`every_visit`, `once_per_session`, `once_per_day`, `once_per_visitor`), campaign start/end dates, page visibility targeting, mobile/desktop device controls, Desktop/Mobile live preview, Publish/Unpublish, Reset to Default, and real analytics (`Impressions`, `Copies`, `Copy Conversion Rate`, `Orders Using Code`).
- **Smart Shopping Bag Recommendations + `/bag` Page + Admin Console (`migrations/0018`, `recommendations.functions.ts`, `rec-attribution.ts`, `smart-bag-recommendations.tsx`, `cart-drawer.tsx`, `src/routes/bag.tsx`, `admin/recommendations.tsx`, `admin/recommendations.lazy.tsx`, `admin/route.tsx`, `orders.functions.ts`, `razorpay.webhook.ts`, `checkout.tsx`)**:
  - Implemented database-backed smart bag recommendation engine powering both `CartDrawer` (horizontal snap carousel with arrow buttons & scroll fade) and the dedicated `/bag` page (`2–4` column grid): `"You Might Like"` (`"Find your next favourite fit."`) on empty bags with Continue Shopping CTA, `"Complete Your Look"` recommending Denim when a T-shirt is added, `"Style It With"` recommending T-shirts when Denim is added, `"More Essentials For You"` when both are in bag, automatic fallback, and automatic exclusion of out-of-stock/inactive/in-bag items.
  - Added inline Quick Add with explicit multi-size/color selection, disabled out-of-stock options, double-click prevention, live cart/subtotal updates without leaving the bag, idempotent order attribution (`rec_source` -> `order_items.recommended_source` -> `recommendation_events`), and `/admin/recommendations` management + analytics.

### Automatic Coupon Code Popup & Individual Order Soft Deletion (`migrations/0017_coupon_popup_and_order_soft_delete.sql`, `coupons.*`, `orders.*`, `admin.functions.ts`)
- **Database Migration & Dual-Engine Schema (`migrations/0017_coupon_popup_and_order_soft_delete.sql`, `src/lib/db.ts`, `src/lib/coupons.functions.ts`)**:
  - Created `coupon_popup_settings` table (seeded disabled by default with `5s` duration and `ON CONFLICT (id) DO NOTHING`) and added `deleted_at`, `deleted_by`, `deleted_reason`, plus `idx_orders_deleted_at` index on `orders`.
  - Updated runtime schema self-healing (`ensureDbSchema`, `ensureCouponsSchema`) and offline `mockSql` handlers (`coupon_popup_settings`, `orders` soft-delete/restore filtering & `DELETE` handlers, `UPDATE coupons` numeric literals, `profiles` `AND` lookup).
- **Automatic Coupon Code Popup (`src/components/coupons/auto-coupon-popup.tsx`, `src/components/admin/coupon-popup-settings-panel.tsx`, `src/routes/_authenticated/admin/coupons.lazy.tsx`, `src/routes/__root.tsx`, `src/styles.css`)**:
  - Implemented storefront auto-dismissing popup deferred until after page load, shown once per browsing session (`sessionStorage`), excluded on `/checkout`, `/payment`, `/pay`, and `/admin/*` routes, strictly gated on active, shopper-visible, non-expired, under-usage-limit database coupons, with dashed-border code box, clipboard copy + instant dismiss + toast, `X` close, `Esc` dismiss, and smooth countdown progress bar.
  - Added **Coupon Popup Settings** tab inside `/admin/coupons` with enable toggle, active coupon selector, editable heading/description, configurable duration (`2–30s`, default `5s`), live preview using shared `<CouponPopupCard>`, and cache invalidation.
- **Individual Order Soft Deletion, Restoration & Paid-Record Protection (`src/lib/admin.functions.ts`, `src/routes/_authenticated/admin/orders.tsx`, `src/routes/_authenticated/admin/orders.lazy.tsx`, dashboard/analytics/customer/export/my-orders queries)**:
  - Added RBAC-enforced (`orders:delete` / `orders:edit`) server functions `adminSoftDeleteOrder`, `adminRestoreOrder`, and `adminPermanentlyDeleteOrder` (strictly blocking permanent deletion of `Paid` / `Partially Refunded` / `razorpay_payment_id` / paid-invoice records, never altering product stock, triggering refunds, cancelling shipments, or deleting customer profiles, while recording every action in `admin_audit_log`).
  - Added row trash delete button, expanded details **Delete Order** button, accessible native `<dialog>` confirmation modal with exact message and customer details, **Active Orders** / **Deleted Orders (N)** tabs, 1-click **Restore Order**, and secondary confirmation modal for eligible non-paid orders.

---

### Meta Pixel Integration in Website `<head>` (`src/routes/__root.tsx`, `src/server.ts`)
- Added the Meta Pixel Code snippet (`1254035627085424` with `PageView` tracking and `<noscript>` fallback pixel `<img>`) and `https://connect.facebook.net` DNS prefetch to `<head>` across the site via `src/routes/__root.tsx`.
- Updated the `Content-Security-Policy` header in `src/server.ts` (`script-src`, `connect-src`, `form-action`) to allow `https://connect.facebook.net` and `https://www.facebook.com`.

---

## [Previous Release] — 2026-12-13

### Visitor Analytics End-to-End Ingestion Fix & Admin Diagnostics (`src/server.ts`, `visitor-analytics.*`, `analytics-worker/`)
- **Resolved Cloudflare Workers Background Cancellation (`ctx.waitUntil` Fix)**:
  - Updated `src/server.ts` to extract `resolvedCtx` from `request.runtime.cloudflare.context`, `request.waitUntil`, and fallback context properties (matching Nitro's single-argument `services["ssr"].fetch(req)` call) and pass both `resolvedEnv` and `resolvedCtx` cleanly.
  - Updated `runAnalyticsInBackground(task, request)` in `src/lib/visitor-analytics.server.ts` and `src/routes/api/analytics.track.ts` to bind per-request `waitUntil`, track sanitized in-isolate forwarding diagnostics (`executionCtxAvailable`, `waitUntilAttachedCount`, `lastEventReceivedAt`, `lastForwardError`, `rejectedReasons`), increase background ingest timeout to `8000ms` with safe retry, and fix word boundaries in `isIdentifiableBot`.
- **Frontend Tracker & Consent Reliability (`src/lib/visitor-tracker.ts`, `src/routes/__root.tsx`, `src/routes/product.$handle.tsx`)**:
  - Added immediate `bootstrap` (30ms + failure retry), live `window.location.pathname` & `isStaffRef` tracking, passive `setActiveProductForTracker` registration so direct `/product/*` visits capture `product_viewed` after consent/bootstrap resolves, immediate flush on `cookie_consent_accepted` / new `session_started`, `navigator.sendBeacon` `false`-return fallback to `fetch(..., { keepalive: true })`, and `getVisitorTrackerDiagnostics()`.
- **Account 2 Worker Hardening & Persistent Diagnostics (`analytics-worker/migrations/0002_analytics_diagnostics.sql`, `database.ts`, `index.ts`, `events.ts`, `reports.ts`)**:
  - Added additive `analytics_diagnostics` table (and idempotent runtime initializer), intra-batch session lookup cache, `event_count = 1` initialization on new non-heartbeat sessions, sanitized per-event failure & rejection capture, and admin-verified `diagnostic_test` write-and-readback verification (cleaning up synthetic rows immediately so genuine metrics stay untouched).
- **Admin Diagnostics Panel (`/admin/analytics` → Storage & Settings)**:
  - Added **Admin Tracking Pipeline Diagnostics** displaying live frontend tracker state, consent status, `ANALYTICS_ENABLED`, `ctx.waitUntil` readiness, Account 2 `/health` latency, HMAC status, DB write status, last received/inserted timestamps, sanitized errors, rejected event breakdowns, and a **"Send Test Event"** button executing an end-to-end synthetic check.

### Production Cloudflare Worker Target & Dashboard Binding Preservation (`wrangler.json`, `scripts/copy-dist.mjs`)
- **Fixed Deployment Worker Target (`new-file0` → `new-file`)**:
  - Updated root `wrangler.json` (`"name": "new-file"`, `"account_id": "f243cdf7bf870b1000051f76985db609"`, `"keep_vars": true`) and refactored `scripts/copy-dist.mjs` to sync identity, `account_id`, `keep_vars`, `d1_databases`, `vars`, and `observability` directly from root `wrangler.json` instead of hardcoding `"new-file0"`.
  - Preserved D1 binding (`DB` → `riotous-db`), existing dashboard plain-text bindings (`ANALYTICS_API_URL`, `ANALYTICS_ENABLED`, `ANALYTICS_SECRET`, `BREVO_API_KEY`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` via `keep_vars: true`), secrets (`AUTH_SECRET`), custom domains, and routes without touching `analytics-worker/` or Account 2.

### Two-Account Privacy-First Visitor Analytics System (`analytics-worker/` + Account 1 Bridge)
- **Isolated Account 2 Worker Project (`analytics-worker/`)**:
  - Created an independent Cloudflare Worker (`riotous-analytics`) with its own `wrangler.jsonc`, `package.json`, `tsconfig.json`, cron trigger (`30 18 * * *` = 00:00 IST), and SQL migration (`analytics-worker/migrations/0001_analytics_schema.sql`) defining `visitor_sessions`, `visitor_events`, `daily_analytics`, `product_analytics`, `traffic_sources`, `abandoned_cart_analytics`, `conversion_analytics`, replay nonces, rate limits, and `analytics_system_state`.
  - Implemented HMAC-SHA256 canonical signature verification with 300s timestamp skew check, replay nonce protection, D1 rate limiting, 128 KB payload caps, PII scrubbing, untrusted browser purchase rejection, and daily aggregation-before-cleanup jobs (7d raw sessions/events, 30d abandoned carts, long-term daily summaries).
- **Account 1 Main Website Integration (`src/lib/visitor-analytics.server.ts`, `src/routes/api/analytics.*.ts`, `src/lib/visitor-tracker.ts`)**:
  - Preserved main D1 database schema untouched; added emergency `ANALYTICS_ENABLED` switch defaulting to `false`, Cloudflare `ctx.waitUntil` non-blocking background dispatch (`src/server.ts`, `src/lib/db.ts`), verified server-side purchase hooks in `src/lib/orders.functions.ts` and `src/routes/api/razorpay.webhook.ts`, consent-gated client tracking (`Accept Analytics` / `Reject` / `Manage Preferences` / `Withdraw Consent & Erase`), updated `/privacy` page, and footer privacy controls.
- **9-Tab Visitor Analytics Dashboard (`/admin/analytics`) & Preserved Sales Reports (`/admin/sales-analytics`)**:
  - Added dedicated `VISITOR ANALYTICS` sidebar section in `src/routes/_authenticated/admin/route.tsx`, moved prior sales charts cleanly to `/admin/sales-analytics`, and built `/admin/analytics` with `Overview` (9 charts + IST date filters), `Live Visitors`, `Visitor History`, `Customer Journey` slide-over drawer, `Product Analytics`, `Traffic Sources`, `Abandoned Carts`, `Conversion Funnel`, and `Storage & Settings`.

---

### Coupon Ticket UI Redesign, Tier Discount System, Paise Calculation Engine & D1 Uniqueness Safeguards
- **Database Migration & D1 Conflict Safeguards (`migrations/0016_coupon_tiers_customization_and_safety.sql`, `src/lib/db.ts`, `src/lib/coupons.functions.ts`)**:
  - Added granular visibility flags (`show_on_product_page`, `show_at_checkout`, `show_in_cart`, `highlight_best_offer`, `display_priority`), eligibility columns (`department_scope`, `minimum_quantity`, `allow_stacking`, `terms_and_conditions`), ticket card styling columns (`ui_bg_color`, `ui_border_color`, `ui_text_color`, `ui_highlight_label`, `ui_shine_enabled`), `client_request_id` idempotency with unique index, normalized `UPPER(TRIM(code))` lookup index, and `coupon_tier_campaigns` table (disabled by default; zero automatic alteration or duplication of existing coupons such as `RIO20`).
  - Permanently fixed `D1_ERROR: UNIQUE constraint failed: coupons.code: SQLITE_CONSTRAINT_UNIQUE` via server-side normalization (`trim().toUpperCase().replace(/\s+/g, "")`), uniqueness checks across active/disabled/expired/archived records, explicit `INSERT` vs `UPDATE WHERE id = ...`, `client_request_id` idempotency, atomic constraint catches returning HTTP `409` JSON (`COUPON_ALREADY_EXISTS` / `COUPON_ARCHIVED`), duplicate audit utility (`adminAuditDuplicateCouponCodes`), and archived coupon restore (`adminRestoreCoupon`).
- **Shared Integer-Paise Discount & Tier Engine (`src/lib/coupon-engine.ts`, `src/lib/promotions.ts`, `src/lib/orders.functions.ts`, `src/routes/api/razorpay.webhook.ts`, `src/components/admin/format.ts`)**:
  - Standardized all discount, tier milestone, GST, and item allocation calculations to integer paise with largest-remainder distribution so PDP projected pricing, Cart Drawer, Checkout summary, Razorpay order amount, saved order record, invoice PDF, and Admin order details (`money()`) match to the exact paise.
  - Added `claimCouponSlotIdempotently()` on `placeOrder`, `verifyOnlineOrderPayment`, and `razorpay.webhook.ts` preventing over-redemption races and double increments on retries/failed online checkouts.
- **PDP Ticket Card, Progress Bar, View All Offers Modal, Cart & Checkout (`src/components/coupons/*`, `src/components/product/product-available-coupons.tsx`, `src/routes/product.$handle.tsx`, `src/components/cart-drawer.tsx`, `src/routes/checkout.tsx`)**:
  - Redesigned PDP coupon section into a minimalist mint-green (`#F0FDF4`) ticket card with `#16A34A` dashed border, `#14532D` typography, `14px` corners, side cutouts, SVG ticket icon, 5s reduced-motion-safe shine sweep, accessible Copy button (`Copy code` -> `Copied ✓`), and native `<progress>` tier milestone bar.
  - Moved the section directly below price + `"Inclusive of all taxes"` (above short description & size selector) and removed the duplicate lower coupon section; prefetched public offers cleanly in parallel inside `Route.loader`.
  - Built native `<dialog>` **View All Offers** bottom sheet (mobile with swipe-down) and centered modal (desktop) splitting `Available Offers` and `Unlock More Offers`.
  - Integrated Cart Drawer & Checkout tier progress tracking, automatic highest-eligible-tier application (respecting `autoApply` & manual override/stacking rules), Best Offer tags, and reactive cart/quantity/identity re-evaluation.
- **Admin Coupons & Tier Campaign Manager (`src/routes/_authenticated/admin/coupons.lazy.tsx`, `src/components/admin/coupon-tier-campaign-panel.tsx`, `src/routes/_authenticated/admin/offers.lazy.tsx`)**:
  - Upgraded `/admin/coupons` with conflict/restore alert handling preserving unsaved form inputs, duplicate audit banner, archived filter + Restore actions, Basic/Visibility/Eligibility/UI customization controls, sticky white-canvas live `<CouponTicketCard>` preview, and integrated **Tier Discount Campaign** tab (with existing-coupon rule mismatch flagging for explicit review and simulated subtotal preview slider).

---

## [Previous Release] — 2026-12-11

### Available Coupons Discovery (PDP & Checkout) + Private Codes & First-Order Eligibility
- **Database Migration & Backend Coupon Engine (`migrations/0015_coupons_visibility_first_order.sql`, `src/lib/db.ts`, `src/lib/coupons.functions.ts`, `src/lib/orders.functions.ts`)**:
  - Added `first_order_only` (`INTEGER DEFAULT 0`) and `show_to_shoppers` (`INTEGER DEFAULT 1`) columns and `idx_coupons_public_active` index on `coupons`, with runtime idempotent schema assurance across Neon PostgreSQL, Cloudflare D1, and local `mockSql` (including prior-order checks, `coupon_usage` tracking, and `DELETE`/`UPDATE coupons`).
  - Added `invalidateCouponCache()`, `getPublicProductCoupons` / `getPublicProductCouponsCore`, and `getPublicCheckoutCoupons` / `getPublicCheckoutCouponsCore` sharing the server-authoritative `evaluateCouponForCartItems` eligibility and discount calculator across PDP, Checkout, and Order Creation (`computeAuthoritativeOrderTotals`, `placeOrder`, `createOnlineOrder`, `verifyOnlineOrderPayment`).
  - Enforced strict isolation so private codes (`show_to_shoppers = false`), expired, disabled, scheduled, or limit-exhausted coupons never appear in public storefront responses while private codes still validate manually at Checkout.
- **Product Page (`src/components/product/product-available-coupons.tsx`, `src/routes/product.$handle.tsx`)**:
  - Added clean white/black/thin-gray **Available Coupons** card directly below the Add to Cart / Buy Now CTA displaying active public coupons applicable to the product/category/order, key conditions, helper text `"Enter your code at checkout."`, accessible `"Copy code"` -> `"Copied"` feedback with off-button `role="status"` (`aria-live="polite"`) announcements, and auto-hide when 0 applicable coupons exist.
- **Checkout (`src/routes/checkout.tsx`)**:
  - Added **Available Coupons** list near the order summary showing eligible public offers with 1-click **Apply** buttons and inline unlock/ineligibility messages (`"Add ₹X more to use this coupon"`, `"First orders only."`), kept the manual `"Enter coupon code"` box for public & private codes, enabled validate-before-replace single-coupon switching, added clean **Remove** action, and added automatic eligibility re-evaluation whenever cart items, quantities, bundle discounts, or customer identity/email change.
- **Admin Coupons Panel (`src/routes/_authenticated/admin/coupons.lazy.tsx`)**:
  - Added **Show to Shoppers** (`showToShoppers`), **First-Order Only** (`firstOrderOnly`), dynamic product categories merge (including Denim/Bottomwear), table visibility badges (`Public`/`Private`, `1st Order`), details modal constraints, and storefront query cache invalidation.

---

## [Previous Release] — 2026-12-08

### System & Store Settings Database Schema, Cloudflare D1 Binding & End-to-End Persistence Fix
- **Database Migration & Worker Env Types**:
  - Created [src/env.d.ts](file:///d:/New-File/src/env.d.ts) declaring Cloudflare Worker `Env` bindings (`DB?: D1Database`, `ASSETS?: WorkerFetcher`, env vars) matching `wrangler.json`.
  - Created idempotent migration [migrations/0014_store_settings_complete.sql](file:///d:/New-File/migrations/0014_store_settings_complete.sql) adding the 12 missing GST/Tax, Invoicing, Signatory, and catalog tombstone columns (`legal_business_name`, `seller_pan`, `seller_state`, `seller_state_code`, `seller_pincode`, `is_gst_registered`, `default_hsn_code`, `default_gst_rate`, `authorized_signatory_name`, `invoice_prefix`, `invoice_notes`, `deleted_product_ids`) plus idempotent `'default'` row seeding.
- **Runtime Schema Self-Healing & Local Mock Persistence (`src/lib/db.ts`)**:
  - Added and exported `ensureStoreSettingsSchema()` called unconditionally at the top of `ensureDbSchema()` (even before `products` is populated), ensuring `store_settings` and `amazon_export_templates` exist and `'default'` row is seeded.
  - Replaced the static stub in `mockSql` with stateful `_mockStoreSettings`, `_mockAuditLogs`, `_mockAmazonTemplates`, and quote/parenthesis-safe SQL value parsing.
- **Settings API, Health Checks & Admin UI (`admin-settings.functions.ts`, `admin-health.functions.ts`, `settings.lazy.tsx`)**:
  - Updated `getStoreSettings`, `updateStoreSettings`, `toggleMaintenanceMode`, `updateAccountProfile`, `changeAccountPassword`, and `exportStoreData` to invoke `ensureDbSchema()`/`ensureStoreSettingsSchema()`, coerce SQLite `0`/`1` integers and booleans cleanly (`toBool`), handle partial merges without clobbering columns, retry Postgres/D1 boolean-vs-integer mismatches, and export `getPublicStoreSettingsServerFn` with safe fallback defaults.
  - Fixed `adminGetEmailLogsServerFn` to query actual `email_logs` columns (`email_type`, `recipient`, `sender`, `provider_message_id`), fixed `amazon-export.functions.ts` & `coupons.functions.ts` D1 compatibility, updated `adminGetSystemHealth` to report active Cloudflare D1 (`riotous-db`) + `store_settings` status accurately, and added error/retry UI + optimistic cache hydration in [settings.lazy.tsx](file:///d:/New-File/src/routes/_authenticated/admin/settings.lazy.tsx).

---

## [Previous Release] — 2026-12-05

### Homepage Collections Grid (`Pairs` & `Limited Edition`), Dedicated Pages, 5% GST & Invoice PDF Fixes
- **Homepage Collections Grid ("More than just Tees.")**:
  - Updated Cards 3 & 4 in `website-config.types.ts`, `website-config.functions.ts`, `website-homepage-content.tsx`, and `mobile-category-navigation.tsx`:
    - Card 3 → **Pairs** (`OUTFIT BUNDLES`, `"Curated Tee + Denim fits. Save more."`, `/collections/pairs`, crisp paired lookbook photo `/assets/collections/collection-pairs.jpg`).
    - Card 4 → **Limited Edition** (`ARCHIVE DROPS`, `"Small-batch drops. Once gone, gone."`, `/collections/limited-edition`).
  - Removed single-line truncation (`line-clamp-1`) and balanced 4-column typography/padding so titles (`Custom Printing`, `Limited Edition`, `Printed Tees`, `Pairs`) display untruncated with zero horizontal overflow.
- **New Collection Pages & Admin Limited Edition Toggle**:
  - Added migration `migrations/0013_product_limited_edition.sql`, `ensureDbSchema()` / `mockSql` support (`src/lib/db.ts`), `isLimitedEdition` across `catalog.ts`, `admin-utils.ts`, `admin.functions.ts`, `fallback-products.ts`, Admin product form checkbox + row badge (`product-ui.tsx`, `products.lazy.tsx`), and `QuickShopProductCard` crimson `LIMITED EDITION` pill (`denim-product-card.tsx`).
  - Created `/collections/pairs` (`src/routes/collections.pairs.tsx`, linked live to Admin Pairs & Bundles `getPublicBundles()` + `<PairSaveModal />`) and `/collections/limited-edition` (`src/routes/collections.limited-edition.tsx`), and registered both in `src/routes/sitemap[.]xml.ts`.
- **Additive 5% GST Across Checkout, Orders, Razorpay & Emails**:
  - Added shared `GST_RATE = 5` & `calculateGstAmount` (`src/lib/promotions.ts`), preserved integer/2-decimal precision in `formatPrice` (`src/lib/catalog.ts`), itemized **GST (5%)** and **Total Payable** in [checkout.tsx](file:///d:/New-File/src/routes/checkout.tsx) and `account.orders.lazy.tsx`, updated server-authoritative totals (`computeAuthoritativeOrderTotals` -> `orders.tax_amount`, `orders.total_amount`, and Razorpay `amountInPaise`) in `src/lib/orders.functions.ts`, and included `GST (5%)` in transactional order emails (`email/templates.ts`, `email/index.ts`, `razorpay.webhook.ts`).
- **Downloadable Invoice PDF Logo & GST Breakdown Fix**:
  - Updated `src/lib/invoice/logo-data.ts` so transparent corners (`alpha=0`) are pure white and the `RIOTOUS` letterforms render in crisp solid black (`#0A0A0C`) alongside the signature crimson emblem and `O` without a dark background box.
  - Removed the dark charcoal rectangle (`drawRect(..., [0.067, 0.067, 0.067])`) in `src/lib/invoice/pdf-generator.ts`, added clear additive `5%` GST computation & line-item tax reconciliation in `src/lib/invoice/tax-calculator.ts`, and aligned invoice totals (`Subtotal - Discount + GST + Shipping = Total Incl. Taxes`) with Checkout and Razorpay amounts.

### `/collections/denim` Editorial Redesign, B2G1 Promo Removal & Category Best Sellers (`/collections/{men,women,denim}/best-sellers`)
- **`/collections/denim` Redesign**:
  - Updated [collections.denim.tsx](file:///d:/New-File/src/routes/collections.denim.tsx) to match the editorial parity of Men's and Women's collections (`HEAVYWEIGHT DENIM · STREETWEAR FITS` hero banner, bold `DENIM DROP` headline without clipping, right-hand editorial campaign card with `/assets/denim-editorial-hero.jpg`, Fit filter pills, `Best Sellers` link pill, waist filters `28–36`, sort dropdown, Denim Size Guide modal, `DenimProductCard` `3:4` `object-cover` cards with zero letterboxing, empty-state `"View All Denim"` reset, and bottom **PAIR AND SAVE** strip).
- **Removed `"Special Offer: BUY 2 GET 1 FREE"` Codebase-Wide**:
  - Removed B2G1 banner from PDPs (`src/routes/product.$handle.tsx`, `src/components/product/product-promotional-banner.tsx`, `src/components/product/product-offers-section.tsx`), mobile bottom offer bar (`mobile-bottom-offer-bar.tsx`, `__root.tsx`), mobile nav drawer banner (`mobile-nav-drawer.tsx`), Storefront CMS tab (`storefront.lazy.tsx`), default offers in `fallback-products.ts`, and `calculateBuy2Get1Discount` from `promotions.ts`, `cart-drawer.tsx`, `checkout.tsx`, and `orders.functions.ts` while preserving **Pair & Save** bundles and Razorpay order calculations.
- **Category-Specific Best Sellers Pages & Admin Toggle**:
  - Added migration `migrations/0012_product_best_seller.sql`, runtime `ensureDbSchema()` column provisioning (`is_best_seller`), `fetchCategoryBestSellers` (`src/lib/catalog.ts`), and **Mark as Best Seller** (`isBestSeller`) checkbox + badge in Admin Product Manager (`product-ui.tsx`, `products.lazy.tsx`).
  - Built reusable `CategoryBestSellersView` + `QuickShopProductCard` (`S–XXL` for Men/Women, `28–36` waist sizes for Denim, `ADD TO BAG +`, breadcrumb + Back link, canonical URLs) serving `/collections/men/best-sellers`, `/collections/women/best-sellers`, and `/collections/denim/best-sellers`, and wired collection page Best Sellers buttons cleanly.

---

### Top Navbar Reorganization, Denim Collection (`/collections/denim`), Pair & Save Bundles, & Admin Upgrades
- **Top Navbar & Routing Updates**:
  - Updated `DEFAULT_WEBSITE_CONFIG.navigation`, `mergeWithDefaults` (`src/lib/website-config.functions.ts`), desktop/floating pill header (`src/components/site-header.tsx`), and mobile drawer (`src/components/mobile-nav-drawer.tsx`) to enforce the 5-link order: `Men`, `Women`, `Denim` (`/collections/denim`), `Design Your Own`, `About`, removing `Contact` and `Shop` from the top bar while keeping `/contact` and footer links intact.
  - Fixed active link contrast on dark/gradient headers (`/design`, scrolled dark pill) using crisp white highlights + crimson indicator (`bg-white/15 ring-1 ring-white/25`).
  - Added global instant scroll-to-top behavior on pathname changes in `src/routes/__root.tsx`.
- **Database Schema & Denim/Bundle Backend**:
  - Added `migrations/0011_denim_and_bundles.sql` and runtime provisioning in `src/lib/db.ts` for `products.fit` + `product_bundles` table across Cloudflare D1, Neon PostgreSQL, and `mockSql`.
  - Added `DENIM_FITS`, `DENIM_WAIST_SIZES`, `isDenimProductNode`, and `fetchDenimProducts` in `src/lib/catalog.ts`, plus `fit` support in `admin-utils.ts`, `admin.functions.ts`, and `fallback-products.ts`.
  - Created `src/lib/bundles.functions.ts` with public/home/product bundle queries and admin-protected CRUD endpoints + `invalidateBundlesCache()`.
- **Storefront Denim Experience**:
  - Created `src/components/denim-product-card.tsx` (full-bleed `3:4` `object-cover` with zero letterboxing, quick waist-size pills `28–36`, direct `ADD TO BAG +`), `src/components/denim-size-guide-modal.tsx`, `src/routes/collections.denim.tsx`, and `/denim` redirect route.
  - Added `DENIM DROP` and `PAIR AND SAVE — COMPLETE THE FIT` homepage sections (`src/components/home/denim-pair-sections.tsx`, `src/components/pair-save-modal.tsx`, `src/components/website-homepage-content.tsx`) and **"Pair It With"** cross-sell card on T-shirt product pages (`src/components/product/product-pair-cross-sell.tsx`, `src/routes/product.$handle.tsx`).
- **Cart, Checkout & Razorpay Authoritative Pricing**:
  - Updated `src/lib/promotions.ts`, `src/components/cart-drawer.tsx`, `src/routes/checkout.tsx`, and `src/lib/orders.functions.ts` (`placeOrder` + `createOnlineOrder`) so bundle discounts apply cleanly, revert to regular pricing when one paired item is removed, exclude paired units from B2G1 double-stacking, clamp totals non-negative, and pass exact server-verified `amountInPaise` to Razorpay.
- **Admin Dashboard Enhancements**:
  - Added `denim` to Category presets in `ProductForm` (`src/components/admin/product-ui.tsx`) with automatic `28–36` waist size switching + `Denim Fit` selector.
  - Added **Pairs & Bundles** management (`/admin/bundles`) in `src/routes/_authenticated/admin/route.tsx`, `src/routes/_authenticated/admin/bundles.tsx`, and `src/routes/_authenticated/admin/bundles.lazy.tsx`.

---

## [Previous Release] — 2026-11-21

### Embroidery Category & Production Type Management
- **Homepage Card 3 Update (Embroidery)**:
  - Replaced the third card heading from **Oversized** to **Embroidery**.
  - Updated eyebrow label to **EMBROIDERY COLLECTION**.
  - Updated card description to **Premium embroidery. Made to stand out.**
  - Preserved original image (`/assets/collections/collection-oversized.jpg`), dimensions, aspect ratio, typography, overlay, and positioning.
  - Linked whole card and circular arrow button to `/collections/embroidery` across desktop and mobile.
  - Updated `DEFAULT_WEBSITE_CONFIG`, `mergeWithDefaults`, and `MobileCategoryNavigation`.
- **Database Schema & Relational Field (`production_type`)**:
  - Added migration `migrations/0010_production_type.sql` creating `production_type TEXT DEFAULT 'dtf'` on `products` and `CREATE INDEX idx_products_prod_type ON products (production_type)`.
  - Added runtime column provisioning and index creation to `ensureDbSchema()` in `src/lib/db.ts` for Cloudflare D1, Neon PostgreSQL, and mock SQL.
  - Initialized existing catalog records with default value `'dtf'`.
- **Admin Panel Product Management (Printing / Production Type)**:
  - Added required field **Printing / Production Type** (`DTF Printing` vs `Embroidery`) to `ProductForm` (`src/components/admin/product-ui.tsx`).
  - Supported permanent persistence on product creation (`adminCreateProduct`) and editing (`adminUpdateProduct`) in `src/lib/admin.functions.ts` and `src/lib/admin-utils.ts`.
  - Added visual badges on admin product table (`Embroidery` vs `DTF`).
- **Admin Panel Color-Based & Production Type Filtering**:
  - Added **Production Type** filter dropdown (`All Production Types`, `DTF Printing`, `Embroidery`) in `src/routes/_authenticated/admin/products.lazy.tsx`.
  - Added dynamic **Color** filter dropdown populated from actual colors saved against products and variant matrices (`p.colors` and `p.colorVariants`).
  - Implemented multi-condition filtering allowing admins to combine Color (e.g. `Black`) with Production Type (e.g. `Embroidery`) and instant filter reset.
- **Dedicated Storefront Embroidery Collection Page**:
  - Created `src/components/embroidery-collection-view.tsx` with responsive product cards (`ProductCard`), live search bar, category filtering pills, sort options (Featured, Price: Low to High, Price: High to Low, Newest Drops), and empty state.
  - Created routes `/collections/embroidery` (`src/routes/collections.embroidery.tsx`) and `/embroidery` (`src/routes/embroidery.tsx`) with canonical SEO tags.
  - Created server function `fetchEmbroideryProductsServerFn` in `src/lib/catalog.ts` with automatic cache invalidation upon any admin product mutation.

## [Previous Release] — 2026-11-06

### Instagram Link Update & Dynamic Featured Collections (Best Sellers & Latest Edition)
- **Universal Instagram URL Update**: Replaced legacy Instagram links and `@riotous_store` handles across the entire codebase (`site-footer.tsx`, `mobile-nav-drawer.tsx`, `website-config.types.ts`, `website-config.functions.ts`, `contact.lazy.tsx`, `about.tsx`, `index.tsx`, `llms.txt`) with the verified link `https://www.instagram.com/riotous.store_?utm_source=ig_web_button_share_sheet&srtk=ZDNlZDc0MzIxNw==` and handle `@riotous.store_`. All external links enforce `target="_blank" rel="noopener noreferrer"`.
- **Database Schema & Relational Tables** (`migrations/0009_featured_collections.sql`, `src/lib/db.ts`): Created `featured_collections` and `featured_collection_items` tables with unique foreign key references and indexes. Added runtime provisioning and seeding for the 4 collections (`men_best_sellers`, `men_latest_edition`, `women_best_sellers`, `women_latest_edition`) in `ensureDbSchema()` for Cloudflare D1, Neon PostgreSQL, and mock SQL.
- **Backend Management Server Functions** (`src/lib/featured-collections.functions.ts`): Implemented `getPublicFeaturedCollection`, `adminListFeaturedCollections`, `adminGetFeaturedCollection`, `adminUpdateFeaturedCollection`, and `adminSearchProductsForCollection` with 30s in-memory caching and real-time invalidation wired into `invalidateCatalogCache()`.
- **Admin Panel "Featured Collections" Console** (`src/routes/_authenticated/admin/featured-collections.lazy.tsx`): Added dedicated admin navigation entry and code-split management interface with independent tabs for all 4 collections, drag/reorder controls, product search & multi-select, enable/disable switches, live storefront modal preview, and unsaved changes tracking.
- **Dedicated Storefront Collection Pages**: Created dedicated routes:
  - Direct URLs:
    - `/men/best-sellers` (`src/routes/men.best-sellers.tsx`)
    - `/men/latest-edition` (`src/routes/men.latest-edition.tsx`)
    - `/women/best-sellers` (`src/routes/women.best-sellers.tsx`)
    - `/women/latest-edition` (`src/routes/women.latest-edition.tsx`)
  - Collection Aliases:
    - `/collections/men/best-sellers` (`src/routes/collections.men.best-sellers.tsx`)
    - `/collections/men/latest-edition` (`src/routes/collections.men.latest-edition.tsx`)
    - `/collections/women/best-sellers` (`src/routes/collections.women.best-sellers.tsx`)
    - `/collections/women/latest-edition` (`src/routes/collections.women.latest-edition.tsx`)
  - Department Root Redirects: `/men` -> `/collections/men`, `/women` -> `/collections/women`.
  Powered by reusable `src/components/featured-collection-view.tsx` with responsive product cards, category filtering, search input, sort options (Featured Order, Price: Low to High, Price: High to Low, Newest Drops), brand metadata, and clean empty states.
- **Frontend Navigation & Section Wiring**: Connected on-page "Shop Best Sellers" and "View Latest Edition" buttons and headings in `src/routes/collections.men.tsx` and `src/routes/collections.women.tsx` to redirect to their respective dedicated pages (`/men/best-sellers`, `/men/latest-edition`, `/women/best-sellers`, `/women/latest-edition`), wrapped hero model cards with clickable links to `/men/latest-edition` and `/women/latest-edition`, and wired on-page showcase sections to display the admin-curated featured collection items.

### Admin Panel & Product Listing Performance Optimization
- **Admin Dashboard Query Streamlining & Date Decoupling**: Replaced slow correlated subqueries and engine-specific date functions (`date('now')`, `date('now', 'start of month')`) in `src/lib/admin-dashboard.functions.ts` with JavaScript ISO date boundaries and parallel scalar count queries (`SELECT COUNT(*) FROM profiles`, `SELECT COUNT(*) FROM products`). Bounded top customer queries to 10 profiles. Implemented 30-second in-memory dashboard caching (`DASHBOARD_CACHE_TTL = 30_000`) with automatic real-time cache busting (`invalidateAdminDashboardCache()`) on order placement, payment verification, order status changes, and catalog updates.
- **Admin Products Code-Splitting & Pagination**: Code-split the heavy `ProductForm` component (90KB) and admin catalog manager into `src/routes/_authenticated/admin/products.lazy.tsx`. Replaced monolithic `src/routes/_authenticated/admin/products.tsx` with a lightweight route descriptor, removing heavy form dependencies from the critical admin bundle. Implemented client-side pagination (10, 20, 50, 100 per page; default 20) with "Select Page" vs "Select All" bulk controls. Configured `staleTime: 60s`, `refetchOnWindowFocus: false`, and added server-side caching (`_adminProductsCache`) with `invalidateAdminProductsCache()`.
- **Admin Navigation Tab Stability**: Added `staleTime: 1000 * 60` and `refetchOnWindowFocus: false` to categories (`src/routes/_authenticated/admin/categories.tsx`) and collections (`src/routes/_authenticated/admin/collections.tsx`), eliminating tab-switch loading flickers and duplicate fetches while preserving instant invalidation on mutations.
- **Collection Pages Redundant Query Elimination**: In `src/routes/collections.men.tsx` and `src/routes/collections.women.tsx`, eliminated 3 redundant network queries (`trendingQ`, `newArrivalsQ`, `bestSellersQ`) that previously triggered 4 full database scans on every page load. Pre-computed and derived sections directly from `productsQ.data` via `useMemo`, reducing database queries by 80% per visit. Scaled `staleTime` to 60 seconds.
- **Storefront Shop Page Pagination**: Added URL-driven pagination (`page` query parameter) in `src/routes/shop.tsx` with 24 items per page (`PAGE_SIZE = 24`), responsive pagination controls (Previous, Page X of Y, Next, page pills), smooth auto-scroll to top, and tuned `staleTime: 60s`.
- **Database Performance Indexes**: Added migration `migrations/0008_performance_indexes.sql` and updated `ensureDbSchema()` in `src/lib/db.ts` to provision indexes on `order_items(product_id)`, `orders(status, created_at)`, `products(department, is_active, is_featured)`, `products(updated_at DESC)`, and `product_variants(product_id, stock_quantity)`.

### Storefront Catalog & Shop Page Completeness Fix
- **2-Step Indexed Database Query**: Replaced legacy correlated `jsonb_agg` subquery in `getPublishedProducts` (`src/lib/catalog.ts`) with a 2-step indexed query pattern compatible with Neon PostgreSQL, Cloudflare D1, and local mock SQL. Eliminates SQLite syntax errors that previously triggered empty/truncated catalog responses.
- **Catalog Truncation Removal**: Increased default product fetch limit from 50 to 200 in `getPublishedProducts`, `fetchProductsServerFn`, `fetchProducts`, and `src/routes/shop.tsx` to ensure all active catalog products are loaded and displayed without truncation.
- **Complete Department & Metadata Ingestion**: Ensured `department`, `subcategory`, `collection`, `is_featured`, and compare prices are selected in both main queries and fallbacks across `src/lib/catalog.ts` and `adminListProducts` (`src/lib/admin.functions.ts`), preventing products from defaulting strictly to Men's department or losing category metadata.
- **Flexible Category & Department Filtering**: Updated `src/routes/shop.tsx` to support normalized category matching (handling kebab-case slugs, spaces, and tags), department query filtering (`?department=men`, `?department=women`, `?department=unisex`), and expanded search indexing.
- **Active Filter Chips & Clear Controls**: Added interactive Category dropdown and active filter indicator chips with instant one-click removal and "Clear all filters" button so users are never trapped in empty views from uncalibrated URL query parameters.
- **Dual Runtime `is_active` Normalization**: Hardened SQL boolean filters across `catalog.ts` and `admin.functions.ts` to `(is_active = 1 OR is_active = true OR is_active = 'true' OR is_active = '1' OR is_active IS NULL OR LOWER(status) = 'active')`, guaranteeing universal compatibility across Neon Postgres, Cloudflare D1, and SQLite.

---

## [Previous Release] — 2026-11-01

### Critical Product Page Performance Optimization
- **SSR Loader De-bottlenecking**: Removed sequential blocking queries for reviews and 50 catalog products from `Route.loader` in `src/routes/product.$handle.tsx`. The server now awaits only the single requested product for critical SSR delivery, deferring reviews and recommendations to non-blocking client-side hydration.
- **Parallel Indexed SQL Queries**: Replaced heavy correlated `jsonb_agg` subqueries in `getProductByHandleDirect` (`src/lib/catalog.ts`) with standard indexed queries (`SELECT ... WHERE product_id = ?`) executed in parallel via `Promise.all`. This eliminated SQLite/D1 syntax fallback double-query penalties and reduced database query time from seconds to milliseconds.
- **Cloudflare Edge Micro-Caching**: Added `Cache-Control: public, max-age=60, s-maxage=120, stale-while-revalidate=600` for public storefront pages in `src/server.ts`, allowing Cloudflare edge data centers to serve cached SSR HTML in sub-50ms while ensuring private/admin routes remain strictly `noindex, no-store`.
- **In-Memory Cache Scaling**: Scaled `CATALOG_CACHE_TTL` from 2,000ms to 60,000ms with real-time invalidation via `invalidateCatalogCache()` upon any admin mutation.
- **Client Query & Render Stability**: Increased React Query `staleTime` to 2–5 minutes, disabled `refetchOnWindowFocus` on product and review queries, reduced recommendation pool size from 50 to 12 items, and rendered `ProductSizeGuideModal` on-demand (`isSizeGuideOpen && ...`).
- **Local Dev D1 Fallback**: Handled expired wrangler OAuth tokens gracefully in `src/lib/db.ts` to instantly fall back to the offline mock engine, preventing 8-second HTTP timeout loops during local development.

### Remove 'Shop by Category' Section & Remove SHOP from Main Navigation
- **Removed 'Shop by Category' Section**: Completely removed the section heading, category image cards, descriptions, explore links, and extra vertical spacing from both Men's (`src/routes/collections.men.tsx`) and Women's (`src/routes/collections.women.tsx`) collection pages. Trending products and collection product listings now follow directly and seamlessly after the Hero section.
- **Preserved Catalog Filtering & Backend**: Retained all catalog category pills, dropdown filters, search, sorting, and administrative category management.
- **Navigation Update (SHOP Removed)**: Removed the SHOP navigation item from both desktop navigation (`src/components/site-header.tsx`) and the mobile navigation drawer (`src/components/mobile-nav-drawer.tsx`).
- **New Main Navigation Structure**: Updated to `MEN | WOMEN | DESIGN YOUR OWN | ABOUT | CONTACT` across both desktop and mobile views.
- **Storefront & Route Preservation**: Retained `/shop` route, product detail pages, search dialog, cart drawer, and user account interfaces without interruption.

### Fix Bulk Department Transfer D1_ERROR & SQLite Row Value Misuse
- **D1 / SQLite Query Transformation Fix**: Resolved `D1_ERROR: row value misused: SQLITE_ERROR` in `src/lib/db.ts` (`transformPgSqlToD1`). When parameterized arrays were passed to `WHERE id IN (${productIds})`, double parentheses `IN ((?, ?))` were generated, which SQLite misinterprets as row-value tuples. Added `inParenMatch` logic to strip existing `IN (` and generate clean, single-parenthesized `WHERE id IN (?, ?)` with separate value bindings.
- **Safe Chunked Parameter Execution**: In `src/lib/admin.functions.ts` (`adminBulkUpdateDepartment`), chunked updates into batches of 50 product IDs to prevent exceeding SQLite/D1 parameter limits when transferring 5, 10, 20, 50, or 100+ products.
- **Strict Validation & Deduplication**: Added input sanitization to strip empty/null values, remove duplicate IDs via `Set`, strictly validate target department (`men`, `women`, `unisex`), and require admin permissions (`assertAdmin(context, 'products', 'edit')`).
- **Data Preservation & Audit**: Confirmed queries ONLY update `department` and `updated_at`. Product IDs, names, slugs, prices, inventory, variants, sizes, and orders remain 100% untouched.
- **Mock SQL Support**: Updated `mockSql` in `src/lib/db.ts` to support array-based multi-product ID updates for local development and offline unit tests.
- **Frontend Feedback**: Updated `src/routes/_authenticated/admin/products.tsx` to handle partial/failed counts, show warning toasts if any product is not found, and display clear loading/confirmation states.

### Complete Cloudflare Workers Build & Deployment Audit
- **Git Merge Conflict Resolution**: Resolved unmerged raw git conflict markers in src/lib/catalog.ts, src/lib/admin.functions.ts, src/components/admin/product-ui.tsx, src/routes/_authenticated/admin/products.tsx, and src/routes/_authenticated/admin/route.tsx.
- **TypeScript Compiler Repairs**: Fixed missing imports, ProductRow types, logServerSyncEvent payloads, ShopSearch search params, and link fetchPriority type casting.
- **Cloudflare Nitro Wrangler Sync**: Updated scripts/copy-dist.mjs to sync all vars and observability from root wrangler.json to .output/server/wrangler.json.
- **Verification**: Confirmed clean npm ci, 0 errors on npx tsc --noEmit, successful npm run build, and valid bindings via npx wrangler deploy --dry-run.

---

## [Previous Release] — 2026-10-22

### Complete Brevo Email Integration Audit, Edge Workers Hardening & Multi-Workflow Fix
- **Brevo Exclusive Email Provider**: Completely removed Resend, SendGrid, and other fallbacks. Brevo official API (`POST https://api.brevo.com/v3/smtp/email`) is now the exclusive transactional gateway across RIOTOUS.
- **Cloudflare Edge Workers Runtime Hardening**:
  - Awaited all email calls across auth, orders, webhooks, returns, support, and reviews. Replaced fire-and-forget unawaited `.catch(...)` promises that were aborted prematurely when Cloudflare Workers returned HTTP responses.
  - Added 10-second `AbortController` timeout to prevent hanging worker executions.
  - Non-critical email failures never block orders, payments, or registrations (`Promise.allSettled` and isolated try/catch blocks).
- **Environment & Key Resolution**:
  - Implemented multi-alias resolution for `BREVO_API_KEY`, `BREVO_KEY`, `BREVO_APIKEY`, and `BREVO_TOKEN`.
  - Added dynamic sender resolution in `getVerifiedSender()` matching `EMAIL_FROM`, `BREVO_SENDER_EMAIL`, or `BREVO_SENDER_NAME`.
  - Fixed `getEmailMode()` so it defaults to `"production"` whenever `BREVO_API_KEY` is present, eliminating false-positive simulation traps.
  - Removed misleading `{ sent: true }` when the key is missing; now returns structured `{ sent: false, reason: "..." }`.
- **Database & Audit Trail**:
  - Fixed SQL logging parameter in `email_logs`: replaced literal `"NOW()"` string parameter with ISO timestamp strings for cross-compatibility (SQLite/D1 & Postgres).
  - Added schema creation for `email_logs` and `email_otps` in `ensureDbSchema()`.
  - Added mock SQL engine support for querying and recording `email_logs`.
- **Workflows Repaired & Implemented**:
  - Customer: Welcome email, Registration OTP, Login OTP, Forgot Password OTP/Link, Order Confirmation, Payment Confirmation, Order Shipped, Out for Delivery, Order Delivered, Order Cancelled, Return Requested, Return Approved, Return Rejected, Refund Processed, Password Changed.
  - Admin Notifications: New Customer Registration, New Order Created, Payment Succeeded / Failed, Customer Review Submitted, Return Request Submitted, Support Inquiry Submitted.
  - Private Admin Recipient: Server-side resolution via `ADMIN_NOTIFICATION_EMAIL` secret or `store_settings.notification_email` / `store_settings.store_email` in database without frontend leakage.
- **Admin Diagnostics & Live Verification**:
  - Added "Test Brevo Email Dispatch" in Admin Panel → Settings → Notifications tab with immediate success/failure feedback and Brevo message ID.
  - Added "Recent Outgoing Email Logs" table in Admin Settings displaying the last 50 emails.
  - Added Brevo system health check in `adminGetSystemHealth` (`/admin/system-health`).
  - Added standalone verification script `scripts/test-brevo.mjs`.

## [Previous Release] — 2026-10-21

### Complete Admin Panel Reviews Page Audit & Repair
- **Forensic Audit & Root Causes Fixed**:
  - **Null Safety Crash Resolved**: Fixed unhandled `TypeError: Cannot read properties of null (reading 'slice')` in `src/routes/_authenticated/admin/reviews.lazy.tsx` (previously calling `r.user_id.slice(0, 8)` directly on guest reviews where `user_id` is null). Safe fallback `{r.user_id ? `${r.user_id.slice(0, 8)}…` : "Not linked"}` prevents UI crash.
  - **Slug/ID Product Join Resolution**: Fixed product metadata dropping in `src/lib/admin-reviews.functions.ts` by updating the join condition to `LEFT JOIN products p ON (r.product_id = p.id OR r.product_id = p.slug)`. Reviews linking to product slugs now correctly resolve product names and thumbnail images.
  - **Cross-Engine Date Serialization**: Replaced raw string date handling with a robust `toIsoDate()` normalizer across `src/lib/admin-reviews.functions.ts` and `src/lib/reviews.functions.ts`, eliminating Safari/WebKit `RangeError: Invalid time value` on SQLite `"YYYY-MM-DD HH:MM:SS"` strings.
  - **Deleted & Missing Product Handling**: Added graceful fallback `{ isDeleted: true, name: 'Deleted / Unlinked Product (...)', ... }` preventing page breakage when reviews reference legacy, unlinked, or deleted products.
  - **Independent Admin Notes**: Upgraded `adminUpdateReviewStatus` and the admin review card UI to allow saving internal staff notes independently with a dedicated "Save Note" button without forcing a status change.
  - **Verified Purchase Preservation on Edit**: Upgraded `adminSaveReview` to preserve existing `is_verified_buyer` status on edit so modifying review title or text never strips genuine verified status.
  - **Cross-Engine Parameterized SQL**: Replaced engine-specific `NOW()` with SQL standard `CURRENT_TIMESTAMP` in `admin-reviews.functions.ts` for full D1/SQLite/PostgreSQL portability.
  - **Enhanced UI & Feedback**:
    * Added comprehensive search across Review ID, Author Name, Customer Name, Email, User ID, Product Name, Product Slug, Title, Content, and Internal Admin Note.
    * Made all 7 header metric cards interactive click-to-filter triggers (Total, Customer, Sample, Verified, Pending, Approved, Rejected).
    * Added explicit "View on store" external link directly to the live product page `/product/${r.product?.slug}`.
    * Added dedicated Error State with retry button (`listQ.refetch`) on network or database failures.
    * Added empty state differentiation ("No reviews yet in store" vs "No reviews match this filter").
    * Added responsive client pagination (15 items per page) with Previous/Next controls and page counter.
- **Verification**:
  - Automated test suite `scripts/test-admin-reviews-audit.mjs` verifying all 8 audit scenarios with 100% pass rate.
  - Full production build `npm run build` succeeds with zero errors.

### Complete Storewide Product Review System Implementation
- **Initial 5 Reviews per Live Product (40 Total)**:
  - Seeded 40 authentic-feeling, polished customer reviews across all 8 live products (`prod-satoru-gojo-graphic-tee`, `prod-anime-swordsman-tee`, `prod-oversized-black-tee`, `prod-premium-white-tee`, `prod-classic-red-tee`, `prod-heavyweight-grey-tee`, `prod-streetwear-blue-tee`, `prod-baki-hanma-oversized-tee`) in `src/lib/reviews-seed.ts`.
  - 100% unique reviewer names and surnames (Aarav Sharma, Devansh Rao, Rohan Verma, Kabir Mehta, Aditya Chaudhury, Manish Tiwari, Abhishek Mukherjee, Yashwant Reddy, Aakash Bhatt, etc.).
  - 100% unique review titles and natural review content specifically relevant to each product's anime artwork, oversized streetwear drape, 240 GSM bio-wash cotton fabric, collar ribbing, DTF print elasticity, and cold wash durability.
  - Realistic rating distribution from 3 to 5 stars (averages 4.2 to 4.8 per product).
- **Database Schema & Invariants**:
  - Leveraged existing `reviews` table (`id`, `product_id`, `user_id`, `author_name`, `rating`, `title`, `content`, `is_verified_buyer`, `status`, `images`, `created_at`, `updated_at`).
  - Added safe column migrations for `admin_note` (TEXT) and `is_sample` (INTEGER default 0).
  - Ensured composite database indexes on `product_id` and `status`.
  - Strictly avoided `BEGIN TRANSACTION`, `COMMIT`, or `SAVEPOINT` through Cloudflare Durable Objects SQL interface. Implemented duplicate-safe primary keys (`id`) with `ON CONFLICT (id) DO NOTHING` or existence verification.
  - Initial reviews preserve authentic customer experience without falsely claiming purchase verification (`is_verified_buyer = 0`).
- **Review Status & Purchase Verification Rules**:
  - Enforced system-confirmed purchase verification: reviews are only marked verified when confirmed by a delivered order in the database (`orders.status = 'Delivered'`).
  - Prohibited manual verification spoofing in Admin Panel (`adminSaveReview` strictly checks delivered orders in `orders` / `order_items`).
  - Sample content (`is_sample = 1`) is strictly excluded from public storefront product queries (`getProductReviews`) until replaced or converted.
  - Unapproved reviews (`status = 'pending'`, `'rejected'`, `'hidden'`) are kept out of public product pages.
- **Frontend & Real-Time Calculation**:
  - Eliminated hardcoded fallback ratings ("4.8" and "124 reviews") on `src/routes/product.$handle.tsx`.
  - Dynamically calculates arithmetic average rating and exact review count per product.
  - Prefetches reviews in `/product/$handle` route `loader` for instant, crawler-accessible SSR.
  - Renders star rating breakdown with percentage bars, review filtering (5, 4, 3, 2, 1 stars), sort options (Most recent, Highest rating, Lowest rating, Verified purchases), verified buyer badge (`ShieldCheck`), customer photos gallery, and paginated review list without horizontal overflow.
- **Admin Panel Control**:
  - Enhanced Admin Panel (`src/routes/_authenticated/admin/reviews.lazy.tsx`) with:
    * Content Source filter: "All sources", "Customer reviews", "Sample content".
    * Live stats breakdown: Total, Customer, Sample, Verified, Pending, Approved, Rejected, Avg rating.
    * Visual distinction badges: `Sample Content` vs `Customer Review`, and `Verified Buyer` vs `Unverified`.
    * System verification status indicator replacing manual spoofing dropdown.
    * Status transitions: Approve, Reject, Restore to Pending, Hide, and Delete with audit logging and `invalidateCatalogCache()`.
- **Verification**:
  - Automated test suite `scripts/test-product-reviews-complete.mjs` verifying all 7 core invariants with 100% pass rate.
  - `npm run build` succeeds with zero TypeScript errors and zero bundling warnings.

---

## [Release] — 2026-10-21

### Complete Product Page Admin Control & Front/Back Showcase Image Fix
- **Dedicated FRONT & BACK Showcase Admin Controls**:
  - Added a dedicated "Product Showcase Images (FRONT & BACK)" editor section in Admin Panel → Products → Edit Product.
  - Provided independent controls for both Front Showcase and Back Showcase images: direct file upload (`uploadProductImage`), gallery quick-picker drawer (selecting any image from the uploaded product gallery without re-upload), manual URL/media ID input, live visual card previews with dynamic badge overlays, image replace button, and image removal.
  - Added customizable Heading (defaults to "FRONT" and "BACK") and Subtitle (defaults to "Minimal & Clean" and "Bold Statement") fields.
- **Complete Invariant Decoupling from Gallery**:
  - Refactored `ProductGallery` (`src/components/product/product-gallery.tsx`) so that FRONT and BACK showcase panels strictly render from dedicated database fields `front_showcase_image` and `back_showcase_image` rather than inferring from gallery array indices `images[0]` and `images[1]`.
  - Reordering or modifying the main gallery no longer changes the showcase assignments.
  - Changing front image does not overwrite back image; changing back image does not overwrite front image; removing one image gracefully keeps the other active.
  - If neither image is assigned, the showcase section is cleanly omitted without displaying random pictures or placeholders.
- **Database Schema & Runtime Storage**:
  - Added nullable columns `front_showcase_image`, `back_showcase_image`, `front_showcase_title`, `front_showcase_subtitle`, `back_showcase_title`, `back_showcase_subtitle` to `products` table in `ensureDbSchema()` (`src/lib/db.ts`).
  - Added mapping and persistence across `ProductRow`, `CatalogProductNode`, `adminListProducts`, `adminCreateProduct`, `adminUpdateProduct`, and `mapDbProduct`.
  - Enhanced local mock SQL engine in `src/lib/db.ts` to parse all column assignments in `UPDATE products SET ...` clauses.
  - Base64 data URLs uploaded through the admin panel are automatically persisted to `website_media` table streaming endpoint `/api/media/:id`.
  - Cache invalidation via `invalidateCatalogCache()` ensures immediate real-time reflection across visitor and authenticated edge sessions.

---

## [Release] — 2026-10-21

### Complete Storewide Product Page Redesign + Fully Admin-Managed Product Content
- **Single Reusable Template for Every Product**: Fully refactored `src/routes/product.$handle.tsx` into a shared, data-driven template serving every existing and future product across all categories without category-specific code bifurcations.
- **Strict Header & Footer Preservation**: Original `SiteHeader` (`src/components/site-header.tsx`) and `SiteFooter` (`src/components/site-footer.tsx`) maintained 100% untouched.
- **Approved Visual Hierarchy**:
  - **Desktop Image Gallery Rail (`src/components/product/product-gallery.tsx`)**: Vertical thumbnail rail with red active outline, large 4:5 main image, top-left `NEW` badge, top-right wishlist button connected to `useFavorites()`, floating prev/next navigation, bottom-left zoom trigger, 1/N counter badge, touch-swiping, and wide FRONT / BACK presentation strip (`Minimal & Clean` / `Bold Statement`).
  - **Dynamic Pricing & MRP Hierarchy**: Selling price in prominent bold red (`text-brand-red`), struck-through MRP, red discount badge (`% OFF`), savings amount (`(Save ₹...)`), and tax-inclusive label.
  - **4 Compact Benefit Icons (`src/components/product/product-benefits-strip.tsx`)**: Placed directly below the short description in a 4-column compact row (Premium Cotton Fabric, High Quality DTF Print, Oversized Fit, Fast Shipping).
  - **Promotional Offer Banner (`src/components/product/product-promotional-banner.tsx`)**: Recreated pale-pink offer card (`bg-[#FFF0F2]`) with red gift icon, customizable heading, offer title ("Buy 2 Get 1 Free"), discount code copy, terms modal, and angled streetwear t-shirt visual on the right.
  - **Variant & Inventory Controls**: Select Size buttons (solid black when active, white with subtle border when unselected) with Size Guide link; Select Colour chips with swatches; Quantity selector with soft-red stock pill (`Only 5 left in S / White`) on the same row.
  - **Side-by-Side Purchase Actions**: `Add to Cart` (solid red background with shopping bag) and `Buy Now` (white with dark border and black lightning icon) side-by-side without horizontal overflow.
  - **3-Item Reassurance Row**: Secure Payment (Razorpay), Easy Returns & Exchange, Free Shipping on orders above ₹999 with subtle dividers.
  - **Structured Product Information Sections (`src/components/product/product-info-sections.tsx`)**: 2-column layout on desktop (Product Details with description left and detail photo right; Size & Fit; Fabric & Print; Wash Care; Shipping & Returns; Reviews (124)) and touch-friendly mobile accordions.
  - **Engineered Secondary Feature Strip (`src/components/product/product-benefits-strip.tsx`)**: 4-card feature strip (Soft & Breathable Cotton, Durable DTF Print, Oversized Fit, Fade Resistant).
  - **Real Customer Reviews & Complete Your Fit (`src/components/product/product-recommendations.tsx`)**: Real review summary from `getProductReviews()` and curated recommendation scoring algorithm.
  - **Mobile Sticky Purchase Bar (`src/components/product/product-sticky-bar.tsx`)**: Mobile sticky bottom bar syncing selected variant, stock status, price, and instant Add to Cart.
- **Admin Content Management & Database Persistence**:
  - Schema extension: added `sku`, `seo_title`, `seo_description` columns to `products` in `src/lib/db.ts` (`ensureDbSchema`).
  - Added SKU and custom slug editing in `src/components/admin/product-ui.tsx` and `src/routes/_authenticated/admin/products.tsx`.
  - Added Left/Right image reordering arrows (`ChevronLeft`, `ChevronRight`) in `ImageManager`.
  - Immediate catalog micro-cache invalidation (`invalidateCatalogCache()`) on admin mutations.

---

## [Release] — 2026-10-21

### Mobile Navigation Drawer Redesign & Implementation
- **Luxury-Streetwear Editorial Drawer**: Replaced legacy mobile overlay with a slide-in drawer (`src/components/mobile-nav-drawer.tsx`) inspired by the brand's aesthetic.
- **Brand Header**: Signature red-and-black RIOTOUS typography (`RIOTOUS`), letterspaced "WEAR THE NOISE" tagline, and quick-dismiss close button.
- **Integrated Product Search**: Rounded pill input with magnifying glass icon connecting directly to the store's instant catalog search modal.
- **Structured Primary Navigation**: 4 aligned navigation rows with icons and chevrons, featuring soft-red highlighting on the "Shop" entry.
- **Stateful Account Card**: Dual-state card displaying personalized initial avatar, customer name, signed-in indicator, account settings, and logout for members, or welcoming prompt linking to auth for guests.
- **Quick-Access Shortcuts**: 3-column cards for "My Orders", "Wishlist", and "Saved" with clean hover/touch responses.
- **Promotional Offer Card**: Responsive "BUY 2 GET 1 FREE" promotional banner with "SHOP NOW" CTA, streetwear t-shirt visual, and red graffiti crown accent.
- **Compact Brand Footer & Watermark**: Official brand social links, "STAY CONNECTED →", and subtle vector mascot watermark.

---

## [Release] — 2026-10-19

### Shop Page & Storefront Usability Audit Optimizations (9 Fixes)
- **Consolidated Button Styles (Fix 1)**: Unified button primitives in `src/components/ui/button.tsx` into 3 standardized variants (Primary, Secondary, Ghost/Outline) with consistent `rounded-full` curvature, padding, font weights, and hover/active states.
- **Harmonized Footer Links & "Design Your Own" (Fix 2 & Fix 4)**: Standardized link styling across Shop, Company, and Support footer columns; eliminated route-active red underline discrepancies in `src/components/site-footer.tsx`.
- **Unified Newsletter Input & Join Button (Fix 3)**: Cohesive pill-shaped newsletter form with matching `rounded-full` radii, responsive heights, and no-overflow flex behavior.
- **Improved Product Card Information Hierarchy (Fix 5)**: Established clear vertical hierarchy (Category kicker -> Product title -> Price block with selling price, struck-through MRP, and discount badge) without empty whitespace boxes in `src/components/product-card.tsx`.
- **Separated Contact Information from Newsletter (Fix 6)**: Added a dedicated "Contact Us" subheading with clean top border separation in `src/components/site-footer.tsx`.
- **Repositioned Floating WhatsApp Button (Fix 7)**: Relocated button to the true bottom-right viewport corner in `src/components/floating-whatsapp.tsx` (`z-30`), eliminating overlap with product cards in the rightmost column.
- **Grouped Item Count with Filter Toolbar (Fix 8)**: Reorganized shop toolbar in `src/routes/shop.tsx` so `{filtered.length} items` aligns directly before the "All sizes" and "Sort" dropdowns with clean mobile stacking.
- **Aligned Product Text Flush with Product Image (Fix 9)**: Removed accidental `px-1` indent in `src/components/product-card.tsx` and `src/components/shop/shop-skeleton.tsx`, establishing precise left alignment.

### Mobile Performance & Asset Delivery Optimization
- **Eliminated Render-Blocking External Typography**: Self-hosted `Archivo Black` woff2 (9.7 KB) locally in `public/assets/fonts/` with `@font-face` and `font-display: swap` in `src/styles.css`. Removed external Google Fonts CSS and preconnect links from `src/routes/__root.tsx`.
- **Eliminated Global Preload Waste & Optimized Mobile LCP**: Removed wasteful 105.5 KB global `/assets/hero-model.jpg` preload from `src/routes/__root.tsx`. Generated mobile-optimized hero asset `public/assets/hero-model-mobile.jpg` (45.3 KB vs 105.5 KB, 57% savings). Added route-scoped responsive preload in `src/routes/index.tsx` and responsive `srcSet`/`sizes` in `src/components/ui/streetwear-hero.tsx`.
- **Accelerated Product Detail Page LCP**: Added dynamic `<link rel="preload" as="image" fetchPriority="high">` in `src/routes/product.$handle.tsx` for immediate above-the-fold product image discovery.
- **Compressed Collection Card Assets**: Re-encoded 4 collection images in `public/assets/collections/`, saving 715 KB (888 KB -> 173 KB) with zero visual quality or cropping degradation.

### Technical SEO & Google Search Console Optimization
- **Added**: Absolute HTTPS canonical link tags across all 10 public storefront routes (`/`, `/shop`, `/product/:handle`, `/design`, `/about`, `/contact`, `/privacy`, `/terms`, `/shipping-policy`, `/refund-policy`).
- **Added**: Server-level HTTP 301 permanent redirects in `src/server.ts` for apex domain normalization (`www.riotous.store` -> `riotous.store`), trailing slash removal (`/shop/` -> `/shop`), and legacy catalog paths (`/products`, `/collections`, `/catalog`, `/product` -> `/shop`).
- **Updated**: `src/routes/sitemap[.]xml.ts` to exclude all parameterized URLs, include dynamic `<lastmod>` timestamps from the database, and attach `X-Robots-Tag: noindex`.
- **Updated**: `src/routes/robots[.]txt.ts` and `public/robots.txt` with dedicated `Googlebot` directives and explicit allowance for `/api/media/` and `/api/public/` image streaming.
- **Added**: Schema.org JSON-LD structured data (`Product`, `BreadcrumbList`, `Organization`) across product and catalog pages.
- **Verified**: Created and executed `scripts/verify-seo-fixes.mjs`.

### Permanent AI Agent Knowledge Base
- **Added**: Comprehensive 26-document knowledge base under `docs/` and updated root `AGENTS.md`.
- **Added**: Task-to-File Lookup Table in `docs/README.md` enabling instant navigation for future coding sessions.

---

## [Pre-Release] — 2026-09-15

### GST Tax Invoicing System
- **Added**: Database migration `0004_invoices_and_tax_schema.sql` creating `invoices` and `invoice_sequences` tables.
- **Added**: Database migration `0005_add_invoice_fields_to_orders.sql` adding `invoice_number` and `invoice_date` to the `orders` table.
- **Added**: `src/lib/invoice.functions.ts` calculating CGST (9%), SGST (9%), or IGST (18%) and generating sequential invoice references.
- **Added**: Endpoint `GET /api/invoices/:orderId` supporting both HTML and PDF formats.

### Zippyy Courier Logistics Integration
- **Added**: Full client and service integration in `src/lib/zippyy/*`.
- **Added**: Multi-courier dispatch workflow in `/admin/orders` assigning AWBs and generating shipping labels.
- **Added**: Webhook listeners in `src/routes/api/zippyy.webhook.ts` and `src/routes/tracking.webhook.ts` for real-time tracking ingestion.

### Real-Time Admin Consistency Protocol
- **Added**: Instant cache invalidation hooks (`invalidateCatalogCache()`, `invalidatePublicWebsiteConfigCache()`, `invalidateImageCache()`, `invalidateCouponCache()`) triggered on every administrative mutation.
- **Refactored**: Replaced static long-lived caching with 2-second burst debouncing in `src/lib/catalog.ts`.

### Cloudflare D1 Native Database Binding
- **Added**: Native `d1_databases` binding `DB` (`riotous-db`) in `wrangler.json`.
- **Added**: Multi-engine abstraction in `src/lib/db.ts` seamlessly selecting D1 at the edge, Neon PostgreSQL in Node environments, or offline in-memory mocks.

### Interactive Custom Design Studio
- **Added**: Fabric.js canvas editor at `/design` (`src/routes/design.lazy.tsx`) supporting front/back t-shirt artwork creation.
- **Added**: Queue management view at `/admin/designs` and `design_submissions` table.
