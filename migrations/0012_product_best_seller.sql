-- Add is_best_seller flag on products for category-specific Best Sellers pages
ALTER TABLE products ADD COLUMN is_best_seller INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_products_best_seller
  ON products (category, department, is_best_seller, is_active);
