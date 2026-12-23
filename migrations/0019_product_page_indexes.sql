-- Migration 0019: Product Page & Admin Orders Query Performance Indexes
-- Verified against D1 EXPLAIN QUERY PLAN to eliminate TEMP B-TREE sorts and table scans.

-- 1. Product highlights lookup ordered by display_order and created_at
CREATE INDEX IF NOT EXISTS idx_prod_highlights_pid_active_order
  ON product_highlights (product_id, is_active, display_order ASC, created_at ASC);

-- 2. Product specifications lookup ordered by display_order and created_at
CREATE INDEX IF NOT EXISTS idx_prod_specs_pid_active_order
  ON product_specifications (product_id, is_active, display_order ASC, created_at ASC);

-- 3. Product offers lookup ordered by display_order and created_at
CREATE INDEX IF NOT EXISTS idx_prod_offers_pid_active_order
  ON product_offers (product_id, is_active, display_order ASC, created_at ASC);

-- 4. Product reviews composite index covering product_id, status, sample filter, and sort order
CREATE INDEX IF NOT EXISTS idx_reviews_pid_status_sample_created
  ON reviews (product_id, status, is_sample, created_at DESC);

-- 5. Active / soft-deleted admin orders index ordered by created_at DESC
CREATE INDEX IF NOT EXISTS idx_orders_deleted_created
  ON orders (deleted_at, created_at DESC);
