# RIOTOUS API & Server Function Reference

> **API Architecture**: REST / Webhook Endpoints (`src/routes/api/*`) + Type-Safe TanStack Start RPCs (`src/lib/*.functions.ts`)

This reference documents the external HTTP endpoints and core backend server functions available in the RIOTOUS codebase.

---

## 1. Public & Media REST Endpoints

### 1.1 Media Binary Stream: `GET /api/media/:id`
- **File**: `src/routes/api/media.$id.ts`
- **Auth**: None (Public).
- **Purpose**: Serves images, banners, and videos stored in the `website_media` database table.
- **Features**: Supports HTTP Range requests (for video scrubbing), ETags, and `Cache-Control: public, max-age=31536000, immutable`.
- **Response**: Binary stream with the asset's stored `mime_type`.

### 1.2 Product Image Stream: `GET /api/public/product-image`
- **File**: `src/routes/api/public/product-image.tsx`
- **Auth**: None (Public).
- **Query Parameters**:
  - `id`: Product ID (e.g. `'prod_black_tee'`).
  - `type` (Optional): `'front'`, `'back'`, or `'highlight'` for showcase/editorial media without inline Base64 JSON payloads.
  - `color` (Optional): Color variant name (e.g. `'Maroon'`).
  - `idx` (Optional): Image index within gallery (default `0`).
  - `w` (Optional): Target width hint (e.g. `180` for gallery thumbnails).
  - `v`: Version hash timestamp for cache-busting.
- **Response**: Binary image stream (`image/webp` or `image/jpeg`).

### 1.3 Public PDP Data Endpoints (Edge-Cacheable GET)
- **`GET /api/public/product`** (`src/routes/api/public/product.ts`): Returns single product payload (`getProductByHandleDirect`) with `ETag` (`304 Not Modified` support) and `Cache-Control: public, max-age=30, s-maxage=120, stale-while-revalidate=300`.
- **`GET /api/public/related-products`** (`src/routes/api/public/related-products.ts`): Returns compact related product cards (`getRelatedProductsDirect`) with `Cache-Control: public, max-age=60, s-maxage=180, stale-while-revalidate=600`.
- **`GET /api/public/product-coupons`** (`src/routes/api/public/product-coupons.ts`): Returns public PDP coupon bundle (`getPublicProductCouponBundleCore`) with `Cache-Control: public, max-age=30, s-maxage=60, stale-while-revalidate=300` (excludes private/personalized customer data).
- **`GET /api/public/reviews`** (`src/routes/api/public/reviews.ts`): Returns approved reviews and aggregate ratings (`getProductReviewsDirect`) for a `productId` with `Cache-Control: public, max-age=30, s-maxage=120, stale-while-revalidate=300`.

### 1.4 Media Upload: `POST /api/media/upload`
- **File**: `src/routes/api/media.upload.ts`
- **Auth**: Required (`requireAuth`, Staff Role).
- **Payload**: JSON with `fileName`, `mimeType`, `dataBase64`.
- **Response**: `{ id: string, url: string }`.

### 1.5 Product Feed: `GET /api/products`
- **File**: `src/routes/api/products.ts`
- **Auth**: None (Public).
- **Response**: JSON array of published storefront catalog items.

---

## 2. Invoicing & Document Endpoints

### 2.1 Tax Invoice View/Download: `GET /api/invoices/:orderId`
- **File**: `src/routes/api/invoices.$orderId.ts`
- **Auth**: Required (Customer who placed the order or Staff).
- **Query Parameters**: `format=html` (default) or `format=pdf`.
- **Response**: GST-compliant invoice HTML or PDF document stream.

---

## 3. Webhook Ingestion Endpoints

### 3.1 Razorpay Payment Webhook: `POST /api/razorpay/webhook`
- **File**: `src/routes/api/razorpay.webhook.ts`
- **Auth**: HMAC SHA-256 signature verification via header `x-razorpay-signature` and secret `RAZORPAY_WEBHOOK_SECRET`.
- **Handled Events**:
  - `payment.captured`: Updates order `payment_status = 'Paid'`, deducts reserved inventory stock, generates GST invoice, and dispatches confirmation email.
  - `payment.failed`: Marks order `payment_status = 'Failed'` and releases reserved stock.
- **Response**: HTTP 200 `{ status: "ok" }`.

### 3.2 Shipment Tracking Webhook: `POST /tracking/webhook`
- **File**: `src/routes/tracking.webhook.ts`
- **Auth**: Optional webhook signature/secret verification via `TRACKING_WEBHOOK_SECRET` (`x-webhook-signature`, `x-webhook-secret`, or `Authorization`).
- **Handled Events**: Ingests internal/generic courier status transitions (`PICKED_UP`, `IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERED`, `RTO`). Logs event into `shipment_tracking_events` and syncs order status.

### 3.3 Visitor Analytics First-Party Bridge (`src/routes/api/analytics.*`, `src/lib/visitor-analytics.functions.ts`)
- **`POST /api/analytics/track`**: Non-blocking consent-gated ingestion proxy (`ANALYTICS_ENABLED=true`, `riotous_cookie_consent=all`, excludes bots & admin staff, derives pseudonymous `customerRef` on server, forwards signed HMAC-SHA256 batch to Account 2 `riotous-analytics` via request-scoped `ctx.waitUntil`). Also supports verified admin-only synthetic verification via `x-analytics-diagnostic: 1` + `{ diagnostic: true }` which tests real Account 2 D1 writes without counting toward visitor stats.
- **`POST /api/analytics/privacy`**: Deletes caller's own consented visitor/session analytics records and clears `riotous_vid`/`riotous_sid`.
- **Admin Dashboard RPCs (`visitor-analytics.functions.ts`)**: `adminGetVisitorOverview`, `adminGetLiveVisitors`, `adminGetVisitorHistory`, `adminGetCustomerJourney`, `adminGetProductAnalytics`, `adminGetTrafficSources`, `adminGetAbandonedCarts`, `adminGetConversionFunnel`, `adminGetAnalyticsStorage`, `adminUpdateAnalyticsSettings`, `adminRunAnalyticsMaintenance`, `adminDeleteVisitorAnalytics` (`requireAuth` + `assertAdmin(context, "analytics", ...)`).

---

## 4. Core TanStack Start Server Functions Catalog

### 4.1 Catalog & Product Server Functions (`src/lib/catalog.ts`)
- **`fetchProductsServerFn({ data: { first: number } })`**:
  Fetches active storefront products with variant pricing and thumbnails. Uses 2s burst debounce cache (`_productsCache`).
- **`getProductByHandleDirect(handle: string)`**:
  Fetches a single product by slug handle including color variants, highlights, garment specifications, and promotional offers.

### 4.2 Admin Management Functions (`src/lib/admin.functions.ts`)
- **`checkIsAdmin({ data: { token?: string } })`**:
  Verifies if the session token belongs to an active staff member (`Super Admin`, `Admin`, `Manager`, `Staff`).
- **`getAdminProductsServerFn()`**:
  Returns all products (both active and inactive) with complete variant stock matrices for administrative tables.
- **`createProductServerFn({ data: ProductPayload })`**:
  Creates a new product with variants, highlights, and specifications. Calls `invalidateCatalogCache()`.
- **`updateProductServerFn({ data: ProductPayload })`**:
  Updates existing product and variant details. Calls `invalidateCatalogCache()`.
- **`deleteProductServerFn({ data: { id: string } })`**:
  Deletes or archives a product and its associated variants. Calls `invalidateCatalogCache()`.
- **`adminSoftDeleteOrder` / `adminRestoreOrder` / `adminPermanentlyDeleteOrder`**:
  RBAC-protected (`orders:delete` / `orders:edit`) order archival, restoration, and strictly guarded permanent deletion for non-paid soft-deleted orders; preserves inventory, shipments, refunds, customer profiles, and paid financial records, and writes `admin_audit_log` entries.

### 4.3 Order & Checkout Functions (`src/lib/orders.functions.ts`)
- **`createOrderServerFn({ data: CreateOrderPayload })`**:
  Validates cart items, checks stock availability, creates a pending order in `orders` and `order_items`, and locks stock in `reserved_stock`.
- **`getOrderByIdServerFn({ data: { orderId: string } })`**:
  Returns order details, tracking information, and invoice metadata.
- **`updateOrderStatusServerFn({ data: { orderId: string, status: string } })`**:
  Staff-only function updating order status (`Processing`, `Shipped`, `Delivered`, `Cancelled`).

### 4.4 Inventory Engine Functions (`src/lib/inventory.service.ts`)
- **`deductStockForOrder(orderId: string, sql: SqlRunner)`**:
  Transfers reserved stock to permanently deducted stock upon confirmed payment and logs an `ORDER_DEDUCT` inventory transaction.
- **`restoreStockForReturn(orderId: string, variantId: string, quantity: number, sql: SqlRunner)`**:
  Restores returned items to available inventory and logs a `RETURN_RESTORE` transaction.
- **`adjustStockManual(variantId: string, newQuantity: number, reason: string, sql: SqlRunner)`**:
  Admin manual stock override with audit log record. Calls `invalidateCatalogCache()`.

### 4.5 Coupon, Tier & Discount Functions (`src/lib/coupons.functions.ts`, `src/lib/coupon-engine.ts`)
- **`getPublicProductCouponBundle`**: SSR-ready server function returning public PDP coupons (`showOnProductPage`), best offer recommendation, active `TierCampaignConfig`, and whether the product participates in tiers.
- **`getPublicCheckoutOffers`**: Evaluates public checkout coupons (`showAtCheckout`) alongside customer eligibility (`firstOrderOnly`, `usagePerCustomer`), tier milestone progress (`evaluateTierCampaignProgress`), and recommended best/tier offer.
- **`validateCouponCode`**: Validates manually entered public or private promo codes against cart items, category/product/department exclusions, minimum spend/quantity, stacking compatibility, and customer history in integer paise.
- **`adminListCoupons` / `adminAuditDuplicateCouponCodes`**: Lists all coupons (including soft-deleted archived records) and detects normalized duplicate code conflicts (`UPPER(TRIM(code))`) without mutating historical data.
- **`adminCreateCoupon` / `adminUpdateCoupon` / `adminRestoreCoupon`**: Strict `INSERT` vs `UPDATE WHERE id = ...`, `client_request_id` idempotency, atomic conflict capture returning structured HTTP `409` JSON (`COUPON_ALREADY_EXISTS` / `COUPON_ARCHIVED`), and archived coupon restoration.
- **`adminGetTierCampaign` / `adminSaveTierCampaign` / `getPublicTierCampaign`**: Manages and exposes optional admin-configured tier discount campaigns (`coupon_tier_campaigns`). Calls `invalidateCouponCache()`.
- **`adminGetCouponPopupSettings` / `adminSaveCouponPopupSettings` / `adminResetCouponPopupSettings` / `getPublicCouponPopupData` / `trackCouponPopupEvent` / `adminGetCouponPopupAnalytics`**: Manages, resets, tracks, and exposes the upgraded storefront Coupon Popup Customizer (`coupon_popup_settings` & `coupon_popup_events`); enforces active, shopper-visible, campaign-window, non-expired, and under-usage-limit eligibility before returning any coupon publicly and invalidates `invalidateCouponCache()` on save.

### 4.6 Smart Shopping Bag Recommendations & Attribution (`src/lib/recommendations.functions.ts`)
- **`getSmartBagRecommendations` (`POST`)**: Evaluates live shopping bag contents against real in-stock published catalog products, active sales counts, and admin `bag_category_rules`, returning `"You Might Like"` for empty bags, complementary Denim (`"Complete Your Look"`) for Tees, complementary Tees (`"Style It With"`) for Denim, and cross-category recommendations when both are present.
- **`trackRecommendationEvent`**: Records real `impression`, `click`, `quick_add_click`, and `added_to_cart` telemetry in `recommendation_events`.
- **`adminGetRecommendationSettings` / `adminSaveRecommendationSettings` / `adminListCategoryRules` / `adminSaveCategoryRule` / `adminDeleteCategoryRule` / `adminListAvailableCategoriesForRules` / `adminGetRecommendationAnalytics`**: RBAC-guarded management for recommendation rules and real line-item revenue attribution across active non-deleted, non-cancelled orders.

### 4.7 Shipping Estimation (`src/lib/shipping.functions.ts`)
- **`getShippingEstimate`**: Computes deterministic Indian pincode zone and weight delivery estimates from internal `store_settings` thresholds without external third-party aggregator calls.

### 4.8 Website Configuration Functions (`src/lib/website-config.functions.ts`)
- **`getPublicWebsiteConfigServerFn()`**:
  Returns active homepage visual configuration, announcement bar text, and curated banners. Uses 60s memory micro-cache.
- **`publishWebsiteConfigServerFn({ data: { config: WebsiteConfig } })`**:
  Promotes draft configuration to `website_published` and immediately calls `invalidatePublicWebsiteConfigCache()`.
