-- Migration 0017: Automatic Coupon Code Popup Settings + Order Soft Delete Support
-- Preserves dual Cloudflare D1 (SQLite) & Neon PostgreSQL compatibility.

-- 1. Automatic Coupon Popup Settings
CREATE TABLE IF NOT EXISTS coupon_popup_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  is_enabled INTEGER NOT NULL DEFAULT 0,
  coupon_id TEXT,
  heading TEXT NOT NULL DEFAULT 'UNLOCK EXTRA SAVINGS',
  description TEXT NOT NULL DEFAULT 'Copy this exclusive drop code and apply it at checkout.',
  display_duration_seconds INTEGER NOT NULL DEFAULT 5,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_by TEXT DEFAULT 'System'
);

INSERT INTO coupon_popup_settings (
  id,
  is_enabled,
  coupon_id,
  heading,
  description,
  display_duration_seconds,
  updated_by
)
VALUES (
  'default',
  0,
  NULL,
  'UNLOCK EXTRA SAVINGS',
  'Copy this exclusive drop code and apply it at checkout.',
  5,
  'System'
)
ON CONFLICT (id) DO NOTHING;

-- 2. Order Soft Delete Columns (non-destructive archival preserving payment & transaction history)
ALTER TABLE orders ADD COLUMN deleted_at TEXT;
ALTER TABLE orders ADD COLUMN deleted_by TEXT;
ALTER TABLE orders ADD COLUMN deleted_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_orders_deleted_at ON orders (deleted_at, created_at DESC);
