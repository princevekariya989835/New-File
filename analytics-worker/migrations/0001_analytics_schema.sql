-- RIOTOUS Visitor Analytics D1 Schema (Cloudflare Account 2: riotous-visitor-db)
-- Privacy-by-design: stores pseudonymous IDs, coarse geo (country/region/city),
-- coarse device/browser metadata, and shopping funnel events ONLY.
-- NEVER stores raw IPs, emails, phones, passwords, tokens, addresses, or card details.

-- 1. Visitor Sessions (Default retention: 7 days)
CREATE TABLE IF NOT EXISTS visitor_sessions (
  session_id TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  customer_ref TEXT,
  is_registered INTEGER NOT NULL DEFAULT 0,
  is_returning INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  last_activity_at TEXT NOT NULL,
  ended_at TEXT,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  country TEXT DEFAULT 'Unknown',
  region TEXT DEFAULT '',
  city TEXT DEFAULT 'Unknown',
  device_type TEXT NOT NULL DEFAULT 'desktop',
  browser_family TEXT NOT NULL DEFAULT 'Other',
  os_family TEXT NOT NULL DEFAULT 'Other',
  entry_path TEXT NOT NULL DEFAULT '/',
  current_path TEXT NOT NULL DEFAULT '/',
  current_product_id TEXT,
  current_product_title TEXT,
  traffic_source TEXT NOT NULL DEFAULT 'Direct',
  traffic_medium TEXT NOT NULL DEFAULT 'none',
  utm_campaign TEXT DEFAULT '',
  cart_value REAL NOT NULL DEFAULT 0,
  cart_items_count INTEGER NOT NULL DEFAULT 0,
  cart_items_summary_json TEXT NOT NULL DEFAULT '[]',
  checkout_started INTEGER NOT NULL DEFAULT 0,
  payment_initiated INTEGER NOT NULL DEFAULT 0,
  has_purchased INTEGER NOT NULL DEFAULT 0,
  purchase_value REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR',
  page_views_count INTEGER NOT NULL DEFAULT 0,
  product_views_count INTEGER NOT NULL DEFAULT 0,
  event_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vs_visitor_id ON visitor_sessions (visitor_id, started_at);
CREATE INDEX IF NOT EXISTS idx_vs_customer_ref ON visitor_sessions (customer_ref, started_at);
CREATE INDEX IF NOT EXISTS idx_vs_last_activity ON visitor_sessions (last_activity_at);
CREATE INDEX IF NOT EXISTS idx_vs_started_at ON visitor_sessions (started_at);

-- 2. Visitor Events (Default retention: 7 days; deduplicated by event_id)
CREATE TABLE IF NOT EXISTS visitor_events (
  event_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  customer_ref TEXT,
  event_type TEXT NOT NULL,
  page_path TEXT NOT NULL DEFAULT '/',
  product_id TEXT,
  product_title TEXT,
  category_name TEXT,
  selected_size TEXT,
  selected_color TEXT,
  coupon_code TEXT,
  traffic_source TEXT,
  cart_value REAL NOT NULL DEFAULT 0,
  purchase_value REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES visitor_sessions(session_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ve_session_occurred ON visitor_events (session_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_ve_visitor_occurred ON visitor_events (visitor_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_ve_type_occurred ON visitor_events (event_type, occurred_at);
CREATE INDEX IF NOT EXISTS idx_ve_product_occurred ON visitor_events (product_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_ve_occurred_at ON visitor_events (occurred_at);

-- 3. Daily Anonymized Summaries (Long-term retention; reported in Asia/Kolkata IST)
CREATE TABLE IF NOT EXISTS daily_analytics (
  date_ist TEXT PRIMARY KEY,
  unique_visitors INTEGER NOT NULL DEFAULT 0,
  new_visitors INTEGER NOT NULL DEFAULT 0,
  returning_visitors INTEGER NOT NULL DEFAULT 0,
  total_sessions INTEGER NOT NULL DEFAULT 0,
  avg_session_duration_sec REAL NOT NULL DEFAULT 0,
  page_views INTEGER NOT NULL DEFAULT 0,
  product_views INTEGER NOT NULL DEFAULT 0,
  add_to_cart_events INTEGER NOT NULL DEFAULT 0,
  cart_sessions INTEGER NOT NULL DEFAULT 0,
  checkout_started_sessions INTEGER NOT NULL DEFAULT 0,
  payment_initiated_sessions INTEGER NOT NULL DEFAULT 0,
  purchases_count INTEGER NOT NULL DEFAULT 0,
  revenue_inr REAL NOT NULL DEFAULT 0,
  abandoned_carts_count INTEGER NOT NULL DEFAULT 0,
  abandoned_value_inr REAL NOT NULL DEFAULT 0,
  recovered_carts_count INTEGER NOT NULL DEFAULT 0,
  recovered_value_inr REAL NOT NULL DEFAULT 0,
  device_breakdown_json TEXT NOT NULL DEFAULT '{}',
  city_breakdown_json TEXT NOT NULL DEFAULT '{}',
  source_breakdown_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

-- 4. Product Analytics (Aggregated per IST day per product)
CREATE TABLE IF NOT EXISTS product_analytics (
  id TEXT PRIMARY KEY,
  date_ist TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_title TEXT NOT NULL DEFAULT '',
  views INTEGER NOT NULL DEFAULT 0,
  unique_viewers INTEGER NOT NULL DEFAULT 0,
  size_selections INTEGER NOT NULL DEFAULT 0,
  color_selections INTEGER NOT NULL DEFAULT 0,
  add_to_carts INTEGER NOT NULL DEFAULT 0,
  remove_from_carts INTEGER NOT NULL DEFAULT 0,
  wishlist_adds INTEGER NOT NULL DEFAULT 0,
  purchases INTEGER NOT NULL DEFAULT 0,
  revenue_inr REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pa_date_product ON product_analytics (date_ist, product_id);
CREATE INDEX IF NOT EXISTS idx_pa_product_id ON product_analytics (product_id, date_ist);

-- 5. Traffic Sources (Aggregated per IST day per source/medium)
CREATE TABLE IF NOT EXISTS traffic_sources (
  id TEXT PRIMARY KEY,
  date_ist TEXT NOT NULL,
  source TEXT NOT NULL,
  medium TEXT NOT NULL DEFAULT 'none',
  sessions INTEGER NOT NULL DEFAULT 0,
  unique_visitors INTEGER NOT NULL DEFAULT 0,
  checkout_starts INTEGER NOT NULL DEFAULT 0,
  purchases INTEGER NOT NULL DEFAULT 0,
  revenue_inr REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ts_date_source ON traffic_sources (date_ist, source);

-- 6. Abandoned Cart Analytics (Default retention: 30 days)
-- session_ref references visitor_sessions cleanly with ON DELETE SET NULL so 30-day
-- abandoned cart history outlives the 7-day raw session purge.
CREATE TABLE IF NOT EXISTS abandoned_cart_analytics (
  cart_id TEXT PRIMARY KEY,
  session_ref TEXT,
  visitor_id TEXT NOT NULL,
  customer_ref TEXT,
  items_json TEXT NOT NULL DEFAULT '[]',
  cart_value REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR',
  checkout_started INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  last_activity_at TEXT NOT NULL,
  abandoned_at TEXT,
  recovered_at TEXT,
  order_ref TEXT,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (session_ref) REFERENCES visitor_sessions(session_id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_aca_status_activity ON abandoned_cart_analytics (status, last_activity_at);
CREATE INDEX IF NOT EXISTS idx_aca_customer_status ON abandoned_cart_analytics (customer_ref, status);
CREATE INDEX IF NOT EXISTS idx_aca_visitor_status ON abandoned_cart_analytics (visitor_id, status);

-- 7. Conversion Funnel Analytics (Aggregated daily funnel step counts per IST day)
CREATE TABLE IF NOT EXISTS conversion_analytics (
  date_ist TEXT PRIMARY KEY,
  sessions_total INTEGER NOT NULL DEFAULT 0,
  product_view_sessions INTEGER NOT NULL DEFAULT 0,
  add_to_cart_sessions INTEGER NOT NULL DEFAULT 0,
  checkout_started_sessions INTEGER NOT NULL DEFAULT 0,
  payment_initiated_sessions INTEGER NOT NULL DEFAULT 0,
  purchase_completed_sessions INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- 8. Security & Operations Support Tables (Replay nonces, Rate Limiting, Retention Settings)
CREATE TABLE IF NOT EXISTS analytics_replay_nonces (
  request_id TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_arn_expires ON analytics_replay_nonces (expires_at);

CREATE TABLE IF NOT EXISTS analytics_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  hits INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS analytics_system_state (
  id TEXT PRIMARY KEY DEFAULT 'default',
  tracking_enabled INTEGER NOT NULL DEFAULT 1,
  retention_days INTEGER NOT NULL DEFAULT 7,
  abandoned_retention_days INTEGER NOT NULL DEFAULT 30,
  abandon_threshold_minutes INTEGER NOT NULL DEFAULT 30,
  online_window_minutes INTEGER NOT NULL DEFAULT 5,
  last_aggregation_at TEXT,
  last_cleanup_at TEXT,
  last_cleanup_deleted_events INTEGER NOT NULL DEFAULT 0,
  last_cleanup_deleted_sessions INTEGER NOT NULL DEFAULT 0,
  last_cleanup_deleted_carts INTEGER NOT NULL DEFAULT 0,
  estimated_writes_total INTEGER NOT NULL DEFAULT 0,
  estimated_reads_total INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

INSERT INTO analytics_system_state (
  id, tracking_enabled, retention_days, abandoned_retention_days,
  abandon_threshold_minutes, online_window_minutes, updated_at
) VALUES (
  'default', 1, 7, 30, 30, 5, CURRENT_TIMESTAMP
) ON CONFLICT (id) DO NOTHING;
