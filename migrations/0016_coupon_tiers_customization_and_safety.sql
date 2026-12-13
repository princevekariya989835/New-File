-- Upgrade coupons for granular storefront visibility, eligibility, UI customization,
-- idempotent creation, and optional admin-controlled tier discount campaigns.
-- Preserves all existing coupon rows (including RIO20), usage history, and orders.

-- 1. Granular visibility & placement controls
ALTER TABLE coupons ADD COLUMN show_on_product_page INTEGER NOT NULL DEFAULT 1;
ALTER TABLE coupons ADD COLUMN show_at_checkout INTEGER NOT NULL DEFAULT 1;
ALTER TABLE coupons ADD COLUMN show_in_cart INTEGER NOT NULL DEFAULT 1;
ALTER TABLE coupons ADD COLUMN highlight_best_offer INTEGER NOT NULL DEFAULT 0;
ALTER TABLE coupons ADD COLUMN display_priority INTEGER NOT NULL DEFAULT 0;

-- 2. Extended eligibility & stacking controls
ALTER TABLE coupons ADD COLUMN department_scope TEXT NOT NULL DEFAULT 'both';
ALTER TABLE coupons ADD COLUMN minimum_quantity INTEGER NOT NULL DEFAULT 1;
ALTER TABLE coupons ADD COLUMN allow_stacking INTEGER NOT NULL DEFAULT 0;
ALTER TABLE coupons ADD COLUMN terms_and_conditions TEXT;

-- 3. Coupon card UI customization & shine controls
ALTER TABLE coupons ADD COLUMN ui_bg_color TEXT DEFAULT '#F0FDF4';
ALTER TABLE coupons ADD COLUMN ui_border_color TEXT DEFAULT '#16A34A';
ALTER TABLE coupons ADD COLUMN ui_text_color TEXT DEFAULT '#14532D';
ALTER TABLE coupons ADD COLUMN ui_highlight_label TEXT DEFAULT 'BEST PRICE FOR YOU';
ALTER TABLE coupons ADD COLUMN ui_shine_enabled INTEGER NOT NULL DEFAULT 1;

-- 4. Request idempotency & normalized lookup support
ALTER TABLE coupons ADD COLUMN client_request_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_coupons_client_request_id
  ON coupons (client_request_id);

CREATE INDEX IF NOT EXISTS idx_coupons_code_normalized
  ON coupons (UPPER(TRIM(code)));

-- 5. Tier Discount Campaign table (disabled by default — never auto-activated)
CREATE TABLE IF NOT EXISTS coupon_tier_campaigns (
  id TEXT PRIMARY KEY DEFAULT 'default',
  is_enabled INTEGER NOT NULL DEFAULT 0,
  heading TEXT NOT NULL DEFAULT 'UNLOCK UP TO 20% OFF',
  auto_apply INTEGER NOT NULL DEFAULT 1,
  show_progress_bar INTEGER NOT NULL DEFAULT 1,
  allow_stacking INTEGER NOT NULL DEFAULT 0,
  eligible_categories TEXT NOT NULL DEFAULT '[]',
  excluded_product_ids TEXT NOT NULL DEFAULT '[]',
  tiers_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_by TEXT DEFAULT 'Admin'
);

INSERT INTO coupon_tier_campaigns (
  id, is_enabled, heading, auto_apply, show_progress_bar, allow_stacking,
  eligible_categories, excluded_product_ids, tiers_json, updated_by
)
VALUES (
  'default',
  0,
  'UNLOCK UP TO 20% OFF',
  1,
  1,
  0,
  '[]',
  '[]',
  '[]',
  'System'
)
ON CONFLICT (id) DO NOTHING;
