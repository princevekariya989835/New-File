-- RIOTOUS Migration 0011: Add Denim fit support and Product Pairs & Bundles table

-- 1. Add optional fit column to products table (e.g. Baggy, Cargo, Wide-Leg, Straight, Distressed)
ALTER TABLE products ADD COLUMN fit TEXT;
CREATE INDEX IF NOT EXISTS idx_products_category_fit ON products (category, fit);

-- 2. Create product_bundles table for PAIR AND SAVE (Top Tee + Bottom Denim)
CREATE TABLE IF NOT EXISTS product_bundles (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  top_product_id TEXT NOT NULL,
  bottom_product_id TEXT NOT NULL,
  discount_type TEXT NOT NULL DEFAULT 'percentage',
  discount_value NUMERIC NOT NULL DEFAULT 15,
  cover_image_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  featured_on_home INTEGER NOT NULL DEFAULT 1,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_product_bundles_active ON product_bundles (is_active, featured_on_home, display_order ASC);
CREATE INDEX IF NOT EXISTS idx_product_bundles_top ON product_bundles (top_product_id);
CREATE INDEX IF NOT EXISTS idx_product_bundles_bottom ON product_bundles (bottom_product_id);
