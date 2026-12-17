-- Migration 0018: Premium Coupon Popup Upgrade + Smart Shopping Bag Recommendations & Analytics
-- Compatible with both Cloudflare D1 (SQLite) and Neon PostgreSQL.

-- 1. Expand coupon_popup_settings with Content, Appearance, and Display customization columns
ALTER TABLE coupon_popup_settings ADD COLUMN subheading TEXT NOT NULL DEFAULT 'LIMITED TIME DROP';
ALTER TABLE coupon_popup_settings ADD COLUMN discount_display_text TEXT;
ALTER TABLE coupon_popup_settings ADD COLUMN copy_button_text TEXT NOT NULL DEFAULT 'Copy Code';
ALTER TABLE coupon_popup_settings ADD COLUMN success_notification_text TEXT NOT NULL DEFAULT 'Coupon code copied!';
ALTER TABLE coupon_popup_settings ADD COLUMN image_url TEXT;
ALTER TABLE coupon_popup_settings ADD COLUMN bg_color TEXT NOT NULL DEFAULT '#FFFFFF';
ALTER TABLE coupon_popup_settings ADD COLUMN heading_color TEXT NOT NULL DEFAULT '#09090B';
ALTER TABLE coupon_popup_settings ADD COLUMN description_color TEXT NOT NULL DEFAULT '#52525B';
ALTER TABLE coupon_popup_settings ADD COLUMN button_color TEXT NOT NULL DEFAULT '#09090B';
ALTER TABLE coupon_popup_settings ADD COLUMN button_text_color TEXT NOT NULL DEFAULT '#FFFFFF';
ALTER TABLE coupon_popup_settings ADD COLUMN coupon_box_color TEXT NOT NULL DEFAULT '#F4F4F5';
ALTER TABLE coupon_popup_settings ADD COLUMN popup_position TEXT NOT NULL DEFAULT 'bottom-right';
ALTER TABLE coupon_popup_settings ADD COLUMN show_progress_bar INTEGER NOT NULL DEFAULT 1;
ALTER TABLE coupon_popup_settings ADD COLUMN delay_seconds INTEGER NOT NULL DEFAULT 1;
ALTER TABLE coupon_popup_settings ADD COLUMN frequency TEXT NOT NULL DEFAULT 'once_per_session';
ALTER TABLE coupon_popup_settings ADD COLUMN starts_at TEXT;
ALTER TABLE coupon_popup_settings ADD COLUMN expires_at TEXT;
ALTER TABLE coupon_popup_settings ADD COLUMN page_visibility_mode TEXT NOT NULL DEFAULT 'all_public';
ALTER TABLE coupon_popup_settings ADD COLUMN allowed_pages TEXT NOT NULL DEFAULT '[]';
ALTER TABLE coupon_popup_settings ADD COLUMN show_on_mobile INTEGER NOT NULL DEFAULT 1;
ALTER TABLE coupon_popup_settings ADD COLUMN show_on_desktop INTEGER NOT NULL DEFAULT 1;

-- 2. Track real Coupon Popup events (impressions and code copies)
CREATE TABLE IF NOT EXISTS coupon_popup_events (
  id TEXT PRIMARY KEY,
  coupon_id TEXT,
  coupon_code TEXT,
  event_type TEXT NOT NULL,
  session_id TEXT,
  page_path TEXT,
  device_type TEXT DEFAULT 'desktop',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_coupon_popup_events_type_coupon
  ON coupon_popup_events (event_type, coupon_id, created_at DESC);

-- 3. Smart Shopping Bag Recommendation Settings (Admin Controlled)
CREATE TABLE IF NOT EXISTS bag_recommendation_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  enable_empty_bag_recommendations INTEGER NOT NULL DEFAULT 1,
  enable_cross_selling INTEGER NOT NULL DEFAULT 1,
  empty_bag_heading TEXT NOT NULL DEFAULT 'You Might Like',
  empty_bag_subheading TEXT NOT NULL DEFAULT 'Find your next favourite fit.',
  empty_bag_mode TEXT NOT NULL DEFAULT 'auto',
  empty_bag_priority TEXT NOT NULL DEFAULT 'balanced',
  manual_empty_product_ids TEXT NOT NULL DEFAULT '[]',
  max_products INTEGER NOT NULL DEFAULT 8,
  enable_quick_add INTEGER NOT NULL DEFAULT 1,
  cross_sell_tee_heading TEXT NOT NULL DEFAULT 'Complete Your Look',
  cross_sell_tee_subheading TEXT NOT NULL DEFAULT 'Pair your tee with the perfect denim.',
  cross_sell_denim_heading TEXT NOT NULL DEFAULT 'Style It With',
  cross_sell_denim_subheading TEXT NOT NULL DEFAULT 'Find the perfect tee to match your denim.',
  cross_sell_both_heading TEXT NOT NULL DEFAULT 'More Essentials For You',
  cross_sell_both_subheading TEXT NOT NULL DEFAULT 'Complete your rotation with picks not yet in your bag.',
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_by TEXT DEFAULT 'System'
);

INSERT INTO bag_recommendation_settings (
  id,
  enable_empty_bag_recommendations,
  enable_cross_selling,
  empty_bag_heading,
  empty_bag_subheading,
  empty_bag_mode,
  empty_bag_priority,
  manual_empty_product_ids,
  max_products,
  enable_quick_add,
  cross_sell_tee_heading,
  cross_sell_tee_subheading,
  cross_sell_denim_heading,
  cross_sell_denim_subheading,
  cross_sell_both_heading,
  cross_sell_both_subheading,
  updated_by
)
VALUES (
  'default',
  1,
  1,
  'You Might Like',
  'Find your next favourite fit.',
  'auto',
  'balanced',
  '[]',
  8,
  1,
  'Complete Your Look',
  'Pair your tee with the perfect denim.',
  'Style It With',
  'Find the perfect tee to match your denim.',
  'More Essentials For You',
  'Complete your rotation with picks not yet in your bag.',
  'System'
)
ON CONFLICT (id) DO NOTHING;

-- 4. Dynamic Category Cross-Sell Rules (extensible for future categories: hoodies, jackets, accessories)
CREATE TABLE IF NOT EXISTS bag_category_rules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  trigger_category_slugs TEXT NOT NULL DEFAULT '[]',
  trigger_keywords TEXT NOT NULL DEFAULT '[]',
  target_category_slugs TEXT NOT NULL DEFAULT '[]',
  target_keywords TEXT NOT NULL DEFAULT '[]',
  heading TEXT NOT NULL,
  subheading TEXT NOT NULL DEFAULT '',
  priority INTEGER NOT NULL DEFAULT 10,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_by TEXT DEFAULT 'System'
);

CREATE INDEX IF NOT EXISTS idx_bag_category_rules_active_prio
  ON bag_category_rules (is_active, priority ASC);

INSERT INTO bag_category_rules (
  id, name, trigger_category_slugs, trigger_keywords, target_category_slugs, target_keywords,
  heading, subheading, priority, is_active, updated_by
)
VALUES
(
  'rule_tees_to_denim',
  'T-Shirts -> Denim',
  '["classic-tees","essential-tees","heavyweight-tees","oversized-tees","printed-tees","embroidered-tees","t-shirts","tees"]',
  '["tee","t-shirt","tshirt","printed","embroidery","oversized"]',
  '["denim"]',
  '["denim","jeans","cargo","baggy","wide-leg","straight","distressed"]',
  'Complete Your Look',
  'Pair your tee with the perfect denim.',
  10,
  1,
  'System'
),
(
  'rule_denim_to_tees',
  'Denim -> T-Shirts',
  '["denim"]',
  '["denim","jeans","cargo","wide-leg","baggy","straight","distressed"]',
  '["classic-tees","essential-tees","heavyweight-tees","oversized-tees","printed-tees","embroidered-tees","t-shirts","tees"]',
  '["tee","t-shirt","tshirt","printed","embroidery","oversized"]',
  'Style It With',
  'Find the perfect tee to match your denim.',
  20,
  1,
  'System'
)
ON CONFLICT (id) DO NOTHING;

-- 5. Smart Recommendation Analytics Events (Real Impressions, Clicks, Quick Adds, Cart Adds, Purchases)
CREATE TABLE IF NOT EXISTS recommendation_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  context_type TEXT NOT NULL DEFAULT 'empty_bag',
  product_id TEXT,
  variant_id TEXT,
  order_id TEXT,
  session_id TEXT,
  revenue_amount REAL NOT NULL DEFAULT 0,
  quantity INTEGER NOT NULL DEFAULT 1,
  device_type TEXT DEFAULT 'desktop',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_rec_events_type_created
  ON recommendation_events (event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_rec_events_product
  ON recommendation_events (product_id, event_type);

CREATE INDEX IF NOT EXISTS idx_rec_events_order
  ON recommendation_events (order_id);

-- 6. Recommendation attribution on order line items (persisted on confirmed orders)
ALTER TABLE order_items ADD COLUMN recommended_source TEXT;
