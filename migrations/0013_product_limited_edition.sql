-- Add is_limited_edition flag on products for the Limited Edition Archive Drops collection
ALTER TABLE products ADD COLUMN is_limited_edition INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_products_limited_edition
  ON products (is_limited_edition, is_active, department);
